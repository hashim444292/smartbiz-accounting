import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fallbackStore } from "@/lib/fallbackStore";
import { getActiveBusinessId } from "@/lib/businessHelper";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

async function isDigitalInvoicingBusiness(businessId: string): Promise<boolean> {
  try {
    const [settings, biz] = await Promise.all([
      prisma.appSetting.findMany({
        where: {
          businessId,
          key: { in: ["fbr_integration_type", "fbr_pos_id", "software_package_type"] },
        },
      }),
      prisma.business.findUnique({
        where: { id: businessId },
        select: { packageType: true },
      }),
    ]);

    const pkg =
      settings.find((s) => s.key === "software_package_type")?.value ||
      biz?.packageType ||
      "";
    const fbrType = settings.find((s) => s.key === "fbr_integration_type")?.value || "";
    const posId = settings.find((s) => s.key === "fbr_pos_id")?.value || "";

    if (pkg === "POS_ONLY" || pkg === "COMPLETE_ACCOUNTING") return false;
    if (pkg === "FBR_INVOICING_ONLY") return true;
    if (fbrType === "DIGITAL_INVOICING" || fbrType === "BOTH") return true;
    if (fbrType === "TIER1_POS" || Boolean(posId)) return false;
    return false;
  } catch {
    const comp = fallbackStore.companies.find((c) => c.id === businessId);
    const pkg = (comp as any)?.packageType || "";
    if (pkg === "POS_ONLY" || pkg === "COMPLETE_ACCOUNTING") return false;
    if (pkg === "FBR_INVOICING_ONLY") return true;
    return false;
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const businessId = await getActiveBusinessId(req);
  const customerId = params.id;
  if (!customerId) {
    return NextResponse.json({ success: false, error: "Customer ID is required" }, { status: 400 });
  }

  const body = await req.json();
  const isDiRequired = await isDigitalInvoicingBusiness(businessId);

  const name = body.name ? String(body.name).trim() : "";
  if (!name) {
    return NextResponse.json({ success: false, error: "Customer name is required" }, { status: 400 });
  }

  const phone = body.phone ? String(body.phone).trim() : "";
  if (!isDiRequired && !phone) {
    return NextResponse.json({ success: false, error: "Phone number is required" }, { status: 400 });
  }

  const cleanNtn = body.ntn ? String(body.ntn).trim().replace(/[^0-9]/g, "") : "";
  const cleanCnic = body.cnic ? String(body.cnic).trim().replace(/[^0-9]/g, "") : "";
  const requestedStatus = body.taxStatus || (cleanNtn.length >= 7 ? "REGISTERED" : "UNREGISTERED");

  if (isDiRequired) {
    if (requestedStatus === "REGISTERED" || cleanNtn.length >= 7) {
      if (cleanNtn.length < 7) {
        return NextResponse.json(
          { success: false, error: "Registered taxpayers require a valid 7 or 8-digit NTN (e.g. 1234567-8)." },
          { status: 400 }
        );
      }
    } else {
      if (!cleanCnic) {
        return NextResponse.json(
          { success: false, error: "Customer does not have an NTN, so providing a 13-digit CNIC / NIC is mandatory." },
          { status: 400 }
        );
      }
      if (cleanCnic.length !== 13) {
        return NextResponse.json(
          { success: false, error: "CNIC / NIC must be exactly 13 digits (e.g. 42101-1234567-1)." },
          { status: 400 }
        );
      }
    }
  }

  const formattedCnic =
    cleanCnic.length === 13
      ? `${cleanCnic.slice(0, 5)}-${cleanCnic.slice(5, 12)}-${cleanCnic.slice(12)}`
      : null;

  const taxProfile = {
    ntn: cleanNtn.length >= 7 ? (body.ntn ? String(body.ntn).trim() : cleanNtn) : null,
    cnic: formattedCnic || (cleanCnic ? cleanCnic : null),
    province: body.province ? String(body.province).trim() : isDiRequired ? "Sindh" : "",
    taxStatus: cleanNtn.length >= 7 || requestedStatus === "REGISTERED" ? "REGISTERED" : "UNREGISTERED",
    userNotes: body.notes || null,
  };
  const notesJson = JSON.stringify(taxProfile);

  try {
    const existing = await prisma.customer.findFirst({
      where: { id: customerId, businessId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Customer not found" }, { status: 404 });
    }

    const updated = await prisma.customer.update({
      where: { id: customerId },
      data: {
        name,
        businessName: body.businessName ? String(body.businessName).trim() : null,
        phone: phone || null,
        email: body.email ? String(body.email).trim() : null,
        address: body.address ? String(body.address).trim() : null,
        creditLimit: body.creditLimit ? Number(body.creditLimit) : null,
        notes: notesJson,
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        ...updated,
        ntn: taxProfile.ntn || "",
        cnic: taxProfile.cnic || "",
        province: taxProfile.province,
        taxStatus: taxProfile.taxStatus,
      },
    });
  } catch {
    const idx = fallbackStore.customers.findIndex(
      (c: any) => c.id === customerId && c.businessId === businessId
    );
    if (idx === -1) {
      return NextResponse.json({ success: false, error: "Customer not found" }, { status: 404 });
    }
    const existing = fallbackStore.customers[idx] as any;
    const updated = {
      ...existing,
      name,
      businessName: body.businessName ? String(body.businessName).trim() : null,
      phone: phone || null,
      email: body.email ? String(body.email).trim() : null,
      address: body.address ? String(body.address).trim() : null,
      creditLimit: body.creditLimit ? Number(body.creditLimit) : null,
      ntn: taxProfile.ntn || "",
      cnic: taxProfile.cnic || "",
      province: taxProfile.province,
      taxStatus: taxProfile.taxStatus,
      notes: notesJson,
    };
    fallbackStore.customers[idx] = updated;
    return NextResponse.json({ success: true, data: updated, fallback: true });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: { id: string } }
) {
  return PUT(req, context);
}
