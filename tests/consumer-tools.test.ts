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

const CONSUMER_TOOLS = [
  "batch_telemetry_query",
  "batch_vehicle_data_summary",
  "check_vehicle_access_status",
  "generate_vehicle_data_sharing_url",
  "identity_introspect",
  "identity_query",
  "telemetry_introspect",
  "telemetry_query",
  "vehicle_data_summary",
];

const EXCLUDED = [
  "init_oauth",
  "lock_doors", "unlock_doors", "start_charge", "stop_charge",
  "attestation_create_vin", "attestation_create_odometer",
  "attestation_create_vehicle_health", "attestation_create_vehicle_position",
  "mint_vehicle_with_vin", "mint_vehicle_with_device_definition",
  "vin_decode", "search_vehicles",
];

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
    // Minimal env so getEnvConfig() succeeds inside the tool handler.
    process.env.DIMO_CLIENT_ID = "0xtest_client";

    // Stub identity-api to return one vehicle owned by the test address.
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url === IDENTITY_URL) {
        return new Response(
          JSON.stringify({
            data: {
              vehicles: {
                totalCount: 1,
                nodes: [{ tokenId: 42, owner: "0xuser", definition: { make: "Tesla", model: "Model 3", year: 2022 } }]
              }
            }
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(input, init);
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalClientId === undefined) {
      delete process.env.DIMO_CLIENT_ID;
    } else {
      process.env.DIMO_CLIENT_ID = originalClientId;
    }
  });

  it("consumer user gets their own vehicle info, not the logged-out developer message", async () => {
    const authState: AuthState = {
      vehicleJwts: new Map(),
      consumerMode: true,
      userAddress: "0xuser",
    } as AuthState;

    const server = createDimoServer(authState, { consumerMode: true });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientTransport);

    const result = await client.callTool({ name: "check_vehicle_access_status", arguments: {} });

    const text = JSON.stringify(result.content);
    expect(text).not.toContain("init_oauth");
    expect(text).not.toContain("not logged in");
    expect(text).not.toContain("haven't authenticated");
    // Should contain the authenticated wallet and vehicle count.
    expect(text).toContain("0xuser");
    expect(text).toContain("isUserLoggedIn");
  });
});

describe("consumer-mode guard denial as structured tool error", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    // Stub fetch so that identity-api calls fail closed (vehicle not found → denied)
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url === IDENTITY_URL) {
        return new Response(
          JSON.stringify({ data: { vehicle: null } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(input, init);
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns guard denial as a tool error result", async () => {
    const authState: AuthState = {
      vehicleJwts: new Map(),
      consumerMode: true,
      userAddress: "0xaaa",
    } as AuthState;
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
