import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { fallbackStore } from "@/lib/fallbackStore";
import {
  parseImeiInput,
  setImeiTrackingEnabled,
  isImeiTrackingEnabled,
  registerPurchaseImeis,
  markSaleImeisSold,
  markPurchaseReturnImeis,
  markSaleReturnImeis,
  removePurchaseImeis,
  releaseSaleImeis,
  getImeiRecords,
} from "@/lib/imeiHelper";
import { POST as createCustomerPost } from "@/app/api/customers/route";

describe("IMEI Tracking & Customer Registration Validation", () => {
  const posBizId = "biz-test-pos-imei";
  const diBizId = "biz-test-di";

  beforeEach(() => {
    // Ensure clean test companies in fallbackStore
    fallbackStore.companies = fallbackStore.companies.filter(
      (c: any) => c.id !== posBizId && c.id !== diBizId
    );
    fallbackStore.companies.push(
      {
        id: posBizId,
        name: "Test Mobile POS Shop",
        packageType: "FULL_SUITE",
        integrationType: "TIER1_POS",
        fbrIntegrationType: "TIER1_POS",
        enableImeiTracking: true,
        imeiRecords: [],
      } as any,
      {
        id: diBizId,
        name: "Test DI Textile",
        packageType: "FULL_SUITE",
        integrationType: "DIGITAL_INVOICING",
        fbrIntegrationType: "DIGITAL_INVOICING",
        enableImeiTracking: true,
        imeiRecords: [],
      } as any
    );
    fallbackStore.customers = fallbackStore.customers.filter(
      (c: any) => c.businessId !== posBizId && c.businessId !== diBizId
    );
  });

  it("parses and deduplicates IMEIs across delimiters", () => {
    const parsed = parseImeiInput(" 356789012345671,\n356789012345672 ; 356789012345671 ");
    expect(parsed).toEqual(["356789012345671", "356789012345672"]);
  });

  it("enforces IMEI tracking disabled for Digital Invoicing even if flag is set", async () => {
    await setImeiTrackingEnabled(posBizId, true);
    await setImeiTrackingEnabled(diBizId, true);
    expect(await isImeiTrackingEnabled(posBizId)).toBe(true);
    expect(await isImeiTrackingEnabled(diBizId)).toBe(false);
  });

  it("handles full IMEI lifecycle: Purchase -> Sale -> Sale Return -> Purchase Return", async () => {
    await registerPurchaseImeis(posBizId, {
      purchaseId: "pur-1",
      purchaseNumber: "PUR-001",
      branchId: "br-1",
      items: [{ productId: "prod-phone-1", productName: "iPhone 15", imeis: ["111111111111111", "222222222222222"] }],
    });

    // Reject duplicate active IN_STOCK IMEI
    await expect(
      registerPurchaseImeis(posBizId, {
        purchaseId: "pur-2",
        items: [{ productId: "prod-phone-1", imeis: ["111111111111111"] }],
      })
    ).rejects.toThrow("already exists in active stock");

    // Sell one IMEI
    await markSaleImeisSold(posBizId, {
      saleId: "sale-1",
      invoiceNumber: "INV-001",
      items: [{ productId: "prod-phone-1", imeis: ["111111111111111"] }],
    });

    // Cannot return SOLD IMEI to supplier
    await expect(
      markPurchaseReturnImeis(posBizId, { purchaseId: "pur-1", imeis: ["111111111111111"] })
    ).rejects.toThrow("cannot be returned");

    // Can return remaining IN_STOCK IMEI to supplier
    await markPurchaseReturnImeis(posBizId, { purchaseId: "pur-1", imeis: ["222222222222222"] });

    // Customer returns sold IMEI -> back IN_STOCK
    await markSaleReturnImeis(posBizId, { saleId: "sale-1", imeis: ["111111111111111"] });

    const records = await getImeiRecords(posBizId, { productId: "prod-phone-1" });
    expect(records.find((r) => r.imei === "111111111111111")?.status).toBe("IN_STOCK");
    expect(records.find((r) => r.imei === "222222222222222")?.status).toBe("RETURNED_TO_SUPPLIER");
  });

  it("allows Name + Phone only for POS/Accounting customers, while keeping DI strict", async () => {
    // POS missing phone -> 400
    const posMissingPhoneReq = new NextRequest("http://localhost/api/customers", {
      method: "POST",
      headers: { "content-type": "application/json", "x-business-id": posBizId },
      body: JSON.stringify({ name: "Ali Raza" }),
    });
    const res1 = await createCustomerPost(posMissingPhoneReq);
    expect(res1.status).toBe(400);

    // POS Name + Phone only -> 200
    const posValidReq = new NextRequest("http://localhost/api/customers", {
      method: "POST",
      headers: { "content-type": "application/json", "x-business-id": posBizId },
      body: JSON.stringify({ name: "Ali Raza", phone: "03001234567" }),
    });
    const res2 = await createCustomerPost(posValidReq);
    expect(res2.status).toBe(200);

    // Digital Invoicing without NTN/CNIC -> 400
    const diMissingCnicReq = new NextRequest("http://localhost/api/customers", {
      method: "POST",
      headers: { "content-type": "application/json", "x-business-id": diBizId },
      body: JSON.stringify({ name: "DI Buyer", phone: "03001234567" }),
    });
    const res3 = await createCustomerPost(diMissingCnicReq);
    expect(res3.status).toBe(400);
  });

  it("blocks deleting purchase with SOLD IMEIs and restores SOLD IMEIs on sale release", async () => {
    await registerPurchaseImeis(posBizId, {
      purchaseId: "pur-del-1",
      items: [{ productId: "prod-p1", imeis: ["999000111222333"] }],
    });
    await markSaleImeisSold(posBizId, {
      saleId: "sale-del-1",
      invoiceNumber: "INV-DEL-1",
      items: [{ productId: "prod-p1", imeis: ["999000111222333"] }],
    });

    // Purchase delete must be blocked while IMEI is SOLD
    await expect(removePurchaseImeis(posBizId, "pur-del-1")).rejects.toThrow("already been sold");

    // Deleting/reversing the sale releases IMEI back to IN_STOCK
    await releaseSaleImeis(posBizId, "sale-del-1");
    const afterRelease = await getImeiRecords(posBizId, { productId: "prod-p1" });
    expect(afterRelease[0]?.status).toBe("IN_STOCK");

    // Now purchase can be deleted and IMEI is cleanly removed
    await removePurchaseImeis(posBizId, "pur-del-1");
    const afterDelete = await getImeiRecords(posBizId, { productId: "prod-p1" });
    expect(afterDelete.length).toBe(0);
  });
});
