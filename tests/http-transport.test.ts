import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { startHttpServer } from "../src/http.js";
import type { AuthState } from "../src/shared/types.js";

let jwksServer: ReturnType<typeof Bun.serve>;
let privateKey: CryptoKey;
let httpServer: Awaited<ReturnType<typeof startHttpServer>>;
let baseUrl: string;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  jwksServer = Bun.serve({ port: 0, fetch: () => Response.json({ keys: [jwk] }) });

  const baseAuthState: AuthState = { vehicleJwts: new Map() } as AuthState;
  httpServer = await startHttpServer({
    port: 0,
    jwksUrl: `http://localhost:${jwksServer.port}`,
    consumerMode: true,
    baseAuthState,
  });
  baseUrl = `http://localhost:${httpServer.port}`;
});

afterAll(async () => {
  await httpServer.close();
  jwksServer.stop();
});

function sign(address: string) {
  return new SignJWT({ ethereum_address: address })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(privateKey);
}

async function mcpRequest(token: string | null, body: unknown) {
  return fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

const INITIALIZE = {
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } },
};

describe("http transport", () => {
  it("serves healthz without auth", async () => {
    const res = await fetch(`${baseUrl}/healthz`);
    expect(res.status).toBe(200);
  });

  it("rejects missing bearer token with 401", async () => {
    const res = await mcpRequest(null, INITIALIZE);
    expect(res.status).toBe(401);
  });

  it("rejects a garbage token with 401", async () => {
    const res = await mcpRequest("not-a-jwt", INITIALIZE);
    expect(res.status).toBe(401);
  });

  it("initializes a session for a valid user", async () => {
    const res = await mcpRequest(await sign("0x00000000000000000000000000000000000000Aa"), INITIALIZE);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.result.serverInfo.name).toBe("dimo-mcp-server");
  });

  it("rejects an oversized body with 413", async () => {
    const token = await sign("0x00000000000000000000000000000000000000Aa");
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${token}`,
      },
      body: `{"pad":"${"x".repeat(5 * 1024 * 1024)}"}`,
    });
    expect(res.status).toBe(413);
  });

  it("rejects malformed JSON with 400", async () => {
    const token = await sign("0x00000000000000000000000000000000000000Aa");
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${token}`,
      },
      body: "{not json",
    });
    expect(res.status).toBe(400);
  });

  it("lists only consumer tools", async () => {
    const token = await sign("0x00000000000000000000000000000000000000Aa");
    const res = await mcpRequest(token, {
      jsonrpc: "2.0", id: 2, method: "tools/list", params: {},
    });
    const json = await res.json();
    const names = json.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("telemetry_query");
    expect(names).not.toContain("lock_doors");
    expect(names).not.toContain("mint_vehicle_with_vin");
  });
});
