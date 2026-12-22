"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { formatMoney } from "@/lib/decimal";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { ArrowLeft, Printer, CalendarRange, TrendingUp, ShoppingBag, Receipt } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { BrandPageLoader } from "@/components/ui/loader";
import { useAuth } from "@/context/AuthContext";
import { ReportPrintHeader } from "@/components/reports/ReportPrintHeader";
import { ReportPrintFooter } from "@/components/reports/ReportPrintFooter";

export default function WeeklyReportPage() {
  const { activeCompany, user, activeBranchId, isBranchLocked } = useAuth();
  const effectiveBranchId = isBranchLocked ? (user?.branchId || "") : (activeBranchId || "");
  const [weeklyTrend, setWeeklyTrend] = useState<any[]>([]);
  const [weeklySales, setWeeklySales] = useState<number>(0);
  const [weeklyPurchases, setWeeklyPurchases] = useState<number>(0);
  const [weeklyExpenses, setWeeklyExpenses] = useState<number>(0);
  const [invoiceCount, setInvoiceCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadWeeklyData() {
      setLoading(true);
      try {
        const headers: Record<string, string> = {};
        if (activeCompany?.id) headers["x-business-id"] = activeCompany.id;
        if (effectiveBranchId) headers["x-branch-id"] = effectiveBranchId;

        const [salesRes, purchasesRes, expensesRes] = await Promise.all([
          fetch("/api/sales", { headers }).then((r) => r.json()).catch(() => ({ data: [] })),
          fetch("/api/purchases", { headers }).then((r) => r.json()).catch(() => ({ data: [] })),
          fetch("/api/expenses", { headers }).then((r) => r.json()).catch(() => ({ data: [] })),
        ]);

        const salesList = Array.isArray(salesRes?.data) ? salesRes.data : [];
        const purchasesList = Array.isArray(purchasesRes?.data) ? purchasesRes.data : [];
        const expensesList = Array.isArray(expensesRes?.data?.expenses)
          ? expensesRes.data.expenses
          : Array.isArray(expensesRes?.data)
            ? expensesRes.data
            : [];

        // Build 7-day slots (last 7 days from today, using local calendar dates)
        const toLocalDateStr = (dt: Date) =>
          `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
        const daysMap: Record<string, { day: string; dateStr: string; sales: number; purchases: number; expenses: number }> = {};
        const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        const today = new Date();

        for (let i = 6; i >= 0; i--) {
          const d = new Date(today);
          d.setDate(today.getDate() - i);
          const dateStr = toLocalDateStr(d);
          const dayLabel = `${dayNames[d.getDay()]} (${d.getDate()}/${d.getMonth() + 1})`;
          daysMap[dateStr] = { day: dayLabel, dateStr, sales: 0, purchases: 0, expenses: 0 };
        }

        let totSales = 0;
        let totPurchases = 0;
        let totExpenses = 0;
        let invCount = 0;

        salesList.forEach((s: any) => {
          if (s.status === "CANCELLED" || s.status === "DRAFT") return;
          const sDate = toLocalDateStr(s.date ? new Date(s.date) : new Date());
          if (daysMap[sDate]) {
            const amt = Number(s.totalAmount || 0);
            daysMap[sDate].sales += amt;
            totSales += amt;
            invCount++;
          }
        });

        purchasesList.forEach((p: any) => {
          const pDate = (p.date ? new Date(p.date) : new Date()).toISOString().slice(0, 10);
          if (daysMap[pDate]) {
            const amt = Number(p.totalAmount || 0);
            daysMap[pDate].purchases += amt;
            totPurchases += amt;
          }
        });

        expensesList.forEach((e: any) => {
          const eDate = (e.date ? new Date(e.date) : new Date()).toISOString().slice(0, 10);
          if (daysMap[eDate]) {
            const amt = Number(e.amount || 0);
            daysMap[eDate].expenses += amt;
            totExpenses += amt;
          }
        });

        setWeeklyTrend(Object.values(daysMap));
        setWeeklySales(totSales);
        setWeeklyPurchases(totPurchases);
        setWeeklyExpenses(totExpenses);
        setInvoiceCount(invCount);
      } catch (err) {
        console.error("Failed to load weekly trends:", err);
      } finally {
        setLoading(false);
      }
    }
    loadWeeklyData();
  }, [activeCompany?.id]);

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto space-y-6">
        <BrandPageLoader
          message="Loading Weekly Performance Summary..."
          submessage="Aggregating 7-day revenue trends, day-by-day sales velocity, and inventory movement..."
        />
      </div>
    );
  }

  const estimatedProfit = Math.max(0, weeklySales - weeklyPurchases - weeklyExpenses);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between print:hidden">
        <div className="flex items-center gap-3">
          <Link
            href="/reports"
            className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 dark:border-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Weekly Business Summary</h2>
            <p className="text-xs text-slate-500">Day-by-day 7-day turnover, purchases, cash flow, and rankings</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5 mr-1" /> Print Report
          </Button>
        </div>
      </div>

      {/* Printable Report Container */}
      <div className="print-report-sheet space-y-6 print:space-y-2">
        {/* Printable Official Header */}
        <ReportPrintHeader
          title="Weekly Business Performance Report"
          subtitle="7-Day Turnover, Stock Inward, Overhead & Net Operating Margin"
          reportDate={`Last 7 Days (Ending ${new Date().toLocaleDateString("en-GB")})`}
          company={activeCompany}
          userName={user?.name}
          badgeText="7-Day Operational Audit"
        />

        {/* Key Metrics Cards */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 print:border print:border-slate-300 print:p-1.5 print:shadow-none print:break-inside-avoid">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs print:gap-1.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900 print:bg-transparent print:border print:border-slate-200 print:p-1">
              <p className="text-slate-400 uppercase font-bold text-[10px] print:text-[8px] print:text-slate-600">Weekly Turnover (Sales)</p>
              <p className="text-lg font-bold text-blue-600 mt-1 tabular-nums print:text-xs print:mt-0">{formatMoney(weeklySales)}</p>
              <span className="text-[10px] text-slate-500 block mt-0.5 print:text-[8px]">{invoiceCount} invoices issued</span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900 print:bg-transparent print:border print:border-slate-200 print:p-1">
              <p className="text-slate-400 uppercase font-bold text-[10px] print:text-[8px] print:text-slate-600">Weekly Purchases</p>
              <p className="text-lg font-bold text-indigo-600 mt-1 tabular-nums print:text-xs print:mt-0">{formatMoney(weeklyPurchases)}</p>
              <span className="text-[10px] text-slate-500 block mt-0.5 print:text-[8px]">Inventory restocking</span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900 print:bg-transparent print:border print:border-slate-200 print:p-1">
              <p className="text-slate-400 uppercase font-bold text-[10px] print:text-[8px] print:text-slate-600">Weekly Overhead (Expenses)</p>
              <p className="text-lg font-bold text-rose-600 mt-1 tabular-nums print:text-xs print:mt-0">{formatMoney(weeklyExpenses)}</p>
              <span className="text-[10px] text-slate-500 block mt-0.5 print:text-[8px]">Operating utilities</span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900 print:bg-transparent print:border print:border-slate-200 print:p-1">
              <p className="text-slate-400 uppercase font-bold text-[10px] print:text-[8px] print:text-slate-600">Net Surplus / Margins</p>
              <p className={`text-lg font-bold mt-1 tabular-nums print:text-xs print:mt-0 ${estimatedProfit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                {formatMoney(estimatedProfit)}
              </p>
              <span className="text-[10px] text-emerald-600 block mt-0.5 print:text-[8px]">Turnover net margin</span>
            </div>
          </div>
        </div>

        {/* Day-by-Day 7-Day Performance List */}
        <Card className="print:border print:border-slate-300 print:shadow-none print:break-inside-avoid print:p-1.5">
          <CardHeader className="pb-3 print:pb-1 print:border-b print:border-slate-300">
            <CardTitle className="text-base font-bold print:text-xs">Day-by-Day 7-Day Operational Register (روزانہ ہفتہ وار فہرست)</CardTitle>
            <p className="text-[11px] text-slate-500 mt-0.5 print:text-[8.5px] print:mt-0">Itemized daily comparison of turnover, inward stock procurement, overheads and cash margins</p>
          </CardHeader>
          <CardContent className="print:p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse print:text-[9.5px]">
                <thead className="border-b text-[10px] font-bold uppercase text-slate-400 print:text-black print:border-slate-400">
                  <tr>
                    <th className="pb-2 print:pb-1">Day & Date</th>
                    <th className="pb-2 print:pb-1 text-right">Sales Turnover</th>
                    <th className="pb-2 print:pb-1 text-right">Stock Inflow (Purchases)</th>
                    <th className="pb-2 print:pb-1 text-right">Expenses (Overheads)</th>
                    <th className="pb-2 print:pb-1 text-right">Net Operating Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-slate-200">
                  {weeklyTrend.map((d: any, idx: number) => {
                    const net = d.sales - d.purchases - d.expenses;
                    return (
                      <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50">
                        <td className="py-2.5 print:py-1 font-semibold text-slate-900 dark:text-white font-mono">{d.day}</td>
                        <td className="py-2.5 print:py-1 text-right font-bold text-blue-600 tabular-nums">{formatMoney(d.sales)}</td>
                        <td className="py-2.5 print:py-1 text-right font-bold text-indigo-600 tabular-nums">{formatMoney(d.purchases)}</td>
                        <td className="py-2.5 print:py-1 text-right font-bold text-rose-600 tabular-nums">-{formatMoney(d.expenses)}</td>
                        <td className={`py-2.5 print:py-1 text-right font-black tabular-nums ${net >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                          {formatMoney(net)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-slate-900 text-[11px] font-bold text-slate-900 bg-slate-50/70 print:bg-transparent">
                  <tr>
                    <td className="py-2 print:py-1 px-1 font-mono font-bold">7-DAY CUMULATIVE TOTALS</td>
                    <td className="py-2 print:py-1 text-right font-black text-blue-700 tabular-nums">{formatMoney(weeklySales)}</td>
                    <td className="py-2 print:py-1 text-right font-black text-indigo-700 tabular-nums">{formatMoney(weeklyPurchases)}</td>
                    <td className="py-2 print:py-1 text-right font-black text-rose-700 tabular-nums">-{formatMoney(weeklyExpenses)}</td>
                    <td className={`py-2 print:py-1 text-right font-black tabular-nums ${estimatedProfit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                      {formatMoney(estimatedProfit)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* Weekly Chart (Hidden on print to avoid broken graph rendering) */}
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle>Daily Turnover & Outflow for Past 7 Days</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyTrend} margin={{ top: 10, right: 10, left: 10, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="day" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip
                    formatter={(val: any) => [formatMoney(val), "Amount"]}
                    contentStyle={{ backgroundColor: "#0f172a", border: "none", borderRadius: "8px", color: "#fff", fontSize: "12px" }}
                  />
                  <Bar dataKey="sales" name="Sales Revenue" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="purchases" name="Stock Inflow" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expenses" name="Overheads" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Printable Official Signatures & System Footer */}
        <ReportPrintFooter notes="Weekly performance report compiled across sales registers, inventory inward stock, and operational expenses." />
      </div>
    </div>
  );
}
