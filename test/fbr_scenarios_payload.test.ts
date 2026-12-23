import { describe, it, expect } from "vitest";
import { FBR_DI_SCENARIOS, cleanFbrToken } from "../src/services/fbrService";

describe("FBR Digital Invoicing Sandbox Scenarios & Token Sanitization", () => {
  it("sanitizes Bearer prefix, quotes, and whitespace from FBR tokens", () => {
    expect(cleanFbrToken('  "Bearer 90db2390-f98b-337b-96d4-1711ca79d9eb"  ')).toBe(
      "90db2390-f98b-337b-96d4-1711ca79d9eb"
    );
    expect(cleanFbrToken("Bearer 121f8deb-bb81-3e13-b49d-87f3b6792fe2")).toBe(
      "121f8deb-bb81-3e13-b49d-87f3b6792fe2"
    );
  });

  it("ensures SN001, SN002, and SN006 match official FBR PRAL Sandbox specs", () => {
    expect(FBR_DI_SCENARIOS.SN001.hsCode).toBe("0101.2100");
    expect(FBR_DI_SCENARIOS.SN001.buyerType).toBe("REGISTERED");
    expect(FBR_DI_SCENARIOS.SN001.rateString).toBe("18%");

    expect(FBR_DI_SCENARIOS.SN002.hsCode).toBe("0101.2100");
    expect(FBR_DI_SCENARIOS.SN002.buyerType).toBe("UNREGISTERED");
    expect(FBR_DI_SCENARIOS.SN002.rateString).toBe("18%");

    expect(FBR_DI_SCENARIOS.SN006.hsCode).toBe("0102.2930");
    expect(FBR_DI_SCENARIOS.SN006.saleType).toBe("Exempt goods");
    expect(FBR_DI_SCENARIOS.SN006.rateString).toBe("Exempt");
    expect(FBR_DI_SCENARIOS.SN006.sroScheduleNo).toBe("6th Schd Table I");
    expect(FBR_DI_SCENARIOS.SN006.sroItemSerialNo).toBe("100");
  });

  it("validates every scenario in FBR_DI_SCENARIOS has valid HS code format and required fields", () => {
    const entries = Object.values(FBR_DI_SCENARIOS);
    expect(entries.length).toBeGreaterThanOrEqual(19);
    for (const sc of entries) {
      expect(sc.id).toMatch(/^SN\d{3}$/);
      expect(sc.hsCode).toMatch(/^\d{4}\.\d{4}$/);
      expect(sc.saleType.length).toBeGreaterThan(0);
      expect(sc.uoM.length).toBeGreaterThan(0);
      expect(sc.rateString.length).toBeGreaterThan(0);
    }
  });
});
