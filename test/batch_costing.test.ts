import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { computeProductBatchBreakdown } from "../src/lib/batchCosting";
import { fallbackStore } from "../src/lib/fallbackStore";
import { signSessionToken, TOKEN_NAME } from "../src/lib/auth";
import { GET as getCostingReport } from "../src/app/api/reports/costing-profitability/route";

describe("Batch Costing, Blended WAC & Loss-Sale Tracker", () => {
  beforeEach(() => {
    delete process.env.DATABASE_URL;
  });

  it("computes old vs new purchase remaining pieces, blended WAC, and batch margins accurately", () => {
    // Scenario: Old purchase 10 pcs @ Rs 300, New purchase 10 pcs @ Rs 350.
    // 6 pcs sold => 4 remaining from Rs 300 batch, 10 remaining from Rs 350 batch (14 total).
    // Selling price = Rs 500.
    const summary = computeProductBatchBreakdown({
      product: {
        id: "prod-cost-1",
        name: "Test Phone X",
        sku: "SKU-X1",
        uom: "pcs",
        currentStock: 14,
        openingQuantity: 0,
        purchasePrice: 350,
        averageCost: 335.71,
        sellingPrice: 500,
      },
      purchaseEntries: [
        {
          purchaseId: "pur-old",
          purchaseNumber: "PUR-OLD-001",
          date: "2026-12-01T10:00:00.000Z",
          supplierName: "Old Vendor",
          unitCost: 300,
          quantity: 10,
        },
        {
          purchaseId: "pur-new",
          purchaseNumber: "PUR-NEW-002",
          date: "2026-12-10T10:00:00.000Z",
          supplierName: "New Vendor",
          unitCost: 350,
          quantity: 10,
        },
      ],
    });

    expect(summary.currentStock).toBe(14);
    expect(summary.hasMultipleCostTiers).toBe(true);
    expect(summary.oldestRemainingCost).toBe(300);
    expect(summary.latestPurchaseCost).toBe(350);
    // (4*300 + 10*350) / 14 = 4700 / 14 = 335.71
    expect(summary.blendedWac).toBeCloseTo(335.71, 2);
    expect(summary.totalRemainingValue).toBe(4700);
    // (14 * 500) - 4700 = 2300
    expect(summary.totalPotentialProfit).toBe(2300);

    // Batches are returned newest first
    const newBatch = summary.batches.find((b) => b.purchaseNumber === "PUR-NEW-002")!;
    const oldBatch = summary.batches.find((b) => b.purchaseNumber === "PUR-OLD-001")!;

    expect(oldBatch.inwardQty).toBe(10);
    expect(oldBatch.soldQty).toBe(6);
    expect(oldBatch.remainingQty).toBe(4);
    expect(oldBatch.profitPerUnit).toBe(200); // 500 - 300

    expect(newBatch.inwardQty).toBe(10);
    expect(newBatch.soldQty).toBe(0);
    expect(newBatch.remainingQty).toBe(10);
    expect(newBatch.profitPerUnit).toBe(150); // 500 - 350
  });

  it("API /api/reports/costing-profitability returns batch breakdown and below-cost loss sales", async () => {
    const bizId = "biz-cost-qa";
    fallbackStore.companies.push({
      id: bizId,
      name: "Cost QA Store",
      packageType: "COMPLETE_ACCOUNTING",
      isActive: true,
    } as any);

    fallbackStore.products.push({
      id: "prod-cost-qa",
      businessId: bizId,
      name: "Galaxy QA",
      sku: "SKU-GQA",
      uom: "pcs",
      currentStock: 14,
      openingQuantity: 0,
      purchasePrice: 350,
      averageCost: 335.71,
      sellingPrice: 500,
      status: "ACTIVE",
    } as any);

    fallbackStore.purchases.push(
      {
        id: "pur-qa-1",
        businessId: bizId,
        purchaseNumber: "PUR-QA-01",
        date: "2026-12-01T10:00:00.000Z",
        supplierName: "Alpha",
        status: "POSTED",
        items: [{ productId: "prod-cost-qa", quantity: 10, unitCost: 300 }],
      } as any,
      {
        id: "pur-qa-2",
        businessId: bizId,
        purchaseNumber: "PUR-QA-02",
        date: "2026-12-10T10:00:00.000Z",
        supplierName: "Beta",
        status: "POSTED",
        items: [{ productId: "prod-cost-qa", quantity: 10, unitCost: 350 }],
      } as any
    );

    fallbackStore.sales.push({
      id: "sale-loss-qa",
      businessId: bizId,
      invoiceNumber: "INV-LOSS-01",
      date: "2026-12-15T10:00:00.000Z",
      customerName: "Discount Buyer",
      status: "POSTED",
      totalAmount: 560,
      items: [
        {
          productId: "prod-cost-qa",
          productName: "Galaxy QA",
          quantity: 2,
          unitPrice: 280,
          costPrice: 335.71,
          lineTotal: 560,
        },
      ],
    } as any);

    const token = signSessionToken({
      userId: "u-cost-qa",
      email: "costqa@test.local",
      name: "Cost QA",
      role: "ADMIN",
      businessId: bizId,
      businessName: "Cost QA Store",
    });

    const req = new NextRequest("http://localhost:3000/api/reports/costing-profitability", {
      headers: { cookie: `${TOKEN_NAME}=${token}`, "x-business-id": bizId },
    });

    const res = await getCostingReport(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.summary.multiRateProductCount).toBe(1);
    expect(json.data.summary.belowCostSalesCount).toBe(1);
    expect(json.data.summary.totalBelowCostLoss).toBeCloseTo(111.42, 2); // (335.71 - 280) * 2
    expect(json.data.belowCostSales[0].invoiceNumber).toBe("INV-LOSS-01");
  });
});
