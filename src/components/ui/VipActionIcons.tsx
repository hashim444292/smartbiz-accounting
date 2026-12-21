"use client";

import React from "react";

export type VipActionIconKey =
  | "SALE_INVOICE"
  | "CUSTOMER_RECEIPT"
  | "CUSTOMERS_KHATA"
  | "PURCHASE_BILL"
  | "SUPPLIER_PAYMENT"
  | "SUPPLIER_PAYABLES"
  | "RECORD_EXPENSE"
  | "BANK_DEPOSIT"
  | "GENERAL_LEDGER"
  | "INVENTORY_STOCK"
  | "ADD_PRODUCT"
  | "FINANCIAL_REPORTS"
  | "BULK_IMPORT"
  | "FBR_HUB";

/**
 * Modern, multi-color duotone SVG icons designed for instant visual recognition
 * by non-technical shopkeepers and accountants.
 */
export function VipActionIcon({
  name,
  className = "h-12 w-12",
}: {
  name: VipActionIconKey;
  className?: string;
}) {
  switch (name) {
    case "SALE_INVOICE":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#ECFDF5" />
          <rect x="14" y="30" width="36" height="18" rx="4" fill="#10B981" />
          <rect x="18" y="14" width="28" height="20" rx="3" fill="#FFFFFF" stroke="#059669" strokeWidth="2.5" />
          <path d="M23 20H35M23 25H31" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="20" y="35" width="24" height="8" rx="2" fill="#D1FAE5" />
          <circle cx="46" cy="18" r="8" fill="#059669" />
          <path d="M46 14.5V21.5M42.5 18H49.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case "CUSTOMER_RECEIPT":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#EFF6FF" />
          <rect x="12" y="22" width="34" height="24" rx="5" fill="#2563EB" />
          <rect x="16" y="16" width="26" height="12" rx="3" fill="#34D399" stroke="#059669" strokeWidth="2" />
          <circle cx="29" cy="22" r="3.5" fill="#ECFDF5" />
          <path d="M36 34H48V40H36C34.3 40 33 38.7 33 37C33 35.3 34.3 34 36 34Z" fill="#93C5FD" />
          <circle cx="47" cy="17" r="8" fill="#10B981" />
          <path d="M47 13V20M44 17.5L47 20.5L50 17.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "CUSTOMERS_KHATA":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#F0F9FF" />
          <circle cx="27" cy="24" r="8" fill="#0284C7" />
          <path d="M14 46C14 38.8 19.8 34 27 34C34.2 34 40 38.8 40 46" fill="#38BDF8" />
          <rect x="37" y="18" width="14" height="20" rx="3" fill="#FFFFFF" stroke="#0284C7" strokeWidth="2.2" />
          <path d="M41 24H47M41 29H47M41 34H45" stroke="#0284C7" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case "PURCHASE_BILL":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#FAF5FF" />
          <path d="M14 18H20L24 38H44L48 24H22" stroke="#7C3AED" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="26" y="17" width="16" height="12" rx="2.5" fill="#C084FC" stroke="#7C3AED" strokeWidth="2" />
          <circle cx="26" cy="45" r="3.5" fill="#7C3AED" />
          <circle cx="42" cy="45" r="3.5" fill="#7C3AED" />
        </svg>
      );

    case "SUPPLIER_PAYMENT":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#FFF1F2" />
          <rect x="13" y="22" width="34" height="24" rx="5" fill="#E11D48" />
          <rect x="35" y="30" width="14" height="8" rx="3" fill="#FDA4AF" />
          <circle cx="39" cy="34" r="1.8" fill="#9F1239" />
          <circle cx="47" cy="18" r="8" fill="#F43F5E" />
          <path d="M47 21.5V14.5M44 17L47 14L50 17" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "SUPPLIER_PAYABLES":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#FFF7ED" />
          <rect x="12" y="21" width="26" height="18" rx="3" fill="#F97316" />
          <path d="M38 26H46L51 32V39H38V26Z" fill="#FB923C" stroke="#EA580C" strokeWidth="2" strokeLinejoin="round" />
          <rect x="41" y="29" width="6" height="4" rx="1" fill="#FFEDD5" />
          <circle cx="21" cy="42" r="4" fill="#1E293B" />
          <circle cx="44" cy="42" r="4" fill="#1E293B" />
          <path d="M18 27H32M18 32H28" stroke="#FFEDD5" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case "RECORD_EXPENSE":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#FFFBEB" />
          <rect x="16" y="14" width="24" height="34" rx="4" fill="#FFFFFF" stroke="#D97706" strokeWidth="2.5" />
          <rect x="20" y="19" width="16" height="6" rx="1.5" fill="#FDE68A" />
          <circle cx="22" cy="31" r="2" fill="#D97706" />
          <circle cx="28" cy="31" r="2" fill="#D97706" />
          <circle cx="34" cy="31" r="2" fill="#D97706" />
          <circle cx="22" cy="38" r="2" fill="#D97706" />
          <circle cx="28" cy="38" r="2" fill="#D97706" />
          <circle cx="45" cy="40" r="8" fill="#F59E0B" />
          <text x="45" y="43.5" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="bold">Rs</text>
        </svg>
      );

    case "BANK_DEPOSIT":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#F0FDFA" />
          <path d="M32 14L49 23H15L32 14Z" fill="#0D9488" />
          <rect x="18" y="25" width="5" height="16" rx="1" fill="#14B8A6" />
          <rect x="29.5" y="25" width="5" height="16" rx="1" fill="#14B8A6" />
          <rect x="41" y="25" width="5" height="16" rx="1" fill="#14B8A6" />
          <rect x="14" y="43" width="36" height="5" rx="2" fill="#0F766E" />
        </svg>
      );

    case "GENERAL_LEDGER":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#EEF2FF" />
          <rect x="16" y="14" width="32" height="36" rx="4" fill="#4F46E5" />
          <rect x="21" y="14" width="25" height="36" rx="2" fill="#FFFFFF" stroke="#4F46E5" strokeWidth="2" />
          <path d="M26 23H41M26 29H41M26 35H36" stroke="#6366F1" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="43" cy="41" r="7" fill="#4F46E5" />
          <path d="M40 41H46M43 38V44" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case "INVENTORY_STOCK":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#ECFEFF" />
          <rect x="15" y="31" width="15" height="15" rx="3" fill="#0891B2" />
          <rect x="34" y="31" width="15" height="15" rx="3" fill="#06B6D4" />
          <rect x="24" y="14" width="16" height="15" rx="3" fill="#22D3EE" stroke="#0E7490" strokeWidth="2" />
          <path d="M29 19H35M20 36H25M39 36H44" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case "ADD_PRODUCT":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#F5F3FF" />
          <path d="M18 18H34L47 31L33 45L20 32V18Z" fill="#8B5CF6" />
          <circle cx="25" cy="25" r="3" fill="#FFFFFF" />
          <circle cx="44" cy="42" r="9" fill="#10B981" />
          <path d="M44 38V46M40 42H48" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case "FINANCIAL_REPORTS":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#EFF6FF" />
          <rect x="14" y="14" width="36" height="36" rx="5" fill="#FFFFFF" stroke="#2563EB" strokeWidth="2.2" />
          <rect x="20" y="32" width="6" height="12" rx="2" fill="#60A5FA" />
          <rect x="29" y="25" width="6" height="19" rx="2" fill="#2563EB" />
          <rect x="38" y="20" width="6" height="24" rx="2" fill="#10B981" />
        </svg>
      );

    case "BULK_IMPORT":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#ECFDF5" />
          <rect x="16" y="14" width="32" height="36" rx="4" fill="#10B981" />
          <path d="M22 24H42M22 31H42M22 38H34" stroke="#D1FAE5" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="44" cy="42" r="8" fill="#047857" />
          <path d="M44 45.5V38.5M41 41L44 38L47 41" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "FBR_HUB":
      return (
        <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="6" width="52" height="52" rx="16" fill="#F5F3FF" />
          <path d="M32 13L47 19V31C47 40.5 40.5 48.2 32 51C23.5 48.2 17 40.5 17 31V19L32 13Z" fill="#7C3AED" />
          <path d="M26 32L30 36L39 27" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}
