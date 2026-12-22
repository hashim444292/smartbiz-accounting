import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveBusinessId } from "@/lib/businessHelper";
import { fallbackStore, storeUpdateExpense, storeDeleteExpense } from "@/lib/fallbackStore";
import { getSession } from "@/lib/auth";
import { createSafeAuditLog } from "@/lib/auditHelper";

export const dynamic = "force-dynamic";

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
    const editReason = body.editReason || "Expense details modified by administrator";

    const existing = await prisma.expense.findFirst({
      where: { id, businessId },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: "Expense not found" }, { status: 404 });
    }

    const previousSnapshot = {
      description: existing.description,
      amount: existing.amount.toString(),
      paidTo: existing.paidTo,
    };

    const updatedExpense = await prisma.$transaction(async (tx) => {
      const updated = await tx.expense.update({
        where: { id },
        data: {
          description: body.description !== undefined ? body.description : existing.description,
          amount: body.amount !== undefined ? Number(body.amount) : existing.amount,
          paidTo: body.paidTo !== undefined ? body.paidTo : existing.paidTo,
          paymentMethod: body.paymentMethod !== undefined ? body.paymentMethod : existing.paymentMethod,
          categoryId: body.categoryId !== undefined ? body.categoryId : existing.categoryId,
          isEdited: true,
          editCount: { increment: 1 },
          updatedById: editorId,
          updatedByName: editorName,
          editReason,
          updatedAt: new Date(),
        },
        include: { category: true, account: true, branch: true },
      });

      const oldAmt = Number(existing.amount || 0);
      const newAmt = body.amount !== undefined ? Number(body.amount) : oldAmt;
      const diff = oldAmt - newAmt;
      if (diff !== 0 && existing.accountId) {
        await tx.cashBankAccount.update({
          where: { id: existing.accountId },
          data: { balance: { increment: diff } },
        }).catch(() => null);
      }

      await createSafeAuditLog(tx, {
        businessId,
        userId: editorId,
        userName: editorName,
        userEmail: editorEmail,
        branchId: existing.branchId,
        action: "UPDATE_EXPENSE",
        entity: "Expense",
        entityId: id,
        details: `Modified Expense: ${existing.description} (Reason: ${editReason})`,
        changes: JSON.stringify({
          previous: previousSnapshot,
          updated: {
            description: updated.description,
            amount: updated.amount.toString(),
            paidTo: updated.paidTo,
          },
        }),
      });

      return updated;
    });

    return NextResponse.json({ success: true, data: updatedExpense });
  } catch {
    const session = await getSession();
    const updated = storeUpdateExpense(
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
      return NextResponse.json({ success: false, error: "Expense not found" }, { status: 404 });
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
    const editorId = session.userId;
    const editorName = session.name || "Administrator";
    const editorEmail = session.email || "admin@smartbiz.com";
    let deleteReason = "Deleted by user";
    try {
      const delBody = await req.json();
      if (delBody?.reason) deleteReason = String(delBody.reason);
    } catch {}

    const existing = await prisma.expense.findFirst({
      where: { id, businessId },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: "Expense not found" }, { status: 404 });
    }

    await prisma.$transaction(async (tx) => {
      if (existing.accountId && Number(existing.amount || 0) > 0) {
        await tx.cashBankAccount.update({
          where: { id: existing.accountId },
          data: { balance: { increment: Number(existing.amount) } },
        }).catch(() => null);
      }

      const jes = await tx.journalEntry.findMany({
        where: { businessId, referenceId: id },
        include: { lines: true },
      });
      if (jes.length > 0) {
        for (const je of jes) {
          for (const line of je.lines) {
            const delta = Number(line.credit) - Number(line.debit);
            await tx.account.update({
              where: { id: line.accountId },
              data: { balance: { increment: delta } },
            }).catch(() => null);
          }
        }
        await tx.journalLine.deleteMany({ where: { journalEntryId: { in: jes.map((j) => j.id) } } });
        await tx.journalEntry.deleteMany({ where: { id: { in: jes.map((j) => j.id) } } });
      }

      await tx.expense.delete({ where: { id } });

      await createSafeAuditLog(tx, {
        businessId,
        userId: editorId,
        userName: editorName,
        userEmail: editorEmail,
        branchId: existing.branchId,
        action: "DELETE_EXPENSE",
        entity: "Expense",
        entityId: id,
        details: `Deleted Expense: ${existing.description} - Rs ${Number(existing.amount).toLocaleString()} (Reason: ${deleteReason})`,
      });
    });

    return NextResponse.json({ success: true });
  } catch {
    const session = await getSession();
    const businessId = await getActiveBusinessId(req);
    const deleted = storeDeleteExpense(id, businessId, {
      userId: session?.userId,
      name: session?.name,
      email: session?.email,
    });

    if (!deleted) {
      return NextResponse.json({ success: false, error: "Expense not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, fallback: true });
  }
}
