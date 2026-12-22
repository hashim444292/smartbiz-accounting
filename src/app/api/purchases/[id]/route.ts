import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveBusinessId } from "@/lib/businessHelper";
import { fallbackStore, storeUpdatePurchase } from "@/lib/fallbackStore";
import { getSession } from "@/lib/auth";
import { createSafeAuditLog } from "@/lib/auditHelper";
import { isImeiTrackingEnabled, removePurchaseImeis } from "@/lib/imeiHelper";
import { enrichPurchase } from "@/services/purchaseService";
import { Decimal, toDecimal } from "@/lib/decimal";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const { id } = params;
  try {
    const businessId = await getActiveBusinessId(req);

    const purchase = await prisma.purchase.findFirst({
      where: { id, businessId },
      include: { supplier: true, items: true, branch: true },
    });

    if (!purchase) {
      return NextResponse.json({ success: false, error: "Purchase not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: enrichPurchase(purchase) });
  } catch {
    const businessId = await getActiveBusinessId(req);
    const purchase = fallbackStore.purchases.find((p) => p.id === id && p.businessId === businessId);

    if (!purchase) {
      return NextResponse.json({ success: false, error: "Purchase not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: enrichPurchase(purchase), fallback: true });
  }
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const { id } = params;
  const body = await req.json();

  try {
    const session = await getSession();
    const businessId = await getActiveBusinessId(req);
    const editorId = session?.userId || "usr-2";
    const editorName = session?.name || "Administrator";
    const editorEmail = session?.email || "admin@smartbiz.com";
    const editReason = body.editReason || "Purchase order modified by administrator";

    const existing = await prisma.purchase.findFirst({
      where: { id, businessId },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: "Purchase not found" }, { status: 404 });
    }

    const previousSnapshot = {
      supplierName: existing.supplierName,
      totalAmount: existing.totalAmount.toString(),
      paidAmount: existing.paidAmount.toString(),
      notes: existing.notes,
    };

    const updatedPurchase = await prisma.$transaction(async (tx) => {
      const updated = await tx.purchase.update({
        where: { id },
        data: {
          supplierName: body.supplierName !== undefined ? body.supplierName : existing.supplierName,
          notes: body.notes !== undefined ? body.notes : existing.notes,
          paymentMethod: body.paymentMethod !== undefined ? body.paymentMethod : existing.paymentMethod,
          paymentStatus: body.paymentStatus !== undefined ? body.paymentStatus : existing.paymentStatus,
          paidAmount: body.paidAmount !== undefined ? Number(body.paidAmount) : existing.paidAmount,
          remainingAmount:
            body.paidAmount !== undefined
              ? Math.max(0, Number(existing.totalAmount) - Number(body.paidAmount))
              : existing.remainingAmount,
          isEdited: true,
          editCount: { increment: 1 },
          updatedById: editorId,
          updatedByName: editorName,
          editReason,
          updatedAt: new Date(),
        },
        include: { supplier: true, items: true, branch: true },
      });

      await createSafeAuditLog(tx, {
        businessId,
        userId: editorId,
        userName: editorName,
        userEmail: editorEmail,
        branchId: existing.branchId,
        action: "UPDATE_PURCHASE",
        entity: "Purchase",
        entityId: id,
        details: `Modified Purchase Order #${existing.purchaseNumber} (Reason: ${editReason})`,
        changes: JSON.stringify({
          previous: previousSnapshot,
          updated: {
            supplierName: updated.supplierName,
            totalAmount: updated.totalAmount.toString(),
            paidAmount: updated.paidAmount.toString(),
            notes: updated.notes,
          },
        }),
      });

      return updated;
    });

    return NextResponse.json({ success: true, data: updatedPurchase });
  } catch {
    const session = await getSession();
    const updated = storeUpdatePurchase(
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
      return NextResponse.json({ success: false, error: "Purchase not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: updated, fallback: true });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getSession(req);
    const allowedRoles = ["SUPER_ADMIN", "ADMIN", "OWNER_ADMIN", "ACCOUNTANT"];
    if (!session?.userId || !allowedRoles.includes(session.role)) {
      return NextResponse.json(
        { success: false, error: "Forbidden. Insufficient permissions to delete purchase bills." },
        { status: 403 }
      );
    }

    const businessId = await getActiveBusinessId(req);
    const { id } = params;

    if (process.env.DATABASE_URL) {
      try {
        const existing = await prisma.purchase.findFirst({
          where: { id, businessId },
          include: { items: true },
        });
        if (!existing) {
          return NextResponse.json({ success: false, error: "Purchase bill not found" }, { status: 404 });
        }

        if (Number(existing.paidAmount || 0) > 0 || existing.paymentStatus === "PAID") {
          return NextResponse.json(
            { success: false, error: "Paid or partially paid purchase bills cannot be deleted. Use Purchase Return instead." },
            { status: 400 }
          );
        }

        const returnTxCount = await prisma.inventoryTransaction.count({
          where: { businessId, referenceId: id, type: "PURCHASE_RETURN" },
        });
        if (returnTxCount > 0) {
          return NextResponse.json(
            { success: false, error: "Cannot delete a purchase bill that already has returned items." },
            { status: 400 }
          );
        }

        if (await isImeiTrackingEnabled(businessId)) {
          await removePurchaseImeis(businessId, id);
        }

        await prisma.$transaction(async (tx) => {
          // 1. Revert supplier payable balance
          const remaining = toDecimal(existing.remainingAmount);
          if (existing.supplierId && remaining.gt(0)) {
            const supplier = await tx.supplier.findUnique({ where: { id: existing.supplierId } });
            if (supplier) {
              const newBal = Decimal.max(0, toDecimal(supplier.currentBalance).sub(remaining));
              await tx.supplier.update({
                where: { id: existing.supplierId },
                data: { currentBalance: newBal.toNumber() },
              });
            }
          }

          // 2. Revert inward stock added by this purchase
          for (const item of existing.items) {
            if (!item.productId) continue;
            const prod = await tx.product.findUnique({ where: { id: item.productId } });
            if (prod) {
              const nextStock = Decimal.max(0, toDecimal(prod.currentStock).sub(toDecimal(item.quantity)));
              await tx.product.update({
                where: { id: item.productId },
                data: { currentStock: nextStock.toNumber() },
              });
            }
          }

          // 3. Remove linked inventory transactions and journal entries
          await tx.inventoryTransaction.deleteMany({
            where: { businessId, referenceId: id },
          });
          const jes = await tx.journalEntry.findMany({
            where: { businessId, referenceId: id },
            include: { lines: true },
          });
          if (jes.length > 0) {
            for (const je of jes) {
              for (const line of je.lines) {
                const netDelta = toDecimal(line.credit).sub(toDecimal(line.debit)).toNumber();
                await tx.account.update({
                  where: { id: line.accountId },
                  data: { balance: { increment: netDelta } },
                }).catch(() => null);
              }
            }
            await tx.journalLine.deleteMany({ where: { journalEntryId: { in: jes.map((j) => j.id) } } });
            await tx.journalEntry.deleteMany({ where: { id: { in: jes.map((j) => j.id) } } });
          }

          // 4. Delete purchase items & purchase
          await tx.purchaseItem.deleteMany({ where: { purchaseId: id } });
          await tx.purchase.delete({ where: { id } });

          await createSafeAuditLog(tx, {
            businessId,
            userId: session.userId,
            userName: session.name || "Admin",
            userEmail: session.email || "",
            branchId: existing.branchId,
            action: "DELETE_PURCHASE",
            entity: "Purchase",
            entityId: id,
            details: `Deleted unpaid Purchase Bill #${existing.purchaseNumber} and reverted inward stock & supplier balance`,
          });
        });

        return NextResponse.json({
          success: true,
          message: `Unpaid Purchase Bill #${existing.purchaseNumber} deleted and stock reverted.`,
        });
      } catch (dbErr: any) {
        if (!dbErr.message?.includes("Can't reach database server") && dbErr.code !== "P1001") {
          return NextResponse.json({ success: false, error: dbErr.message || "Failed to delete purchase" }, { status: 400 });
        }
      }
    }

    // FallbackStore delete for unpaid purchase
    const idx = fallbackStore.purchases.findIndex((p) => p.id === id && p.businessId === businessId);
    if (idx === -1) {
      return NextResponse.json({ success: false, error: "Purchase bill not found" }, { status: 404 });
    }
    const fbPurchase = fallbackStore.purchases[idx];
    if (Number(fbPurchase.paidAmount || 0) > 0 || fbPurchase.paymentStatus === "PAID") {
      return NextResponse.json(
        { success: false, error: "Paid or partially paid purchase bills cannot be deleted." },
        { status: 400 }
      );
    }

    if (await isImeiTrackingEnabled(businessId)) {
      try {
        await removePurchaseImeis(businessId, id);
      } catch (imeiErr: any) {
        return NextResponse.json({ success: false, error: imeiErr.message }, { status: 400 });
      }
    }

    if (fbPurchase.supplierId && Number(fbPurchase.remainingAmount || 0) > 0) {
      const sup = fallbackStore.suppliers.find((s) => s.id === fbPurchase.supplierId && s.businessId === businessId);
      if (sup) sup.currentBalance = Math.max(0, Number(sup.currentBalance || 0) - Number(fbPurchase.remainingAmount || 0));
    }
    for (const item of fbPurchase.items || []) {
      const prod = fallbackStore.products.find((p) => p.id === item.productId && p.businessId === businessId);
      if (prod) prod.currentStock = Math.max(0, Number(prod.currentStock || 0) - Number(item.quantity || 0));
    }
    fallbackStore.purchases.splice(idx, 1);

    return NextResponse.json({
      success: true,
      message: `Unpaid Purchase Bill #${fbPurchase.purchaseNumber} deleted and stock reverted.`,
      fallback: true,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || "Failed to delete purchase" }, { status: 500 });
  }
}
