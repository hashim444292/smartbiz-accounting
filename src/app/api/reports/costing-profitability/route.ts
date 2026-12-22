import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fallbackStore } from "@/lib/fallbackStore";
import { getActiveBusinessId, getActiveBranchId } from "@/lib/businessHelper";
import { getProductEffectiveCost } from "@/lib/accountingConstants";
import {
  computeProductBatchBreakdown,
  extractPurchaseReturnsMap,
  ProductBatchSummary,
  RawPurchaseBatchInput,
} from "@/lib/batchCosting";
const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let businessId = "biz-101";
  let activeBranchId: string | null = null;

  try {
    businessId = await getActiveBusinessId(req);
    const branchInfo = await getActiveBranchId(req);
    activeBranchId = branchInfo.branchId;
  } catch {
    // fallback default
  }

  const { searchParams } = new URL(req.url);
  const branchParam = searchParams.get("branchId") || activeBranchId;
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");

  const startDateTime = startDate
    ? (() => {
        const [y, m, d] = startDate.split("-").map(Number);
        return new Date(y, m - 1, d, 0, 0, 0, 0);
      })()
    : null;
  const endDateTime = endDate
    ? (() => {
        const [y, m, d] = endDate.split("-").map(Number);
        return new Date(y, m - 1, d, 23, 59, 59, 999);
      })()
    : null;

  let productSummaries: ProductBatchSummary[] = [];
  const belowCostSales: Array<{
    saleId: string;
    invoiceNumber: string;
    date: string;
    customerName: string;
    productId: string;
    productName: string;
    quantity: number;
    costPrice: number;
    unitPrice: number;
    unitLoss: number;
    totalLoss: number;
  }> = [];

  try {
    const [products, purchases, sales] = await Promise.all([
      prisma.product.findMany({
        where: {
          businessId,
          status: { not: "ARCHIVED" },
        },
        orderBy: { name: "asc" },
      }),
      prisma.purchase.findMany({
        where: {
          businessId,
          ...(branchParam ? { branchId: branchParam } : {}),
        },
        include: {
          supplier: true,
          items: true,
        },
        orderBy: { date: "asc" },
      }),
      prisma.sale.findMany({
        where: {
          businessId,
          status: { not: "CANCELLED" },
          ...(branchParam ? { branchId: branchParam } : {}),
          ...(startDateTime || endDateTime
            ? {
                date: {
                  ...(startDateTime ? { gte: startDateTime } : {}),
                  ...(endDateTime ? { lte: endDateTime } : {}),
                },
              }
            : {}),
        },
        include: {
          customer: true,
          items: true,
        },
        orderBy: { date: "desc" },
      }),
    ]);

    const purchasesByProduct = new Map<string, RawPurchaseBatchInput[]>();
    for (const pur of purchases) {
      if ((pur as any).status === "CANCELLED") continue;
      const retMap = extractPurchaseReturnsMap(pur.notes);
      for (const item of pur.items) {
        if (!item.productId) continue;
        const list = purchasesByProduct.get(item.productId) || [];
        list.push({
          purchaseId: pur.id,
          purchaseNumber: pur.purchaseNumber,
          date: pur.date,
          supplierName: pur.supplier?.name || "Supplier",
          unitCost: Number(item.unitCost || 0),
          quantity: Number(item.quantity || 0),
          returnedQuantity: retMap[item.productId] || 0,
        });
        purchasesByProduct.set(item.productId, list);
      }
    }

    const productCostMap = new Map<string, number>();
    for (const p of products) {
      const effCost = getProductEffectiveCost(p);
      productCostMap.set(p.id, effCost);
      const summary = computeProductBatchBreakdown({
        product: {
          id: p.id,
          name: p.name,
          sku: p.sku,
          uom: p.uom || p.unit,
          currentStock: Number(p.currentStock || 0),
          openingQuantity: Number(p.openingQuantity || 0),
          openingCost: Number(p.openingCost || 0),
          purchasePrice: Number(p.purchasePrice || 0),
          averageCost: Number(p.averageCost || 0),
          sellingPrice: Number(p.sellingPrice || p.retailPrice || 0),
          createdAt: p.createdAt,
        },
        purchaseEntries: purchasesByProduct.get(p.id) || [],
      });
      productSummaries.push(summary);
    }

    for (const s of sales) {
      for (const item of s.items) {
        const qty = Number(item.quantity || 0);
        const unitPrice = Number(item.unitPrice || 0);
        let costPrice = Number(item.costPrice || 0);
        if (costPrice <= 0 && item.productId) {
          costPrice = productCostMap.get(item.productId) || 0;
        }
        if (qty > 0 && costPrice > 0 && unitPrice < costPrice) {
          const unitLoss = round2(costPrice - unitPrice);
          const totalLoss = round2(unitLoss * qty);
          belowCostSales.push({
            saleId: s.id,
            invoiceNumber: s.invoiceNumber,
            date: new Date(s.date).toISOString(),
            customerName: s.customerName || s.customer?.name || "Walk-in Customer",
            productId: item.productId || "",
            productName: item.productName || "Item",
            quantity: qty,
            costPrice: round2(costPrice),
            unitPrice: round2(unitPrice),
            unitLoss,
            totalLoss,
          });
        }
      }
    }
  } catch {
    // Fallback Store path
    const compProducts = (fallbackStore.products || []).filter(
      (p) => (!p.businessId || p.businessId === businessId) && p.status !== "ARCHIVED"
    );
    const compPurchases = (fallbackStore.purchases || []).filter(
      (p: any) =>
        p.businessId === businessId &&
        p.status !== "CANCELLED" &&
        (!branchParam || p.branchId === branchParam)
    );
    const compSales = (fallbackStore.sales || []).filter(
      (s: any) =>
        s.businessId === businessId &&
        s.status !== "CANCELLED" &&
        (!s.status || s.status === "POSTED") &&
        (!branchParam || s.branchId === branchParam)
    );

    const purchasesByProduct = new Map<string, RawPurchaseBatchInput[]>();
    for (const pur of compPurchases) {
      const retMap = extractPurchaseReturnsMap(pur.notes);
      for (const item of pur.items || []) {
        if (!item.productId) continue;
        const list = purchasesByProduct.get(item.productId) || [];
        list.push({
          purchaseId: pur.id,
          purchaseNumber: pur.purchaseNumber,
          date: pur.date || pur.createdAt || new Date().toISOString(),
          supplierName: pur.supplierName || "Supplier",
          unitCost: Number(item.unitCost || 0),
          quantity: Number(item.quantity || 0),
          returnedQuantity: retMap[item.productId] || 0,
        });
        purchasesByProduct.set(item.productId, list);
      }
    }

    const productCostMap = new Map<string, number>();
    for (const p of compProducts) {
      productCostMap.set(p.id, getProductEffectiveCost(p));
      productSummaries.push(
        computeProductBatchBreakdown({
          product: p,
          purchaseEntries: purchasesByProduct.get(p.id) || [],
        })
      );
    }

    for (const s of compSales) {
      const sDate = new Date(s.date);
      if (startDateTime && sDate < startDateTime) continue;
      if (endDateTime && sDate > endDateTime) continue;

      for (const item of s.items || []) {
        const qty = Number(item.quantity || 0);
        const unitPrice = Number(item.unitPrice || 0);
        let costPrice = Number(item.costPrice || 0);
        if (costPrice <= 0 && item.productId) {
          costPrice = productCostMap.get(item.productId) || 0;
        }
        if (qty > 0 && costPrice > 0 && unitPrice < costPrice) {
          const unitLoss = round2(costPrice - unitPrice);
          const totalLoss = round2(unitLoss * qty);
          belowCostSales.push({
            saleId: s.id,
            invoiceNumber: s.invoiceNumber,
            date: sDate.toISOString(),
            customerName: s.customerName || "Walk-in Customer",
            productId: item.productId || "",
            productName: item.productName || "Item",
            quantity: qty,
            costPrice: round2(costPrice),
            unitPrice: round2(unitPrice),
            unitLoss,
            totalLoss,
          });
        }
      }
    }
  }

  // Sort products: multi-cost-tier & stocked items first
  productSummaries = productSummaries.sort((a, b) => {
    if (a.hasMultipleCostTiers !== b.hasMultipleCostTiers) {
      return a.hasMultipleCostTiers ? -1 : 1;
    }
    if ((b.currentStock > 0 ? 1 : 0) !== (a.currentStock > 0 ? 1 : 0)) {
      return b.currentStock > 0 ? 1 : -1;
    }
    return b.totalRemainingValue - a.totalRemainingValue;
  });

  const totalUnitsInStock = round2(productSummaries.reduce((s, p) => s + p.currentStock, 0));
  const totalInventoryCostValue = round2(productSummaries.reduce((s, p) => s + p.totalRemainingValue, 0));
  const totalPotentialProfit = round2(productSummaries.reduce((s, p) => s + p.totalPotentialProfit, 0));
  const multiRateProductCount = productSummaries.filter((p) => p.hasMultipleCostTiers).length;
  const totalBelowCostLoss = round2(belowCostSales.reduce((s, x) => s + x.totalLoss, 0));

  return NextResponse.json({
    success: true,
    data: {
      summary: {
        totalProducts: productSummaries.length,
        totalUnitsInStock,
        totalInventoryCostValue,
        totalPotentialProfit,
        multiRateProductCount,
        belowCostSalesCount: belowCostSales.length,
        totalBelowCostLoss,
      },
      products: productSummaries,
      belowCostSales,
    },
  });
}
