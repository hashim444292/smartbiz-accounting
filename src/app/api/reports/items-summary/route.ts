import { NextRequest, NextResponse } from "next/server";
import { getActiveBusinessId } from "@/lib/businessHelper";
import { getItemsSummaryReport } from "@/services/reportService";
import { fallbackStore } from "@/lib/fallbackStore";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const startParam = searchParams.get("start");
  const endParam = searchParams.get("end");

  const now = new Date();
  const startDate = startParam
    ? (() => { const [y, m, d] = startParam.split("-").map(Number); return new Date(y, m - 1, d, 0, 0, 0, 0); })()
    : new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const endDate = endParam
    ? (() => { const [y, m, d] = endParam.split("-").map(Number); return new Date(y, m - 1, d, 23, 59, 59, 999); })()
    : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  const businessId = await getActiveBusinessId(req);
  try {
    const report = await getItemsSummaryReport(businessId, startDate, endDate);
    return NextResponse.json({ success: true, data: report });
  } catch (error: any) {
    // Fallback store calculation (tenant-isolated)
    const categoryMap = new Map<string, any>();
    let grandOp = 0;
    let grandIn = 0;
    let grandOut = 0;
    let grandBal = 0;

    const compProducts = fallbackStore.products.filter(
      (p) => p.businessId === businessId && (p.isActive !== false || Number(p.currentStock || 0) > 0)
    );
    for (const prod of compProducts) {
      const cat = fallbackStore.categories.find((c) => c.id === prod.categoryId && c.businessId === businessId);
      const catName = cat?.name || "General Category";

      if (!categoryMap.has(catName)) {
        categoryMap.set(catName, {
          name: catName,
          items: [],
          totals: { count: 0, op: 0, in: 0, out: 0, bal: 0 },
        });
      }

      const group = categoryMap.get(catName)!;

      // Filter transactions
      const txs = (fallbackStore.inventoryTransactions || []).filter(
        (t) => t.productId === prod.id && (!t.businessId || t.businessId === businessId)
      );
      
      const openingTxs = txs.filter((t) => t.type === "OPENING");
      const baselineOpening = Math.max(
        Number(prod.openingQuantity || 0),
        openingTxs.reduce((sum: number, t: any) => sum + Math.abs(Number(t.quantity || 0)), 0)
      );

      let priorIn = 0;
      let priorOut = 0;
      let inQty = 0;
      let outQty = 0;
      let postIn = 0;
      let postOut = 0;

      for (const t of txs) {
        if (t.type === "OPENING") continue;
        const isPos = ["STOCK_IN", "PURCHASE", "SALE_RETURN"].includes(t.type);
        const isNeg = ["STOCK_OUT", "SALE", "DAMAGE", "PURCHASE_RETURN"].includes(t.type);
        const q = Math.abs(Number(t.quantity));
        const tDate = new Date(t.date || new Date());

        if (tDate < startDate) {
          if (isPos) priorIn += q;
          if (isNeg) priorOut += q;
        } else if (tDate <= endDate) {
          if (isPos) inQty += q;
          if (isNeg) outQty += q;
        } else {
          if (isPos) postIn += q;
          if (isNeg) postOut += q;
        }
      }

      const currentStockNum = Number(prod.currentStock || 0);
      const now = new Date();
      const isCurrentPeriod = endDate >= now;
      const closingStock = isCurrentPeriod
        ? currentStockNum
        : Math.max(0, currentStockNum - postIn + postOut);

      const op = Math.max(0, closingStock - inQty + outQty);
      const bal = op + inQty - outQty;

      const normalizedName = (prod.name || "").trim().toLowerCase();
      const prodSku = (prod.sku || "").trim().toLowerCase();
      const existing = group.items.find((it: any) => {
        const itSku = (it.sku || "").trim().toLowerCase();
        if (prodSku && itSku) return prodSku === itSku;
        if (!prodSku && !itSku) return it.description.trim().toLowerCase() === normalizedName;
        return false;
      });
      if (existing) {
        existing.op += op;
        existing.in += inQty;
        existing.out += outQty;
        existing.bal += bal;
      } else {
        group.items.push({
          id: prod.id,
          description: prod.name,
          sku: prod.sku,
          unit: prod.unit || "pcs",
          op,
          in: inQty,
          out: outQty,
          bal,
        });
        group.totals.count += 1;
      }

      group.totals.op += op;
      group.totals.in += inQty;
      group.totals.out += outQty;
      group.totals.bal += bal;

      grandOp += op;
      grandIn += inQty;
      grandOut += outQty;
      grandBal += bal;
    }

    const fallbackReport = {
      businessName: fallbackStore.business?.name || "Business Account",
      reportTitle: "ITEMS SUMMARY",
      fromDate: startDate.toISOString(),
      toDate: endDate.toISOString(),
      printingTime: new Date().toISOString(),
      categories: Array.from(categoryMap.values()),
      grandTotal: {
        totalItems: fallbackStore.products.length,
        op: grandOp,
        in: grandIn,
        out: grandOut,
        bal: grandBal,
      },
    };

    return NextResponse.json({ success: true, data: fallbackReport, fallback: true });
  }
}
