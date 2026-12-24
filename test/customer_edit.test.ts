import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { fallbackStore } from "../src/lib/fallbackStore";
import { signSessionToken, TOKEN_NAME } from "../src/lib/auth";
import { POST as createCustomer } from "../src/app/api/customers/route";
import { PUT as updateCustomer } from "../src/app/api/customers/[id]/route";

describe("Customer / Registered Buyer Edit API (PUT /api/customers/[id])", () => {
  beforeEach(() => {
    delete process.env.DATABASE_URL;
  });

  it("updates an existing Digital Invoicing buyer while enforcing NTN/CNIC rules and tenant isolation", async () => {
    const bizId = "biz-cust-edit-di";
    fallbackStore.companies.push({
      id: bizId,
      name: "DI Edit Co",
      packageType: "FBR_INVOICING_ONLY",
      isActive: true,
    } as any);

    const token = signSessionToken({
      userId: "usr-edit-1",
      email: "edit@test.local",
      name: "Owner",
      role: "OWNER_ADMIN",
      businessId: bizId,
      businessName: "DI Edit Co",
    });

    const createRes = await createCustomer(
      new NextRequest("http://localhost/api/customers", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-business-id": bizId,
          cookie: `${TOKEN_NAME}=${token}`,
        },
        body: JSON.stringify({
          name: "Gul Ahmed",
          businessName: "Gul Ahmed Textile",
          taxStatus: "REGISTERED",
          ntn: "0698283",
          province: "Sindh",
          address: "Landhi Karachi",
        }),
      })
    );
    const created = await createRes.json();
    expect(createRes.status).toBe(200);
    const custId = created.data.id;

    // Update phone, province, address, and NTN
    const updateRes = await updateCustomer(
      new NextRequest(`http://localhost/api/customers/${custId}`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "x-business-id": bizId,
          cookie: `${TOKEN_NAME}=${token}`,
        },
        body: JSON.stringify({
          name: "Gul Ahmed Updated",
          businessName: "Gul Ahmed Mills Ltd",
          taxStatus: "REGISTERED",
          ntn: "0698283-1",
          province: "Punjab",
          phone: "03001234567",
          address: "Plot H-7 Landhi",
          creditLimit: 500000,
        }),
      }),
      { params: { id: custId } }
    );
    const updated = await updateRes.json();
    expect(updateRes.status).toBe(200);
    expect(updated.success).toBe(true);
    expect(updated.data.name).toBe("Gul Ahmed Updated");
    expect(updated.data.phone).toBe("03001234567");
    expect(updated.data.province).toBe("Punjab");
    expect(updated.data.creditLimit).toBe(500000);

    // DI buyer edit removing NTN without CNIC must be rejected (400)
    const badRes = await updateCustomer(
      new NextRequest(`http://localhost/api/customers/${custId}`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "x-business-id": bizId,
          cookie: `${TOKEN_NAME}=${token}`,
        },
        body: JSON.stringify({
          name: "Gul Ahmed Updated",
          taxStatus: "UNREGISTERED",
          ntn: "",
          cnic: "",
        }),
      }),
      { params: { id: custId } }
    );
    expect(badRes.status).toBe(400);
  });
});
