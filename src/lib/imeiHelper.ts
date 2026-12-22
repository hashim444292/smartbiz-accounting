import { prisma } from "@/lib/prisma";
import { fallbackStore } from "@/lib/fallbackStore";

export type ImeiStatus = "IN_STOCK" | "SOLD" | "RETURNED_TO_SUPPLIER";

export interface ImeiRecord {
  imei: string;
  productId: string;
  productName?: string;
  branchId?: string | null;
  purchaseId?: string | null;
  purchaseNumber?: string | null;
  saleId?: string | null;
  invoiceNumber?: string | null;
  lastReturnedSaleId?: string | null;
  status: ImeiStatus;
  createdAt: string;
  soldAt?: string | null;
  returnedAt?: string | null;
}

const ENABLE_IMEI_KEY = "enable_imei_tracking";
const IMEI_REGISTRY_KEY = "imei_registry";

const memoryImeiFlags = new Map<string, boolean>();
const memoryImeiRegistries = new Map<string, ImeiRecord[]>();

/** Parse raw IMEI string or array into clean, unique, non-empty IMEI strings. */
export function parseImeiInput(raw: string | string[] | undefined | null): string[] {
  if (!raw) return [];
  const parts = Array.isArray(raw)
    ? raw.flatMap((r) => String(r ?? "").split(/[\n,\s;]+/))
    : String(raw).split(/[\n,\s;]+/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

export async function isImeiTrackingEnabled(businessId: string): Promise<boolean> {
  if (!businessId) return false;
  try {
    const [settings, biz] = await Promise.all([
      prisma.appSetting.findMany({
        where: {
          businessId,
          key: { in: [ENABLE_IMEI_KEY, "fbr_integration_type", "fbr_pos_id", "software_package_type"] },
        },
      }),
      prisma.business.findUnique({
        where: { id: businessId },
        select: { packageType: true },
      }),
    ]);
    const sMap: Record<string, string> = {};
    for (const s of settings) sMap[s.key] = s.value;

    const pkgType = sMap["software_package_type"] || (biz as any)?.packageType || "";
    const intType = sMap["fbr_integration_type"] || (sMap["fbr_pos_id"] ? "TIER1_POS" : "DIGITAL_INVOICING");
    const isDiOnly = pkgType !== "ACCOUNTING_ONLY" && intType === "DIGITAL_INVOICING";
    if (isDiOnly) return false;

    return sMap[ENABLE_IMEI_KEY] === "true";
  } catch {
    const company = fallbackStore.companies.find((c: any) => c.id === businessId) as any;
    if (company) {
      const pkgType = company.packageType || "FULL_SUITE";
      const intType = company.integrationType || company.fbrIntegrationType || "DIGITAL_INVOICING";
      const isDiOnly = pkgType !== "ACCOUNTING_ONLY" && intType === "DIGITAL_INVOICING";
      if (isDiOnly) return false;
      return Boolean(company.enableImeiTracking);
    }
    return memoryImeiFlags.get(businessId) ?? false;
  }
}

export async function setImeiTrackingEnabled(businessId: string, enabled: boolean): Promise<void> {
  memoryImeiFlags.set(businessId, enabled);
  try {
    await prisma.appSetting.upsert({
      where: { businessId_key: { businessId, key: ENABLE_IMEI_KEY } },
      update: { value: enabled ? "true" : "false" },
      create: { businessId, key: ENABLE_IMEI_KEY, value: enabled ? "true" : "false" },
    });
  } catch {
    const company = fallbackStore.companies.find((c: any) => c.id === businessId) as any;
    if (company) {
      company.enableImeiTracking = enabled;
    }
  }
}

async function readRegistry(businessId: string): Promise<ImeiRecord[]> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { businessId_key: { businessId, key: IMEI_REGISTRY_KEY } },
    });
    if (!row?.value) return [];
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    const company = fallbackStore.companies.find((c: any) => c.id === businessId) as any;
    if (company) {
      return Array.isArray(company.imeiRecords) ? company.imeiRecords : [];
    }
    return memoryImeiRegistries.get(businessId) ?? [];
  }
}

async function writeRegistry(businessId: string, records: ImeiRecord[]): Promise<void> {
  memoryImeiRegistries.set(businessId, records);
  try {
    await prisma.appSetting.upsert({
      where: { businessId_key: { businessId, key: IMEI_REGISTRY_KEY } },
      update: { value: JSON.stringify(records) },
      create: { businessId, key: IMEI_REGISTRY_KEY, value: JSON.stringify(records) },
    });
  } catch {
    const company = fallbackStore.companies.find((c: any) => c.id === businessId) as any;
    if (company) {
      company.imeiRecords = records;
    }
  }
}

export async function getImeiRecords(
  businessId: string,
  filters?: {
    productId?: string;
    status?: ImeiStatus;
    branchId?: string | null;
    purchaseId?: string;
    saleId?: string;
  }
): Promise<ImeiRecord[]> {
  const records = await readRegistry(businessId);
  if (!filters) return records;
  return records.filter((r) => {
    if (filters.productId && r.productId !== filters.productId) return false;
    if (filters.status && r.status !== filters.status) return false;
    if (filters.branchId && r.branchId && r.branchId !== filters.branchId) return false;
    if (filters.purchaseId && r.purchaseId !== filters.purchaseId) return false;
    if (filters.saleId && r.saleId !== filters.saleId) return false;
    return true;
  });
}

export async function registerPurchaseImeis(
  businessId: string,
  params: {
    purchaseId: string;
    purchaseNumber?: string | null;
    branchId?: string | null;
    items: Array<{ productId: string; productName?: string; imeis: string[] }>;
  }
): Promise<void> {
  const registry = await readRegistry(businessId);
  const activeStockSet = new Set(
    registry.filter((r) => r.status === "IN_STOCK").map((r) => r.imei.toLowerCase())
  );

  const batchSeen = new Set<string>();
  const now = new Date().toISOString();
  const newRecords: ImeiRecord[] = [];

  for (const item of params.items) {
    const cleaned = parseImeiInput(item.imeis);
    for (const imei of cleaned) {
      const lower = imei.toLowerCase();
      if (batchSeen.has(lower)) {
        throw new Error(`Duplicate IMEI in purchase: ${imei}`);
      }
      if (activeStockSet.has(lower)) {
        throw new Error(`IMEI already exists in active stock: ${imei}`);
      }
      batchSeen.add(lower);
      newRecords.push({
        imei,
        productId: item.productId,
        productName: item.productName,
        branchId: params.branchId || null,
        purchaseId: params.purchaseId,
        purchaseNumber: params.purchaseNumber || null,
        saleId: null,
        invoiceNumber: null,
        status: "IN_STOCK",
        createdAt: now,
      });
    }
  }

  if (newRecords.length > 0) {
    await writeRegistry(businessId, [...registry, ...newRecords]);
  }
}

export async function markSaleImeisSold(
  businessId: string,
  params: {
    saleId: string;
    invoiceNumber?: string | null;
    items: Array<{ productId: string; imeis: string[] }>;
  }
): Promise<void> {
  const registry = await readRegistry(businessId);
  const now = new Date().toISOString();
  const batchSeen = new Set<string>();

  for (const item of params.items) {
    const cleaned = parseImeiInput(item.imeis);
    for (const imei of cleaned) {
      const lower = imei.toLowerCase();
      if (batchSeen.has(lower)) {
        throw new Error(`Duplicate IMEI selected in sale: ${imei}`);
      }
      batchSeen.add(lower);

      const idx = registry.findIndex(
        (r) => r.imei.toLowerCase() === lower && r.status === "IN_STOCK"
      );
      if (idx === -1) {
        throw new Error(`IMEI is not available in stock: ${imei}`);
      }
      if (item.productId && registry[idx].productId !== item.productId) {
        throw new Error(`IMEI ${imei} belongs to a different product`);
      }

      registry[idx] = {
        ...registry[idx],
        status: "SOLD",
        saleId: params.saleId,
        invoiceNumber: params.invoiceNumber || null,
        soldAt: now,
      };
    }
  }

  await writeRegistry(businessId, registry);
}

export async function markPurchaseReturnImeis(
  businessId: string,
  params: {
    purchaseId: string;
    imeis: string[];
  }
): Promise<void> {
  const cleaned = parseImeiInput(params.imeis);
  if (cleaned.length === 0) return;

  const registry = await readRegistry(businessId);
  const now = new Date().toISOString();

  for (const imei of cleaned) {
    const lower = imei.toLowerCase();
    const idx = registry.findIndex(
      (r) => r.imei.toLowerCase() === lower && r.purchaseId === params.purchaseId
    );
    if (idx === -1) {
      throw new Error(`IMEI ${imei} is not linked to this purchase bill`);
    }
    if (registry[idx].status !== "IN_STOCK") {
      throw new Error(`IMEI ${imei} cannot be returned (current status: ${registry[idx].status})`);
    }
    registry[idx] = {
      ...registry[idx],
      status: "RETURNED_TO_SUPPLIER",
      returnedAt: now,
    };
  }

  await writeRegistry(businessId, registry);
}

export async function markSaleReturnImeis(
  businessId: string,
  params: {
    saleId: string;
    imeis: string[];
  }
): Promise<void> {
  const cleaned = parseImeiInput(params.imeis);
  if (cleaned.length === 0) return;

  const registry = await readRegistry(businessId);
  const now = new Date().toISOString();

  for (const imei of cleaned) {
    const lower = imei.toLowerCase();
    const idx = registry.findIndex(
      (r) => r.imei.toLowerCase() === lower && r.saleId === params.saleId
    );
    if (idx === -1) {
      throw new Error(`IMEI ${imei} is not linked to this sale invoice`);
    }
    if (registry[idx].status !== "SOLD") {
      throw new Error(`IMEI ${imei} is not currently marked as SOLD`);
    }
    registry[idx] = {
      ...registry[idx],
      status: "IN_STOCK",
      lastReturnedSaleId: params.saleId,
      saleId: null,
      invoiceNumber: null,
      returnedAt: now,
    };
  }

  await writeRegistry(businessId, registry);
}

/**
 * Removes all IN_STOCK IMEIs linked to a purchase bill when that bill is deleted.
 * Blocks deletion if any IMEI from that purchase has already been SOLD.
 */
export async function removePurchaseImeis(businessId: string, purchaseId: string): Promise<void> {
  const registry = await readRegistry(businessId);
  const linked = registry.filter((r) => r.purchaseId === purchaseId);
  if (linked.length === 0) return;

  const sold = linked.filter((r) => r.status === "SOLD");
  if (sold.length > 0) {
    throw new Error(
      `Cannot delete purchase bill: ${sold.length} IMEI(s) (${sold.map((s) => s.imei).slice(0, 3).join(", ")}) have already been sold.`
    );
  }

  const remaining = registry.filter((r) => r.purchaseId !== purchaseId);
  await writeRegistry(businessId, remaining);
}

/**
 * Restores all SOLD IMEIs linked to a sale invoice back to IN_STOCK
 * when the sale is deleted, fully reversed, or credited back to inventory.
 */
export async function releaseSaleImeis(businessId: string, saleId: string): Promise<void> {
  const registry = await readRegistry(businessId);
  const now = new Date().toISOString();
  let changed = false;

  const updated = registry.map((r) => {
    if (r.saleId === saleId && r.status === "SOLD") {
      changed = true;
      return {
        ...r,
        status: "IN_STOCK" as ImeiStatus,
        lastReturnedSaleId: saleId,
        saleId: null,
        invoiceNumber: null,
        returnedAt: now,
      };
    }
    return r;
  });

  if (changed) {
    await writeRegistry(businessId, updated);
  }
}
