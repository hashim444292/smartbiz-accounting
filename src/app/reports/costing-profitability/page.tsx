"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Layers,
  TrendingUp,
  TrendingDown,
  Package,
  Search,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Calculator,
  ExternalLink,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { BrandPageLoader } from "@/components/ui/loader";

interface BatchRow {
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

interface ProductSummary {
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
  batches: BatchRow[];
}

interface BelowCostSale {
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
}

export default function CostingProfitabilityPage() {
  const { activeCompany, activeBranchId } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"batches" | "loss">("batches");
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyMultiRate, setOnlyMultiRate] = useState(false);
  const [expandedProducts, setExpandedProducts] = useState<Record<string, boolean>>({});

  const [summary, setSummary] = useState({
    totalProducts: 0,
    totalUnitsInStock: 0,
    totalInventoryCostValue: 0,
    totalPotentialProfit: 0,
    multiRateProductCount: 0,
    belowCostSalesCount: 0,
    totalBelowCostLoss: 0,
  });
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [belowCostSales, setBelowCostSales] = useState<BelowCostSale[]>([]);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (activeBranchId) params.set("branchId", activeBranchId);
      const res = await fetch(`/api/reports/costing-profitability?${params.toString()}`);
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error || "Failed to load costing & profitability data");
      }
      setSummary(json.data.summary);
      setProducts(json.data.products || []);
      setBelowCostSales(json.data.belowCostSales || []);

      // Auto-expand first 2 multi-rate or stocked products so user sees batch breakdown immediately
      const autoExpand: Record<string, boolean> = {};
      (json.data.products || []).slice(0, 2).forEach((p: ProductSummary) => {
        if (p.batches && p.batches.length > 0) {
          autoExpand[p.productId] = true;
        }
      });
      setExpandedProducts(autoExpand);
    } catch (err: any) {
      setError(err.message || "Error loading report");
    } finally {
      setLoading(false);
    }
  }, [activeBranchId]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport, activeCompany?.id]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (onlyMultiRate && !p.hasMultipleCostTiers) return false;
      if (!q) return true;
      return (
        p.productName.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, onlyMultiRate]);

  const filteredLossSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return belowCostSales;
    return belowCostSales.filter(
      (s) =>
        s.productName.toLowerCase().includes(q) ||
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q)
    );
  }, [belowCostSales, searchQuery]);

  const toggleExpand = (productId: string) => {
    setExpandedProducts((prev) => ({ ...prev, [productId]: !prev[productId] }));
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto py-8">
        <BrandPageLoader
          message="Loading Stock Costing, Batches & Loss Tracker..."
          submessage="Calculating old vs new purchase stock, blended WAC, and below-cost sales..."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <Link
            href="/reports"
            className="mt-1 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-2xl">🧮</span>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                Stock Costing, Batches & Loss Tracker
              </h1>
              <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-800 dark:text-indigo-300">
                Old vs New Rate + WAC
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Har purchase batch ke baqi pieces, purane vs naye rate ka Blended Average Cost (WAC), profit margin aur loss par ki gayi sales ek jagah dekhein.
            </p>
          </div>
        </div>

        <button
          onClick={fetchReport}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 self-start sm:self-auto"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-700">
          ⚠️ {error}
        </div>
      )}

      {/* 4 Visual KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">📦 Total Stock Cost Value</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-xl font-black text-slate-900 dark:text-white font-mono">
            Rs {summary.totalInventoryCostValue.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {summary.totalUnitsInStock.toLocaleString()} units across {summary.totalProducts} products
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 shadow-xs dark:border-amber-900/50 dark:bg-amber-950/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-800 dark:text-amber-300">⚖️ Old + New Rate Items</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/60">
              <Layers className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-xl font-black text-amber-900 dark:text-amber-200 font-mono">
            {summary.multiRateProductCount} Products
          </p>
          <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
            Items jin mein purane & naye purchase rates mix hain
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">📈 Expected Stock Profit</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-xl font-black text-emerald-800 dark:text-emerald-300 font-mono">
            Rs {summary.totalPotentialProfit.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
            Current selling rate par baqi stock ka total munafa
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab("loss")}
          className={`text-left rounded-2xl border p-4 shadow-xs transition ${
            summary.belowCostSalesCount > 0
              ? "border-rose-300 bg-rose-50/70 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-rose-950/30"
              : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold ${summary.belowCostSalesCount > 0 ? "text-rose-800 dark:text-rose-300" : "text-slate-500"}`}>
              📉 Below-Cost / Loss Sales
            </span>
            <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${summary.belowCostSalesCount > 0 ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-500"}`}>
              <TrendingDown className="h-4 w-4" />
            </span>
          </div>
          <p className={`mt-2 text-xl font-black font-mono ${summary.belowCostSalesCount > 0 ? "text-rose-700 dark:text-rose-300" : "text-slate-800 dark:text-white"}`}>
            Rs {summary.totalBelowCostLoss.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
            {summary.belowCostSalesCount} item{summary.belowCostSalesCount === 1 ? "" : "s"} cost se kam par sale (click to view)
          </p>
        </button>
      </div>

      {/* Tabs + Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveTab("batches")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              activeTab === "batches"
                ? "bg-slate-900 text-white dark:bg-blue-600"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            📦 Batch Stock & Avg Cost ({filteredProducts.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("loss")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              activeTab === "loss"
                ? "bg-rose-600 text-white"
                : "bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            📉 Loss Sales Tracker ({belowCostSales.length})
          </button>

          {activeTab === "batches" && (
            <button
              type="button"
              onClick={() => setOnlyMultiRate((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                onlyMultiRate
                  ? "border-amber-400 bg-amber-100 text-amber-900"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              ⚖️ Multi-Rate Only ({summary.multiRateProductCount})
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search product, SKU, invoice..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
      </div>

      {/* TAB 1: Batch Stock & Average Costing */}
      {activeTab === "batches" && (
        <div className="space-y-3">
          {filteredProducts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              📦 Koi product match nahi hua.
            </div>
          ) : (
            filteredProducts.map((p) => {
              const isExpanded = !!expandedProducts[p.productId];
              return (
                <div
                  key={p.productId}
                  className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-slate-900"
                >
                  {/* Product Summary Row */}
                  <div
                    onClick={() => toggleExpand(p.productId)}
                    className="cursor-pointer p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 text-slate-400">
                        {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </span>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-black text-slate-900 dark:text-white">
                            {p.productName}
                          </span>
                          {p.sku && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {p.sku}
                            </span>
                          )}
                          {p.hasMultipleCostTiers && (
                            <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              ⚖️ Old (Rs {p.oldestRemainingCost.toLocaleString()}) + New (Rs {p.latestPurchaseCost.toLocaleString()})
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {p.activeBatchCount} active batch{p.activeBatchCount === 1 ? "" : "es"} • Click to {isExpanded ? "hide" : "see"} purchase-wise pieces
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-right font-mono text-xs items-center">
                      <div>
                        <span className="block text-[10px] font-sans text-slate-400">📦 In Stock</span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {p.currentStock} {p.uom}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-sans text-slate-400">🧮 Avg Cost (WAC)</span>
                        <span className="font-black text-blue-700 dark:text-blue-400">
                          Rs {p.blendedWac.toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-sans text-slate-400">🏷️ Selling Price</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          Rs {p.sellingPrice.toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-sans text-slate-400">📈 Avg Margin</span>
                        <span className={`font-black ${p.avgProfitPerUnit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          Rs {p.avgProfitPerUnit.toLocaleString()} ({p.avgMarginPct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="flex justify-end">
                        <Link
                          href={`/products/${p.productId}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-sans font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          Details <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Batch Table */}
                  {isExpanded && (
                    <div className="border-t border-slate-100 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-950/30">
                      {p.batches.length === 0 ? (
                        <p className="text-xs text-slate-500">Is product ki koi purchase batch history abhi record nahi hai.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                            <thead className="border-b border-slate-200 text-[10px] uppercase font-bold text-slate-500 dark:border-slate-800">
                              <tr>
                                <th className="py-2 px-2">Purchase Bill / Date</th>
                                <th className="py-2 px-2 text-right">Inward</th>
                                <th className="py-2 px-2 text-right">Sold</th>
                                <th className="py-2 px-2 text-right">Remaining Pcs</th>
                                <th className="py-2 px-2 text-right">Batch Cost</th>
                                <th className="py-2 px-2 text-right">Profit / Pc</th>
                                <th className="py-2 px-2 text-right">Margin %</th>
                                <th className="py-2 px-2 text-right">Remaining Profit</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                              {p.batches.map((b) => (
                                <tr key={b.batchKey} className={b.remainingQty > 0 ? "" : "opacity-55"}>
                                  <td className="py-2 px-2 font-sans">
                                    <span className="font-bold text-slate-900 dark:text-white">{b.purchaseNumber}</span>
                                    <span className="block text-[10px] text-slate-500">
                                      {new Date(b.date).toLocaleDateString()} • {b.supplierName}
                                    </span>
                                  </td>
                                  <td className="py-2 px-2 text-right">{b.inwardQty} {p.uom}</td>
                                  <td className="py-2 px-2 text-right text-slate-500">{b.soldQty}</td>
                                  <td className="py-2 px-2 text-right">
                                    <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                      b.remainingQty > 0
                                        ? "bg-blue-50 text-blue-700 border border-blue-200"
                                        : "bg-slate-100 text-slate-500"
                                    }`}>
                                      {b.remainingQty} {p.uom}
                                    </span>
                                  </td>
                                  <td className="py-2 px-2 text-right font-bold">Rs {b.unitCost.toLocaleString()}</td>
                                  <td className={`py-2 px-2 text-right font-bold ${b.profitPerUnit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                                    {b.profitPerUnit >= 0 ? "+" : ""}Rs {b.profitPerUnit.toLocaleString()}
                                  </td>
                                  <td className="py-2 px-2 text-right">
                                    <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      b.isLossAtCurrentPrice
                                        ? "bg-rose-100 text-rose-700"
                                        : b.marginPct >= 15
                                        ? "bg-emerald-100 text-emerald-700"
                                        : "bg-amber-100 text-amber-800"
                                    }`}>
                                      {b.marginPct.toFixed(1)}%
                                    </span>
                                  </td>
                                  <td className="py-2 px-2 text-right font-bold text-indigo-700 dark:text-indigo-400">
                                    {b.remainingQty > 0 ? `Rs ${b.potentialProfit.toLocaleString()}` : "—"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: Below-Cost / Loss Sales Tracker */}
      {activeTab === "loss" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          {filteredLossSales.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Zabardast! Koi item cost se kam (loss) par sale nahi hua.
              </p>
              <p className="text-xs text-slate-500">
                Jab bhi koi product apne Weighted Average Cost se saste mein sale hoga, uska invoice aur nuqsan yahan automatically track ho jayega.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                <thead className="border-b border-slate-200 bg-rose-50/70 text-[11px] uppercase font-bold text-rose-800 dark:border-slate-800 dark:bg-rose-950/30 dark:text-rose-300">
                  <tr>
                    <th className="py-2.5 px-3">Invoice # / Date</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Product</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Cost Price</th>
                    <th className="py-2.5 px-3 text-right">Sold Price</th>
                    <th className="py-2.5 px-3 text-right">Loss / Pc</th>
                    <th className="py-2.5 px-3 text-right">Total Loss</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                  {filteredLossSales.map((item, idx) => (
                    <tr key={`${item.saleId}-${idx}`} className="hover:bg-rose-50/30">
                      <td className="py-2.5 px-3 font-sans">
                        <Link
                          href={`/sales/${item.saleId}`}
                          className="font-bold text-blue-600 hover:underline"
                        >
                          {item.invoiceNumber}
                        </Link>
                        <span className="block text-[10px] text-slate-500">
                          {new Date(item.date).toLocaleDateString()}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-sans">{item.customerName}</td>
                      <td className="py-2.5 px-3 font-sans font-semibold text-slate-900 dark:text-white">
                        {item.productName}
                      </td>
                      <td className="py-2.5 px-3 text-right">{item.quantity}</td>
                      <td className="py-2.5 px-3 text-right">Rs {item.costPrice.toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-amber-700">
                        Rs {item.unitPrice.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right text-rose-600 font-bold">
                        -Rs {item.unitLoss.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right text-rose-700 font-black">
                        -Rs {item.totalLoss.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
