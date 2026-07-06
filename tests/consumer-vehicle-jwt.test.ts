import { describe, it, expect } from "bun:test";
import { getVehicleJwtWithValidation } from "../src/shared/command-helpers";
import type { AuthState } from "../src/shared/types";

// Regression for finding #1: in consumer mode the vehicle JWT is minted from the
// developer license and must NOT require a user OAuth token. Before the fix,
// ensureVehicleJwt threw "User not authenticated" and every consumer telemetry
// call failed after passing the ownership guard.
describe("consumer-mode vehicle JWT", () => {
  it("mints a vehicle JWT without a user OAuth token", async () => {
    let exchanged = false;
    const authState = {
      vehicleJwts: new Map(),
      consumerMode: true,
      userAddress: "0xaaa",
      developerJwt: { headers: { Authorization: "Bearer dev" } },
      dimo: {
        tokenexchange: {
          getVehicleJwt: async () => {
            exchanged = true;
            return { headers: { Authorization: "Bearer vehicle" } };
          },
        },
      },
    } as unknown as AuthState;

    const result = await getVehicleJwtWithValidation(authState, 42);
    expect(result.error).toBeUndefined();
    expect(result.jwt?.headers?.Authorization).toBe("Bearer vehicle");
    expect(exchanged).toBe(true);
  });

  it("still requires a user OAuth token in developer (non-consumer) mode", async () => {
    const authState = {
      vehicleJwts: new Map(),
      consumerMode: false,
      developerJwt: { headers: { Authorization: "Bearer dev" } },
      dimo: {
        tokenexchange: {
          getVehicleJwt: async () => ({ headers: { Authorization: "Bearer vehicle" } }),
        },
      },
    } as unknown as AuthState;

    const result = await getVehicleJwtWithValidation(authState, 42);
    expect(result.error).toBeDefined();
  });
});
