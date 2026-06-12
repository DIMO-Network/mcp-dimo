import { describe, expect, it } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createDimoServer } from "../src/server";
import type { AuthState } from "../src/shared/types";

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
