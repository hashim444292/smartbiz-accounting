import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getActiveBusinessId, getActiveBranchId } from "@/lib/businessHelper";
import { getImeiRecords, isImeiTrackingEnabled, ImeiStatus } from "@/lib/imeiHelper";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const businessId = await getActiveBusinessId(req);
    const { branchId: activeBranchId } = await getActiveBranchId(req);
    const enabled = await isImeiTrackingEnabled(businessId);

    const { searchParams } = new URL(req.url);
    const productId = searchParams.get("productId") || undefined;
    const status = (searchParams.get("status") as ImeiStatus | null) || undefined;
    const branchId = searchParams.get("branchId") || activeBranchId || undefined;
    const purchaseId = searchParams.get("purchaseId") || undefined;
    const saleId = searchParams.get("saleId") || undefined;

    const data = enabled
      ? await getImeiRecords(businessId, { productId, status, branchId, purchaseId, saleId })
      : [];

    return NextResponse.json({ success: true, enabled, data });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to fetch IMEI records" },
      { status: 500 }
    );
  }
}
