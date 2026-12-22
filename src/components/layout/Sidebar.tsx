"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Receipt,
  ShoppingBag,
  Boxes,
  Users,
  Truck,
  Wallet,
  Coins,
  BookOpen,
  ShieldCheck,
  Package,
  UploadCloud,
  Sparkles,
  BarChart3,
  Building2,
  UserCheck,
  Settings,
  Store,
  History,
  ShoppingCart,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ExternalLink,
  Plus,
  KeyRound,
  Scale,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { smartFetch, useAutoSync } from "@/lib/clientCache";

interface NavItem {
  name: string;
  nameUrdu?: string;
  sublabel?: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  roles?: string[];
  moduleKey?: string;
  userPermKey?: string;
}

interface NavGroup {
  section: string;
  sectionUrdu?: string;
  items: NavItem[];
}

const TENANT_NAVIGATION_GROUPS: NavGroup[] = [
  {
    section: "OVERVIEW",
    sectionUrdu: "بنیادی جائزہ",
    items: [
      { name: "Executive Dashboard", nameUrdu: "مرکزی ڈیش بورڈ", href: "/", icon: LayoutDashboard },
    ],
  },
  {
    section: "DAILY OPERATIONS",
    sectionUrdu: "روزمرہ امور",
    items: [
      { name: "Sales & Invoices", nameUrdu: "سیلز اور انوائسز", href: "/sales", icon: Receipt, moduleKey: "sales", userPermKey: "sales" },
      { name: "POS Counter", nameUrdu: "پی او ایس کاؤنٹر", href: "/sales/create", icon: ShoppingCart, moduleKey: "pos", userPermKey: "pos" },
      { name: "Registered Customers", nameUrdu: "رجسٹرڈ کسٹمرز", href: "/customers", icon: Users, moduleKey: "sales", userPermKey: "customers" },
      { name: "Excel / CSV Bulk Upload", nameUrdu: "ایکسل بلک اپلوڈ", href: "/sales/import", icon: UploadCloud, moduleKey: "bulkImport", userPermKey: "sales" },
      { name: "Purchases & Bills", nameUrdu: "خریداری اور بلز", href: "/purchases", icon: ShoppingBag, moduleKey: "purchases", userPermKey: "purchases" },
      { name: "Cash & Payments", nameUrdu: "کیش اور ادائیگیاں", href: "/payments", icon: Wallet, moduleKey: "accounting", userPermKey: "payments" },
      { name: "Daily Expenses", nameUrdu: "روزمرہ کے اخراجات", href: "/expenses", icon: Coins, moduleKey: "accounting", userPermKey: "expenses" },
    ],
  },
  {
    section: "STOCK & ACCOUNTS",
    sectionUrdu: "اسٹاک اور کھاتہ",
    items: [
      { name: "Inventory & Stock", nameUrdu: "انونٹری اور اسٹاک", href: "/inventory", icon: Boxes, moduleKey: "inventory", userPermKey: "inventory" },
      { name: "Add Inventory", nameUrdu: "نئی انونٹری اندراج", href: "/products/create", icon: Plus, moduleKey: "inventory", userPermKey: "products" },
      { name: "Customers Ledger", nameUrdu: "کسٹمرز لیجر (وصولیاں)", href: "/customers", icon: Users, moduleKey: "sales", userPermKey: "customers" },
      { name: "Suppliers (Payables)", nameUrdu: "سپلائرز کھاتہ (واجبات)", href: "/suppliers", icon: Truck, moduleKey: "purchases", userPermKey: "suppliers" },
      { name: "Opening Balances", nameUrdu: "ابتدائی کھاتہ و کیپیٹل", href: "/accounting/opening-balances", icon: Scale, roles: ["SUPER_ADMIN", "ADMIN", "OWNER_ADMIN", "ACCOUNTANT"], moduleKey: "accounting", userPermKey: "accounting" },
      { name: "Products & Rates", nameUrdu: "پروڈکٹس اور ریٹس", href: "/products", icon: Package, moduleKey: "inventory", userPermKey: "products" },
    ],
  },
  {
    section: "REPORTS & TAX",
    sectionUrdu: "رپورٹس اور ٹیکس",
    items: [
      { name: "Closing & Reports", nameUrdu: "کھاتہ بندش و رپورٹس", href: "/reports", icon: BarChart3, roles: ["SUPER_ADMIN", "ADMIN", "OWNER_ADMIN", "ACCOUNTANT"], moduleKey: "reports", userPermKey: "reports" },
      { name: "Batch Costing & Loss", nameUrdu: "بیچ کاسٹنگ اور نقصان", href: "/reports/costing-profitability", icon: Scale, roles: ["SUPER_ADMIN", "ADMIN", "OWNER_ADMIN", "ACCOUNTANT"], moduleKey: "reports", userPermKey: "reports" },
      { name: "FBR POS Digital", nameUrdu: "ایف بی آر ڈیجیٹل", href: "/compliance/fbr", icon: ShieldCheck, badge: "FBR Live", moduleKey: "compliance", userPermKey: "compliance" },
      { name: "General Ledger", nameUrdu: "جنرل لیجر", href: "/accounting", icon: BookOpen, roles: ["SUPER_ADMIN", "ADMIN", "OWNER_ADMIN", "ACCOUNTANT"], moduleKey: "accounting", userPermKey: "accounting" },
      { name: "AI Invoice Reader", nameUrdu: "اے آئی انوائس اسکینر", href: "/ai-entry", icon: Sparkles, moduleKey: "aiEntry", userPermKey: "aiEntry" },
    ],
  },
  {
    section: "ORGANIZATION",
    sectionUrdu: "ادارہ اور ترتیبات",
    items: [
      { name: "Branches & Staff", nameUrdu: "برانچز اور اسٹاف", href: "/branches", icon: Store, roles: ["SUPER_ADMIN", "ADMIN", "OWNER_ADMIN"], userPermKey: "branches" },
      { name: "Activity Log", nameUrdu: "آڈٹ ٹریک لاگ", href: "/audit-logs", icon: History, roles: ["SUPER_ADMIN", "ADMIN", "OWNER_ADMIN", "ACCOUNTANT"], userPermKey: "accounting" },
      { name: "Settings & Defaults", nameUrdu: "کمپنی سیٹنگز", href: "/settings", icon: Settings, roles: ["SUPER_ADMIN", "ADMIN", "OWNER_ADMIN"] },
      { name: "My Profile & Password", nameUrdu: "پروفائل اور پاس ورڈ", href: "/profile", icon: KeyRound, roles: ["SUPER_ADMIN", "ADMIN", "OWNER_ADMIN", "ACCOUNTANT", "STAFF"] },
    ],
  },
];

const PLATFORM_ADMIN_GROUPS: NavGroup[] = [
  {
    section: "PLATFORM SAAS CONTROL",
    items: [
      { name: "Admin Dashboard", href: "/admin", icon: LayoutDashboard },
      { name: "Client Companies & MRR", href: "/admin/companies", icon: Building2 },
      { name: "Desktop Licenses", nameUrdu: "ڈیسک ٹاپ لائسنس", href: "/admin/licenses", icon: KeyRound },
      { name: "User Accounts & Roles", href: "/admin/users", icon: UserCheck },
      { name: "Activity Log", href: "/audit-logs", icon: History },
      { name: "Platform Settings & Audit", href: "/settings", icon: Settings },
    ],
  },
];

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function Sidebar({
  isOpen,
  onClose,
  isCollapsed: controlledCollapsed,
  onToggleCollapse: controlledToggle,
}: SidebarProps) {
  const pathname = usePathname();
  const { user, activeCompany, companies, isInspectingClient, inspectCompany, exitInspection } = useAuth();
  const { language } = useLanguage();
  const [internalCollapsed, setInternalCollapsed] = useState(false);

  const isCollapsed = controlledCollapsed !== undefined ? controlledCollapsed : internalCollapsed;

  // Read saved collapse state from localStorage if available (when uncontrolled)
  useEffect(() => {
    if (controlledCollapsed !== undefined) return;
    try {
      const saved = localStorage.getItem("sb_sidebar_collapsed");
      if (saved !== null) {
        setInternalCollapsed(saved === "true");
      }
    } catch {}
  }, [controlledCollapsed]);

  const toggleCollapse = () => {
    if (controlledToggle) {
      controlledToggle();
      return;
    }
    const nextState = !internalCollapsed;
    setInternalCollapsed(nextState);
    try {
      localStorage.setItem("sb_sidebar_collapsed", String(nextState));
      window.dispatchEvent(new Event("storage"));
    } catch {}
  };

  const userRole = user?.role || "STAFF";
  const isDesktop = typeof window !== "undefined" && Boolean((window as any).accounts360Desktop?.isDesktop);
  const isPlatformMode = !isDesktop && (userRole === "SUPER_ADMIN" || userRole === "ADMIN") && !isInspectingClient;
  const isFbrInvoicingOnly = activeCompany?.packageType === "FBR_INVOICING_ONLY";
  const isDigitalInvoicing =
    activeCompany?.integrationType === "DIGITAL_INVOICING" ||
    (activeCompany as any)?.fbrIntegrationType === "DIGITAL_INVOICING";

  // Stock & Accounts live totals (Inventory, Receivables, Payables)
  const [stockTotals, setStockTotals] = useState<{
    inventory: number;
    receivables: number;
    payables: number;
  } | null>(null);

  const fetchTotals = async (skipCache = false) => {
    if (isPlatformMode || isFbrInvoicingOnly) {
      setStockTotals(null);
      return;
    }
    try {
      const headers: Record<string, string> = {};
      if (activeCompany?.id) headers["x-business-id"] = activeCompany.id;
      const res = await smartFetch("/api/dashboard", {
        headers,
        ttlMs: skipCache ? 0 : 5000,
        skipCache,
      });
      if (res?.success && res?.data) {
        setStockTotals({
          inventory: Number(res.data.totalInventoryValue || 0),
          receivables: Number(res.data.totalReceivables || 0),
          payables: Number(res.data.totalPayables || 0),
        });
      }
    } catch {}
  };

  // Re-fetch whenever company changes or route changes
  useEffect(() => {
    fetchTotals(true);
  }, [activeCompany?.id, pathname, isPlatformMode, isFbrInvoicingOnly]);

  // Real-time auto-sync: fires on mutations (purchases, sales, payments, expenses) across tabs + focus + heartbeat
  useAutoSync(() => {
    fetchTotals(true);
  }, !isPlatformMode && !isFbrInvoicingOnly);

  const formatShortCurrency = (val: number) => {
    if (!val || isNaN(val)) return "0";
    if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
    if (Math.abs(val) >= 1_000) return `${(val / 1_000).toFixed(1)}k`;
    return Math.round(val).toLocaleString();
  };
  const isAccountingOnly =
    !isFbrInvoicingOnly &&
    (activeCompany?.packageType === "ACCOUNTING_ONLY" ||
      (activeCompany?.enabledModules && !activeCompany.enabledModules.includes("compliance")));

  const platformGroups: NavGroup[] = PLATFORM_ADMIN_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((item) => {
      // User accounts & credential management is for platform admins (SUPER_ADMIN and ADMIN)
      if (item.href === "/admin/users" && userRole !== "SUPER_ADMIN" && userRole !== "ADMIN") return false;
      return true;
    }),
  }));

  const currentGroups = isPlatformMode ? platformGroups : TENANT_NAVIGATION_GROUPS;

  const isItemActive = (href: string) => {
    if (href === "/" || href === "/admin") {
      return pathname === href;
    }
    const cleanHref = href.split("?")[0].split("#")[0];
    return pathname === cleanHref || pathname.startsWith(`${cleanHref}/`);
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-sm lg:hidden animate-in fade-in"
        />
      )}

      <aside
        aria-label="Sidebar Navigation"
        data-no-print
        className={`print:hidden fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-200/90 bg-white text-slate-700 shadow-subtle transition-all duration-300 ease-in-out dark:border-slate-800/90 dark:bg-[#111827] dark:text-slate-300 lg:sticky lg:top-0 lg:self-start lg:h-screen lg:shrink-0 lg:z-30 lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        } ${isCollapsed ? "w-20" : "w-64"}`}
      >
        {/* Brand Header */}
        <div className="flex h-16 items-center justify-between px-3.5 border-b border-slate-200/80 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40">
          <Link href={isPlatformMode ? "/admin" : "/"} className="flex items-center gap-2.5 overflow-hidden">
            {isCollapsed ? (
              <img
                src="/icons/icon-192.png"
                alt="Accounts360"
                className="h-9 w-9 shrink-0 rounded-xl object-contain bg-white p-0.5 shadow-xs border border-slate-200/80 dark:border-slate-700"
              />
            ) : (
              <div className="flex flex-col overflow-hidden">
                <div className="inline-flex items-center rounded-xl bg-white/95 px-2 py-1 shadow-2xs border border-slate-200/70 dark:border-slate-700/80 w-fit">
                  <img
                    src="/icons/logo-full.png"
                    alt="Accounts360"
                    className="h-7 w-auto object-contain"
                  />
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-0.5 pl-0.5 truncate">
                  {isPlatformMode ? "SaaS Multi-Tenant Admin" : isFbrInvoicingOnly ? "FBR Digital Invoicing & POS" : isAccountingOnly ? "Business Accounting" : "Accounting & FBR Suite"}
                </span>
              </div>
            )}
          </Link>

          {/* Mobile Close Button */}
          <button
            onClick={onClose}
            aria-label="Close sidebar"
            className="flex lg:hidden h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>

          {/* Desktop Collapse Toggle */}
          <button
            onClick={toggleCollapse}
            aria-label={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            className="hidden lg:flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-50 transition-colors dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-700"
          >
            {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {/* Support / Inspection Mode Callout */}
        {!isCollapsed && isInspectingClient && (
          <div className="p-3 bg-amber-50 border-b border-amber-200 text-xs dark:bg-amber-950/40 dark:border-amber-900">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                Support Inspection Mode
              </span>
              <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
            </div>
            <p className="font-bold text-slate-900 dark:text-white truncate">{activeCompany?.name}</p>
            <button
              onClick={exitInspection}
              className="mt-2 w-full flex items-center justify-center gap-1.5 py-1.5 px-2 bg-white hover:bg-amber-100/80 border border-amber-300 rounded-xl text-[11px] font-bold text-amber-900 transition shadow-2xs dark:bg-amber-900/60 dark:text-amber-200 dark:border-amber-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Return to Platform Admin</span>
            </button>
          </div>
        )}

        {/* Active Client Badge for normal tenant users */}
        {!isCollapsed && !isPlatformMode && !isInspectingClient && activeCompany && (
          <div className="px-3.5 py-2.5 bg-indigo-50/50 border-b border-indigo-100/70 dark:bg-indigo-950/25 dark:border-indigo-900/40 flex items-center justify-between">
            <div className="min-w-0 pr-2">
              <span className="text-[10px] uppercase font-bold tracking-wider text-indigo-600 dark:text-indigo-400 block">
                Active Client
              </span>
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {activeCompany.name}
              </p>
            </div>
            {!isAccountingOnly && activeCompany.defaultHsCode && (
              <span className="shrink-0 text-[10px] font-mono bg-white px-1.5 py-0.5 rounded-md text-indigo-700 border border-indigo-200 shadow-2xs dark:bg-slate-900 dark:text-indigo-300 dark:border-indigo-800">
                HS {activeCompany.defaultHsCode}
              </span>
            )}
          </div>
        )}

        {/* Scrollable Navigation */}
        <div className="flex-1 overflow-y-auto px-3 py-3.5 space-y-4 scrollbar-thin">
          {currentGroups.map((group) => {
            const filteredItems = group.items.filter((item) => {
              // 1. Company-level module gating
              if (item.moduleKey) {
                if (isAccountingOnly && item.moduleKey === "compliance") {
                  return false;
                }
                if (isFbrInvoicingOnly) {
                  // Hide duplicate Customers from STOCK & ACCOUNTS (already present in INVOICING & POS)
                  if (group.section.includes("STOCK") && item.href === "/customers") {
                    return false;
                  }
                  // Hide accounting ledgers, purchase bills, scanner, warehouse stock and suppliers
                  if (
                    item.moduleKey === "accounting" ||
                    item.moduleKey === "purchases" ||
                    item.moduleKey === "aiEntry" ||
                    item.href === "/inventory" ||
                    item.href === "/suppliers"
                  ) {
                    return false;
                  }
                  // Preserve Products Catalog (/products) and Add Product (/products/create) for invoicing items
                  if (item.href === "/products" || item.href === "/products/create") {
                    if (userRole !== "SUPER_ADMIN" && userRole !== "ADMIN" && user?.allowedModules && user.allowedModules.length > 0 && item.userPermKey) {
                      return user.allowedModules.includes(item.userPermKey);
                    }
                    return true;
                  }
                }
                if (activeCompany?.enabledModules && !activeCompany.enabledModules.includes(item.moduleKey)) {
                  return false;
                }
              }

              if (isFbrInvoicingOnly && item.href === "/audit-logs") {
                return false;
              }
              if (
                item.href === "/branches" &&
                !activeCompany?.canCreateBranches &&
                userRole !== "SUPER_ADMIN" &&
                userRole !== "ADMIN"
              ) {
                return false;
              }

              // 2. User-level granular module permissions (Decisive when defined)
              if (userRole !== "SUPER_ADMIN" && userRole !== "ADMIN" && user?.allowedModules && user.allowedModules.length > 0) {
                if (item.userPermKey) {
                  return user.allowedModules.includes(item.userPermKey);
                }
                // Items without userPermKey (e.g. Settings, Dashboard) fall back to role requirement
                if (item.roles && !item.roles.includes(userRole)) {
                  return false;
                }
                return true;
              }

              // 3. Fallback standard system role filter (if no granular user permissions are set)
              if (item.roles && userRole !== "SUPER_ADMIN" && userRole !== "ADMIN" && !item.roles.includes(userRole)) {
                return false;
              }

              return true;
            });

            if (filteredItems.length === 0) return null;

            const sectionTitle = language === "ur"
              ? (isFbrInvoicingOnly && group.section.includes("REPORTS")
                  ? "سیلز رپورٹس و ڈاؤنلوڈ"
                  : isFbrInvoicingOnly && group.section.includes("DAILY")
                  ? "انوائسنگ و بلنگ"
                  : isFbrInvoicingOnly && group.section.includes("STOCK")
                  ? "پروڈکٹس کیٹلاگ"
                  : group.sectionUrdu || group.section)
              : (isFbrInvoicingOnly && group.section.includes("REPORTS")
                  ? "REPORTS & FBR"
                  : isFbrInvoicingOnly && group.section.includes("DAILY")
                  ? "INVOICING & POS"
                  : isFbrInvoicingOnly && group.section.includes("STOCK")
                  ? "PRODUCTS & CATALOG"
                  : group.section.includes("REPORTS & TAX") && isAccountingOnly
                  ? "REPORTS & LEDGER"
                  : group.section);

            return (
              <div key={group.section} className="space-y-1">
                {/* Section Header */}
                {!isCollapsed ? (
                  <h3 className="px-2.5 text-[10px] font-bold tracking-wider text-slate-400 dark:text-slate-500 uppercase">
                    {sectionTitle}
                  </h3>
                ) : (
                  <div className="my-2 border-t border-slate-200 dark:border-slate-800 mx-2" />
                )}

                {/* Stock & Accounts Totals Summary Pill Widget */}
                {group.section === "STOCK & ACCOUNTS" && !isCollapsed && stockTotals && (
                  <div className="mx-1 my-1.5 p-2 rounded-xl bg-slate-100/70 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 text-[10px] space-y-1">
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span className="font-medium">📦 Inventory:</span>
                      <span className="font-bold text-indigo-700 dark:text-indigo-400 font-mono">
                        Rs {formatShortCurrency(stockTotals.inventory)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span className="font-medium">📥 Receivables:</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                        Rs {formatShortCurrency(stockTotals.receivables)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span className="font-medium">📤 Payables:</span>
                      <span className="font-bold text-rose-600 dark:text-rose-400 font-mono">
                        Rs {formatShortCurrency(stockTotals.payables)}
                      </span>
                    </div>
                  </div>
                )}

                {/* Items */}
                <div className="space-y-0.5">
                  {filteredItems.map((item) => {
                    const active = isItemActive(item.href);
                    const Icon = item.icon;
                    const displayName = language === "ur"
                      ? (isFbrInvoicingOnly && item.href === "/reports"
                          ? "سیلز رپورٹس و ڈاؤنلوڈ"
                          : isDigitalInvoicing && item.href === "/customers"
                          ? "رجسٹرڈ خریدار (DI)"
                          : isFbrInvoicingOnly && item.href === "/products"
                          ? "پروڈکٹس کیٹلاگ"
                          : isFbrInvoicingOnly && item.href === "/products/create"
                          ? "+ نیا پروڈکٹ شامل کریں"
                          : isAccountingOnly && item.href === "/sales/create"
                          ? "نئی سیل انوائس"
                          : (item.nameUrdu || item.name))
                      : (isFbrInvoicingOnly && item.href === "/reports"
                          ? "Sales Reports & Downloads"
                          : isDigitalInvoicing && item.href === "/customers"
                          ? "Registered Buyers (DI)"
                          : isFbrInvoicingOnly && item.href === "/products"
                          ? "Products & Rates"
                          : isFbrInvoicingOnly && item.href === "/products/create"
                          ? "+ Add Product"
                          : isAccountingOnly && item.href === "/sales/create"
                          ? "Create Sale Invoice"
                          : item.name);

                    let itemBadge = item.badge;
                    if (!itemBadge && stockTotals) {
                      if (item.href === "/inventory") {
                        itemBadge = `Rs ${formatShortCurrency(stockTotals.inventory)}`;
                      } else if (item.href === "/customers") {
                        itemBadge = `Rs ${formatShortCurrency(stockTotals.receivables)}`;
                      } else if (item.href === "/suppliers") {
                        itemBadge = `Rs ${formatShortCurrency(stockTotals.payables)}`;
                      }
                    }

                    return (
                      <Link
                        key={item.name}
                        href={item.href}
                        onClick={onClose}
                        title={isCollapsed ? displayName : undefined}
                        className={`group relative flex items-center gap-3 rounded-xl px-2.5 py-2 text-xs font-semibold transition-all ${
                          active
                            ? "bg-indigo-50/90 text-indigo-700 font-bold border border-indigo-100/90 shadow-2xs dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                        } ${isCollapsed ? "justify-center px-0" : ""}`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 transition-colors ${
                            active
                              ? "text-indigo-600 dark:text-indigo-400"
                              : "text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300"
                          }`}
                        />
                        {!isCollapsed && (
                          <div className="flex flex-col min-w-0 flex-1 leading-snug text-left">
                            <span className="truncate tracking-tight font-semibold">
                              {displayName}
                            </span>
                          </div>
                        )}
                        {!isCollapsed && itemBadge && (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold tracking-wider font-mono ${
                              active
                                ? "bg-indigo-600 text-white dark:bg-indigo-500"
                                : item.href === "/customers"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                                : item.href === "/suppliers"
                                ? "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800"
                                : "bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800"
                            }`}
                          >
                            {itemBadge}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Quick Inspection Section when in Super Admin Platform mode */}
          {isPlatformMode && !isCollapsed && (
            <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between px-2.5 mb-1">
                <h3 className="text-[10px] font-bold tracking-wider text-slate-400 dark:text-slate-500 uppercase">
                  Inspect Tenant Workspace
                </h3>
                <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.2 rounded dark:bg-indigo-950/60 dark:text-indigo-300">
                  {companies.length}
                </span>
              </div>
              <div className="space-y-0.5">
                {companies.map((comp) => (
                  <button
                    key={comp.id}
                    onClick={async () => {
                      await inspectCompany(comp.id);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left text-xs font-medium text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition"
                  >
                    <span className="truncate pr-2">{comp.name}</span>
                    <ExternalLink className="h-3 w-3 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer info */}
        <div className="p-3 border-t border-slate-200/80 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/40">
          {!isCollapsed ? (
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {isPlatformMode
                    ? "SaaS Multi-Tenant"
                    : isAccountingOnly
                      ? "Accounting Active"
                      : activeCompany?.integrationType === "DIGITAL_INVOICING"
                        ? "FBR Digital Invoicing"
                        : "FBR POS Live"}
                </span>
              </div>
              <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">v3.2</span>
            </div>
          ) : (
            <div className="flex justify-center">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" title="Live" />
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
