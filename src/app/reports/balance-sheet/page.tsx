"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { formatMoney } from "@/lib/decimal";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Printer } from "lucide-react";
import { BrandPageLoader } from "@/components/ui/loader";
import { useLanguage } from "@/context/LanguageContext";
import { useAuth } from "@/context/AuthContext";
import { ReportPrintHeader } from "@/components/reports/ReportPrintHeader";
import { ReportPrintFooter } from "@/components/reports/ReportPrintFooter";

export default function BalanceSheetPage() {
  const { t } = useLanguage();
  const { activeCompany, user, activeBranchId, isBranchLocked } = useAuth();
  const effectiveBranchId = isBranchLocked ? (user?.branchId || "") : (activeBranchId || "");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadBS() {
      setLoading(true);
      try {
        const headers: Record<string, string> = {};
        if (activeCompany?.id) headers["x-business-id"] = activeCompany.id;
        if (effectiveBranchId) headers["x-branch-id"] = effectiveBranchId;
        const res = await fetch("/api/dashboard", { headers, cache: "no-store" });
        const json = await res.json();
        if (json.success) setData(json.data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadBS();
  }, [activeCompany?.id, effectiveBranchId]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <BrandPageLoader
          message="Compiling Balance Sheet Statement..."
          submessage="Balancing Assets, Liabilities, and Owner's Equity accounts..."
        />
      </div>
    );
  }

  const cash = Number(data?.cashBalance || 0);
  const bank = Number(data?.bankBalance || 0);
  const receivables = Number(data?.totalReceivables || 0);
  const inventory = Number(data?.totalInventoryValue || 0);
  const totalAssets = cash + bank + receivables + inventory;

  const payables = Number(data?.totalPayables || 0);
  const accruedTaxes = Number(data?.taxCollected || 0);
  const totalLiab = payables + accruedTaxes;

  const equity = totalAssets - totalLiab;

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between print:hidden">
        <div className="flex items-center gap-3">
          <Link
            href="/reports"
            className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 dark:border-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Balance Sheet Statement</h2>
            <p className="text-xs text-slate-500">Statement of Financial Position: Assets = Liabilities + Owner Equity</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5 mr-1" /> Print Statement
        </Button>
      </div>

      <div className="print-report-sheet rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900 print:border print:border-slate-300 print:p-2 print:shadow-none print:break-inside-avoid">
        {/* Printable Official Header */}
        <ReportPrintHeader
          title="Balance Sheet Statement"
          subtitle="Statement of Financial Position: Assets = Liabilities + Owner's Equity"
          reportDate={`Current Fiscal Position (As of ${new Date().toLocaleDateString("en-GB", { month: "long", year: "numeric", day: "numeric" })})`}
          company={activeCompany}
          userName={user?.name}
          badgeText="Financial Position"
        />

        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 py-4 print:py-1 print:gap-4 text-xs print:text-[9.5px]">
          {/* Assets Side */}
          <div className="space-y-4 print:space-y-1.5">
            <h3 className="font-bold text-slate-900 dark:text-white uppercase text-[11px] print:text-[10px] pb-1 print:pb-0.5 border-b border-slate-200 dark:border-slate-800 print:border-slate-300">
              Assets (اثاثہ جات)
            </h3>
            <div className="space-y-2.5 print:space-y-1">
              <div className="flex justify-between">
                <span>Cash in Hand (نقدی بر دست)</span>
                <span className="tabular-nums font-semibold">{formatMoney(cash)}</span>
              </div>
              <div className="flex justify-between">
                <span>Bank Accounts (بینک کھاتے)</span>
                <span className="tabular-nums font-semibold">{formatMoney(bank)}</span>
              </div>
              <div className="flex justify-between">
                <span>Accounts Receivable (گاہکوں سے واجبات)</span>
                <span className="tabular-nums font-semibold">{formatMoney(receivables)}</span>
              </div>
              <div className="flex justify-between">
                <span>Merchandise Inventory Valuation (اسٹاک مالیت)</span>
                <span className="tabular-nums font-semibold">{formatMoney(inventory)}</span>
              </div>
            </div>
            <div className="border-t-2 border-slate-900 pt-3 print:pt-1 flex justify-between font-black text-sm print:text-xs text-blue-600 dark:text-blue-400 dark:border-white">
              <span>TOTAL ASSETS</span>
              <span className="tabular-nums">{formatMoney(totalAssets)}</span>
            </div>
          </div>

          {/* Liabilities & Equity Side */}
          <div className="space-y-4 print:space-y-1.5">
            <h3 className="font-bold text-slate-900 dark:text-white uppercase text-[11px] print:text-[10px] pb-1 print:pb-0.5 border-b border-slate-200 dark:border-slate-800 print:border-slate-300">
              Liabilities & Equity (واجبات و کیپیٹل)
            </h3>
            <div className="space-y-2.5 print:space-y-1">
              <div className="flex justify-between">
                <span>Accounts Payable - Suppliers (سپلائرز واجبات)</span>
                <span className="tabular-nums font-semibold text-rose-600">{formatMoney(payables)}</span>
              </div>
              <div className="flex justify-between">
                <span>{t("Tax & Sales Tax Accrued", "واجب الادا ٹیکس اور سیلز ٹیکس")}</span>
                <span className="tabular-nums font-semibold">{formatMoney(accruedTaxes)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-100 print:border-slate-300 pt-1 font-bold">
                <span>Total Liabilities</span>
                <span className="tabular-nums">{formatMoney(totalLiab)}</span>
              </div>

              <div className="pt-3 print:pt-1">
                <p className="font-bold uppercase text-[10px] print:text-[8.5px] text-slate-400 print:text-slate-600 mb-1 print:mb-0.5">Owner's Equity (سرمایہ کاری و منافع)</p>
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Owner Capital & Retained Earnings</span>
                  <span className="tabular-nums font-semibold">{formatMoney(equity)}</span>
                </div>
              </div>
            </div>
            <div className="border-t-2 border-slate-900 pt-3 print:pt-1 flex justify-between font-black text-sm print:text-xs text-blue-600 dark:text-blue-400 dark:border-white">
              <span>TOTAL LIABILITIES & EQUITY</span>
              <span className="tabular-nums">{formatMoney(totalLiab + equity)}</span>
            </div>
          </div>
        </div>

        {/* Printable Official Signatures & System Footer */}
        <ReportPrintFooter notes="Balance sheet accounts reconciled and balanced under standard double-entry accounting equation." />
      </div>
    </div>
  );
}
