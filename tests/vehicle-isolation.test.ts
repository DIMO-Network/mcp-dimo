import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { startHttpServer } from "../src/http.js";
import type { AuthState } from "../src/shared/types.js";
import { IDENTITY_URL } from "../src/shared/types.js";

// Full 40 hex-char addresses (0x + 40 chars = 42 chars total).
const OWNER_42 = "0x" + "a".repeat(38) + "01"; // 0xaaa...a01 (42 chars total)
const OWNER_7  = "0x" + "b".repeat(38) + "02"; // 0xbbb...b02 (42 chars total)
const CLIENT   = "0x" + "c".repeat(38) + "03"; // developer-license clientId

const OWNERS_MAP: Record<number, string> = {
  42: OWNER_42,
  7:  OWNER_7,
};

const queriedTokenIds: number[] = [];
const futureIso = () => new Date(Date.now() + 60 * 60 * 1000).toISOString();

let jwksServer: ReturnType<typeof Bun.serve>;
let privateKey: CryptoKey;
let httpServer: Awaited<ReturnType<typeof startHttpServer>>;
let baseUrl: string;
let originalFetch: typeof globalThis.fetch;
let originalClientId: string | undefined;

beforeAll(async () => {
  // The guard reads clientId from getEnvConfig(); every mapped vehicle below is
  // shared with this license so ownership is the only variable under test.
  originalClientId = process.env.DIMO_CLIENT_ID;
  process.env.DIMO_CLIENT_ID = CLIENT;

  // RS256 keypair + JWKS server
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  jwksServer = Bun.serve({ port: 0, fetch: () => Response.json({ keys: [jwk] }) });

  // Stub globalThis.fetch to intercept IDENTITY_URL ownership queries.
  // jose's createRemoteJWKSet also calls globalThis.fetch, but its URL
  // (http://localhost:<jwksServer.port>/) does not match IDENTITY_URL, so
  // it falls through to originalFetch and reaches the real JWKS server.
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : (input as Request).url;

    if (url === IDENTITY_URL) {
      // Parse tokenId out of the request body to route to the right owner.
      let tokenId: number | undefined;
      try {
        const body = JSON.parse(
          typeof init?.body === "string" ? init.body : new TextDecoder().decode(init?.body as ArrayBuffer),
        );
        tokenId = body?.variables?.tokenId;
        if (tokenId !== undefined) queriedTokenIds.push(tokenId);
      } catch (err) {
        throw new Error(`Stub could not parse IDENTITY_URL request body: ${err}`);
      }

      if (tokenId !== undefined && OWNERS_MAP[tokenId] !== undefined) {
        return new Response(
          JSON.stringify({
            data: {
              vehicle: {
                owner: OWNERS_MAP[tokenId],
                privileges: { nodes: [] },
                // Every mapped vehicle is shared with this developer license.
                sacds: { nodes: [{ grantee: CLIENT, expiresAt: futureIso() }] },
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      // Unknown tokenId — respond with errors (guard will deny)
      return new Response(
        JSON.stringify({ errors: [{ message: "vehicle not found" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    // Pass everything else through (e.g. any other real-network calls)
    return originalFetch(input, init);
  }) as typeof fetch;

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
  globalThis.fetch = originalFetch;
  if (originalClientId === undefined) delete process.env.DIMO_CLIENT_ID;
  else process.env.DIMO_CLIENT_ID = originalClientId;
  await httpServer.close();
  jwksServer.stop();
});

/** Sign a JWT whose ethereum_address claim is the given wallet address. */
function sign(address: string): Promise<string> {
  return new SignJWT({ ethereum_address: address })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(privateKey);
}

/** POST a tools/call for telemetry_query to /mcp and return the parsed JSON. */
async function callTelemetry(token: string, tokenId: number): Promise<unknown> {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "telemetry_query",
        arguments: {
          tokenId,
          query: "query($tokenId:Int!){signalsLatest(tokenId:$tokenId){lastSeen}}",
        },
      },
    }),
  });
  return res.json();
}

describe("vehicle isolation — consumer mode security", () => {
  it("user B cannot query user A's vehicle", async () => {
    // Sign as the owner of vehicle 7 (user B), but request vehicle 42 (owned by user A).
    queriedTokenIds.length = 0;
    const token = await sign(OWNER_7);
    const json = await callTelemetry(token, 42);
    expect(JSON.stringify(json)).toContain("not accessible");
    expect(queriedTokenIds).toContain(42);
  });

  it("owner passes the guard", async () => {
    // Sign as the actual owner of vehicle 42. Guard should pass; the test
    // expects that "not accessible" does NOT appear in the response.
    // A later failure (missing developer JWT, telemetry auth, etc.) is acceptable —
    // what matters is the guard itself is satisfied.
    queriedTokenIds.length = 0;
    const token = await sign(OWNER_42);
    const json = await callTelemetry(token, 42);
    const text: string = (json as any)?.result?.content?.[0]?.text ?? JSON.stringify(json);
    expect(text).not.toContain("not accessible");
    expect(queriedTokenIds).toContain(42); // guard actually ran the ownership query
  });

  it("unknown vehicle is denied", async () => {
    // tokenId 999 is not in OWNERS_MAP — IDENTITY_URL stub returns an errors
    // array, which assertVehicleAccess treats as a denial.
    const token = await sign(OWNER_42);
    const json = await callTelemetry(token, 999);
    expect(JSON.stringify(json)).toContain("not accessible");
  });
});
