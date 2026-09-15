import { describe, expect, test } from "bun:test";
import {
  generateAccountDocumentSharingUrl,
  generateLoginUrl,
  generateVehicleDataSharingUrl,
  VehicleDataSharingConfigSchema,
} from "../src/helpers/oauth";
import { accountDid } from "../src/helpers/account-jwt";

const base = {
  clientId: "0xb92d74B468B4047289AEa7c9B953066E39768C16",
  domain: "http://localhost:3333",
};

describe("brandName on login URLs", () => {
  test("login URL includes brandName when set", () => {
    const config = VehicleDataSharingConfigSchema.parse({ ...base, brandName: "Fleet App" });
    const url = new URL(generateLoginUrl(config));
    expect(url.searchParams.get("brandName")).toBe("Fleet App");
    expect(url.searchParams.get("entryState")).toBe("LOGIN");
  });

  test("vehicle data sharing URL includes brandName when set", () => {
    const config = VehicleDataSharingConfigSchema.parse({ ...base, brandName: "Fleet App" });
    const url = new URL(generateVehicleDataSharingUrl(config));
    expect(url.searchParams.get("brandName")).toBe("Fleet App");
    expect(url.searchParams.get("entryState")).toBe("VEHICLE_MANAGER");
  });

  test("brandName omitted when unset or empty", () => {
    for (const brandName of [undefined, ""]) {
      const config = VehicleDataSharingConfigSchema.parse({ ...base, brandName });
      expect(new URL(generateLoginUrl(config)).searchParams.has("brandName")).toBe(false);
      expect(new URL(generateVehicleDataSharingUrl(config)).searchParams.has("brandName")).toBe(false);
    }
  });
});

describe("account document sharing URL", () => {
  test("enters ACCOUNT_MANAGER and carries brandName, without vehicle permissions", () => {
    const config = VehicleDataSharingConfigSchema.parse({ ...base, brandName: "Fleet App" });
    const url = new URL(generateAccountDocumentSharingUrl(config));
    expect(url.searchParams.get("entryState")).toBe("ACCOUNT_MANAGER");
    expect(url.searchParams.get("clientId")).toBe(base.clientId);
    expect(url.searchParams.get("redirectUri")).toBe(base.domain);
    expect(url.searchParams.get("brandName")).toBe("Fleet App");
    expect(url.searchParams.has("permissions")).toBe(false);
    expect(url.searchParams.has("permissionTemplateId")).toBe(false);
  });

  test("account DID is did:ethr on Polygon for the user's wallet", () => {
    expect(accountDid("0x1234567890AbcdEF1234567890aBcdef12345678")).toBe(
      "did:ethr:137:0x1234567890AbcdEF1234567890aBcdef12345678",
    );
  });
});

describe("vehicle data sharing URL permissions", () => {
  test("requests all 8 privileges including GetRawData, with no template", () => {
    const url = new URL(generateVehicleDataSharingUrl(VehicleDataSharingConfigSchema.parse(base)));
    expect(url.searchParams.get("permissions")).toBe("11111111");
    expect(url.searchParams.has("permissionTemplateId")).toBe(false);
  });
});
