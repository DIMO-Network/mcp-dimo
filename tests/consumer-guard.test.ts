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
    await assertVehicleAccess({ userAddress: "0xaaa" } as never, 42, fetchImpl);
  });

  it("rejects another user's vehicle", async () => {
    const fetchImpl = identityFetchStub({ 42: "0xaaa" });
    await expect(
      assertVehicleAccess({ userAddress: "0xbbb" } as never, 42, fetchImpl),
    ).rejects.toThrow(/not accessible/);
  });

  it("rejects unknown vehicles", async () => {
    const fetchImpl = identityFetchStub({});
    await expect(
      assertVehicleAccess({ userAddress: "0xaaa" } as never, 999, fetchImpl),
    ).rejects.toThrow();
  });

  it("rejects when consumer mode has no authenticated user", async () => {
    await expect(
      assertVehicleAccess({ consumerMode: true } as never, 42, async () => {
        throw new Error("must not fetch");
      }),
    ).rejects.toThrow(/not accessible/);
  });

  it("is case-insensitive on addresses", async () => {
    const fetchImpl = identityFetchStub({ 42: "0xAaA" });
    await assertVehicleAccess({ userAddress: "0xaaa" } as never, 42, fetchImpl);
  });

  it("no-ops outside consumer mode", async () => {
    await assertVehicleAccess({ consumerMode: false } as never, 42, async () => {
      throw new Error("must not fetch");
    });
  });
});
