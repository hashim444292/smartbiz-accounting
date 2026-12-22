const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export interface RawPurchaseBatchInput {
  purchaseId?: string | null;
  purchaseNumber: string;
  date: string | Date;
  supplierName?: string | null;
  unitCost: number;
  quantity: number;
  returnedQuantity?: number;
}

export interface ProductBatchRow {
  batchKey: string;
  purchaseId: string | null;
  purchaseNumber: string;
  date: string;
  supplierName: string;
  inwardQty: number;
  soldQty: number;
  remainingQty: number;
  unitCost: number;
  remainingValue: number;
  sellingPrice: number;
  profitPerUnit: number;
  marginPct: number;
  potentialProfit: number;
  isLossAtCurrentPrice: boolean;
  isOpening: boolean;
}

export interface ProductBatchSummary {
  productId: string;
  productName: string;
  sku: string;
  uom: string;
  currentStock: number;
  sellingPrice: number;
  storedAverageCost: number;
  blendedWac: number;
  latestPurchaseCost: number;
  oldestRemainingCost: number;
  avgProfitPerUnit: number;
  avgMarginPct: number;
  totalRemainingValue: number;
  totalPotentialProfit: number;
  hasMultipleCostTiers: boolean;
  activeBatchCount: number;
  batches: ProductBatchRow[];
}

/**
 * Parse purchase return quantities per productId from Purchase.notes JSON if present.
 */
export function extractPurchaseReturnsMap(notes: string | null | undefined): Record<string, number> {
  const map: Record<string, number> = {};
  if (!notes || typeof notes !== "string" || !notes.includes("returnHistory")) {
    return map;
  }
  try {
    const parsed = JSON.parse(notes);
    if (Array.isArray(parsed?.returnHistory)) {
      for (const ret of parsed.returnHistory) {
        if (Array.isArray(ret?.items)) {
          for (const it of ret.items) {
            if (it?.productId) {
              map[it.productId] = (map[it.productId] || 0) + Number(it.quantity || 0);
            }
          }
        }
      }
    }
  } catch {
    // ignore malformed notes
  }
  return map;
}

/**
 * Computes FIFO remaining stock per purchase batch, blended WAC across remaining units,
 * and per-batch profitability at the product's current selling price.
 */
export function computeProductBatchBreakdown(params: {
  product: {
    id: string;
    name: string;
    sku?: string | null;
    uom?: string | null;
    unit?: string | null;
    currentStock?: number | string | null;
    openingQuantity?: number | string | null;
    openingCost?: number | string | null;
    purchasePrice?: number | string | null;
    averageCost?: number | string | null;
    sellingPrice?: number | string | null;
    retailPrice?: number | string | null;
    createdAt?: string | Date | null;
  };
  purchaseEntries: RawPurchaseBatchInput[];
}): ProductBatchSummary {
  const { product, purchaseEntries } = params;

  const currentStock = Math.max(0, Number(product.currentStock || 0));
  const sellingPrice = Number(product.sellingPrice || product.retailPrice || 0);
  const storedAverageCost = Number(product.averageCost || 0);
  const fallbackCost = storedAverageCost > 0
    ? storedAverageCost
    : Number(product.purchasePrice || product.openingCost || 0);

  // Build chronological inward lots (Opening + Purchases)
  const lots: Array<{
    batchKey: string;
    purchaseId: string | null;
    purchaseNumber: string;
    date: string;
    supplierName: string;
    inwardQty: number;
    unitCost: number;
    isOpening: boolean;
  }> = [];

  const openingQty = Math.max(0, Number(product.openingQuantity || 0));
  const openingCost = Number(product.openingCost || product.purchasePrice || fallbackCost || 0);

  if (openingQty > 0) {
    lots.push({
      batchKey: `opening-${product.id}`,
      purchaseId: null,
      purchaseNumber: "OPENING STOCK",
      date: product.createdAt ? new Date(product.createdAt).toISOString() : new Date().toISOString(),
      supplierName: "Opening Balance",
      inwardQty: openingQty,
      unitCost: round2(openingCost),
      isOpening: true,
    });
  }

  const sortedPurchases = [...purchaseEntries].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  for (let idx = 0; idx < sortedPurchases.length; idx++) {
    const p = sortedPurchases[idx];
    const netInward = Math.max(0, Number(p.quantity || 0) - Number(p.returnedQuantity || 0));
    if (netInward <= 0) continue;
    lots.push({
      batchKey: `${p.purchaseId || p.purchaseNumber}-${idx}`,
      purchaseId: p.purchaseId || null,
      purchaseNumber: p.purchaseNumber,
      date: new Date(p.date).toISOString(),
      supplierName: p.supplierName || "Supplier",
      inwardQty: netInward,
      unitCost: round2(Number(p.unitCost || 0)),
      isOpening: false,
    });
  }

  const totalLotInward = lots.reduce((sum, l) => sum + l.inwardQty, 0);

  // If currentStock exceeds recorded lots (e.g. manual stock adjustment / legacy seed),
  // prepend an initial/adjustment lot so sum(remainingQty) === currentStock.
  if (currentStock > totalLotInward) {
    const unrecordedQty = round2(currentStock - totalLotInward);
    lots.unshift({
      batchKey: `initial-adj-${product.id}`,
      purchaseId: null,
      purchaseNumber: "INITIAL / ADJUSTED",
      date: product.createdAt ? new Date(product.createdAt).toISOString() : new Date().toISOString(),
      supplierName: "Opening / Adjustment",
      inwardQty: unrecordedQty,
      unitCost: round2(openingCost > 0 ? openingCost : fallbackCost),
      isOpening: true,
    });
  }

  const reconciledInward = lots.reduce((sum, l) => sum + l.inwardQty, 0);
  let remainingToDeduct = Math.max(0, round2(reconciledInward - currentStock));

  const batches: ProductBatchRow[] = lots.map((lot) => {
    const soldFromLot = Math.min(lot.inwardQty, remainingToDeduct);
    remainingToDeduct = round2(remainingToDeduct - soldFromLot);
    const remainingQty = round2(lot.inwardQty - soldFromLot);
    const remainingValue = round2(remainingQty * lot.unitCost);
    const profitPerUnit = round2(sellingPrice - lot.unitCost);
    const marginPct = sellingPrice > 0 ? round2((profitPerUnit / sellingPrice) * 100) : 0;
    const potentialProfit = round2(remainingQty * profitPerUnit);

    return {
      batchKey: lot.batchKey,
      purchaseId: lot.purchaseId,
      purchaseNumber: lot.purchaseNumber,
      date: lot.date,
      supplierName: lot.supplierName,
      inwardQty: round2(lot.inwardQty),
      soldQty: round2(soldFromLot),
      remainingQty,
      unitCost: lot.unitCost,
      remainingValue,
      sellingPrice: round2(sellingPrice),
      profitPerUnit,
      marginPct,
      potentialProfit,
      isLossAtCurrentPrice: sellingPrice > 0 && sellingPrice < lot.unitCost,
      isOpening: lot.isOpening,
    };
  });

  const activeBatches = batches.filter((b) => b.remainingQty > 0);
  const totalRemainingQty = activeBatches.reduce((sum, b) => sum + b.remainingQty, 0);
  const totalRemainingValue = round2(activeBatches.reduce((sum, b) => sum + b.remainingValue, 0));
  const totalPotentialProfit = round2(activeBatches.reduce((sum, b) => sum + b.potentialProfit, 0));

  const blendedWac = totalRemainingQty > 0
    ? round2(totalRemainingValue / totalRemainingQty)
    : round2(fallbackCost);

  const distinctCosts = new Set(activeBatches.map((b) => round2(b.unitCost)));
  const latestPurchaseCost = batches.length > 0
    ? batches[batches.length - 1].unitCost
    : round2(Number(product.purchasePrice || fallbackCost));
  const oldestRemainingCost = activeBatches.length > 0
    ? activeBatches[0].unitCost
    : blendedWac;

  const avgProfitPerUnit = round2(sellingPrice - blendedWac);
  const avgMarginPct = sellingPrice > 0 ? round2((avgProfitPerUnit / sellingPrice) * 100) : 0;

  return {
    productId: product.id,
    productName: product.name,
    sku: product.sku || "",
    uom: product.uom || product.unit || "pcs",
    currentStock: round2(currentStock),
    sellingPrice: round2(sellingPrice),
    storedAverageCost: round2(storedAverageCost > 0 ? storedAverageCost : blendedWac),
    blendedWac,
    latestPurchaseCost,
    oldestRemainingCost,
    avgProfitPerUnit,
    avgMarginPct,
    totalRemainingValue,
    totalPotentialProfit,
    hasMultipleCostTiers: distinctCosts.size > 1,
    activeBatchCount: activeBatches.length,
    batches: batches.reverse(), // newest first for UI display
  };
}
