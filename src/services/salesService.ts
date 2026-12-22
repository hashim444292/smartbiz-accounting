import { prisma } from "@/lib/prisma";
import { Decimal, round2, round4, toDecimal, calculateLineTotal } from "@/lib/decimal";
import { PaymentStatus, TransactionStatus, Prisma } from "@prisma/client";
import { recordStockMovement } from "./inventoryService";
import { createJournalEntry, assertPeriodOpen } from "./accountingService";
import { createSafeAuditLog } from "@/lib/auditHelper";

export interface SaleItemInput {
  productId?: string;
  productName?: string;
  sku?: string;
  quantity: Decimal.Value;
  unitPrice: Decimal.Value;
  discount?: Decimal.Value;
  discount2?: Decimal.Value;
  taxRate?: Decimal.Value;
  taxAmount?: Decimal.Value;
  extraTax?: Decimal.Value;
  hsCode?: string;
  uom?: string;
  productRemarks?: string;
  sroSchedule?: string;
  sroItem?: string;
}

export interface CreateSaleInput {
  businessId: string;
  invoiceNumber?: string;
  date?: Date | string;
  customerId?: string | null;
  customerName: string;
  customerNtn?: string;
  customerCnic?: string;
  customerPhone?: string;
  scenario?: string;
  items: SaleItemInput[];
  overallDiscount?: Decimal.Value;
  discount2?: Decimal.Value;
  paidAmount?: Decimal.Value;
  paymentMethod?: string;
  dueDate?: Date | string | null;
  accountId?: string | null;
  notes?: string;
  createdById?: string;
  createdByName?: string;
  salesTax?: Decimal.Value;
  furtherTax?: Decimal.Value;
  extraTax?: Decimal.Value;
  advanceIncomeTax?: Decimal.Value;
  posFee?: Decimal.Value;
  fbrStatus?: string;
  fbrInvoiceNumber?: string;
  fbrQrCode?: string;
  fbrMeta?: any;
}

/**
 * Generates the next sequential invoice number
 */
export async function getNextInvoiceNumber(
  tx: Prisma.TransactionClient,
  businessId: string,
  prefix = "INV-"
): Promise<string> {
  const year = new Date().getFullYear();
  const searchPrefix = `${prefix}${year}-`;

  const existing = await tx.sale.findMany({
    where: {
      businessId,
      invoiceNumber: { startsWith: searchPrefix },
    },
    select: { invoiceNumber: true },
    orderBy: { invoiceNumber: "desc" },
    take: 50,
  });

  let maxSeq = 0;
  for (const item of existing) {
    const parts = item.invoiceNumber.split("-");
    const last = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(last) && last > maxSeq) {
      maxSeq = last;
    }
  }

  let nextSeq = maxSeq + 1;
  let candidate = `${searchPrefix}${String(nextSeq).padStart(5, "0")}`;

  while (
    await tx.sale.findFirst({
      where: {
        businessId,
        invoiceNumber: candidate,
      },
      select: { id: true },
    })
  ) {
    nextSeq++;
    candidate = `${searchPrefix}${String(nextSeq).padStart(5, "0")}`;
  }

  return candidate;
}

/**
 * Creates and posts a Sale transaction atomically with inventory stock deduction,
 * customer ledger update, cash/bank update, balanced journal entries, and audit logging.
 */
export async function createAndPostSale(input: CreateSaleInput) {
  return await prisma.$transaction(async (tx) => {
    const {
      businessId,
      customerId,
      customerName,
      items,
      overallDiscount = 0,
      paymentMethod = "CASH",
      accountId,
      notes,
      createdById,
      createdByName,
    } = input;

    let date: Date;
    if (input.date instanceof Date) {
      date = input.date;
    } else if (typeof input.date === "string" && input.date.trim()) {
      const str = input.date.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        const [y, m, d] = str.split("-").map(Number);
        const now = new Date();
        date = new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds());
      } else {
        date = new Date(str);
      }
    } else {
      date = new Date();
    }

    const business = await tx.business.findUnique({
      where: { id: businessId },
      select: { packageType: true, negativeStockPolicy: true, defaultHsCode: true, defaultUom: true },
    });
    const isFbrInvoicingOnly = business?.packageType === "FBR_INVOICING_ONLY";

    if (!isFbrInvoicingOnly) {
      await assertPeriodOpen(tx, businessId, date);
    }

    if (!items || items.length === 0) {
      throw new Error("A sale must contain at least one item.");
    }

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (Number(it.quantity) <= 0 || isNaN(Number(it.quantity))) {
        throw new Error(`Item #${i + 1} quantity must be greater than 0.`);
      }
      if (Number(it.unitPrice) < 0 || isNaN(Number(it.unitPrice))) {
        throw new Error(`Item #${i + 1} unit price cannot be negative.`);
      }
    }

    if (input.paidAmount !== undefined && Number(input.paidAmount) < 0) {
      throw new Error("Paid amount cannot be negative.");
    }

    const invoiceNumber = input.invoiceNumber || (await getNextInvoiceNumber(tx, businessId));

    // 1. Calculate line items totals, taxes, and costs
    let subtotal = new Decimal(0);
    let totalTax = new Decimal(0);
    let totalDiscount = toDecimal(overallDiscount);
    let totalCOGS = new Decimal(0);

    const processedItems: Array<{
      productId: string;
      productName: string;
      sku: string | null;
      hsCode: string | null;
      quantity: Decimal;
      unitPrice: Decimal;
      discount: Decimal;
      taxRate: Decimal;
      taxAmount: Decimal;
      lineTotal: Decimal;
      costPrice: Decimal;
    }> = [];

    // Batch pre-fetch known product IDs to eliminate N+1 queries
    const validProductIds = items
      .map((it) => it.productId)
      .filter((id): id is string => Boolean(id && id !== "prod-default" && !id.startsWith("prod-")));
    const existingProductsMap = new Map<string, any>();
    if (validProductIds.length > 0) {
      const dbProducts = await tx.product.findMany({
        where: { id: { in: validProductIds }, businessId },
      });
      for (const p of dbProducts) {
        existingProductsMap.set(p.id, p);
      }
    }

    for (const item of items) {
      let product = item.productId ? existingProductsMap.get(item.productId) || null : null;
      if (!product && item.productId && item.productId !== "prod-default" && !item.productId.startsWith("prod-")) {
        product = await tx.product.findUnique({
          where: { id: item.productId },
        });
      }

      if (!product && item.sku) {
        product = await tx.product.findFirst({
          where: { businessId, sku: { equals: item.sku.trim(), mode: "insensitive" } },
        });
      }

      if (!product && (item as any).productName) {
        product = await tx.product.findFirst({
          where: { businessId, name: { equals: (item as any).productName.trim(), mode: "insensitive" } },
        });
      }

      if (!product) {
        if (!isFbrInvoicingOnly) {
          throw new Error(
            `Product '${(item as any).productName || item.productId || "Item"}' is not available in catalog. In Accounting & Full Suite editions, products must exist in inventory before sales invoices can be created.`
          );
        }

        // For FBR_INVOICING_ONLY: Auto-create lightweight product so foreign key constraint passes, without stock tracking
        const defaultCat = await tx.category.findFirst({ where: { businessId } });
        const finalHs = (item.hsCode && item.hsCode.trim()) || business?.defaultHsCode || "5201.0090";
        product = await tx.product.create({
          data: {
            businessId,
            name: ((item as any).productName || "General Merchandise").trim(),
            sku: item.sku || (item.productId && !item.productId.startsWith("prod-") ? item.productId : `SKU-${Date.now().toString().slice(-6)}`),
            sellingPrice: Number(item.unitPrice || 0),
            purchasePrice: Number(item.unitPrice || 0) * 0.8,
            currentStock: 100,
            categoryId: defaultCat?.id || null,
            unit: (item as any).uom || "pcs",
            uom: (item as any).uom || "pcs",
            hsCode: finalHs,
          },
        });
      } else {
        const updates: any = {};
        if (item.uom && item.uom.toUpperCase() !== "PCS" && (product.uom === "pcs" || product.unit === "pcs" || !product.uom)) {
          updates.uom = item.uom.toUpperCase();
          updates.unit = item.uom.toUpperCase();
        }
        if (item.hsCode && item.hsCode.trim() && item.hsCode.trim() !== product.hsCode) {
          updates.hsCode = item.hsCode.trim();
        }
        if (Object.keys(updates).length > 0) {
          try {
            await tx.product.update({
              where: { id: product.id },
              data: updates,
            });
            if (updates.uom) {
              product.uom = updates.uom;
              product.unit = updates.unit;
            }
            if (updates.hsCode) {
              product.hsCode = updates.hsCode;
            }
          } catch {}
        }
      }

      const q = round4(item.quantity);
      const p = round2(item.unitPrice);
      const d = round2(item.discount || 0);
      const tr = round2(item.taxRate || 0);

      const calc = calculateLineTotal(q, p, d, tr);
      const avg = toDecimal(product.averageCost || 0);
      const purchase = toDecimal(product.purchasePrice || 0);
      const opening = toDecimal(product.openingCost || 0);
      const costPrice = avg.gt(0) ? avg : (purchase.gt(0) ? purchase : (opening.gt(0) ? opening : new Decimal(0)));
      const lineCost = round2(q.mul(costPrice));

      subtotal = subtotal.add(calc.subtotal);
      totalTax = totalTax.add(calc.taxAmount);
      totalDiscount = totalDiscount.add(d);
      totalCOGS = totalCOGS.add(lineCost);

      const resolvedItemHs = (item.hsCode && item.hsCode.trim()) || product.hsCode || business?.defaultHsCode || "5201.0090";
      processedItems.push({
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        hsCode: resolvedItemHs,
        quantity: q,
        unitPrice: p,
        discount: d,
        taxRate: tr,
        taxAmount: calc.taxAmount,
        lineTotal: calc.lineTotal,
        costPrice,
      });
    }

    // Grand Total: (subtotal - overallDiscount) + taxes + posFee
    const posFee = toDecimal(input.posFee || 0);
    const salesTaxVal = input.salesTax !== undefined ? toDecimal(input.salesTax) : totalTax;
    const furtherTaxVal = toDecimal(input.furtherTax || 0);
    const extraTaxVal = toDecimal(input.extraTax || 0);

    const calculatedTax = salesTaxVal.add(furtherTaxVal).add(extraTaxVal);
    const baseAfterDiscount = Decimal.max(0, subtotal.sub(toDecimal(overallDiscount)));
    const totalAmount = round2(baseAfterDiscount.add(calculatedTax).add(posFee));
    const paidAmount = round2(input.paidAmount !== undefined ? input.paidAmount : totalAmount);
    const remainingAmount = round2(Decimal.max(0, totalAmount.sub(paidAmount)));

    let paymentStatus: PaymentStatus = "UNPAID";
    if (paidAmount.gte(totalAmount) && totalAmount.gt(0)) {
      paymentStatus = "PAID";
    } else if (paidAmount.gt(0)) {
      paymentStatus = "PARTIAL";
    }

    const isFbrDirect = input.fbrStatus === "SUCCESS";
    const fbrInvNumber = isFbrDirect ? (input.fbrInvoiceNumber || `FBR-POS-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`) : null;
    const fbrQr = isFbrDirect ? (input.fbrQrCode || `/verify/fbr?inv=${encodeURIComponent(fbrInvNumber!)}&pos=POS-101&amt=${totalAmount.toNumber()}`) : null;

    // Validate customer exists in DB before using as foreign key
    let validCustomerId: string | null = null;
    let resolvedCustomerName: string = (customerName || "").trim();
    if (customerId) {
      const custExists = await tx.customer.findUnique({ where: { id: customerId } });
      if (custExists) {
        validCustomerId = customerId;
        if (!resolvedCustomerName) {
          resolvedCustomerName = custExists.name;
        }
        if (custExists.notes) {
          try {
            if (typeof custExists.notes === "string" && custExists.notes.trim().startsWith("{")) {
              const cMeta = JSON.parse(custExists.notes);
              if (!input.customerNtn && cMeta.ntn) input.customerNtn = cMeta.ntn;
              if (!input.customerCnic && cMeta.cnic) input.customerCnic = cMeta.cnic;
            } else if (typeof custExists.notes === "string") {
              const ntnM = custExists.notes.match(/NTN:\s*([A-Za-z0-9-]+)/i);
              const cnicM = custExists.notes.match(/CNIC:\s*([0-9-]+)/i);
              if (!input.customerNtn && ntnM) input.customerNtn = ntnM[1].trim();
              if (!input.customerCnic && cnicM) input.customerCnic = cnicM[1].trim();
            }
          } catch {}
        }
      }
    }
    if (!validCustomerId && resolvedCustomerName && resolvedCustomerName !== "Walk-in Retail Customer") {
      let cust = await tx.customer.findFirst({
        where: { businessId, name: { equals: resolvedCustomerName, mode: "insensitive" } },
      });
      const custNote = [input.customerNtn ? `NTN: ${input.customerNtn}` : null, input.customerCnic ? `CNIC: ${input.customerCnic}` : null].filter(Boolean).join(" | ") || null;
      if (!cust) {
        cust = await tx.customer.create({
          data: {
            businessId,
            name: resolvedCustomerName,
            notes: custNote,
            phone: input.customerPhone || null,
          },
        });
      } else {
        if (custNote && !cust.notes) {
          await tx.customer.update({
            where: { id: cust.id },
            data: { notes: custNote },
          });
        }
        if (cust.notes) {
          try {
            if (typeof cust.notes === "string" && cust.notes.trim().startsWith("{")) {
              const cMeta = JSON.parse(cust.notes);
              if (!input.customerNtn && cMeta.ntn) input.customerNtn = cMeta.ntn;
              if (!input.customerCnic && cMeta.cnic) input.customerCnic = cMeta.cnic;
            } else if (typeof cust.notes === "string") {
              const ntnM = cust.notes.match(/NTN:\s*([A-Za-z0-9-]+)/i);
              const cnicM = cust.notes.match(/CNIC:\s*([0-9-]+)/i);
              if (!input.customerNtn && ntnM) input.customerNtn = ntnM[1].trim();
              if (!input.customerCnic && cnicM) input.customerCnic = cnicM[1].trim();
            }
          } catch {}
        }
      }
      validCustomerId = cust.id;
    }
    if (!resolvedCustomerName) {
      resolvedCustomerName = "Walk-in Retail Customer";
    }

    // Merge FBR / extra tax metadata into notes
    let notesToSave = notes || null;
    const hasItemUoms = items.some((it) => it.uom);
    const hasItemHsCodes = items.some((it) => it.hsCode);
    if (input.fbrMeta || input.scenario || input.customerNtn || input.customerCnic || input.advanceIncomeTax || hasItemUoms || hasItemHsCodes) {
      const metaObj = {
        ...(typeof input.fbrMeta === "object" ? input.fbrMeta : {}),
        scenario: input.scenario || input.fbrMeta?.scenario || "SN001",
        customerNtn: input.customerNtn || input.fbrMeta?.customerNtn,
        customerCnic: input.customerCnic || input.fbrMeta?.customerCnic,
        advanceIncomeTax: input.advanceIncomeTax ? Number(input.advanceIncomeTax) : 0,
        extraTax: extraTaxVal.toNumber(),
        itemsUom: items.map((it) => (it.uom || "PCS").toUpperCase()),
        itemsHsCode: processedItems.map((pi) => pi.hsCode),
      };
      notesToSave = JSON.stringify({ fbrMeta: metaObj, remarks: notes || "" });
    }

    // 2. Create the Sale record
    const sale = await tx.sale.create({
      data: {
        businessId,
        invoiceNumber,
        date,
        customerId: validCustomerId,
        customerName: resolvedCustomerName,
        subtotal: subtotal.toNumber(),
        discountAmount: totalDiscount.toNumber(),
        taxAmount: calculatedTax.toNumber(),
        salesTax: salesTaxVal.toNumber(),
        furtherTax: furtherTaxVal.toNumber(),
        extraTax: extraTaxVal.toNumber(),
        posFee: posFee.toNumber(),
        totalAmount: totalAmount.toNumber(),
        paidAmount: paidAmount.toNumber(),
        remainingAmount: remainingAmount.toNumber(),
        paymentStatus,
        paymentMethod,
        dueDate: input.dueDate ? (input.dueDate instanceof Date ? input.dueDate : new Date(input.dueDate)) : null,
        notes: notesToSave,
        status: "POSTED",
        fbrStatus: input.fbrStatus || "PENDING",
        fbrInvoiceNumber: fbrInvNumber,
        createdById,
        createdByName,
        items: {
          create: processedItems.map((pi) => ({
            productId: pi.productId,
            productName: pi.productName,
            sku: pi.sku,
            hsCode: pi.hsCode,
            quantity: pi.quantity.toNumber(),
            unitPrice: pi.unitPrice.toNumber(),
            discount: pi.discount.toNumber(),
            taxRate: pi.taxRate.toNumber(),
            taxAmount: pi.taxAmount.toNumber(),
            lineTotal: pi.lineTotal.toNumber(),
            costPrice: pi.costPrice.toNumber(),
          })),
        },
      },
      include: {
        items: true,
      },
    });

    // 3. Inventory & Accounting Double-Entry (Bypassed for FBR_INVOICING_ONLY)
    if (!isFbrInvoicingOnly) {
      // 3. Deduct inventory for each item sold
      for (const pi of processedItems) {
        await recordStockMovement(tx, {
          businessId,
          productId: pi.productId,
          type: "SALE",
          quantity: pi.quantity,
          unitCost: pi.costPrice,
          referenceType: "SALE",
          referenceId: sale.id,
          notes: `Sale invoice #${invoiceNumber}`,
          date,
          skipPeriodCheck: true,
          business,
        });
      }

      // 4. Update Customer receivable balance
      let effectiveCustomerId = customerId;
      if (customerId && remainingAmount.gt(0)) {
        const customer = await tx.customer.findUnique({ where: { id: customerId } });
        if (customer) {
          const newBalance = toDecimal(customer.currentBalance).add(remainingAmount);
          await tx.customer.update({
            where: { id: customerId },
            data: { currentBalance: newBalance.toNumber() },
          });
        }
      } else if (!customerId && remainingAmount.gt(0) && customerName && !customerName.toLowerCase().startsWith("walk in (walk in)")) {
        let existingCust = await tx.customer.findFirst({
          where: { businessId, name: customerName },
        });
        if (!existingCust) {
          existingCust = await tx.customer.create({
            data: {
              businessId,
              name: customerName,
              phone: input.customerPhone || null,
              currentBalance: remainingAmount.toNumber(),
            },
          });
        } else {
          await tx.customer.update({
            where: { id: existingCust.id },
            data: {
              currentBalance: toDecimal(existingCust.currentBalance).add(remainingAmount).toNumber(),
              ...(input.customerPhone && !existingCust.phone ? { phone: input.customerPhone } : {}),
            },
          });
        }
        effectiveCustomerId = existingCust.id;
        await tx.sale.update({
          where: { id: sale.id },
          data: { customerId: existingCust.id },
        });
      }

      // 5. Update Cash/Bank account balance if payment was received
      let targetCashBankAccountId = accountId;
      if (paidAmount.gt(0)) {
        const isBankPay = ["BANK", "BANK_TRANSFER", "ONLINE", "CHEQUE", "POS_DIGITAL"].includes(
          (paymentMethod || "").toUpperCase()
        );
        let cashBank = targetCashBankAccountId
          ? await tx.cashBankAccount.findUnique({ where: { id: targetCashBankAccountId } })
          : await tx.cashBankAccount.findFirst({
              where: { businessId, type: isBankPay ? "BANK" : "CASH", isActive: true },
            }) ||
            (await tx.cashBankAccount.findFirst({
              where: { businessId, isDefault: true, isActive: true },
            }));

        if (!cashBank) {
          // Find any active cash account or create default
          cashBank = await tx.cashBankAccount.findFirst({
            where: { businessId, type: "CASH", isActive: true },
          });
        }

        if (!cashBank) {
          cashBank = await tx.cashBankAccount.findFirst({
            where: { businessId },
          });
        }

        if (!cashBank) {
          cashBank = await tx.cashBankAccount.create({
            data: {
              businessId,
              name: "Cash in Hand",
              type: "CASH",
              balance: 0,
              isDefault: true,
              isActive: true,
            },
          });
        }

        if (cashBank) {
          targetCashBankAccountId = cashBank.id;
          const newBal = toDecimal(cashBank.balance).add(paidAmount);
          await tx.cashBankAccount.update({
            where: { id: cashBank.id },
            data: { balance: newBal.toNumber() },
          });

          // Record a payment receipt linked to this sale
          await tx.payment.create({
            data: {
              businessId,
              type: "RECEIPT",
              date,
              partyType: "CUSTOMER",
              customerId: effectiveCustomerId || null,
              partyName: customerName,
              amount: paidAmount.toNumber(),
              paymentMethod,
              accountId: cashBank.id,
              referenceNumber: invoiceNumber,
              notes: `Receipt from ${customerName} for Sale of ${processedItems.map((it) => `${it.quantity}x ${it.productName}`).slice(0, 3).join(", ")}${processedItems.length > 3 ? ` (+${processedItems.length - 3} more)` : ""} (Inv #${invoiceNumber})`,
              createdById,
              allocations: {
                create: {
                  saleId: sale.id,
                  amount: paidAmount.toNumber(),
                },
              },
            },
          });
        }
      }

      // 6. Create Balanced Double-Entry Journal Entry
      const itemsSummary = processedItems
        .map((it) => `${it.quantity}x ${it.productName}`)
        .slice(0, 3)
        .join(", ") + (processedItems.length > 3 ? ` (+${processedItems.length - 3} more)` : "");

      const journalLines: Array<{ accountCode: string; debit: Decimal; credit: Decimal; description?: string }> = [];

      if (paidAmount.gt(0)) {
        const isBankPay = ["BANK", "BANK_TRANSFER", "ONLINE", "CHEQUE", "POS_DIGITAL"].includes(
          (paymentMethod || "").toUpperCase()
        );
        journalLines.push({
          accountCode: isBankPay ? "1020" : "1010",
          debit: paidAmount,
          credit: new Decimal(0),
          description: `Payment received for ${itemsSummary} (Inv #${invoiceNumber})`,
        });
      }

      if (remainingAmount.gt(0)) {
        journalLines.push({
          accountCode: "1100", // Accounts Receivable
          debit: remainingAmount,
          credit: new Decimal(0),
          description: `Receivable from ${customerName} for ${itemsSummary} (Inv #${invoiceNumber})`,
        });
      }

      journalLines.push({
        accountCode: "4010", // Sales Revenue
        debit: new Decimal(0),
        credit: totalAmount,
        description: `Sales revenue: ${itemsSummary} (Inv #${invoiceNumber})`,
      });

      await createJournalEntry(tx, {
        businessId,
        date,
        description: `Sale of ${itemsSummary} to ${customerName} (Inv #${invoiceNumber})`,
        referenceType: "SALE",
        referenceId: sale.id,
        createdById,
        lines: journalLines,
      });

      // Perpetual Inventory Cost of Goods Sold Entry:
      if (totalCOGS.gt(0)) {
        await createJournalEntry(tx, {
          businessId,
          date,
          description: `COGS for Sale of ${itemsSummary} (Inv #${invoiceNumber})`,
          referenceType: "SALE",
          referenceId: sale.id,
          createdById,
          lines: [
            { accountCode: "5010", debit: totalCOGS, credit: new Decimal(0), description: `COGS: ${itemsSummary}` },
            { accountCode: "1200", debit: new Decimal(0), credit: totalCOGS, description: `Inventory reduction for ${itemsSummary}` },
          ],
        });
      }
    }

    // 7. Audit Log
    await createSafeAuditLog(tx, {
      businessId,
      userId: createdById || null,
      userName: createdByName || null,
      branchId: sale.branchId,
      action: "CREATE_SALE",
      entity: "Sale",
      entityId: sale.id,
      details: JSON.stringify({
        invoiceNumber,
        customerName,
        totalAmount: totalAmount.toString(),
        paidAmount: paidAmount.toString(),
        itemCount: processedItems.length,
      }),
    });

    return sale;
  });
}

/**
 * Reverses a posted sale (Sales Return / Cancellation)
 */
export interface ReturnItemInput {
  itemId?: string;
  productId: string;
  quantity: Decimal.Value;
}

export async function reverseSale(
  saleId: string,
  reason: string = "Customer return / cancellation",
  userId?: string,
  itemsToReturn?: ReturnItemInput[]
) {
  return await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id: saleId },
      include: { items: true, business: true },
    });

    if (!sale) throw new Error("Sale not found.");
    if (sale.status === "CANCELLED") throw new Error("Sale is already cancelled and fully returned.");

    // Statutory Rule: Only already-stamped FBR Digital Invoices cannot be reversed / credit noted
    const isStampedDI =
      sale.fbrStatus === "SUCCESS" &&
      Boolean(
        (sale.business as any)?.integrationType === "DIGITAL_INVOICING" ||
        (typeof sale.fbrInvoiceNumber === "string" && sale.fbrInvoiceNumber.includes("DI"))
      );

    if (isStampedDI) {
      throw new Error("Credit Notes and Reversals are not permitted for stamped FBR Digital Invoices.");
    }

    await assertPeriodOpen(tx, sale.businessId, new Date());

    // 1. Calculate previously returned quantities from inventory transactions
    const previousReturns = await tx.inventoryTransaction.findMany({
      where: { referenceId: sale.id, type: "SALE_RETURN" },
    });
    const alreadyReturnedByProduct: Record<string, Decimal> = {};
    for (const ret of previousReturns) {
      alreadyReturnedByProduct[ret.productId] = (alreadyReturnedByProduct[ret.productId] || new Decimal(0)).add(toDecimal(ret.quantity));
    }

    // 2. Determine which items and quantities to return in this operation
    const itemsProcessing: Array<{
      saleItem: typeof sale.items[0];
      returnQty: Decimal;
      lineReturnAmount: Decimal;
      lineCOGSReversal: Decimal;
    }> = [];

    if (Array.isArray(itemsToReturn) && itemsToReturn.length > 0) {
      // Partial / Item-Specific Return
      for (const reqItem of itemsToReturn) {
        const qty = round4(toDecimal(reqItem.quantity));
        if (qty.lte(0)) continue;

        const saleItem = sale.items.find(
          (it) => (reqItem.itemId && it.id === reqItem.itemId) || it.productId === reqItem.productId
        );
        if (!saleItem) {
          throw new Error(`Item with product ID ${reqItem.productId} was not found on sale #${sale.invoiceNumber}.`);
        }

        const soldQty = toDecimal(saleItem.quantity);
        const alreadyReturned = alreadyReturnedByProduct[saleItem.productId] || new Decimal(0);
        const returnableQty = Decimal.max(0, soldQty.sub(alreadyReturned));

        if (qty.gt(returnableQty)) {
          throw new Error(
            `Cannot return ${qty} of "${saleItem.productName}". Maximum returnable quantity is ${returnableQty} (Sold: ${soldQty}, Already Returned: ${alreadyReturned}).`
          );
        }

        const unitPrice = toDecimal(saleItem.unitPrice);
        const taxRate = toDecimal(saleItem.taxRate || 0);
        const costPrice = toDecimal(saleItem.costPrice || 0);

        const subtotalForReturn = qty.mul(unitPrice);
        const taxForReturn = subtotalForReturn.mul(taxRate).div(100);
        const lineTotalWithTax = subtotalForReturn.add(taxForReturn);
        const lineCOGS = qty.mul(costPrice);

        itemsProcessing.push({
          saleItem,
          returnQty: qty,
          lineReturnAmount: lineTotalWithTax,
          lineCOGSReversal: lineCOGS,
        });
      }

      if (itemsProcessing.length === 0) {
        throw new Error("No items selected for return. Please specify a quantity greater than zero.");
      }
    } else {
      // Full Return (All remaining returnable quantities)
      for (const saleItem of sale.items) {
        const soldQty = toDecimal(saleItem.quantity);
        const alreadyReturned = alreadyReturnedByProduct[saleItem.productId] || new Decimal(0);
        const returnableQty = Decimal.max(0, soldQty.sub(alreadyReturned));
        if (returnableQty.lte(0)) continue;

        const unitPrice = toDecimal(saleItem.unitPrice);
        const taxRate = toDecimal(saleItem.taxRate || 0);
        const costPrice = toDecimal(saleItem.costPrice || 0);

        const subtotalForReturn = returnableQty.mul(unitPrice);
        const taxForReturn = subtotalForReturn.mul(taxRate).div(100);
        const lineTotalWithTax = subtotalForReturn.add(taxForReturn);
        const lineCOGS = returnableQty.mul(costPrice);

        itemsProcessing.push({
          saleItem,
          returnQty: returnableQty,
          lineReturnAmount: lineTotalWithTax,
          lineCOGSReversal: lineCOGS,
        });
      }

      if (itemsProcessing.length === 0) {
        throw new Error(`All items on invoice #${sale.invoiceNumber} have already been returned.`);
      }
    }

    // 3. Compute aggregate return monetary amounts
    let totalReturnAmount = new Decimal(0);
    let totalCOGSReversal = new Decimal(0);
    for (const p of itemsProcessing) {
      totalReturnAmount = totalReturnAmount.add(p.lineReturnAmount);
      totalCOGSReversal = totalCOGSReversal.add(p.lineCOGSReversal);
    }
    totalReturnAmount = round2(totalReturnAmount);
    totalCOGSReversal = round2(totalCOGSReversal);

    // 4. Restock items via SALE_RETURN inventory transactions
    for (const p of itemsProcessing) {
      await recordStockMovement(tx, {
        businessId: sale.businessId,
        productId: p.saleItem.productId,
        type: "SALE_RETURN",
        quantity: p.returnQty,
        unitCost: p.saleItem.costPrice,
        referenceType: "SALE_RETURN",
        referenceId: sale.id,
        notes: `Return of sale #${sale.invoiceNumber}: ${p.returnQty}x ${p.saleItem.productName} (${reason})`,
        skipPeriodCheck: true,
        business: sale.business,
      });
    }

    // 5. Rebalance customer receivable & cash refund
    const currentRemaining = toDecimal(sale.remainingAmount);
    const currentPaid = toDecimal(sale.paidAmount);

    const receivableReduction = round2(Decimal.min(currentRemaining, totalReturnAmount));
    const cashRefund = round2(totalReturnAmount.sub(receivableReduction));

    if (sale.customerId && receivableReduction.gt(0)) {
      const customer = await tx.customer.findUnique({ where: { id: sale.customerId } });
      if (customer) {
        const newBal = Decimal.max(0, toDecimal(customer.currentBalance).sub(receivableReduction));
        await tx.customer.update({
          where: { id: sale.customerId },
          data: { currentBalance: newBal.toNumber() },
        });
      }
    }

    const newRemaining = Decimal.max(0, currentRemaining.sub(receivableReduction));
    const newPaid = cashRefund.gt(0) ? Decimal.max(0, currentPaid.sub(cashRefund)) : currentPaid;

    // 6. Balanced Journal Entries for Return
    const revLines: Array<{ accountCode: string; debit: Decimal; credit: Decimal }> = [];
    revLines.push({ accountCode: "4020", debit: totalReturnAmount, credit: new Decimal(0) }); // Sales Returns & Allowances
    if (receivableReduction.gt(0)) {
      revLines.push({ accountCode: "1100", debit: new Decimal(0), credit: receivableReduction }); // Receivables
    }
    if (cashRefund.gt(0)) {
      const isBankRefund = ["BANK", "BANK_TRANSFER", "ONLINE", "CHEQUE", "POS_DIGITAL"].includes(
        (sale.paymentMethod || "").toUpperCase()
      );
      const refundAcc = isBankRefund ? "1020" : "1010";
      revLines.push({ accountCode: refundAcc, debit: new Decimal(0), credit: cashRefund }); // Cash / Bank Refund

      const targetCb = await tx.cashBankAccount.findFirst({
        where: {
          businessId: sale.businessId,
          type: isBankRefund ? "BANK" : "CASH",
          isActive: true,
        },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      });
      if (targetCb) {
        await tx.cashBankAccount.update({
          where: { id: targetCb.id },
          data: { balance: { decrement: cashRefund.toNumber() } },
        });
      }
      await tx.payment.create({
        data: {
          businessId: sale.businessId,
          date: new Date(),
          type: "DISBURSEMENT",
          customerId: sale.customerId || null,
          partyName: sale.customerName || "Customer Refund",
          amount: cashRefund.toNumber(),
          paymentMethod: isBankRefund ? "BANK" : "CASH",
          accountId: targetCb?.id || null,
          notes: `Sales Return Cash Refund for #${sale.invoiceNumber}`,
        },
      });
    }

    await createJournalEntry(tx, {
      businessId: sale.businessId,
      date: new Date(),
      description: `Sales Return for #${sale.invoiceNumber} (${reason}) - Total: Rs ${totalReturnAmount}`,
      referenceType: "SALE_RETURN",
      referenceId: sale.id,
      createdById: userId,
      lines: revLines,
    });

    if (totalCOGSReversal.gt(0)) {
      await createJournalEntry(tx, {
        businessId: sale.businessId,
        date: new Date(),
        description: `COGS Reversal for Return #${sale.invoiceNumber}`,
        referenceType: "SALE_RETURN",
        referenceId: sale.id,
        createdById: userId,
        lines: [
          { accountCode: "1200", debit: totalCOGSReversal, credit: new Decimal(0) }, // Merchandise Inventory
          { accountCode: "5010", debit: new Decimal(0), credit: totalCOGSReversal }, // COGS
        ],
      });
    }

    // 7. Verify whether invoice is 100% returned or partially returned
    let isAllReturned = true;
    for (const saleItem of sale.items) {
      const prevRet = alreadyReturnedByProduct[saleItem.productId] || new Decimal(0);
      const thisRet = itemsProcessing.find((p) => p.saleItem.productId === saleItem.productId)?.returnQty || new Decimal(0);
      const totalRetForProd = prevRet.add(thisRet);
      if (totalRetForProd.lt(toDecimal(saleItem.quantity))) {
        isAllReturned = false;
        break;
      }
    }

    // 8. Track return history in sale.notes while preserving FBR Credit Note metadata
    let returnHistory: any[] = [];
    let cleanNotes = sale.notes || "";
    let baseNotesObj: any = {};
    try {
      if (typeof sale.notes === "string" && sale.notes.trim().startsWith("{")) {
        baseNotesObj = JSON.parse(sale.notes);
        if (Array.isArray(baseNotesObj.returnHistory)) {
          returnHistory = baseNotesObj.returnHistory;
        }
      }
    } catch {}

    const returnRecord = {
      returnId: `RET-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString(),
      reason,
      totalAmount: totalReturnAmount.toNumber(),
      receivableReduction: receivableReduction.toNumber(),
      cashRefund: cashRefund.toNumber(),
      cogsReversal: totalCOGSReversal.toNumber(),
      isAllReturned,
      items: itemsProcessing.map((p) => ({
        productId: p.saleItem.productId,
        productName: p.saleItem.productName,
        quantity: p.returnQty.toNumber(),
        lineTotal: p.lineReturnAmount.toNumber(),
      })),
    };
    returnHistory.push(returnRecord);

    const updatedNotes = JSON.stringify({
      ...baseNotesObj,
      notes: typeof baseNotesObj.notes === "string" ? baseNotesObj.notes : cleanNotes.replace(/\{"returnHistory":.*\}$/, "").trim(),
      returnHistory,
      lastReturn: returnRecord,
    });

    await tx.sale.update({
      where: { id: saleId },
      data: {
        status: isAllReturned ? "CANCELLED" : "POSTED",
        remainingAmount: newRemaining.toNumber(),
        paidAmount: newPaid.toNumber(),
        paymentStatus: newRemaining.lte(0) ? "PAID" : (newPaid.gt(0) ? "PARTIAL" : "UNPAID"),
        notes: updatedNotes,
      },
    });

    // 9. Audit Log
    await createSafeAuditLog(tx, {
      businessId: sale.businessId,
      userId: userId || null,
      action: isAllReturned ? "REVERSE_SALE" : "PARTIAL_RETURN_SALE",
      entity: "Sale",
      entityId: sale.id,
      details: JSON.stringify({
        invoiceNumber: sale.invoiceNumber,
        reason,
        isAllReturned,
        returnedAmount: totalReturnAmount.toNumber(),
        itemsCount: itemsProcessing.length,
      }),
    });

    return {
      status: isAllReturned ? "REVERSED" : "PARTIALLY_RETURNED",
      saleId,
      invoiceNumber: sale.invoiceNumber,
      returnedAmount: totalReturnAmount.toNumber(),
      receivableReduction: receivableReduction.toNumber(),
      cashRefund: cashRefund.toNumber(),
      cogsReversed: totalCOGSReversal.toNumber(),
      isAllReturned,
      itemsReturned: itemsProcessing.map((p) => ({
        productId: p.saleItem.productId,
        productName: p.saleItem.productName,
        quantity: p.returnQty.toNumber(),
        lineTotal: p.lineReturnAmount.toNumber(),
      })),
    };
  });
}

/**
 * Permanently deletes a sale invoice and restores stock / balances cleanly.
 */
export async function deleteSale(
  saleId: string,
  businessId: string,
  userId?: string,
  userName?: string
) {
  return await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findFirst({
      where: { id: saleId, businessId },
      include: { items: true },
    });

    if (!sale) throw new Error("Sale invoice not found.");

    if (sale.fbrStatus === "SUCCESS" || Boolean(sale.fbrInvoiceNumber)) {
      throw new Error(
        `Cannot delete fiscalized invoice #${sale.invoiceNumber}. Invoice is synchronized with FBR (${sale.fbrInvoiceNumber || "SUCCESS"}). Statutory tax compliance strictly prohibits deleting FBR registered invoices.`
      );
    }

    // 1. Revert customer receivable balance if remaining amount was unpaid
    const remaining = toDecimal(sale.remainingAmount);
    if (sale.customerId && remaining.gt(0)) {
      const customer = await tx.customer.findUnique({ where: { id: sale.customerId } });
      if (customer) {
        const newBal = Decimal.max(0, toDecimal(customer.currentBalance).sub(remaining));
        await tx.customer.update({
          where: { id: sale.customerId },
          data: { currentBalance: newBal.toNumber() },
        });
      }
    }

    // 2. Revert inventory stock (subtract any already-returned quantities so returned items are NOT double-restocked)
    const movements = await tx.inventoryTransaction.findMany({
      where: { businessId, referenceId: sale.id },
    });
    const netOutByProd: Record<string, Decimal> = {};
    for (const m of movements) {
      if (!m.productId) continue;
      if (!netOutByProd[m.productId]) netOutByProd[m.productId] = toDecimal(0);
      // SALE movements are negative (stock out); SALE_RETURN movements are positive (already restocked)
      netOutByProd[m.productId] = netOutByProd[m.productId].sub(toDecimal(m.quantity));
    }
    for (const [productId, qtyToRestore] of Object.entries(netOutByProd)) {
      if (qtyToRestore.lte(0)) continue;
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (product) {
        await tx.product.update({
          where: { id: productId },
          data: { currentStock: { increment: qtyToRestore.toNumber() } },
        });
      }
    }

    // 3. Delete inventory transactions linked to this sale
    await tx.inventoryTransaction.deleteMany({
      where: { businessId, referenceId: sale.id },
    });

    // 4. Reverse account balances & delete journal entries linked to this sale
    const journalEntries = await tx.journalEntry.findMany({
      where: { businessId, referenceId: sale.id },
      include: { lines: true },
    });
    if (journalEntries.length > 0) {
      for (const je of journalEntries) {
        for (const line of je.lines) {
          const netDelta = toDecimal(line.credit).sub(toDecimal(line.debit)).toNumber();
          await tx.account.update({
            where: { id: line.accountId },
            data: { balance: { increment: netDelta } },
          }).catch(() => null);
        }
      }
      const jeIds = journalEntries.map((j) => j.id);
      await tx.journalLine.deleteMany({
        where: { journalEntryId: { in: jeIds } },
      });
      await tx.journalEntry.deleteMany({
        where: { businessId, referenceId: sale.id },
      });
    }

    // 5. Delete payment allocations
    await tx.paymentAllocation.deleteMany({
      where: { saleId: sale.id },
    });

    // 6. Delete sale items
    await tx.saleItem.deleteMany({
      where: { saleId: sale.id },
    });

    // 7. Delete the sale record
    await tx.sale.delete({
      where: { id: sale.id },
    });

    // 8. Audit log
    await createSafeAuditLog(tx, {
      businessId,
      userId: userId || null,
      userName: userName || null,
      action: "DELETE_SALE",
      entity: "Sale",
      entityId: sale.id,
      details: `Permanently deleted sale invoice #${sale.invoiceNumber} (Total: Rs ${Number(sale.totalAmount).toLocaleString()})`,
    });

    return { success: true, id: sale.id, invoiceNumber: sale.invoiceNumber };
  });
}

// Note: wrap deleteSale post-transaction IMEI release cleanly by calling releaseSaleImeis in callers or wrapper:

/**
 * Permanently deletes multiple sale invoices.
 */
export async function deleteMultipleSales(
  saleIds: string[],
  businessId: string,
  userId?: string,
  userName?: string
) {
  let deletedCount = 0;
  const errors: Array<{ id: string; error: string }> = [];

  for (const id of saleIds) {
    try {
      await deleteSale(id, businessId, userId, userName);
      deletedCount++;
    } catch (err: any) {
      errors.push({ id, error: err.message });
    }
  }

  return { success: deletedCount > 0, deletedCount, errors };
}

