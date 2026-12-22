import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveBusinessId } from "@/lib/businessHelper";
import { fallbackStore, storeUpdateSale } from "@/lib/fallbackStore";
import { getSession } from "@/lib/auth";
import { createSafeAuditLog } from "@/lib/auditHelper";
import { enrichCustomer } from "@/lib/customerHelper";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const { id } = params;
  try {
    const businessId = await getActiveBusinessId(req);

    const sale = await prisma.sale.findFirst({
      where: { id, businessId },
      include: {
        customer: true,
        business: {
          select: {
            id: true,
            name: true,
            ownerName: true,
            ntn: true,
            strn: true,
            phone: true,
            email: true,
            address: true,
            city: true,
            country: true,
            defaultHsCode: true,
            defaultUom: true,
          },
        },
        items: {
          include: {
            product: {
              select: { id: true, name: true, sku: true, uom: true, unit: true, hsCode: true },
            },
          },
        },
        branch: true,
      },
    });

    if (!sale) {
      return NextResponse.json({ success: false, error: "Invoice not found" }, { status: 404 });
    }

    let customer = sale.customer ? enrichCustomer(sale.customer) : null;
    if (!customer && (sale.customerId || sale.customerName)) {
      if (sale.customerId) {
        try {
          const found = await prisma.customer.findUnique({ where: { id: sale.customerId } });
          if (found) customer = enrichCustomer(found);
        } catch {}
      }
      if (!customer && sale.customerName && sale.customerName !== "Walk-in Retail Customer") {
        try {
          const found = await prisma.customer.findFirst({
            where: { businessId, name: { equals: sale.customerName, mode: "insensitive" } },
          });
          if (found) customer = enrichCustomer(found);
        } catch {}
      }
    }

    // Inspect sale.notes for fbrMeta
    let fbrMeta: any = null;
    if (sale.notes && typeof sale.notes === "string" && sale.notes.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(sale.notes);
        fbrMeta = parsed.fbrMeta || parsed;
      } catch {}
    }

    if (customer && fbrMeta) {
      const metaNtn = fbrMeta.customerNtn || fbrMeta.buyerNTN || fbrMeta.buyerNtn || fbrMeta.ntn;
      const metaCnic = fbrMeta.customerCnic || fbrMeta.buyerCNIC || fbrMeta.buyerCnic || fbrMeta.cnic;
      const metaStrn = fbrMeta.customerStrn || fbrMeta.buyerSTRN || fbrMeta.buyerStrn || fbrMeta.strn;
      if (!customer.ntn && metaNtn) {
        customer.ntn = metaNtn;
        customer.taxStatus = "REGISTERED";
      }
      if (!customer.cnic && metaCnic) {
        customer.cnic = metaCnic;
      }
      if (!customer.strn && metaStrn) {
        customer.strn = metaStrn;
      }
    } else if (!customer && fbrMeta) {
      const metaNtn = fbrMeta.customerNtn || fbrMeta.buyerNTN || fbrMeta.buyerNtn || fbrMeta.ntn;
      const metaCnic = fbrMeta.customerCnic || fbrMeta.buyerCNIC || fbrMeta.buyerCnic || fbrMeta.cnic;
      const metaStrn = fbrMeta.customerStrn || fbrMeta.buyerSTRN || fbrMeta.buyerStrn || fbrMeta.strn;
      if (metaNtn || metaCnic || fbrMeta.buyerAddress) {
        customer = {
          name: sale.customerName,
          address: fbrMeta.buyerAddress || fbrMeta.customerAddress || null,
          ntn: metaNtn || "",
          cnic: metaCnic || "",
          strn: metaStrn || "",
          taxStatus: metaNtn || fbrMeta.buyerRegistrationType === "Registered" ? "REGISTERED" : "UNREGISTERED",
        };
      }
    }

    // Inspect returnHistory from notes or InventoryTransaction
    let returnHistory: any[] = [];
    if (sale.notes && typeof sale.notes === "string") {
      try {
        const parsedNotes = JSON.parse(sale.notes);
        if (Array.isArray(parsedNotes.returnHistory)) {
          returnHistory = parsedNotes.returnHistory;
        }
      } catch {}
    }

    let retTxSumByProduct: Record<string, number> = {};
    try {
      const returnTxs = await prisma.inventoryTransaction.findMany({
        where: { referenceId: sale.id, type: "SALE_RETURN" },
        select: { productId: true, quantity: true },
      });
      for (const t of returnTxs) {
        retTxSumByProduct[t.productId] = (retTxSumByProduct[t.productId] || 0) + Number(t.quantity || 0);
      }
    } catch {}

    const enrichedItems = (sale.items || []).map((it) => {
      let retFromHistory = 0;
      for (const rh of returnHistory) {
        for (const rItem of rh.items || []) {
          if (rItem.productId === it.productId) {
            retFromHistory += Number(rItem.quantity || 0);
          }
        }
      }
      const returnedQty = Math.max(retFromHistory, retTxSumByProduct[it.productId] || 0);
      const remainingQty = Math.max(0, Number(it.quantity || 0) - returnedQty);
      return {
        ...it,
        returnedQuantity: returnedQty,
        remainingQuantity: remainingQty,
      };
    });

    let totalReturnedAmount = returnHistory.reduce((s: number, r: any) => s + Number(r.totalAmount || r.returnAmount || 0), 0);
    if (totalReturnedAmount === 0 && enrichedItems.some((it) => Number(it.returnedQuantity || 0) > 0)) {
      totalReturnedAmount = enrichedItems.reduce((acc, it) => acc + (Number(it.returnedQuantity || 0) * Number(it.unitPrice || 0)), 0);
    }
    const isPartialReturn = sale.status !== "CANCELLED" && (totalReturnedAmount > 0 || enrichedItems.some((it) => it.returnedQuantity > 0));

    return NextResponse.json({
      success: true,
      data: {
        ...sale,
        customer,
        items: enrichedItems,
        returnHistory,
        totalReturnedAmount,
        isPartialReturn,
      },
    });
  } catch {
    const businessId = await getActiveBusinessId(req);
    const sale = fallbackStore.sales.find((s) => s.id === id && s.businessId === businessId);

    if (!sale) {
      return NextResponse.json({ success: false, error: "Invoice not found" }, { status: 404 });
    }

    let customer = sale.customer ? enrichCustomer(sale.customer) : null;
    if (!customer && (sale.customerId || sale.customerName)) {
      const found = fallbackStore.customers.find(
        (c) => (sale.customerId && c.id === sale.customerId) || (c.businessId === businessId && c.name?.toLowerCase() === sale.customerName?.toLowerCase())
      );
      if (found) customer = enrichCustomer(found);
    }

    let fbrMeta: any = null;
    let returnHistory: any[] = [];
    if (sale.notes && typeof sale.notes === "string" && sale.notes.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(sale.notes);
        fbrMeta = parsed.fbrMeta || parsed;
        if (Array.isArray(parsed.returnHistory)) returnHistory = parsed.returnHistory;
      } catch {}
    } else if (Array.isArray((sale as any).returnHistory)) {
      returnHistory = (sale as any).returnHistory;
    }

    // Look up returned quantities from fallback inventoryTransactions
    const retTxs = (fallbackStore.inventoryTransactions || []).filter(
      (tx) => tx.referenceId === sale.id && tx.type === "SALE_RETURN"
    );
    const returnedByProd: Record<string, number> = {};
    for (const tx of retTxs) {
      returnedByProd[tx.productId] = (returnedByProd[tx.productId] || 0) + Math.abs(Number(tx.quantity || 0));
    }

    if (customer && fbrMeta) {
      const metaNtn = fbrMeta.customerNtn || fbrMeta.buyerNTN || fbrMeta.buyerNtn || fbrMeta.ntn;
      const metaCnic = fbrMeta.customerCnic || fbrMeta.buyerCNIC || fbrMeta.buyerCnic || fbrMeta.cnic;
      const metaStrn = fbrMeta.customerStrn || fbrMeta.buyerSTRN || fbrMeta.buyerStrn || fbrMeta.strn;
      if (!customer.ntn && metaNtn) {
        customer.ntn = metaNtn;
        customer.taxStatus = "REGISTERED";
      }
      if (!customer.cnic && metaCnic) {
        customer.cnic = metaCnic;
      }
      if (!customer.strn && metaStrn) {
        customer.strn = metaStrn;
      }
    }

    const business = fallbackStore.companies.find((c) => c.id === businessId);
    const enrichedItems = (sale.items || []).map((it: any) => {
      let retFromHistory = returnedByProd[it.productId] || 0;
      if (retFromHistory === 0) {
        for (const rh of returnHistory) {
          for (const rItem of rh.items || []) {
            if (rItem.productId === it.productId) {
              retFromHistory += Number(rItem.quantity || 0);
            }
          }
        }
      }
      const remainingQty = Math.max(0, Number(it.quantity || 0) - retFromHistory);
      return {
        ...it,
        returnedQuantity: retFromHistory,
        remainingQuantity: remainingQty,
      };
    });

    const totalReturnedAmount = returnHistory.reduce((s: number, r: any) => s + Number(r.totalAmount || 0), 0);
    const isPartialReturn = sale.status !== "CANCELLED" && (totalReturnedAmount > 0 || enrichedItems.some((it: any) => it.returnedQuantity > 0));

    return NextResponse.json({
      success: true,
      data: {
        ...sale,
        customer,
        business,
        items: enrichedItems,
        returnHistory,
        totalReturnedAmount,
        isPartialReturn,
      },
      fallback: true,
    });
  }
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const { id } = params;
  const body = await req.json();

  try {
    const session = await getSession(req);
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const businessId = await getActiveBusinessId(req);
    const editorId = session.userId;
    const editorName = session.name || "Administrator";
    const editorEmail = session.email || "admin@smartbiz.com";
    const editReason = body.editReason || "Invoice details modified by administrator";

    const existing = await prisma.sale.findFirst({
      where: { id, businessId },
      include: { items: true },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: "Invoice not found" }, { status: 404 });
    }
    if (existing.fbrStatus === "SUCCESS" || Boolean(existing.fbrInvoiceNumber)) {
      return NextResponse.json(
        { success: false, error: "Cannot edit an FBR-fiscalized invoice." },
        { status: 403 }
      );
    }

    let processedItems: any[] = [];
    let computedSubtotal = 0;
    let computedTaxAmount = 0;
    if (Array.isArray(body.items) && body.items.length > 0) {
      processedItems = body.items.map((it: any) => {
        const qty = Number(it.quantity || 1);
        const price = Number(it.unitPrice || 0);
        const disc = Number(it.discount || 0);
        const rate = Number(it.taxRate || 0);
        const base = Math.max(0, qty * price - disc);
        const tax = it.taxAmount !== undefined ? Number(it.taxAmount) : (base * rate) / 100;
        const lineTotal = it.lineTotal !== undefined ? Number(it.lineTotal) : base + tax;
        computedSubtotal += qty * price;
        computedTaxAmount += tax;
        return {
          productId: it.productId,
          productName: it.productName || "Product",
          sku: it.sku || null,
          hsCode: it.hsCode || null,
          quantity: qty,
          unitPrice: price,
          discount: disc,
          taxRate: rate,
          taxAmount: tax,
          lineTotal: lineTotal,
          costPrice: Number(it.costPrice || 0),
        };
      });
    }

    const newSubtotal = body.subtotal !== undefined
      ? Number(body.subtotal)
      : (processedItems.length > 0 ? computedSubtotal : Number(existing.subtotal || 0));

    const newTax = body.taxAmount !== undefined
      ? Number(body.taxAmount)
      : (processedItems.length > 0 ? computedTaxAmount : Number(existing.taxAmount || 0));

    const newPosFee = body.posFee !== undefined
      ? Number(body.posFee)
      : Number(existing.posFee || 0);

    const newDiscount = body.discountAmount !== undefined
      ? Number(body.discountAmount)
      : Number(existing.discountAmount || 0);

    const newTotal = body.totalAmount !== undefined
      ? Number(body.totalAmount)
      : (processedItems.length > 0
          ? Math.max(0, newSubtotal - newDiscount + newTax + newPosFee)
          : Number(existing.totalAmount));

    const newPaid = body.paidAmount !== undefined ? Number(body.paidAmount) : Number(existing.paidAmount);
    const newRemaining = Math.max(0, newTotal - newPaid);

    let newPaymentStatus = body.paymentStatus;
    if (!newPaymentStatus) {
      if (newPaid >= newTotal && newTotal > 0) newPaymentStatus = "PAID";
      else if (newPaid > 0) newPaymentStatus = "PARTIAL";
      else newPaymentStatus = "UNPAID";
    }

    let updatedNotes = body.notes !== undefined ? body.notes : (existing.notes || "");
    try {
      let notesObj = JSON.parse(updatedNotes);
      if (body.customerPhone !== undefined) notesObj.customerPhone = body.customerPhone;
      if (body.customerAddress !== undefined) notesObj.customerAddress = body.customerAddress;
      if (body.customerNtn !== undefined) notesObj.customerNtn = body.customerNtn;
      if (body.customerCnic !== undefined) notesObj.customerCnic = body.customerCnic;
      if (body.customerStrn !== undefined) notesObj.customerStrn = body.customerStrn;
      updatedNotes = JSON.stringify(notesObj);
    } catch {
      if (body.customerPhone || body.customerAddress || body.customerNtn || body.customerCnic || body.customerStrn) {
        const notesObj: any = {
          memo: updatedNotes,
          customerPhone: body.customerPhone,
          customerAddress: body.customerAddress,
          customerNtn: body.customerNtn,
          customerCnic: body.customerCnic,
          customerStrn: body.customerStrn,
        };
        updatedNotes = JSON.stringify(notesObj);
      }
    }

    const previousSnapshot = {
      date: existing.date,
      customerName: existing.customerName,
      totalAmount: existing.totalAmount.toString(),
      paidAmount: existing.paidAmount.toString(),
      paymentStatus: existing.paymentStatus,
      paymentMethod: existing.paymentMethod,
      fbrInvoiceNumber: existing.fbrInvoiceNumber,
      notes: existing.notes,
    };

    const updateData: any = {
      customerName: body.customerName !== undefined ? body.customerName : existing.customerName,
      customerId: body.customerId !== undefined ? (body.customerId || null) : existing.customerId,
      notes: updatedNotes,
      paymentMethod: body.paymentMethod !== undefined ? body.paymentMethod : existing.paymentMethod,
      paymentStatus: newPaymentStatus,
      subtotal: newSubtotal,
      taxAmount: newTax,
      salesTax: newTax,
      posFee: newPosFee,
      discountAmount: newDiscount,
      totalAmount: newTotal,
      paidAmount: newPaid,
      remainingAmount: newRemaining,
      isEdited: true,
      editCount: { increment: 1 },
      updatedById: editorId,
      updatedByName: editorName,
      editReason,
      updatedAt: new Date(),
    };

    if (body.date) {
      updateData.date = new Date(body.date);
    }
    if (body.dueDate !== undefined) {
      updateData.dueDate = body.dueDate ? new Date(body.dueDate) : null;
    }
    if (body.fbrStatus !== undefined) {
      updateData.fbrStatus = body.fbrStatus;
    }
    if (body.fbrInvoiceNumber !== undefined) {
      updateData.fbrInvoiceNumber = body.fbrInvoiceNumber;
      if (body.fbrInvoiceNumber) {
        updateData.fbrQrCode = `/verify/fbr?inv=${encodeURIComponent(body.fbrInvoiceNumber)}&pos=${encodeURIComponent(existing.branchId || "POS-101")}&amt=${newTotal}`;
      }
    }

    const updatedSale = await prisma.$transaction(async (tx) => {
      if (processedItems.length > 0) {
        // Adjust product stock for differences between old and new items
        const oldQtyByProduct: Record<string, number> = {};
        for (const oldIt of existing.items || []) {
          oldQtyByProduct[oldIt.productId] = (oldQtyByProduct[oldIt.productId] || 0) + Number(oldIt.quantity || 0);
        }
        const newQtyByProduct: Record<string, number> = {};
        for (const newIt of processedItems) {
          newQtyByProduct[newIt.productId] = (newQtyByProduct[newIt.productId] || 0) + Number(newIt.quantity || 0);
        }
        const allProductIds = Array.from(new Set([...Object.keys(oldQtyByProduct), ...Object.keys(newQtyByProduct)]));
        for (const pId of allProductIds) {
          const oldQ = oldQtyByProduct[pId] || 0;
          const newQ = newQtyByProduct[pId] || 0;
          const diff = oldQ - newQ;
          if (diff !== 0) {
            try {
              await tx.product.update({
                where: { id: pId },
                data: { currentStock: { increment: diff } },
              });
            } catch {}
          }
        }

        // Delete old items and insert updated items
        await tx.saleItem.deleteMany({ where: { saleId: id } });
        await tx.saleItem.createMany({
          data: processedItems.map((pi) => ({
            saleId: id,
            productId: pi.productId,
            productName: pi.productName,
            sku: pi.sku,
            hsCode: pi.hsCode,
            quantity: pi.quantity,
            unitPrice: pi.unitPrice,
            discount: pi.discount,
            taxRate: pi.taxRate,
            taxAmount: pi.taxAmount,
            lineTotal: pi.lineTotal,
            costPrice: pi.costPrice,
          })),
        });
      }

      const updated = await tx.sale.update({
        where: { id },
        data: updateData,
        include: { customer: true, items: true, branch: true },
      });

      await createSafeAuditLog(tx, {
        businessId,
        userId: editorId,
        userName: editorName,
        userEmail: editorEmail,
        branchId: existing.branchId,
        action: "UPDATE_SALE",
        entity: "Sale",
        entityId: id,
        details: `Modified Sale Invoice #${existing.invoiceNumber} (Reason: ${editReason})`,
        changes: JSON.stringify({
          previous: previousSnapshot,
          updated: {
            date: updated.date,
            customerName: updated.customerName,
            totalAmount: updated.totalAmount.toString(),
            paidAmount: updated.paidAmount.toString(),
            paymentStatus: updated.paymentStatus,
            paymentMethod: updated.paymentMethod,
            fbrInvoiceNumber: updated.fbrInvoiceNumber,
            notes: updated.notes,
          },
        }),
      });

      return updated;
    });

    return NextResponse.json({ success: true, data: updatedSale });
  } catch {
    const session = await getSession();
    const updated = storeUpdateSale(
      id,
      body,
      {
        userId: session?.userId,
        name: session?.name,
        email: session?.email,
      },
      body.editReason
    );

    if (!updated) {
      return NextResponse.json({ success: false, error: "Invoice not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: updated, fallback: true });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const { id } = params;
  try {
    const session = await getSession(req);
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const businessId = await getActiveBusinessId(req);
    const { deleteSale } = await import("@/services/salesService");

    const result = await deleteSale(
      id,
      businessId,
      session.userId,
      session.name
    );

    const { isImeiTrackingEnabled, releaseSaleImeis } = await import("@/lib/imeiHelper");
    if (await isImeiTrackingEnabled(businessId)) {
      await releaseSaleImeis(businessId, id).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      message: `Invoice #${result.invoiceNumber} deleted successfully.`,
      data: result,
    });
  } catch (err: any) {
    try {
      const businessId = await getActiveBusinessId(req);
      const { storeDeleteSale } = await import("@/lib/fallbackStore");
      const removed = storeDeleteSale(id, businessId);

      if (removed) {
        const { isImeiTrackingEnabled, releaseSaleImeis } = await import("@/lib/imeiHelper");
        if (await isImeiTrackingEnabled(businessId)) {
          await releaseSaleImeis(businessId, id).catch(() => {});
        }
        return NextResponse.json({
          success: true,
          message: `Invoice #${removed.invoiceNumber} deleted successfully.`,
          fallback: true,
        });
      }
    } catch (fallbackErr: any) {
      const isFiscal = fallbackErr.message?.includes("fiscalized") || fallbackErr.message?.includes("FBR");
      return NextResponse.json(
        { success: false, error: fallbackErr.message || "Failed to delete invoice." },
        { status: isFiscal ? 403 : 400 }
      );
    }

    const isFiscalizedError = err.message?.includes("fiscalized") || err.message?.includes("FBR");
    return NextResponse.json(
      { success: false, error: err.message || "Failed to delete invoice." },
      { status: isFiscalizedError ? 403 : 400 }
    );
  }
}

