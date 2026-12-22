import { NextRequest, NextResponse } from "next/server";
import { getSession, getActiveBusinessCookie } from "@/lib/auth";
import { prisma, isDesktopOffline } from "@/lib/prisma";
import { fallbackStore } from "@/lib/fallbackStore";
import { readDesktopDatabaseState } from "@/lib/desktopDatabase";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const reqCookie = req.cookies.get("sb_active_business_id")?.value;
    const activeCookie = reqCookie || getActiveBusinessCookie() || fallbackStore.activeBusinessId;

    // 1. If user is logged in
    if (session) {
      let accessibleCompanies: any[] = [];
      let activeCompany: any = null;
      try {
        if (session.role === "SUPER_ADMIN" || session.role === "ADMIN") {
          accessibleCompanies = await prisma.business.findMany({
            orderBy: { name: "asc" },
            include: { settings: true },
          });
        } else {
          const memberships = await prisma.businessMember.findMany({
            where: { userId: session.userId },
            include: { business: { include: { settings: true } } },
          });
          accessibleCompanies = memberships.map((m: any) => m.business);
        }

        const formatBiz = (b: any) => {
          if (!b) return b;
          const sMap: Record<string, string> = {};
          ((b.settings as any) || []).forEach((s: any) => {
            sMap[s.key] = s.value;
          });
          const intType =
            sMap["fbr_integration_type"] ||
            (sMap["fbr_pos_id"] ? "TIER1_POS" : "DIGITAL_INVOICING");
          const pkg = sMap["software_package_type"] || b.packageType || "FULL_SUITE";
          const isDi = pkg !== "ACCOUNTING_ONLY" && (intType === "DIGITAL_INVOICING" || intType === "BOTH");
          const rawModules = Array.isArray(b.enabledModules) ? b.enabledModules : [];
          const resolvedModules =
            rawModules.length > 0
              ? rawModules
              : pkg === "ACCOUNTING_ONLY"
                ? ["sales", "purchases", "inventory", "accounting", "reports", "aiEntry", "bulkImport"]
                : pkg === "FBR_INVOICING_ONLY"
                  ? ["sales", "pos", "compliance", "bulkImport", "reports"]
                  : ["sales", "pos", "purchases", "inventory", "accounting", "compliance", "reports", "aiEntry", "bulkImport"];
          return {
            ...b,
            packageType: pkg,
            enabledModules: resolvedModules,
            integrationType: intType,
            fbrIntegrationType: intType,
            fbrPosId: sMap["fbr_pos_id"] || null,
            enableImeiTracking: !isDi && sMap["enable_imei_tracking"] === "true",
          };
        };

        accessibleCompanies = accessibleCompanies.map(formatBiz);

        const targetId = activeCookie || session.businessId;
        activeCompany =
          accessibleCompanies.find((c) => c.id === targetId) ||
          accessibleCompanies[0] ||
          formatBiz(await prisma.business.findUnique({ where: { id: targetId }, include: { settings: true } }));
      } catch {
        // Local Desktop DB or Fallback store
        const desktopDb = readDesktopDatabaseState();
        const baseCompanies =
          desktopDb && desktopDb.companies && desktopDb.companies.length > 0
            ? desktopDb.companies
            : fallbackStore.companies;

        if (session.role === "SUPER_ADMIN" || session.role === "ADMIN") {
          accessibleCompanies = baseCompanies;
        } else {
          const userCompanyIds = session.companyIds || [session.businessId];
          accessibleCompanies = baseCompanies.filter((c: any) =>
            userCompanyIds.includes(c.id)
          );
          if (accessibleCompanies.length === 0) {
            accessibleCompanies = [baseCompanies[0]];
          }
        }

        accessibleCompanies = accessibleCompanies.map((c: any) => {
          const fallbackInt =
            c.integrationType ||
            c.fbrIntegrationType ||
            (c.posId ? "TIER1_POS" : "DIGITAL_INVOICING");
          const pkg = c.packageType || "FULL_SUITE";
          let enabledModules = c.enabledModules;
          if (isDesktopOffline() && pkg === "ACCOUNTING_ONLY") {
            enabledModules = Array.from(
              new Set([
                ...(Array.isArray(enabledModules) ? enabledModules : []),
                "accounting",
                "inventory",
                "sales",
                "purchases",
                "reports",
                "pos",
                "bulkImport",
                "aiEntry",
              ])
            );
          }
          const isDi = pkg !== "ACCOUNTING_ONLY" && (fallbackInt === "DIGITAL_INVOICING" || fallbackInt === "BOTH");
          return {
            ...c,
            packageType: pkg,
            enabledModules,
            integrationType: fallbackInt,
            fbrIntegrationType: fallbackInt,
            enableImeiTracking: !isDi && Boolean(c.enableImeiTracking),
          };
        });

        const targetId = activeCookie || session.businessId;
        activeCompany =
          accessibleCompanies.find((c) => c.id === targetId) ||
          accessibleCompanies[0] ||
          fallbackStore.companies[0];
      }

      if (activeCompany) {
        fallbackStore.activeBusinessId = activeCompany.id;
        fallbackStore.business = activeCompany;
      }

      let branches: any[] = [];
      try {
        branches = await prisma.branch.findMany({
          where: { businessId: activeCompany.id, isActive: true },
          orderBy: { name: "asc" },
        });
      } catch {
        branches = fallbackStore.branches ? fallbackStore.branches.filter((b) => b.businessId === activeCompany.id && b.isActive) : [];
      }

      let dbUserModules: string[] = [];
      try {
        const u = await prisma.user.findUnique({
          where: { id: session.userId },
          select: { allowedModules: true },
        });
        if (u?.allowedModules) dbUserModules = u.allowedModules;
      } catch {}

      const liveUser = fallbackStore.users.find((u) => u.id === session.userId);

      return NextResponse.json({
        success: true,
        authenticated: true,
        user: {
          ...session,
          businessId: activeCompany?.id || session.businessId,
          businessName: activeCompany?.name || session.businessName,
          branchId: liveUser?.branchId !== undefined ? liveUser.branchId : (session.branchId || null),
          branchName: liveUser?.branchName !== undefined ? liveUser.branchName : (session.branchName || null),
          canCreateBranches: Boolean(activeCompany?.canCreateBranches),
          allowedModules:
            isDesktopOffline() && session.role === "OWNER_ADMIN"
              ? []
              : dbUserModules.length > 0
              ? dbUserModules
              : liveUser?.allowedModules || session.allowedModules || [],
        },
        activeCompany: activeCompany || {
          id: session.businessId,
          name: session.businessName,
        },
        companies: accessibleCompanies,
        branches,
      });
    }

    // 2. Unauthenticated default state (fallback for easy preview)
    const activeBiz =
      fallbackStore.companies.find((c) => c.id === activeCookie) ||
      fallbackStore.companies.find((c) => c.id === fallbackStore.activeBusinessId) ||
      fallbackStore.companies[0];

    fallbackStore.activeBusinessId = activeBiz.id;
    fallbackStore.business = activeBiz;

    const unauthBranches = fallbackStore.branches ? fallbackStore.branches.filter((b) => b.businessId === activeBiz.id && b.isActive) : [];

    return NextResponse.json({
      success: true,
      authenticated: false,
      user: {
        userId: "usr-1",
        email: "admin@smartbiz.com",
        name: "System Super Admin",
        role: "SUPER_ADMIN",
        businessId: activeBiz.id,
        businessName: activeBiz.name,
        companyIds: fallbackStore.companies.map((c) => c.id),
        branchId: null,
        branchName: null,
        canCreateBranches: Boolean(activeBiz.canCreateBranches),
      },
      activeCompany: activeBiz,
      companies: fallbackStore.companies,
      branches: unauthBranches,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch session" },
      { status: 500 }
    );
  }
}
