import type { AuthState } from "../src/shared/types";
import { describe, expect, it } from "bun:test";
import { assertVehicleAccess } from "../src/shared/consumer-guard";

const CLIENT = "0xclient";
const future = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();
const past = () => new Date(Date.now() - 60 * 60 * 1000).toISOString();

interface VehicleFixture {
  owner?: string;
  privileges?: { user: string; expiresAt?: string }[];
  sacds?: { grantee: string; expiresAt?: string }[];
}

function accessStub(vehicles: Record<number, VehicleFixture | undefined>): typeof fetch {
  return (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    const tokenId: number = body.variables.tokenId;
    const v = vehicles[tokenId];
    const payload = v
      ? {
          data: {
            vehicle: {
              owner: v.owner ?? null,
              privileges: { nodes: v.privileges ?? [] },
              sacds: { nodes: v.sacds ?? [] },
            },
          },
        }
      : { errors: [{ message: "vehicle not found" }] };
    return new Response(JSON.stringify(payload), { headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

const consumer = (userAddress?: string) =>
  ({ consumerMode: true, userAddress }) as Pick<AuthState, "userAddress" | "consumerMode">;

function assertAccess(authState: Pick<AuthState, "userAddress" | "consumerMode">, tokenId: number, fetchImpl: typeof fetch) {
  return assertVehicleAccess(authState, tokenId, { clientId: CLIENT, fetchImpl });
}

describe("assertVehicleAccess — grantee-aware + shared", () => {
  const sharedWithLicense = [{ grantee: CLIENT, expiresAt: future() }];

  it("allows the owner when the vehicle is shared with the license", async () => {
    const stub = accessStub({ 42: { owner: "0xaaa", sacds: sharedWithLicense } });
    await assertAccess(consumer("0xaaa"), 42, stub);
  });

  it("allows an active privilege grantee (non-owner)", async () => {
    const stub = accessStub({ 42: { owner: "0xowner", privileges: [{ user: "0xbbb", expiresAt: future() }], sacds: sharedWithLicense } });
    await assertAccess(consumer("0xbbb"), 42, stub);
  });

  it("allows an active SACD grantee (non-owner)", async () => {
    const stub = accessStub({ 42: { owner: "0xowner", sacds: [{ grantee: "0xbbb", expiresAt: future() }, ...sharedWithLicense] } });
    await assertAccess(consumer("0xbbb"), 42, stub);
  });

  it("is case-insensitive on addresses", async () => {
    const stub = accessStub({ 42: { owner: "0xAaA", sacds: [{ grantee: CLIENT.toUpperCase(), expiresAt: future() }] } });
    await assertAccess(consumer("0xaaa"), 42, stub);
  });

  it("denies an expired grantee", async () => {
    const stub = accessStub({ 42: { owner: "0xowner", privileges: [{ user: "0xbbb", expiresAt: past() }], sacds: sharedWithLicense } });
    await expect(assertAccess(consumer("0xbbb"), 42, stub)).rejects.toThrow(/not accessible/);
  });

  it("denies another user", async () => {
    const stub = accessStub({ 42: { owner: "0xaaa", sacds: sharedWithLicense } });
    await expect(assertAccess(consumer("0xccc"), 42, stub)).rejects.toThrow(/not accessible/);
  });

  it("gives a 'not shared' message when the entitled user's vehicle isn't shared with the license", async () => {
    const stub = accessStub({ 42: { owner: "0xaaa", sacds: [] } });
    await expect(assertAccess(consumer("0xaaa"), 42, stub)).rejects.toThrow(/not shared with this app/);
  });

  it("denies unknown vehicles", async () => {
    const stub = accessStub({});
    await expect(assertAccess(consumer("0xaaa"), 999, stub)).rejects.toThrow(/not accessible/);
  });

  it("denies when consumer mode has no authenticated user", async () => {
    const stub = accessStub({ 42: { owner: "0xaaa", sacds: sharedWithLicense } });
    await expect(assertAccess(consumer(undefined), 42, stub)).rejects.toThrow(/not accessible/);
  });

  it("no-ops outside consumer mode", async () => {
    await assertVehicleAccess(
      { consumerMode: false } as Pick<AuthState, "userAddress" | "consumerMode">,
      42,
      { clientId: CLIENT, fetchImpl: (async () => { throw new Error("must not fetch"); }) as unknown as typeof fetch },
    );
  });

  it("fails closed when identity-api is unreachable", async () => {
    const stub = (async () => { throw new Error("network down"); }) as unknown as typeof fetch;
    await expect(assertAccess(consumer("0xaaa"), 42, stub)).rejects.toThrow(/not accessible/);
  });

  it("fails closed on a non-JSON identity response", async () => {
    const stub = (async () => new Response("Service Unavailable", { status: 503 })) as unknown as typeof fetch;
    await expect(assertAccess(consumer("0xaaa"), 42, stub)).rejects.toThrow(/not accessible/);
  });
});
