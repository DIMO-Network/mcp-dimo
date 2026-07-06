import { describe, expect, it, afterEach, beforeEach } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createDimoServer } from "../src/server";
import type { AuthState } from "../src/shared/types";
import { IDENTITY_URL } from "../src/shared/types";

async function listToolNames(consumerMode: boolean): Promise<string[]> {
  const authState: AuthState = { vehicleJwts: new Map(), consumerMode } as AuthState;
  const server = createDimoServer(authState, { consumerMode });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  return tools.map(t => t.name).sort();
}

// identity_query / identity_introspect are fleet-wide and excluded from consumers.
const CONSUMER_TOOLS = [
  "batch_telemetry_query",
  "batch_vehicle_data_summary",
  "check_vehicle_access_status",
  "generate_vehicle_data_sharing_url",
  "telemetry_introspect",
  "telemetry_query",
  "vehicle_data_summary",
];

const EXCLUDED = [
  "init_oauth",
  "identity_query", "identity_introspect",
  "lock_doors", "unlock_doors", "start_charge", "stop_charge",
  "attestation_create_vin", "attestation_create_odometer",
  "attestation_create_vehicle_health", "attestation_create_vehicle_position",
  "mint_vehicle_with_vin", "mint_vehicle_with_device_definition",
  "vin_decode", "search_vehicles",
];

const USER = "0x" + "1".repeat(40); // valid 42-char address for getAddress()

describe("consumer tool surface", () => {
  it("consumer mode registers exactly the reduced set", async () => {
    const names = await listToolNames(true);
    expect(names).toEqual(CONSUMER_TOOLS);
    for (const banned of EXCLUDED) expect(names).not.toContain(banned);
  });

  it("developer mode keeps the full surface", async () => {
    const names = await listToolNames(false);
    for (const t of [...CONSUMER_TOOLS, ...EXCLUDED]) expect(names).toContain(t);
  });
});

describe("consumer-mode check_vehicle_access_status", () => {
  let originalFetch: typeof globalThis.fetch;
  let originalClientId: string | undefined;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    originalClientId = process.env.DIMO_CLIENT_ID;
    process.env.DIMO_CLIENT_ID = "0xtest_client";

    const future = new Date(Date.now() + 3600_000).toISOString();
    const sharedWithLicense = { sacds: { nodes: [{ grantee: "0xtest_client", expiresAt: future }] }, privileges: { nodes: [] } };
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url === IDENTITY_URL) {
        return new Response(
          JSON.stringify({
            data: {
              // Owned vehicle 42 (shared with our license) + granted vehicle 7
              // (owned by someone else, user is an SACD grantee, shared with us).
              owned: { nodes: [{ tokenId: 42, owner: USER, definition: { make: "Tesla", model: "Model 3", year: 2022 }, ...sharedWithLicense }] },
              granted: { nodes: [{ tokenId: 7, owner: "0xother", definition: { make: "Ford", model: "F-150", year: 2021 }, ...sharedWithLicense }] },
            }
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalClientId === undefined) delete process.env.DIMO_CLIENT_ID;
    else process.env.DIMO_CLIENT_ID = originalClientId;
  });

  it("consumer user gets their own vehicle info, not the logged-out developer message", async () => {
    const authState: AuthState = { vehicleJwts: new Map(), consumerMode: true, userAddress: USER } as AuthState;
    const server = createDimoServer(authState, { consumerMode: true });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientTransport);

    const result = await client.callTool({ name: "check_vehicle_access_status", arguments: {} });

    const text = JSON.stringify(result.content);
    expect(text).not.toContain("init_oauth");
    expect(text).toContain(USER);
    expect(text).toContain("isUserLoggedIn");
    // Both the owned (Tesla) and the granted-not-owned (Ford) vehicle are listed.
    expect(text).toContain("Tesla");
    expect(text).toContain("Ford");
    expect(text).toContain("can access 2 vehicle(s)");
  });

  it("surfaces an identity-api outage instead of reporting zero vehicles", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url === IDENTITY_URL) return new Response("Service Unavailable", { status: 503 });
      return originalFetch(input);
    }) as typeof fetch;

    const authState: AuthState = { vehicleJwts: new Map(), consumerMode: true, userAddress: USER } as AuthState;
    const server = createDimoServer(authState, { consumerMode: true });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientTransport);

    const result = await client.callTool({ name: "check_vehicle_access_status", arguments: {} });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).not.toContain("haven't shared any vehicles");
  });
});

describe("consumer-mode guard denial as structured tool error", () => {
  let originalFetch: typeof globalThis.fetch;
  let originalClientId: string | undefined;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    originalClientId = process.env.DIMO_CLIENT_ID;
    process.env.DIMO_CLIENT_ID = "0xtest_client";
    // identity-api returns no vehicle → guard fails closed → denied.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url === IDENTITY_URL) {
        return new Response(JSON.stringify({ data: { vehicle: null } }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return originalFetch(input, init);
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalClientId === undefined) delete process.env.DIMO_CLIENT_ID;
    else process.env.DIMO_CLIENT_ID = originalClientId;
  });

  it("returns guard denial as a tool error result", async () => {
    const authState: AuthState = { vehicleJwts: new Map(), consumerMode: true, userAddress: "0xaaa" } as AuthState;
    const server = createDimoServer(authState, { consumerMode: true });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientTransport);

    const result = await client.callTool({
      name: "telemetry_query",
      arguments: {
        tokenId: 999999999,
        query: "query($tokenId:Int!){signalsLatest(tokenId:$tokenId){lastSeen}}"
      }
    });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("not accessible");
  });
});
