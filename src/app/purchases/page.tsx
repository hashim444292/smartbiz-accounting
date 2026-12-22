"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { formatMoney } from "@/lib/decimal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Plus,
  Search,
  Eye,
  Download,
  UploadCloud,
  FileSpreadsheet,
  Pencil,
  Building2,
  Printer,
  Package,
  CheckCircle2,
  Receipt,
  FileText,
  RefreshCw,
  BookOpen,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { TableRowsSkeleton } from "@/components/ui/loader";
import { Modal } from "@/components/ui/modal";
import { Input } from "@/components/ui/input";
import { PurchaseReturnModal } from "@/components/purchases/PurchaseReturnModal";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { smartFetch, invalidateCache, useAutoSync } from "@/lib/clientCache";

export default function PurchasesPage() {
  const { user, activeCompany, branches, selectedBranch, activeBranchId, isBranchLocked } = useAuth();
  const { t, language } = useLanguage();
  const effectiveBranch = isBranchLocked ? user?.branchId : (selectedBranch?.id || activeBranchId || null);

  const [purchases, setPurchases] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [selectedSupplier, setSelectedSupplier] = useState<string>("ALL");
  const [dateFilter, setDateFilter] = useState<"ALL" | "TODAY" | "THIS_WEEK" | "THIS_MONTH" | "CUSTOM">("ALL");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Inspect / View Bill Slip State
  const [viewingPurchase, setViewingPurchase] = useState<any | null>(null);

  // Purchase Return Modal State
  const [returnModalPurchase, setReturnModalPurchase] = useState<any | null>(null);
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);

  const handleOpenReturnModal = (p: any) => {
    setReturnModalPurchase(p);
    setIsReturnModalOpen(true);
  };

  const handleReturnSuccess = () => {
    invalidateCache("/api/purchases");
    invalidateCache("/api/dashboard");
    invalidateCache("/api/inventory");
    fetchPurchases();
  };

  // Edit Purchase State & User Tracking
  const [editingPurchase, setEditingPurchase] = useState<any | null>(null);
  const [editSupplierName, setEditSupplierName] = useState("");
  const [editPaymentStatus, setEditPaymentStatus] = useState<"PAID" | "PARTIAL" | "UNPAID">("PAID");
  const [editPaidAmount, setEditPaidAmount] = useState<number>(0);
  const [editNotes, setEditNotes] = useState("");
  const [editReason, setEditReason] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  const printPurchaseSlip = (p: any) => {
    if (!p) return;
    const companyName = activeCompany?.name || "SmartBiz Accounting";
    const branchName =
      p.branch?.name ||
      (effectiveBranch
        ? branches.find((b) => b.id === effectiveBranch)?.name
        : "Main Warehouse / Central Store");

    const printWindow = window.open("", "_blank", "width=850,height=900");
    if (!printWindow) {
      alert("Please allow popups to print the purchase bill slip.");
      return;
    }

    const itemsRows = (p.items || [])
      .map((it: any, i: number) => {
        const origQty = Number(it.quantity || 0);
        const retQty = Number(it.returnedQuantity || 0);
        const remQty =
          it.remainingQuantity !== undefined ? Number(it.remainingQuantity) : Math.max(0, origQty - retQty);
        const unitCost = Number(it.unitCost || 0);
        const origLineTotal = Number(it.lineTotal || origQty * unitCost);
        const netLineTotal = Math.max(0, remQty * unitCost);
        const effectiveUom = (it.uom || it.product?.uom || it.product?.unit || "").toUpperCase() || "PCS";

        return `
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 8px 10px; text-align: center; color: #64748b; font-size: 11px;">${i + 1}</td>
          <td style="padding: 8px 10px;">
            <div style="font-weight: 700; color: #0f172a; font-size: 12px;">${it.productName || "Product Item"}</div>
            ${it.sku ? `<div style="font-size: 10px; color: #64748b;">SKU: ${it.sku}</div>` : ""}
            ${retQty > 0 ? `<div style="font-size: 10px; color: #b91c1c; font-weight: 700; margin-top: 2px;">↺ ${retQty} ${effectiveUom} Returned to Vendor (Debit Note)</div>` : ""}
          </td>
          <td style="padding: 8px 10px; text-align: center; font-size: 12px; color: #334155;">
            ${origQty.toLocaleString()} ${effectiveUom}
          </td>
          <td style="padding: 8px 10px; text-align: center; font-size: 11px; color: ${retQty > 0 ? "#b91c1c; font-weight: 700;" : "#94a3b8;"}">
            ${retQty > 0 ? `-${retQty.toLocaleString()} ${effectiveUom}` : "—"}
          </td>
          <td style="padding: 8px 10px; text-align: center; font-weight: 800; font-size: 12px; color: #15803d; background: #f0fdf4;">
            ${remQty.toLocaleString()} ${effectiveUom}
          </td>
          <td style="padding: 8px 10px; text-align: right; font-size: 12px; color: #334155;">
            Rs ${unitCost.toLocaleString()}
          </td>
          <td style="padding: 8px 10px; text-align: right; font-weight: 700; font-size: 12px; color: #0f172a;">
            ${retQty > 0 ? `<div>Rs ${netLineTotal.toLocaleString()}</div><div style="font-size: 9px; color: #94a3b8; text-decoration: line-through;">Rs ${origLineTotal.toLocaleString()}</div>` : `Rs ${origLineTotal.toLocaleString()}`}
          </td>
        </tr>
      `;
      })
      .join("");

    const totalRetAmt = Number(p.totalReturnedAmount || 0);
    const grossTotalAmt = Number(p.totalAmount || 0);
    const netTotalAmt = Math.max(0, grossTotalAmt - totalRetAmt);

    const statusBg =
      p.paymentStatus === "PAID" ? "#f0fdf4" : p.paymentStatus === "PARTIAL" ? "#fffbeb" : "#fef2f2";
    const statusColor =
      p.paymentStatus === "PAID" ? "#15803d" : p.paymentStatus === "PARTIAL" ? "#b45309" : "#b91c1c";

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Purchase Inward Slip - ${p.purchaseNumber}</title>
          <style>
            @page { size: A4; margin: 15mm; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; padding: 24px; font-size: 12px; line-height: 1.4; }
            .header-bar { border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-start; }
            .company-name { font-size: 22px; font-weight: 800; color: #1e3a8a; text-transform: uppercase; letter-spacing: -0.5px; }
            .doc-tag { font-size: 13px; font-weight: 700; color: #475569; text-transform: uppercase; margin-top: 2px; }
            .badge { display: inline-block; padding: 3px 8px; border-radius: 6px; font-weight: 700; font-size: 11px; text-transform: uppercase; border: 1px solid; }
            .info-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin-bottom: 20px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
            th { background: #f1f5f9; color: #334155; font-weight: 700; text-transform: uppercase; font-size: 11px; padding: 8px 10px; border-bottom: 2px solid #cbd5e1; }
            .summary-box { width: 360px; margin-left: auto; border: 1px solid #e2e8f0; border-radius: 8px; background: #f8fafc; padding: 12px 16px; margin-bottom: 30px; }
            .summary-row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 12px; }
            .total-row { display: flex; justify-content: space-between; padding: 8px 0; border-top: 1.5px solid #cbd5e1; border-bottom: 1.5px solid #cbd5e1; margin: 6px 0; font-size: 14px; font-weight: 800; }
            .sign-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; margin-top: 40px; padding-top: 20px; }
            .sign-block { border-top: 1.5px solid #94a3b8; text-align: center; padding-top: 6px; font-size: 11px; font-weight: 600; color: #475569; }
          </style>
        </head>
        <body>
          <div class="header-bar">
            <div>
              <div class="company-name">${companyName}</div>
              <div style="font-size: 12px; color: #475569; margin-top: 2px;">📍 Branch / Outlet: ${branchName}</div>
              <div class="doc-tag">${language === "ur" ? "خریداری و وصولی بل" : "INWARD GOODS RECEIVING NOTE & PURCHASE BILL"}</div>
            </div>
            <div style="text-align: right;">
              <div style="font-size: 17px; font-weight: 800; color: #0f172a;">${p.purchaseNumber}</div>
              <div style="font-size: 12px; color: #64748b; margin-top: 2px;">Date: ${new Date(p.date).toLocaleDateString()}</div>
              <div style="margin-top: 6px;">
                <span class="badge" style="background: ${statusBg}; color: ${statusColor}; border-color: ${statusColor};">
                  ${p.paymentStatus}
                </span>
              </div>
            </div>
          </div>

          <div class="info-grid">
            <div>
              <div style="color: #64748b; font-size: 11px; font-weight: 700; text-transform: uppercase;">${language === "ur" ? "سپلائر تفصیلات" : "Supplier Details"}</div>
              <div style="font-size: 14px; font-weight: 800; color: #0f172a; margin-top: 2px;">${p.supplierName}</div>
              ${p.supplier?.phone ? `<div style="color: #475569; margin-top: 2px;">📞 Phone: ${p.supplier.phone}</div>` : ""}
              ${p.supplier?.address ? `<div style="color: #475569; margin-top: 2px;">🏢 Address: ${p.supplier.address}</div>` : ""}
            </div>
            <div style="text-align: right;">
              <div style="color: #64748b; font-size: 11px; font-weight: 700; text-transform: uppercase;">${language === "ur" ? "ریکارڈ اندراج" : "Record Details"}</div>
              <div style="margin-top: 2px;"><strong>Entered By:</strong> ${p.createdByName || "System Admin"}</div>
              <div style="margin-top: 2px;"><strong>Payment Method:</strong> ${p.paymentMethod || "CASH"}</div>
              ${p.notes ? `<div style="margin-top: 2px; color: #475569; font-style: italic;"><strong>Notes:</strong> ${p.notes}</div>` : ""}
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 30px; text-align: center;">#</th>
                <th style="text-align: left;">Item Description & SKU</th>
                <th style="width: 85px; text-align: center;">${language === "ur" ? "اصل وصول" : "Inward Qty"}</th>
                <th style="width: 85px; text-align: center;">${language === "ur" ? "واپسی" : "Returned"}</th>
                <th style="width: 95px; text-align: center;">${language === "ur" ? "صاف موجود" : "Net In Store"}</th>
                <th style="width: 100px; text-align: right;">${language === "ur" ? "لاگت" : "Unit Cost"}</th>
                <th style="width: 110px; text-align: right;">${language === "ur" ? "خالص رقم" : "Net Total"}</th>
              </tr>
            </thead>
            <tbody>
              ${itemsRows || `<tr><td colspan="7" style="padding: 16px; text-align: center; color: #94a3b8;">No line item records.</td></tr>`}
            </tbody>
          </table>

          <div class="summary-box">
            ${totalRetAmt > 0 ? `
            <div class="summary-row">
              <span style="color: #64748b;">${language === "ur" ? "اصل خریداری بل:" : "Gross Purchase Bill:"}</span>
              <span style="font-weight: 600; text-decoration: line-through; color: #94a3b8;">Rs ${grossTotalAmt.toLocaleString()}</span>
            </div>
            <div class="summary-row" style="color: #b91c1c; font-weight: 700;">
              <span>${language === "ur" ? "منہا خریداری واپسی (ڈیبٹ نوٹ):" : "Less Purchase Return (Debit Note):"}</span>
              <span>- Rs ${totalRetAmt.toLocaleString()}</span>
            </div>
            <div class="total-row" style="color: #15803d;">
              <span>${language === "ur" ? "صاف بل (موجود مال کا بل):" : "Net Bill (Retained Stock):"}</span>
              <span>Rs ${netTotalAmt.toLocaleString()}</span>
            </div>` : `
            <div class="total-row">
              <span>${language === "ur" ? "کل خریداری بل:" : "Total Bill:"}</span>
              <span>Rs ${grossTotalAmt.toLocaleString()}</span>
            </div>`}
            <div class="summary-row" style="color: #15803d; font-weight: 700;">
              <span>${language === "ur" ? "ادا شدہ رقم:" : "Amount Paid:"}</span>
              <span>Rs ${Number(p.paidAmount || 0).toLocaleString()}</span>
            </div>
            <div class="summary-row" style="color: #b91c1c; font-weight: 700;">
              <span>${language === "ur" ? "بقیہ واجب الادا:" : "Remaining Payable:"}</span>
              <span>Rs ${Number(p.remainingAmount || 0).toLocaleString()}</span>
            </div>
          </div>

          <div class="sign-grid">
            <div class="sign-block">
              Physical Stock Tallied & Received By<br />
              <span style="font-size: 10px; font-weight: normal; color: #64748b;">${language === "ur" ? "(گودام / دکان انچارج دستخط)" : "(Store Incharge Signature)"}</span>
            </div>
            <div class="sign-block">
              Accounting & Purchase Entry Verified<br />
              <span style="font-size: 10px; font-weight: normal; color: #64748b;">${language === "ur" ? "(اکاؤنٹس مہر و دستخط)" : "(Accounts Signature)"}</span>
            </div>
            <div class="sign-block">
              Authorized Signatory<br />
              <span style="font-size: 10px; font-weight: normal; color: #64748b;">${language === "ur" ? "(مالک / مینیجر دستخط)" : "(Authorized Signatory)"}</span>
            </div>
          </div>

          <script>
            window.onload = function() {
              window.print();
            };
          </script>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  };

  const fetchPurchases = async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (activeCompany?.id) headers["x-business-id"] = activeCompany.id;
      if (effectiveBranch) headers["x-branch-id"] = effectiveBranch;
      const query = effectiveBranch ? `?branchId=${effectiveBranch}` : "?branchId=all";

      const [pRes, sRes] = await Promise.all([
        smartFetch(`/api/purchases${query}`, { headers, ttlMs: 5000, skipCache: true }),
        smartFetch(`/api/suppliers`, { headers, ttlMs: 30000 }),
      ]);

      if (pRes.success) setPurchases(pRes.data);
      if (sRes.success) setSuppliers(sRes.data);
    } catch (err) {
      console.error("Failed to load purchases / suppliers:", err);
    } finally {
      if (!isSilent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchPurchases();
  }, [activeCompany?.id, effectiveBranch]);

  // Real-time silent auto-sync for purchases list
  useAutoSync((opts) => {
    fetchPurchases(opts?.silent ?? true);
  });

  const openEditModal = (purchase: any) => {
    setEditingPurchase(purchase);
    setEditSupplierName(purchase.supplierName || "");
    setEditPaymentStatus(purchase.paymentStatus || "PAID");
    setEditPaidAmount(Number(purchase.paidAmount || 0));
    setEditNotes(purchase.notes || "");
    setEditReason("");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPurchase) return;
    if (!editReason.trim()) {
      alert(t("Please provide an edit reason.", "ترمیم کی وجہ درج کرنا لازمی ہے۔"));
      return;
    }
    setEditSaving(true);
    try {
      const editHeaders: Record<string, string> = { "Content-Type": "application/json" };
      if (activeCompany?.id) editHeaders["x-business-id"] = activeCompany.id;
      if (activeBranchId) editHeaders["x-branch-id"] = activeBranchId;
      const res = await fetch(`/api/purchases/${editingPurchase.id}`, {
        method: "PUT",
        headers: editHeaders,
        body: JSON.stringify({
          supplierName: editSupplierName,
          paidAmount: editPaidAmount,
          paymentStatus: editPaymentStatus,
          notes: editNotes,
          editReason: editReason.trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        alert("Purchase bill updated successfully. Audit trail recorded.");
        setEditingPurchase(null);
        invalidateCache("/api/purchases");
        invalidateCache("/api/dashboard");
        fetchPurchases();
      } else {
        alert(json.error || "Failed to update purchase bill");
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setEditSaving(false);
    }
  };

  const exportPurchasesCsv = () => {
    if (purchases.length === 0) {
      alert("No purchase bills available to export.");
      return;
    }
    const headers = [
      "Purchase Number",
      "Date",
      "Supplier Name",
      "Purchased Items / Products",
      "Total Amount",
      "Paid Amount",
      "Payable Balance",
      "Payment Status",
      "Payment Method",
      "Items Count",
    ];
    const rows = purchases.map((p) => [
      `"${p.purchaseNumber || ""}"`,
      `"${new Date(p.date).toISOString().slice(0, 10)}"`,
      `"${(p.supplierName || "").replace(/"/g, '""')}"`,
      `"${(p.items?.map((it: any) => `${it.productName || it.name || "Item"} (x${it.quantity})`).join("; ") || "").replace(/"/g, '""')}"`,
      Number(p.totalAmount || 0),
      Number(p.paidAmount || 0),
      Number(p.remainingAmount || 0),
      `"${p.paymentStatus || "UNPAID"}"`,
      `"${p.paymentMethod || "CASH"}"`,
      p.items?.length || 1,
    ]);
    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `purchase_bills_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filtered = purchases.filter((p) => {
    // 1. Text search
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.purchaseNumber?.toLowerCase().includes(q) ||
      p.supplierName?.toLowerCase().includes(q) ||
      p.items?.some((it: any) => (it.productName || it.name || "")?.toLowerCase().includes(q));

    // 2. Supplier filter
    const matchesSupplier =
      selectedSupplier === "ALL" ||
      p.supplierId === selectedSupplier ||
      p.supplierName?.toLowerCase() === selectedSupplier.toLowerCase();

    // 3. Date filter
    let matchesDate = true;
    const pDate = new Date(p.date);
    const now = new Date();

    if (dateFilter === "TODAY") {
      matchesDate = pDate.toDateString() === now.toDateString();
    } else if (dateFilter === "THIS_WEEK") {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      const startOfWeek = new Date(now.setDate(diff));
      startOfWeek.setHours(0, 0, 0, 0);
      matchesDate = pDate >= startOfWeek;
    } else if (dateFilter === "THIS_MONTH") {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
      matchesDate = pDate >= startOfMonth;
    } else if (dateFilter === "CUSTOM") {
      if (startDate) {
        const [y, m, d] = startDate.split("-").map(Number);
        const s = new Date(y, m - 1, d, 0, 0, 0);
        matchesDate = matchesDate && pDate >= s;
      }
      if (endDate) {
        const [y, m, d] = endDate.split("-").map(Number);
        const e = new Date(y, m - 1, d, 23, 59, 59, 999);
        matchesDate = matchesDate && pDate <= e;
      }
    }

    return matchesSearch && matchesSupplier && matchesDate;
  });

  const selectedSupplierObj = suppliers.find(
    (s) => s.id === selectedSupplier || s.name.toLowerCase() === selectedSupplier.toLowerCase()
  );

  const filteredTotalGross = useMemo(
    () => filtered.reduce((acc, p) => acc + Number(p.totalAmount || 0), 0),
    [filtered]
  );
  const filteredTotalReturns = useMemo(
    () => filtered.reduce((acc, p) => acc + Number(p.totalReturnedAmount || 0), 0),
    [filtered]
  );
  const filteredTotalNet = useMemo(
    () => Math.max(0, filteredTotalGross - filteredTotalReturns),
    [filteredTotalGross, filteredTotalReturns]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Purchases & Inward Stock</h2>
          <p className="text-xs text-slate-500">Manage supplier bills, inward stock additions, and payables</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Refresh Button */}
          <button
            onClick={() => {
              invalidateCache("/api/purchases");
              fetchPurchases();
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            title="Refresh purchases list"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-slate-500 ${loading ? "animate-spin" : ""}`} />
            <span>{t("Refresh", "تازہ کریں")}</span>
          </button>

          {/* Download / Export CSV */}
          <button
            onClick={exportPurchasesCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            title="Export all purchase bills to CSV file"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />
            <span>{t("Export CSV", "ایکسپورٹ CSV")}</span>
          </button>

          {/* Bulk Import CSV */}
          <Link
            href="/purchases/import"
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-semibold text-indigo-700 shadow-xs hover:bg-indigo-100 transition dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300"
          >
            <UploadCloud className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>{t("Bulk Import", "بلک امپورٹ")}</span>
          </Link>

          {/* Quick Add Supplier */}
          <Link
            href="/suppliers"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-3.5 w-3.5 text-slate-500" />
            <span>{t("Add Supplier", "نیا سپلائر")}</span>
          </Link>

          {/* Quick Add Product */}
          <Link
            href="/products/create"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-3.5 w-3.5 text-slate-500" />
            <span>{t("New Product", "نیا پروڈکٹ")}</span>
          </Link>

          {/* Add Purchase (Primary Button) */}
          <Link href="/purchases/create">
            <Button variant="primary" size="md" className="gap-1.5 shadow-sm">
              <Plus className="h-4 w-4" />
              <span>{t("Add Purchase", "نئی خریداری")}</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Active Branch Scope Indicator Banner */}
      <div className="flex items-center justify-between rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-2.5 text-xs text-indigo-950 dark:border-indigo-900/50 dark:bg-indigo-950/20 dark:text-indigo-200">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span>
            {t("Current Outlet Scope:", "موجودہ برانچ / دکان:")}{" "}
            <strong>
              {isBranchLocked
                ? `${user?.branchName || "Assigned Outlet"} (Fixed Staff Access)`
                : effectiveBranch
                ? branches.find((b) => b.id === effectiveBranch)?.name || "Filtered Outlet"
                : t("All Outlets (Consolidated Master View)", "تمام برانچز (مشترکہ جائزہ)")}
            </strong>
          </span>
        </div>
        {isBranchLocked ? (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
            🔒 {t("Branch Restricted", "برانچ پابندی")}
          </span>
        ) : (
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-300">
            👑 {t("Owner Multi-Outlet View", "آنر ویو")}
          </span>
        )}
      </div>

      {/* Dynamic Financial Summary KPI Cards (Calculated on Filtered Data) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">
            {t("Purchase Bills", "کل خریداری بلز")}
          </p>
          <p className="mt-1 text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {filtered.length}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {dateFilter === "ALL" ? t("All recorded bills", "تمام ریکارڈ شدہ بلز") : `${t("Filter:", "فلٹر:")} ${dateFilter.toLowerCase()}`}
          </p>
        </div>
        <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-4 shadow-xs dark:border-blue-900/40 dark:bg-blue-950/20">
          <p className="text-xs font-semibold text-blue-700 dark:text-blue-300">
            {t("Total Purchases Value", "کل خریداری مالیت")}
          </p>
          <p className="mt-1 text-2xl font-black text-blue-900 dark:text-blue-100 tabular-nums">
            {formatMoney(filteredTotalNet)}
          </p>
          {filteredTotalReturns > 0 ? (
            <p className="text-[11px] text-blue-600/70 dark:text-blue-400 mt-0.5 space-x-1 flex items-center flex-wrap gap-1">
              <span className="line-through text-slate-400 font-mono">Rs {filteredTotalGross.toLocaleString()}</span>
              <span className="text-rose-600 font-bold dark:text-rose-400">(-Rs {filteredTotalReturns.toLocaleString()} {language === "ur" ? "واپس" : "ret"})</span>
            </p>
          ) : (
            <p className="text-[11px] text-blue-600/70 dark:text-blue-400 mt-0.5">{t("Gross purchased merchandise", "کل خریدا گیا مال")}</p>
          )}
        </div>
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 shadow-xs dark:border-emerald-900/40 dark:bg-emerald-950/20">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {t("Total Paid", "کل ادا شدہ رقم")}
          </p>
          <p className="mt-1 text-2xl font-black text-emerald-900 dark:text-emerald-100 tabular-nums">
            {formatMoney(filtered.reduce((acc, p) => acc + Number(p.paidAmount || 0), 0))}
          </p>
          <p className="text-[11px] text-emerald-600/70 dark:text-emerald-400 mt-0.5">{t("Settled to suppliers", "سپلائرز کو ادا شدہ")}</p>
        </div>
        <div className="rounded-2xl border border-rose-100 bg-rose-50/50 p-4 shadow-xs dark:border-rose-900/40 dark:bg-rose-950/20">
          <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
            {t("Remaining Payables", "بقیہ واجب الادا")}
          </p>
          <p className="mt-1 text-2xl font-black text-rose-900 dark:text-rose-100 tabular-nums">
            {formatMoney(filtered.reduce((acc, p) => acc + Number(p.remainingAmount || 0), 0))}
          </p>
          <p className="text-[11px] text-rose-600/70 dark:text-rose-400 mt-0.5">{t("Outstanding supplier balances", "سپلائر کے بقایا جات")}</p>
        </div>
      </div>

      {/* Selected Vendor Spotlight & Summary Card */}
      {selectedSupplierObj && (
        <div className="rounded-2xl border-2 border-blue-500/30 bg-blue-50/60 p-4 shadow-sm dark:bg-blue-950/30 dark:border-blue-700/50">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                  {t("Vendor Summary", "وینڈر تفصیلات")}
                </span>
                <span className="text-sm font-extrabold text-blue-950 dark:text-blue-100">
                  {selectedSupplierObj.name}
                </span>
                {selectedSupplierObj.phone && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    📞 {selectedSupplierObj.phone}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-blue-900/80 dark:text-blue-200">
                {t("Bills in filter:", "بلز:")} <strong>{filtered.length}</strong> | {t("Total:", "کل:")}{" "}
                <strong>Rs {filtered.reduce((acc, p) => acc + Number(p.totalAmount || 0), 0).toLocaleString()}</strong> | {t("Paid:", "ادا:")}{" "}
                <strong>Rs {filtered.reduce((acc, p) => acc + Number(p.paidAmount || 0), 0).toLocaleString()}</strong>
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="text-right mr-2">
                <div className="text-[10px] uppercase font-bold text-slate-500">
                  {t("Current Outstanding", "کل بقایا")}
                </div>
                <div className="text-base font-black text-rose-600 dark:text-rose-400">
                  Rs {Number(selectedSupplierObj.currentBalance || 0).toLocaleString()}
                </div>
              </div>
              <Link
                href={`/accounting?tab=LEDGER&type=VENDOR&id=${selectedSupplierObj.id}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 transition"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>{t("View Full Ledger", "مکمل کھاتہ دیکھیں")}</span>
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Comprehensive Filter Bar: Vendor Selector, Date Filters, Custom Dates & Search */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder={t("Search by purchase # or item...", "بل نمبر یا آئٹم سرچ کریں...")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 pl-9 pr-3 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Supplier Dropdown Filter */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">
              {t("Supplier:", "سپلائر:")}
            </span>
            <select
              value={selectedSupplier}
              onChange={(e) => setSelectedSupplier(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-xs focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="ALL">{t("All Suppliers", "تمام وینڈرز")}</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} {s.phone ? `(${s.phone})` : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Date Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto py-0.5">
            {[
              { id: "ALL", label: t("All", "تمام") },
              { id: "TODAY", label: t("Today", "آج") },
              { id: "THIS_WEEK", label: t("This Week", "اس ہفتے") },
              { id: "THIS_MONTH", label: t("This Month", "اس ماہ") },
              { id: "CUSTOM", label: t("Custom", "کسٹم") },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDateFilter(tab.id as any)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                  dateFilter === tab.id
                    ? "bg-blue-600 text-white shadow-xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Custom Date Pickers (Shown if CUSTOM selected) */}
        {dateFilter === "CUSTOM" && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500">{t("From Date:", "تاریخ سے:")}</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500">{t("To Date:", "تاریخ تک:")}</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600 dark:text-slate-300">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">{t("Purchase #", "خریداری نمبر")}</th>
                <th className="px-4 py-3">{t("Date", "تاریخ")}</th>
                <th className="px-4 py-3">{t("Supplier", "سپلائر")}</th>
                <th className="px-4 py-3">{t("Purchased Items", "خریدی گئی اشیاء")}</th>
                <th className="px-4 py-3">{t("Created By", "اندراج کنندہ")}</th>
                <th className="px-4 py-3 text-right">{t("Total Cost", "کل رقم")}</th>
                <th className="px-4 py-3 text-right">{t("Paid", "ادا شدہ")}</th>
                <th className="px-4 py-3 text-right">{t("Payable Balance", "واجب الادا بقایا")}</th>
                <th className="px-4 py-3 text-center">{t("Status", "حیثیت")}</th>
                <th className="px-4 py-3 text-right print:hidden">{t("Actions", "ایکشنز")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <TableRowsSkeleton rows={6} cols={10} />
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-xs text-slate-400">
                    No purchase bills found. Click "Record Purchase Bill" to add incoming stock.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-blue-600 dark:text-blue-400">
                      <div className="flex flex-col gap-1 items-start">
                        <span>{p.purchaseNumber}</span>
                        {p.isEdited && (
                          <span
                            className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 cursor-help"
                            title={`⚠️ Edited purchase bill (${p.editCount || 1}x)\nLast edited by: ${p.updatedByName || "User"}\nReason: ${p.editReason || "Modified"}\nDate: ${p.updatedAt ? new Date(p.updatedAt).toLocaleString() : ""}`}
                          >
                            <span>✏️ Edited</span>
                            {(p.editCount || 1) > 1 && <span className="text-[9px]">({p.editCount}x)</span>}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">{new Date(p.date).toLocaleDateString()}</td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                      <div>{p.supplierName}</div>
                      {p.branch?.name && (
                        <span className="inline-block mt-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          📍 {p.branch.name}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 min-w-[210px]">
                      {p.items && p.items.length > 0 ? (
                        <div className="flex flex-col gap-1.5">
                          {p.items.map((item: any, i: number) => {
                            const uomDisplay = (item.uom || item.product?.uom || item.product?.unit || "").toUpperCase() || "PCS";
                            const origQty = Number(item.quantity || 0);
                            const retQty = Number(item.returnedQuantity || 0);
                            const remQty = item.remainingQuantity !== undefined ? Number(item.remainingQuantity) : Math.max(0, origQty - retQty);
                            const hasReturn = retQty > 0;

                            return (
                              <div key={i} className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className={`font-bold ${remQty === 0 ? "line-through text-slate-400 dark:text-slate-500" : "text-slate-900 dark:text-white"}`}>
                                  {item.productName || item.name || "Item"}
                                </span>
                                {hasReturn ? (
                                  <div className="inline-flex items-center gap-1">
                                    <span
                                      className={`rounded px-1.5 py-0.2 text-[10px] font-bold border shrink-0 ${
                                        remQty === 0
                                          ? "bg-slate-100 text-slate-500 border-slate-300 dark:bg-slate-800 dark:text-slate-400"
                                          : "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                                      }`}
                                      title={remQty === 0 ? "Fully returned to vendor" : "Net retained pieces kept in stock"}
                                    >
                                      {remQty} {uomDisplay} {remQty > 0 ? (language === "ur" ? "موجود" : "kept") : ""}
                                    </span>
                                    <span className="text-[10px] text-slate-400 line-through">
                                      {origQty}
                                    </span>
                                    <span
                                      className="rounded bg-rose-50 border border-rose-200/80 px-1 py-0.2 text-[9px] font-bold text-rose-600 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900 shrink-0"
                                      title="Returned to vendor"
                                    >
                                      (-{retQty} {language === "ur" ? "واپس" : "ret"})
                                    </span>
                                  </div>
                                ) : (
                                  <span className="rounded bg-indigo-50 border border-indigo-200/60 px-1.5 py-0.2 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800 shrink-0">
                                    {origQty} {uomDisplay}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-slate-400 text-xs italic">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-6 w-6 rounded-full bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center text-[10px] font-bold shrink-0">
                          {(p.createdByName || "A").slice(0, 1).toUpperCase()}
                        </div>
                        <div className="leading-tight">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            {p.createdByName || "System Admin"}
                          </p>
                          {p.isEdited && (
                            <p className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                              ✏️ {p.updatedByName || "Admin"}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900 dark:text-white tabular-nums">
                      {p.totalReturnedAmount && Number(p.totalReturnedAmount) > 0 ? (
                        <div className="flex flex-col items-end">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {formatMoney(Math.max(0, Number(p.totalAmount) - Number(p.totalReturnedAmount)))}
                          </span>
                          <span className="text-[10px] text-slate-400 line-through">
                            {formatMoney(p.totalAmount)}
                          </span>
                          <span className="text-[10px] text-rose-600 font-semibold dark:text-rose-400">
                            (-{formatMoney(p.totalReturnedAmount)} {language === "ur" ? "واپس" : "ret"})
                          </span>
                        </div>
                      ) : (
                        formatMoney(p.totalAmount)
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-emerald-600 font-semibold tabular-nums">
                      {formatMoney(p.paidAmount)}
                    </td>
                    <td className="px-4 py-3 text-right text-rose-600 font-semibold tabular-nums">
                      {formatMoney(p.remainingAmount)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="flex flex-col items-center gap-1">
                        <Badge variant={p.paymentStatus === "PAID" ? "success" : p.paymentStatus === "PARTIAL" ? "warning" : "danger"}>
                          {p.paymentStatus}
                        </Badge>
                        {p.isAllReturned ? (
                          <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.2 text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-300 dark:bg-rose-950/60 dark:text-rose-300">
                            ✕ {language === "ur" ? "مکمل واپس" : "Returned"}
                          </span>
                        ) : p.isPartialReturn ? (
                          <span
                            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.2 text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300"
                            title={`Partial return of Rs. ${formatMoney(p.totalReturnedAmount || 0)}`}
                          >
                            ↺ {language === "ur" ? "جزوی واپسی" : "Partial Ret"}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right print:hidden">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleOpenReturnModal(p)}
                          disabled={p.isAllReturned || p.hasReturnableItems === false}
                          className="flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          title={
                            p.isAllReturned
                              ? t("All items already returned", "تمام اشیاء پہلے ہی واپس کر دی گئی ہیں")
                              : t("Return items to vendor / Debit note", "مال واپس کریں / ڈیبٹ نوٹ")
                          }
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{t("Return", "واپسی")}</span>
                        </button>
                        <button
                          onClick={() => setViewingPurchase(p)}
                          className="flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60 transition-colors"
                          title={t("Inspect Bill Slip & Tally Inventory", "بل دیکھیں اور اسٹاک ٹیلی کریں")}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>View Slip</span>
                        </button>
                        <button
                          onClick={() => openEditModal(p)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:text-slate-400 transition-colors"
                          title="Edit Purchase Bill"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {Number(p.paidAmount || 0) <= 0 &&
                          p.paymentStatus === "UNPAID" &&
                          !p.isAllReturned &&
                          Number(p.totalReturnedAmount || 0) === 0 && (
                            <button
                              onClick={async () => {
                                if (!confirm(`Delete unpaid Purchase Bill #${p.purchaseNumber}? This will revert its stock and supplier payable.`)) return;
                                try {
                                  const headers: Record<string, string> = {};
                                  if (activeCompany?.id) headers["x-business-id"] = activeCompany.id;
                                  const res = await fetch(`/api/purchases/${p.id}`, { method: "DELETE", headers });
                                  const data = await res.json();
                                  if (data.success) {
                                    invalidateCache();
                                    fetchPurchases();
                                  } else {
                                    alert(data.error || "Failed to delete purchase bill");
                                  }
                                } catch (err: any) {
                                  alert(err.message || "Network error");
                                }
                              }}
                              className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/60 transition-colors"
                              title="Delete Unpaid Purchase Bill & Revert Stock"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* View Purchase Inward Slip & Physical Inventory Tally Modal */}
      {viewingPurchase && (
        <Modal
          isOpen={!!viewingPurchase}
          onClose={() => setViewingPurchase(null)}
          title={`Purchase Bill Slip #${viewingPurchase.purchaseNumber}`}
          description="Inward stock goods receiving note, inventory tally breakdown, and supplier payment ledger."
          maxWidth="4xl"
        >
          <div className="space-y-6">
            {/* Top Action Ribbon */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    {activeCompany?.name || "Business"} — {viewingPurchase.purchaseNumber}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Recorded on {new Date(viewingPurchase.date).toLocaleDateString()} by {viewingPurchase.createdByName || "Staff"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => printPurchaseSlip(viewingPurchase)}
                  className="gap-1.5 shadow-sm"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{t("Print Bill Slip", "پرنٹ کریں")}</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const p = viewingPurchase;
                    setViewingPurchase(null);
                    openEditModal(p);
                  }}
                  className="gap-1.5"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit Bill</span>
                </Button>
              </div>
            </div>

            {/* Bill & Supplier Meta Card */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{t("Supplier / Vendor", "سپلائر")}:</span>
                <p className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                  {viewingPurchase.supplierName}
                </p>
                {viewingPurchase.supplier?.phone && (
                  <p className="text-xs text-slate-500 mt-0.5">📞 Phone: {viewingPurchase.supplier.phone}</p>
                )}
                {viewingPurchase.supplier?.address && (
                  <p className="text-xs text-slate-500 mt-0.5">🏢 Address: {viewingPurchase.supplier.address}</p>
                )}
              </div>
              <div className="sm:text-right space-y-1">
                <div className="flex sm:justify-end items-center gap-2">
                  <span className="text-xs text-slate-500">Payment Status:</span>
                  <Badge variant={viewingPurchase.paymentStatus === "PAID" ? "success" : viewingPurchase.paymentStatus === "PARTIAL" ? "warning" : "danger"}>
                    {viewingPurchase.paymentStatus}
                  </Badge>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <span className="text-slate-400">Receiving Branch:</span>{" "}
                  <strong>{viewingPurchase.branch?.name || (effectiveBranch ? branches.find((b) => b.id === effectiveBranch)?.name : "Main Warehouse")}</strong>
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <span className="text-slate-400">Payment Method:</span>{" "}
                  <strong>{viewingPurchase.paymentMethod || "CASH"}</strong>
                </p>
              </div>
            </div>

            {/* Purchase Return / Debit Note Notice Banner if applicable */}
            {(Number(viewingPurchase.totalReturnedAmount || 0) > 0 || viewingPurchase.isPartialReturn) && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
                <div className="flex items-center gap-2.5">
                  <RotateCcw className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0" />
                  <div>
                    <p className="font-bold text-amber-900 dark:text-amber-200">
                      {language === "ur" ? "خریداری واپسی / ڈیبٹ نوٹ کا اندراج موجود ہے" : "Purchase Return / Debit Note Applied"}
                    </p>
                    <p className="text-[11px] text-amber-800/90 dark:text-amber-300">
                      {language === "ur"
                        ? "اس خریداری بل میں سے کچھ مال وینڈر کو واپس کیا جا چکا ہے۔ ذیل میں اصل وصول شدہ، واپسی، اور صاف موجود تعداد (Net Kept) الگ الگ درج ہے۔"
                        : "Merchandise from this bill was returned to vendor. Original inward, returned quantities, and net retained pieces kept in stock are itemized below."}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="warning" className="font-mono text-xs font-bold">
                    -Rs {formatMoney(viewingPurchase.totalReturnedAmount || 0)}
                  </Badge>
                </div>
              </div>
            )}

            {/* Items Tally Table */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Package className="h-4 w-4 text-indigo-500" />
                  <span>{t("Itemized Inward Stock Received", "اسٹاک وصولی تفصیلات")}</span>
                </h4>
                <span className="text-[11px] text-slate-400">
                  {viewingPurchase.items?.length || 0} Line Items
                </span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:bg-slate-800 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">#</th>
                      <th className="px-3 py-2.5">Product Description & SKU</th>
                      <th className="px-3 py-2.5 text-center">{t("Qty Inwarded", "اصل وصول")}</th>
                      <th className="px-3 py-2.5 text-center">{t("Returned", "واپسی")}</th>
                      <th className="px-3 py-2.5 text-center">{t("Net In Store", "صاف موجود")}</th>
                      <th className="px-3 py-2.5 text-right">{t("Unit Cost", "لاگت")}</th>
                      <th className="px-3 py-2.5 text-right">{t("Net Line Total", "خالص رقم")}</th>
                      <th className="px-3 py-2.5 text-center">{t("Stock Tally", "تصدیق")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                    {viewingPurchase.items && viewingPurchase.items.length > 0 ? (
                      viewingPurchase.items.map((it: any, idx: number) => {
                        const origQty = Number(it.quantity || 0);
                        const retQty = Number(it.returnedQuantity || 0);
                        const remQty =
                          it.remainingQuantity !== undefined
                            ? Number(it.remainingQuantity)
                            : Math.max(0, origQty - retQty);
                        const unitCost = Number(it.unitCost || 0);
                        const origLineTotal = Number(it.lineTotal || origQty * unitCost);
                        const netLineTotal = Math.max(0, remQty * unitCost);
                        const effectiveUom =
                          (it.uom || it.product?.uom || it.product?.unit || "").toUpperCase() || "PCS";

                        return (
                          <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                            <td className="px-3 py-2.5 text-center text-slate-400 font-medium">{idx + 1}</td>
                            <td className="px-3 py-2.5">
                              <p
                                className={`font-semibold ${
                                  remQty === 0
                                    ? "line-through text-slate-400 dark:text-slate-500"
                                    : "text-slate-900 dark:text-white"
                                }`}
                              >
                                {it.productName}
                              </p>
                              {it.sku && <p className="text-[10px] text-slate-400">SKU: {it.sku}</p>}
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                              {origQty.toLocaleString()}{" "}
                              <span className="text-[10px] uppercase text-slate-400">{effectiveUom}</span>
                            </td>
                            <td className="px-3 py-2.5 text-center tabular-nums">
                              {retQty > 0 ? (
                                <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900">
                                  -{retQty} {effectiveUom}
                                </span>
                              ) : (
                                <span className="text-slate-400 text-xs">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center tabular-nums">
                              <span
                                className={`inline-flex items-center gap-0.5 rounded px-2 py-0.5 text-xs font-bold border ${
                                  remQty === 0
                                    ? "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400"
                                    : "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                                }`}
                              >
                                {remQty.toLocaleString()} {effectiveUom}{" "}
                                {remQty > 0 ? (language === "ur" ? "موجود" : "kept") : (language === "ur" ? "مکمل واپس" : "0 kept")}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300 tabular-nums">
                              {formatMoney(unitCost)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold text-slate-900 dark:text-white tabular-nums">
                              {retQty > 0 ? (
                                <div>
                                  <div className="text-emerald-700 dark:text-emerald-300 font-bold">
                                    {formatMoney(netLineTotal)}
                                  </div>
                                  <div className="text-[10px] text-slate-400 line-through">
                                    {formatMoney(origLineTotal)}
                                  </div>
                                </div>
                              ) : (
                                formatMoney(origLineTotal)
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Verified</span>
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={8} className="py-6 text-center text-xs text-slate-400">
                          No line items recorded for this purchase.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {viewingPurchase.items && viewingPurchase.items.length > 0 && (
                    <tfoot className="bg-slate-50 font-semibold text-xs text-slate-700 dark:bg-slate-800/80 dark:text-slate-300 border-t-2 border-slate-200 dark:border-slate-700">
                      <tr>
                        <td colSpan={2} className="px-3 py-2 text-right uppercase tracking-wider font-bold">
                          {language === "ur" ? "کل تعداد (ٹوٹل پیسز):" : "Total Stock Tally:"}
                        </td>
                        <td className="px-3 py-2 text-center font-bold tabular-nums">
                          {viewingPurchase.items.reduce((s: number, it: any) => s + Number(it.quantity || 0), 0)}{" "}
                          <span className="text-[10px] text-slate-400 uppercase">IN</span>
                        </td>
                        <td className="px-3 py-2 text-center font-bold text-rose-600 tabular-nums">
                          -{viewingPurchase.items.reduce((s: number, it: any) => s + Number(it.returnedQuantity || 0), 0)}{" "}
                          <span className="text-[10px] text-rose-500 uppercase">RET</span>
                        </td>
                        <td className="px-3 py-2 text-center font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {viewingPurchase.items.reduce(
                            (s: number, it: any) =>
                              s +
                              (it.remainingQuantity !== undefined
                                ? Number(it.remainingQuantity)
                                : Math.max(0, Number(it.quantity || 0) - Number(it.returnedQuantity || 0))),
                            0
                          )}{" "}
                          <span className="text-[10px] text-emerald-600 uppercase">KEPT</span>
                        </td>
                        <td colSpan={3}></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* Financial Settlement Breakdown */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {Number(viewingPurchase.totalReturnedAmount || 0) > 0 ? (
                  <>
                    <div className="rounded-lg bg-white p-3 border border-slate-200/80 dark:bg-slate-900 dark:border-slate-800">
                      <p className="text-[11px] font-bold uppercase text-slate-400">
                        {t("Gross Purchase Bill", "اصل خریداری بل")}
                      </p>
                      <p className="mt-1 text-base font-bold text-slate-500 line-through tabular-nums">
                        {formatMoney(Number(viewingPurchase.totalAmount || 0))}
                      </p>
                      <p className="text-[11px] text-rose-600 font-semibold mt-0.5">
                        -Rs {formatMoney(Number(viewingPurchase.totalReturnedAmount || 0))} (واپسی / Ret)
                      </p>
                    </div>
                    <div className="rounded-lg bg-emerald-50/80 p-3 border border-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800">
                      <p className="text-[11px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
                        {t("Net Purchase Bill", "خالص خریداری بل (موجود مال)")}
                      </p>
                      <p className="mt-1 text-xl font-black text-emerald-900 dark:text-emerald-100 tabular-nums">
                        {formatMoney(
                          Math.max(
                            0,
                            Number(viewingPurchase.totalAmount || 0) -
                              Number(viewingPurchase.totalReturnedAmount || 0)
                          )
                        )}
                      </p>
                      <p className="text-[10px] text-emerald-700 dark:text-emerald-300 font-medium mt-0.5">
                        {language === "ur" ? "صرف رکھے ہوئے مال کا بل" : "Bill for retained stock only"}
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="rounded-lg bg-white p-3 border border-slate-200/80 dark:bg-slate-900 dark:border-slate-800">
                    <p className="text-[11px] font-bold uppercase text-slate-400">
                      {t("Total Purchase Bill", "کل خریداری")}
                    </p>
                    <p className="mt-1 text-xl font-black text-slate-900 dark:text-white tabular-nums">
                      {formatMoney(viewingPurchase.totalAmount)}
                    </p>
                  </div>
                )}
                <div className="rounded-lg bg-emerald-50 p-3 border border-emerald-200/80 dark:bg-emerald-950/30 dark:border-emerald-900/50">
                  <p className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                    {t("Amount Paid", "ادا شدہ رقم")}
                  </p>
                  <p className="mt-1 text-xl font-black text-emerald-900 dark:text-emerald-100 tabular-nums">
                    {formatMoney(viewingPurchase.paidAmount)}
                  </p>
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {viewingPurchase.paymentMethod || "CASH"}
                  </p>
                </div>
                <div className="rounded-lg bg-rose-50 p-3 border border-rose-200/80 dark:bg-rose-950/30 dark:border-rose-900/50">
                  <p className="text-[11px] font-bold uppercase text-rose-700 dark:text-rose-300">
                    {t("Remaining Balance", "واجب الادا")}
                  </p>
                  <p className="mt-1 text-xl font-black text-rose-900 dark:text-rose-100 tabular-nums">
                    {formatMoney(viewingPurchase.remainingAmount)}
                  </p>
                  <p className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 font-medium">
                    {Number(viewingPurchase.remainingAmount) === 0 ? "No balance due" : "Payable to supplier"}
                  </p>
                </div>
              </div>
              {viewingPurchase.notes && (
                <p className="mt-3 text-xs text-slate-500 italic bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <strong>Notes / Remarks:</strong> {viewingPurchase.notes}
                </p>
              )}
            </div>

            {/* Warehouse Tally / Sign-off Footer */}
            <div className="grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-800">
              <div className="rounded-lg border border-dashed border-slate-300 p-3 text-center dark:border-slate-700">
                <p className="font-semibold text-slate-700 dark:text-slate-300">Physical Stock Tallied By:</p>
                <p className="text-[11px] text-slate-400 mt-4 border-t border-slate-200 pt-1 dark:border-slate-700">
                  Store / Warehouse Incharge Signature
                </p>
              </div>
              <div className="rounded-lg border border-dashed border-slate-300 p-3 text-center dark:border-slate-700">
                <p className="font-semibold text-slate-700 dark:text-slate-300">Accounts & Ledger Verified By:</p>
                <p className="text-[11px] text-slate-400 mt-4 border-t border-slate-200 pt-1 dark:border-slate-700">
                  Manager / Finance Signature
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                disabled={viewingPurchase.isAllReturned || viewingPurchase.hasReturnableItems === false}
                onClick={() => {
                  const target = viewingPurchase;
                  setViewingPurchase(null);
                  handleOpenReturnModal(target);
                }}
                className="gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t("Return Items / Debit Note", "مال واپس کریں / ڈیبٹ نوٹ")}</span>
              </Button>
              <Button variant="secondary" onClick={() => setViewingPurchase(null)}>
                {t("Close", "بند کریں")}
              </Button>
              <Button variant="primary" onClick={() => printPurchaseSlip(viewingPurchase)} className="gap-1.5 shadow-sm">
                <Printer className="h-3.5 w-3.5" />
                <span>{t("Print Slip", "انوائس سلپ پرنٹ کریں")}</span>
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Edit Purchase Bill Modal */}
      {editingPurchase && (
        <Modal
          isOpen={!!editingPurchase}
          onClose={() => setEditingPurchase(null)}
          title={`Edit Purchase Bill #${editingPurchase.purchaseNumber}`}
        >
          <form onSubmit={handleSaveEdit} className="space-y-4">
            {/* Creator Attribution Info Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">{t("Original Creator", "بنایا گیا بذریعہ")}:</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {editingPurchase.createdByName || "System Admin"}
                </span>
              </div>
              {editingPurchase.isEdited && (
                <div className="mt-1 flex items-center justify-between text-amber-700 dark:text-amber-300">
                  <span>Previous Edit ({editingPurchase.editCount || 1}x):</span>
                  <span className="font-medium">
                    By {editingPurchase.updatedByName || "Staff"}
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Supplier Name
              </label>
              <Input
                value={editSupplierName}
                onChange={(e) => setEditSupplierName(e.target.value)}
                placeholder="Supplier Name"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Payment Status
                </label>
                <select
                  value={editPaymentStatus}
                  onChange={(e) => setEditPaymentStatus(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                  <option value="PAID">{t("PAID", "مکمل ادا")}</option>
                  <option value="PARTIAL">{t("PARTIAL", "جزوی ادا")}</option>
                  <option value="UNPAID">{t("UNPAID", "ادھار / واجب الادا")}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Paid Amount (Rs)
                </label>
                <Input
                  type="number"
                  step="0.01"
                  value={editPaidAmount}
                  onChange={(e) => setEditPaidAmount(Number(e.target.value) || 0)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Purchase Notes
              </label>
              <Input
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Additional notes / inward batch notes..."
              />
            </div>

            {/* Required Audit Reason */}
            <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 dark:border-amber-800 dark:bg-amber-950/40">
              <label className="block text-xs font-bold text-amber-900 dark:text-amber-200 mb-1">
                {t("Reason for Editing", "ترمیم کی وجہ")} *
              </label>
              <p className="text-[11px] text-amber-700 dark:text-amber-400 mb-1.5">
                This modification will be permanently logged in the software Audit Trail along with your name.
              </p>
              <textarea
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="e.g. Corrected invoice payment balance / adjusted notes..."
                rows={2}
                required
                className="w-full rounded-lg border border-amber-300 bg-white p-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 dark:bg-slate-900 dark:text-white dark:border-amber-700"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditingPurchase(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                isLoading={editSaving}
              >
                {t("Save Changes", "ترمیم محفوظ کریں")}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Purchase Return / Debit Note Modal */}
      {isReturnModalOpen && returnModalPurchase && (
        <PurchaseReturnModal
          isOpen={isReturnModalOpen}
          onClose={() => setIsReturnModalOpen(false)}
          purchase={returnModalPurchase}
          onSuccess={handleReturnSuccess}
        />
      )}
    </div>
  );
}
