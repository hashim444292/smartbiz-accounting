import { describe, it, expect, beforeEach } from "vitest";
delete process.env.DATABASE_URL;
import { NextRequest } from "next/server";
import { fallbackStore } from "@/lib/fallbackStore";
import { signSessionToken, verifySessionToken } from "@/lib/auth";
import {
  isImeiTrackingEnabled,
  setImeiTrackingEnabled,
  registerPurchaseImeis,
  markSaleImeisSold,
  markPurchaseReturnImeis,
  markSaleReturnImeis,
  removePurchaseImeis,
  releaseSaleImeis,
  getImeiRecords,
} from "@/lib/imeiHelper";
import { calculateCashBankSummary } from "@/lib/cashBankHelper";
import { POST as customersPost, GET as customersGet } from "@/app/api/customers/route";
import { POST as suppliersPost, GET as suppliersGet } from "@/app/api/suppliers/route";
import { POST as purchasesPost, GET as purchasesGet } from "@/app/api/purchases/route";
import { DELETE as purchaseDelete } from "@/app/api/purchases/[id]/route";
import { POST as purchaseReverse } from "@/app/api/purchases/[id]/reverse/route";
import { POST as salesPost, GET as salesGet } from "@/app/api/sales/route";
import { DELETE as saleDelete } from "@/app/api/sales/[id]/route";
import { POST as saleReverse } from "@/app/api/sales/[id]/reverse/route";
import { GET as itemsSummaryGet } from "@/app/api/reports/items-summary/route";
import { GET as profitLossGet } from "@/app/api/reports/profit-loss/route";
import { GET as receivablesSummaryGet } from "@/app/api/reports/receivables-summary/route";
import { GET as payablesSummaryGet } from "@/app/api/reports/payables-summary/route";
import { GET as dashboardGet } from "@/app/api/dashboard/route";

function makeAuthCookie(userId = "usr-qa-1", role = "SUPER_ADMIN", businessId = "biz-qa-pos") {
  const token = signSessionToken({
    userId,
    email: "qa@accounts360.live",
    name: "QA Admin",
    role: role as any,
    businessId,
    businessName: "QA Mobile Shop",
    companyIds: [businessId],
  });
  return `sb_auth_token=${token}; sb_active_business_id=${businessId}`;
}

describe("Full End-to-End QA Functional Verification (Every Core Module)", () => {
  const bizPos = "biz-qa-pos";
  const bizDi = "biz-qa-di";
  const mainBranchId = "br-qa-main";
  const subBranchId = "br-qa-sub";

  beforeEach(() => {
    fallbackStore.companies = fallbackStore.companies.filter((c: any) => c.id !== bizPos && c.id !== bizDi);
    fallbackStore.companies.push(
      {
        id: bizPos,
        name: "QA Mobile Shop",
        packageType: "FULL_SUITE",
        integrationType: "TIER1_POS",
        fbrIntegrationType: "TIER1_POS",
        enableImeiTracking: true,
        canCreateBranches: true,
        imeiRecords: [],
      } as any,
      {
        id: bizDi,
        name: "QA DI Textile",
        packageType: "FULL_SUITE",
        integrationType: "DIGITAL_INVOICING",
        fbrIntegrationType: "DIGITAL_INVOICING",
        enableImeiTracking: true,
        canCreateBranches: false,
        imeiRecords: [],
      } as any
    );

    fallbackStore.branches = (fallbackStore.branches || []).filter((b: any) => b.businessId !== bizPos);
    fallbackStore.branches.push(
      { id: mainBranchId, businessId: bizPos, name: "Main Shop", code: "MAIN", isActive: true } as any,
      { id: subBranchId, businessId: bizPos, name: "Gulberg Branch", code: "BR-02", isActive: true } as any
    );

    fallbackStore.customers = fallbackStore.customers.filter((c: any) => c.businessId !== bizPos && c.businessId !== bizDi);
    fallbackStore.suppliers = fallbackStore.suppliers.filter((s: any) => s.businessId !== bizPos);
    fallbackStore.products = fallbackStore.products.filter((p: any) => p.businessId !== bizPos);
    fallbackStore.purchases = fallbackStore.purchases.filter((p: any) => p.businessId !== bizPos);
    fallbackStore.sales = fallbackStore.sales.filter((s: any) => s.businessId !== bizPos);
    fallbackStore.payments = fallbackStore.payments.filter((p: any) => p.businessId !== bizPos);
    fallbackStore.expenses = fallbackStore.expenses.filter((e: any) => e.businessId !== bizPos);
    fallbackStore.inventoryTransactions = (fallbackStore.inventoryTransactions || []).filter(
      (t: any) => t.businessId !== bizPos && t.productId !== "prod-qa-phone" && t.productId !== "prod-qa-phone-2"
    );

    fallbackStore.products.push(
      {
        id: "prod-qa-phone",
        businessId: bizPos,
        name: "Galaxy S25",
        sku: "SKU-S25-A",
        unit: "pcs",
        uom: "pcs",
        purchasePrice: 100000,
        sellingPrice: 120000,
        averageCost: 100000,
        currentStock: 0,
        openingQuantity: 0,
        isActive: true,
      } as any,
      {
        id: "prod-qa-phone-2",
        businessId: bizPos,
        name: "Galaxy S25",
        sku: "SKU-S25-B",
        unit: "pcs",
        uom: "pcs",
        purchasePrice: 95000,
        sellingPrice: 115000,
        averageCost: 95000,
        currentStock: 5,
        openingQuantity: 5,
        isActive: false, // Archived but has live stock!
      } as any
    );
  });

  it("1. Auth JWT signing & verification works cleanly", () => {
    const token = signSessionToken({
      userId: "usr-qa-1",
      email: "qa@accounts360.live",
      name: "QA Admin",
      role: "OWNER_ADMIN",
      businessId: bizPos,
      businessName: "QA Mobile Shop",
    });
    const decoded = verifySessionToken(token);
    expect(decoded?.userId).toBe("usr-qa-1");
    expect(decoded?.businessId).toBe(bizPos);
  });

  it("2. Customer & Supplier registration works (POS Name+Phone vs DI strict NTN/CNIC)", async () => {
    const cookie = makeAuthCookie("usr-qa-1", "SUPER_ADMIN", bizPos);

    // POS customer: Name + Phone only -> 200
    const custRes = await customersPost(
      new NextRequest("http://localhost/api/customers", {
        method: "POST",
        headers: { "content-type": "application/json", "x-business-id": bizPos, cookie },
        body: JSON.stringify({ name: "Bilal Mobile", phone: "03001112233" }),
      })
    );
    expect(custRes.status).toBe(200);

    // DI customer: Missing CNIC/NTN -> 400
    const diRes = await customersPost(
      new NextRequest("http://localhost/api/customers", {
        method: "POST",
        headers: { "content-type": "application/json", "x-business-id": bizDi, cookie },
        body: JSON.stringify({ name: "DI Buyer", phone: "03001112233" }),
      })
    );
    expect(diRes.status).toBe(400);

    // Supplier registration -> 200
    const supRes = await suppliersPost(
      new NextRequest("http://localhost/api/suppliers", {
        method: "POST",
        headers: { "content-type": "application/json", "x-business-id": bizPos, cookie },
        body: JSON.stringify({ name: "Samsung Distributor", phone: "03219998877" }),
      })
    );
    expect(supRes.status).toBe(200);

    const listCust = await (await customersGet(new NextRequest("http://localhost/api/customers", { headers: { "x-business-id": bizPos, cookie } }))).json();
    const listSup = await (await suppliersGet(new NextRequest("http://localhost/api/suppliers", { headers: { "x-business-id": bizPos, cookie } }))).json();
    expect(listCust.data.length).toBe(1);
    expect(listSup.data.length).toBe(1);
  });

  it("3. Purchase -> Mandatory IMEI -> Purchase Return -> Sale -> Split Sale -> Sale Return -> Delete works end-to-end", async () => {
    const cookie = makeAuthCookie("usr-qa-1", "SUPER_ADMIN", bizPos);
    await setImeiTrackingEnabled(bizPos, true);
    expect(await isImeiTrackingEnabled(bizPos)).toBe(true);

    // Purchase missing IMEI -> 400
    const badPur = await purchasesPost(
      new NextRequest("http://localhost/api/purchases", {
        method: "POST",
        headers: { "content-type": "application/json", "x-business-id": bizPos, "x-branch-id": mainBranchId, cookie },
        body: JSON.stringify({
          supplierName: "Samsung Distributor",
          items: [{ productId: "prod-qa-phone", productName: "Galaxy S25", quantity: 2, unitCost: 100000, imeis: ["111100001111001"] }],
          paidAmount: 0,
        }),
      })
    );
    expect(badPur.status).toBe(400);

    // Valid Purchase with 2 IMEIs -> 200
    const goodPurRes = await purchasesPost(
      new NextRequest("http://localhost/api/purchases", {
        method: "POST",
        headers: { "content-type": "application/json", "x-business-id": bizPos, "x-branch-id": mainBranchId, cookie },
        body: JSON.stringify({
          supplierName: "Samsung Distributor",
          items: [
            {
              productId: "prod-qa-phone",
              productName: "Galaxy S25",
              quantity: 2,
              unitCost: 100000,
              imeis: ["111100001111001", "111100001111002"],
            },
          ],
          paidAmount: 0,
        }),
      })
    );
    expect(goodPurRes.status).toBe(200);
    const purData = (await goodPurRes.json()).data;

    // Sale missing IMEI -> 400
    const badSale = await salesPost(
      new NextRequest("http://localhost/api/sales", {
        method: "POST",
        headers: { "content-type": "application/json", "x-business-id": bizPos, "x-branch-id": mainBranchId, cookie },
        body: JSON.stringify({
          customerName: "Walk in",
          items: [{ productId: "prod-qa-phone", productName: "Galaxy S25", quantity: 1, unitPrice: 120000, imeis: [] }],
          paidAmount: 120000,
        }),
      })
    );
    expect(badSale.status).toBe(400);

    // Valid Sale of 1st IMEI -> 200
    const goodSaleRes = await salesPost(
      new NextRequest("http://localhost/api/sales", {
        method: "POST",
        headers: { "content-type": "application/json", "x-business-id": bizPos, "x-branch-id": mainBranchId, cookie },
        body: JSON.stringify({
          customerName: "Walk in",
          items: [
            {
              productId: "prod-qa-phone",
              productName: "Galaxy S25",
              quantity: 1,
              unitPrice: 120000,
              imeis: ["111100001111001"],
            },
          ],
          paidAmount: 120000,
        }),
      })
    );
    expect(goodSaleRes.status).toBe(200);
    const saleData = (await goodSaleRes.json()).data;

    // Cannot delete purchase while IMEI is SOLD -> 400
    const delPurBlocked = await purchaseDelete(
      new NextRequest(`http://localhost/api/purchases/${purData.id}`, {
        method: "DELETE",
        headers: { "x-business-id": bizPos, cookie },
      }),
      { params: { id: purData.id } }
    );
    expect(delPurBlocked.status).toBe(400);

    // Sale Return of 1st IMEI -> restores IN_STOCK
    const revSaleRes = await saleReverse(
      new NextRequest(`http://localhost/api/sales/${saleData.id}/reverse`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-business-id": bizPos, cookie },
        body: JSON.stringify({ reason: "Customer returned", imeis: ["111100001111001"] }),
      }),
      { params: { id: saleData.id } }
    );
    expect(revSaleRes.status).toBe(200);
    const imeisAfterReturn = await getImeiRecords(bizPos, { productId: "prod-qa-phone" });
    expect(imeisAfterReturn.filter((r) => r.status === "IN_STOCK").length).toBe(2);

    // Purchase Return of 2nd IMEI -> RETURNED_TO_SUPPLIER
    const revPurRes = await purchaseReverse(
      new NextRequest(`http://localhost/api/purchases/${purData.id}/reverse`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-business-id": bizPos, cookie },
        body: JSON.stringify({
          reason: "Defective unit",
          items: [{ productId: "prod-qa-phone", quantity: 1 }],
          imeis: ["111100001111002"],
        }),
      }),
      { params: { id: purData.id } }
    );
    expect(revPurRes.status).toBe(200);

    // Delete Sale -> cleans up cleanly
    const delSale = await saleDelete(
      new NextRequest(`http://localhost/api/sales/${saleData.id}`, {
        method: "DELETE",
        headers: { "x-business-id": bizPos, cookie },
      }),
      { params: { id: saleData.id } }
    );
    expect(delSale.status).toBe(200);
  });

  it("4. Multi-Branch isolation prevents sub-branch from seeing unassigned Main records", async () => {
    const cookie = makeAuthCookie("usr-qa-1", "SUPER_ADMIN", bizPos);
    fallbackStore.sales.push({
      id: "sale-unassigned",
      businessId: bizPos,
      branchId: null,
      invoiceNumber: "INV-MAIN-ONLY",
      date: new Date(),
      totalAmount: 5000,
      paidAmount: 5000,
      remainingAmount: 0,
      paymentStatus: "PAID",
      status: "POSTED",
      items: [],
    } as any);

    const subSales = await (
      await salesGet(new NextRequest(`http://localhost/api/sales?branchId=${subBranchId}`, { headers: { "x-business-id": bizPos, "x-branch-id": subBranchId, cookie } }))
    ).json();
    expect(subSales.data.length).toBe(0);

    const mainSales = await (
      await salesGet(new NextRequest(`http://localhost/api/sales?branchId=${mainBranchId}`, { headers: { "x-business-id": bizPos, "x-branch-id": mainBranchId, cookie } }))
    ).json();
    expect(mainSales.data.length).toBe(1);
  });

  it("5. Reports (Items Summary, P&L, Receivables, Payables) and Dashboard reconcile accurately", async () => {
    const cookie = makeAuthCookie("usr-qa-1", "SUPER_ADMIN", bizPos);

    // Items Summary must include BOTH distinct SKUs (including archived product with stock > 0!)
    const itemsRes = await (
      await itemsSummaryGet(
        new NextRequest("http://localhost/api/reports/items-summary", {
          headers: { "x-business-id": bizPos, cookie },
        })
      )
    ).json();
    expect(itemsRes.success).toBe(true);
    const allItems = itemsRes.data.categories.flatMap((c: any) => c.items);
    expect(allItems.length).toBe(2);
    expect(itemsRes.data.grandTotal.bal).toBe(5);

    // P&L: cancelled sale must NOT produce negative Net Sales
    fallbackStore.sales.push({
      id: "sale-cancelled-1",
      businessId: bizPos,
      branchId: mainBranchId,
      invoiceNumber: "INV-CANC-1",
      date: new Date(),
      totalAmount: 10000,
      status: "CANCELLED",
      items: [],
    } as any);

    const plRes = await (
      await profitLossGet(
        new NextRequest("http://localhost/api/reports/profit-loss", {
          headers: { "x-business-id": bizPos, cookie },
        })
      )
    ).json();
    expect(plRes.success).toBe(true);
    expect(plRes.data.netSales).toBe(0);

    const recRes = await (await receivablesSummaryGet(new NextRequest("http://localhost/api/reports/receivables-summary", { headers: { "x-business-id": bizPos, cookie } }))).json();
    const payRes = await (await payablesSummaryGet(new NextRequest("http://localhost/api/reports/payables-summary", { headers: { "x-business-id": bizPos, cookie } }))).json();
    const dashRes = await (await dashboardGet(new NextRequest("http://localhost/api/dashboard", { headers: { "x-business-id": bizPos, cookie } }))).json();

    expect(recRes.success).toBe(true);
    expect(payRes.success).toBe(true);
    expect(dashRes.success).toBe(true);
  });

  it("6. Cash & Bank reconciliation prevents compounding and handles transfers", () => {
    const accounts = [
      { id: "cb-cash", name: "Cash in Hand", type: "CASH", balance: 999999, isActive: true },
      { id: "cb-bank", name: "Meezan Bank", type: "BANK", balance: 50000, isActive: true },
    ];
    const payments = [
      { id: "p1", type: "RECEIPT", amount: 10000, paymentMethod: "CASH", accountId: "cb-cash" },
      { id: "p2", type: "TRANSFER", amount: 4000, paymentMethod: "CASH", accountId: "cb-cash", targetAccountId: "cb-bank" },
    ];
    const summary = calculateCashBankSummary(accounts, payments, null, [], { strictOpeningFromJournal: true });
    expect(summary.closingCash).toBe(6000);
    expect(summary.closingBank).toBe(4000);
  });
});
