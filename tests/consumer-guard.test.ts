import type { AuthState } from "../src/shared/types";
import { describe, expect, it } from "bun:test";
import { assertVehicleAccess } from "../src/shared/consumer-guard";

function identityFetchStub(ownerByToken: Record<number, string>) {
  return async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    const tokenId: number = body.variables.tokenId;
    const owner = ownerByToken[tokenId];
    return new Response(
      JSON.stringify(
        owner
          ? { data: { vehicle: { owner, tokenId } } }
          : { errors: [{ message: "vehicle not found" }] },
      ),
      { headers: { "content-type": "application/json" } },
    );
  };
}

describe("assertVehicleAccess", () => {
  it("allows the vehicle owner", async () => {
    const fetchImpl = identityFetchStub({ 42: "0xaaa" });
    await assertVehicleAccess(
      { userAddress: "0xaaa" } as Pick<AuthState, "userAddress" | "consumerMode">,
      42,
      fetchImpl,
    );
  });

  it("rejects another user's vehicle", async () => {
    const fetchImpl = identityFetchStub({ 42: "0xaaa" });
    await expect(
      assertVehicleAccess(
        { userAddress: "0xbbb" } as Pick<AuthState, "userAddress" | "consumerMode">,
        42,
        fetchImpl,
      ),
    ).rejects.toThrow(/not accessible/);
  });

  it("rejects unknown vehicles", async () => {
    const fetchImpl = identityFetchStub({});
    await expect(
      assertVehicleAccess(
        { userAddress: "0xaaa" } as Pick<AuthState, "userAddress" | "consumerMode">,
        999,
        fetchImpl,
      ),
    ).rejects.toThrow();
  });

  it("rejects when consumer mode has no authenticated user", async () => {
    await expect(
      assertVehicleAccess(
        { consumerMode: true } as Pick<AuthState, "userAddress" | "consumerMode">,
        42,
        async () => {
          throw new Error("must not fetch");
        },
      ),
    ).rejects.toThrow(/not accessible/);
  });

  it("is case-insensitive on addresses", async () => {
    const fetchImpl = identityFetchStub({ 42: "0xAaA" });
    await assertVehicleAccess(
      { userAddress: "0xaaa" } as Pick<AuthState, "userAddress" | "consumerMode">,
      42,
      fetchImpl,
    );
  });

  it("no-ops outside consumer mode", async () => {
    await assertVehicleAccess(
      { consumerMode: false } as Pick<AuthState, "userAddress" | "consumerMode">,
      42,
      async () => {
        throw new Error("must not fetch");
      },
    );
  });

  it("rejects when identity api is unreachable (fail closed)", async () => {
    await expect(
      assertVehicleAccess(
        { userAddress: "0xaaa" } as Pick<AuthState, "userAddress" | "consumerMode">,
        42,
        async () => {
          throw new Error("network down");
        },
      ),
    ).rejects.toThrow(/not accessible/);
  });

  it("rejects on a non-JSON identity response (fail closed)", async () => {
    await expect(
      assertVehicleAccess(
        { userAddress: "0xaaa" } as Pick<AuthState, "userAddress" | "consumerMode">,
        42,
        async () =>
          new Response("Service Unavailable", { status: 503 }) as unknown as Response,
      ),
    ).rejects.toThrow(/not accessible/);
  });

  it("still verifies ownership when userAddress set without consumerMode", async () => {
    const fetchImpl = identityFetchStub({ 42: "0xbbb" });
    await expect(
      assertVehicleAccess(
        { userAddress: "0xaaa" } as Pick<AuthState, "userAddress" | "consumerMode">,
        42,
        fetchImpl,
      ),
    ).rejects.toThrow(/not accessible/);
  });
});
