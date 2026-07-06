import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { verifyUserJWT } from "../src/shared/user-auth";

let jwksServer: ReturnType<typeof Bun.serve>;
let privateKey: CryptoKey;
let jwksUrl: string;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "test-key", alg: "RS256", use: "sig" };
  jwksServer = Bun.serve({
    port: 0,
    fetch: () => Response.json({ keys: [jwk] }),
  });
  jwksUrl = `http://localhost:${jwksServer.port}`;
});

afterAll(() => jwksServer.stop());

function signToken(claims: Record<string, unknown>, expiresIn = "10m") {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(privateKey);
}

describe("verifyUserJWT", () => {
  it("returns the ethereum address from a valid token", async () => {
    const token = await signToken({ ethereum_address: "0xAbC1230000000000000000000000000000000000", sub: "CioweA" });
    const user = await verifyUserJWT(token, jwksUrl);
    expect(user.address).toBe("0xabc1230000000000000000000000000000000000"); // lowercased
  });

  it("rejects an expired token", async () => {
    const token = await signToken({ ethereum_address: "0xAbC1230000000000000000000000000000000000" }, "-1m");
    await expect(verifyUserJWT(token, jwksUrl)).rejects.toThrow();
  });

  it("rejects a token without ethereum_address", async () => {
    const token = await signToken({ sub: "CioweA" });
    await expect(verifyUserJWT(token, jwksUrl)).rejects.toThrow(/ethereum_address/);
  });

  it("rejects a malformed (non-20-byte) ethereum_address", async () => {
    const token = await signToken({ ethereum_address: "0xZZ" });
    await expect(verifyUserJWT(token, jwksUrl)).rejects.toThrow(/ethereum_address/);
  });

  it("rejects a token signed by an unknown key", async () => {
    const rogue = await generateKeyPair("RS256");
    const token = await new SignJWT({ ethereum_address: "0xevil" })
      .setProtectedHeader({ alg: "RS256", kid: "rogue" })
      .setExpirationTime("10m")
      .sign(rogue.privateKey);
    await expect(verifyUserJWT(token, jwksUrl)).rejects.toThrow();
  });

  it("rejects a token from a different issuer when issuer is pinned", async () => {
    const token = await new SignJWT({ ethereum_address: "0xAbC1230000000000000000000000000000000000" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer("https://evil.example.com")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    await expect(verifyUserJWT(token, jwksUrl, "https://auth.dev.dimo.zone")).rejects.toThrow();
  });

  it("accepts a token with the pinned issuer", async () => {
    const token = await new SignJWT({ ethereum_address: "0xAbC1230000000000000000000000000000000000" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer("https://auth.dev.dimo.zone")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    const user = await verifyUserJWT(token, jwksUrl, "https://auth.dev.dimo.zone");
    expect(user.address).toBe("0xabc1230000000000000000000000000000000000");
  });

  it("rejects a token whose audience is another app when audience is pinned", async () => {
    const token = await new SignJWT({ ethereum_address: "0xAbC1230000000000000000000000000000000000" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setAudience("some-other-app")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    await expect(verifyUserJWT(token, jwksUrl, undefined, "dimo-mcp")).rejects.toThrow();
  });

  it("accepts a token with the pinned audience", async () => {
    const token = await new SignJWT({ ethereum_address: "0xAbC1230000000000000000000000000000000000" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setAudience("dimo-mcp")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    const user = await verifyUserJWT(token, jwksUrl, undefined, "dimo-mcp");
    expect(user.address).toBe("0xabc1230000000000000000000000000000000000");
  });
});
