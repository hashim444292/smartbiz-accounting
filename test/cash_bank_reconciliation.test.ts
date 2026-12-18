import { describe, it, expect } from "vitest";
import { calculateCashBankSummary, storeReconcileCashBankBalances } from "@/lib/cashBankHelper";
import { fallbackStore } from "@/lib/fallbackStore";

describe("Cash & Bank Auto-Reconciliation Engine", () => {
  it("should accurately compute opening balance, net movement, and closing balance", () => {
    const mockAccounts = [
      { id: "acc-cash-1", name: "Cash in Hand", type: "CASH", balance: 1901900 },
      { id: "acc-bank-1", name: "Main Bank Account", type: "BANK", balance: 762000 },
    ];

    const mockOpeningJournal = {
      lines: [
        { accountCode: "1010", debit: 1901900, credit: 0 },
        { accountCode: "1020", debit: 762000, credit: 0 },
      ],
    };

    const mockPayments = [
      // Receipts (+910,000)
      { id: "pay-1", type: "RECEIPT", amount: 140000, accountId: "acc-cash-1" },
      { id: "pay-2", type: "RECEIPT", amount: 300000, accountId: "acc-cash-1" },
      { id: "pay-3", type: "RECEIPT", amount: 270000, accountId: "acc-cash-1" },
      { id: "pay-4", type: "RECEIPT", amount: 200000, accountId: "acc-cash-1" },
      // Disbursements (-1,198,900)
      { id: "pay-5", type: "DISBURSEMENT", amount: 100000, accountId: "acc-cash-1" },
      { id: "pay-6", type: "DISBURSEMENT", amount: 200000, accountId: "acc-cash-1" },
      { id: "pay-7", type: "DISBURSEMENT", amount: 227500, accountId: "acc-bank-1" },
      { id: "pay-8", type: "DISBURSEMENT", amount: 250000, accountId: "acc-cash-1" },
      { id: "pay-9", type: "DISBURSEMENT", amount: 250000, accountId: "acc-cash-1" },
      { id: "pay-10", type: "DISBURSEMENT", amount: 171400, accountId: "acc-cash-1" },
    ];

    const result = calculateCashBankSummary(mockAccounts, mockPayments, mockOpeningJournal);

    // 1. Opening liquid funds
    expect(result.openingCash).toBe(1901900);
    expect(result.openingBank).toBe(762000);
    expect(result.openingTotal).toBe(2663900);

    // 2. Operational receipts and disbursements
    expect(result.totalReceipts).toBe(910000);
    expect(result.totalDisbursements).toBe(1198900);

    // 3. Net movement is -288,900
    expect(result.netMovement).toBe(-288900);

    // 4. Adjusted Closing Total must be exactly openingTotal + netMovement = 2,375,000
    expect(result.closingTotal).toBe(2375000);

    // 5. Individual account closing balances
    // Cash: 1,901,900 + 910,000 - 971,400 = 1,840,500
    expect(result.closingCash).toBe(1840500);
    // Bank: 762,000 - 227,500 = 534,500
    expect(result.closingBank).toBe(534500);

    // Sum of individual closing balances equals closingTotal
    expect(result.closingCash + result.closingBank).toBe(2375000);
  });

  it("should handle contra deposit from cash to bank accurately", () => {
    const mockAccounts = [
      { id: "cash-1", name: "Cash in Hand", type: "CASH", balance: 500000 },
      { id: "bank-1", name: "Bank Account", type: "BANK", balance: 500000 },
    ];

    const mockPayments = [
      { id: "contra-1", type: "CONTRA", amount: 100000, accountId: "cash-1", targetAccountId: "bank-1" },
    ];

    const result = calculateCashBankSummary(mockAccounts, mockPayments);

    expect(result.closingCash).toBe(400000);
    expect(result.closingBank).toBe(600000);
    expect(result.closingTotal).toBe(1000000);
  });

  it("should accurately deduct operating expenses from cash and bank closing balances", () => {
    const mockAccounts = [
      { id: "cash-1", name: "Cash in Hand", type: "CASH", balance: 1901900 },
      { id: "bank-1", name: "Main Bank Account", type: "BANK", balance: 762000 },
    ];

    const mockOpeningJournal = {
      lines: [
        { accountCode: "1010", debit: 1901900, credit: 0 },
        { accountCode: "1020", debit: 762000, credit: 0 },
      ],
    };

    const mockPayments = [
      { id: "pay-1", type: "RECEIPT", amount: 455050, accountId: "cash-1" },
      { id: "pay-2", type: "RECEIPT", amount: 800000, accountId: "bank-1" },
      { id: "pay-3", type: "DISBURSEMENT", amount: 866450, accountId: "cash-1" },
      { id: "pay-4", type: "DISBURSEMENT", amount: 832450, accountId: "bank-1" },
    ];

    const mockExpenses = [
      { id: "exp-1", amount: 100000, paymentMethod: "CASH", accountId: "cash-1" },
      { id: "exp-2", amount: 57000, paymentMethod: "CASH", accountId: "cash-1" },
      { id: "exp-3", amount: 79700, paymentMethod: "CASH", accountId: "cash-1" },
    ];

    const result = calculateCashBankSummary(mockAccounts, mockPayments, mockOpeningJournal, mockExpenses);

    // Total expenses: 100k + 57k + 79.7k = 236,700
    expect(result.totalExpenses).toBe(236700);

    // Without expenses, cash was 1,901,900 + 455,050 - 866,450 = 1,490,500
    // With expenses deducted: 1,490,500 - 236,700 = 1,253,800
    expect(result.closingCash).toBe(1253800);

    // Bank: 762,000 + 800,000 - 832,450 = 729,550
    expect(result.closingBank).toBe(729550);

    // Net movement: (455050 + 800000) - (866450 + 832450) - 236700 = -680550
    expect(result.netMovement).toBe(-680550);
    expect(result.closingTotal).toBe(result.openingTotal + result.netMovement);
  });

  it("should remain 100% idempotent on repeated reconciliations when no opening journal exists", async () => {
    const { fallbackStore } = await import("@/lib/fallbackStore");
    const bizId = "biz-idempotent-test";
    fallbackStore.cashBankAccounts.push({
      id: "cb-idem-1",
      businessId: bizId,
      name: "Cash Drawer",
      type: "CASH",
      balance: 500000,
    });
    fallbackStore.payments.push({
      id: "pay-idem-1",
      businessId: bizId,
      type: "RECEIPT",
      amount: 562500,
      accountId: "cb-idem-1",
    });

    const summary1 = storeReconcileCashBankBalances(bizId);
    const summary2 = storeReconcileCashBankBalances(bizId);
    const summary3 = storeReconcileCashBankBalances(bizId);

    expect(summary1.closingCash).toBe(562500);
    expect(summary2.closingCash).toBe(562500);
    expect(summary3.closingCash).toBe(562500);
  });
});
