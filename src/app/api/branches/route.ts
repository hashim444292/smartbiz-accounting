import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveBusinessId } from "@/lib/businessHelper";
import { getSession } from "@/lib/auth";
import { fallbackStore, storeGetBranches, storeAddBranch } from "@/lib/fallbackStore";
import { round2 } from "@/lib/decimal";
import { getAllBranchFbrPosCredentials, saveBranchFbrPosCredentials } from "@/services/fbrService";

function isPlatformAdminRole(role?: string | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

function isPosEnabledBusiness(biz: any): boolean {
  if (!biz) return false;
  const sMap: Record<string, string> = {};
  if (Array.isArray(biz.settings)) {
    for (const s of biz.settings) sMap[s.key] = s.value;
  }
  const pkgType = sMap["software_package_type"] || biz.packageType || "";
  if (pkgType === "ACCOUNTING_ONLY") return false;
  const intType =
    sMap["fbr_integration_type"] ||
    biz.integrationType ||
    biz.fbrIntegrationType ||
    (sMap["fbr_pos_id"] ? "TIER1_POS" : "DIGITAL_INVOICING");
  if (intType === "DIGITAL_INVOICING" || intType === "NONE") return false;
  return intType === "TIER1_POS" || intType === "BOTH";
}

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    const canViewTokens = isPlatformAdminRole(session?.role);
    const businessId = await getActiveBusinessId(req);

    let branches: any[] = [];
    let sales: any[] = [];
    let expenses: any[] = [];
    let users: any[] = [];

    if (process.env.DATABASE_URL) {
      try {
        [branches, sales, expenses, users] = await Promise.all([
          prisma.branch.findMany({
            where: { businessId },
            orderBy: { createdAt: "asc" },
          }),
          prisma.sale.findMany({
            where: { businessId },
            select: { id: true, branchId: true, totalAmount: true },
          }),
          prisma.expense.findMany({
            where: { businessId },
            select: { id: true, branchId: true, amount: true },
          }),
          prisma.user.findMany({
            select: { id: true, name: true, email: true, role: true, branchId: true, isBranchManager: true },
          }),
        ]);
      } catch (err: any) {
        console.error("branches GET DB error:", err?.message || err);
        branches = storeGetBranches(businessId);
        sales = fallbackStore.sales.filter((s) => s.businessId === businessId);
        expenses = fallbackStore.expenses.filter((e) => e.businessId === businessId);
        users = fallbackStore.users.filter((u) => u.companyIds && u.companyIds.includes(businessId));
      }
    } else {
      branches = storeGetBranches(businessId);
      sales = fallbackStore.sales.filter((s) => s.businessId === businessId);
      expenses = fallbackStore.expenses.filter((e) => e.businessId === businessId);
      users = fallbackStore.users.filter((u) => u.companyIds && u.companyIds.includes(businessId));
    }

    const branchPosCreds = await getAllBranchFbrPosCredentials(businessId);

    // Attach computed branch statistics
    const branchesWithStats = branches.map((b) => {
      const branchSales = sales.filter((s) => s.branchId === b.id);
      const branchExpenses = expenses.filter((e) => e.branchId === b.id);
      const branchStaff = users.filter((u) => u.branchId === b.id);

      const totalSales = branchSales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0);
      const totalExpenses = branchExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
      const posCreds = branchPosCreds[b.id];

      return {
        ...b,
        fbrPosId: posCreds?.fbrPosId || "",
        ...(canViewTokens ? { fbrBearerToken: posCreds?.fbrBearerToken || "" } : {}),
        hasFbrPosConfig: Boolean(posCreds?.fbrPosId && posCreds?.fbrBearerToken),
        staffCount: branchStaff.length,
        staffMembers: branchStaff.map((u: any) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          isBranchManager: Boolean(u.isBranchManager),
        })),
        totalSales: round2(totalSales),
        totalExpenses: round2(totalExpenses),
        netProfit: round2(totalSales - totalExpenses),
      };
    });

    return NextResponse.json({
      success: true,
      data: branchesWithStats,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch branches" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session || !isPlatformAdminRole(session.role)) {
      return NextResponse.json(
        { success: false, error: "Access denied. Only Platform Admin can provision new branches for this company. Please contact support to add branches." },
        { status: 403 }
      );
    }

    const businessId = await getActiveBusinessId(req);
    const body = await req.json();

    if (!body.name || !body.name.trim()) {
      return NextResponse.json(
        { success: false, error: "Branch name is required." },
        { status: 400 }
      );
    }

    // Validate Super Admin authorization gate & POS eligibility
    let comp: any = null;
    try {
      comp = await prisma.business.findUnique({ where: { id: businessId }, include: { settings: true } });
    } catch {
      comp = fallbackStore.companies.find((c) => c.id === businessId);
    }
    const canCreateBranches = Boolean(comp?.canCreateBranches);

    if (!canCreateBranches && !isPlatformAdminRole(session?.role)) {
      return NextResponse.json(
        {
          success: false,
          error: "Multi-Branch Management is not enabled for your company. Please contact the Super Admin to authorize sub-branches for your account.",
        },
        { status: 403 }
      );
    }

    const branchData = {
      businessId,
      name: body.name.trim(),
      code: body.code?.trim() || `BR-${Date.now().toString().slice(-3)}`,
      address: body.address?.trim() || null,
      city: body.city?.trim() || "Karachi",
      phone: body.phone?.trim() || null,
      email: body.email?.trim() || null,
      managerName: body.managerName?.trim() || null,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
    };

    const allowPosCreds = isPosEnabledBusiness(comp);

    try {
      const newBranch = await prisma.branch.create({
        data: branchData,
      });
      if (allowPosCreds && (body.fbrPosId !== undefined || body.fbrBearerToken !== undefined)) {
        await saveBranchFbrPosCredentials(businessId, newBranch.id, {
          fbrPosId: body.fbrPosId,
          fbrBearerToken: body.fbrBearerToken,
        });
      }
      return NextResponse.json({
        success: true,
        data: {
          ...newBranch,
          fbrPosId: allowPosCreds ? String(body.fbrPosId || "").trim() : "",
        },
        message: "Branch created successfully",
      });
    } catch {
      const fallbackBranch = storeAddBranch(branchData);
      if (allowPosCreds && (body.fbrPosId !== undefined || body.fbrBearerToken !== undefined)) {
        await saveBranchFbrPosCredentials(businessId, fallbackBranch.id, {
          fbrPosId: body.fbrPosId,
          fbrBearerToken: body.fbrBearerToken,
        });
      }
      return NextResponse.json({
        success: true,
        data: {
          ...fallbackBranch,
          fbrPosId: allowPosCreds ? String(body.fbrPosId || "").trim() : "",
        },
        message: "Branch created successfully in fallback store",
        fallback: true,
      });
    }
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create branch" },
      { status: 500 }
    );
  }
}
