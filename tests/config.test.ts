import { describe, expect, it } from "bun:test";
import { getEnvConfig } from "../src/shared/config";

const HTTP_ENV = {
  DIMO_CLIENT_ID: "0xabc",
  MCP_TRANSPORT: "http",
  PORT: "9090",
  JWK_KEY_SET_URL: "https://auth.dev.dimo.zone/keys",
  JWT_ISSUER: "https://auth.dev.dimo.zone",
  JWT_AUDIENCE: "dimo-mcp",
};

const { JWT_AUDIENCE: _aud, ...HTTP_ENV_NO_AUD } = HTTP_ENV;

describe("consumer/http config", () => {
  it("defaults to stdio transport and developer mode", () => {
    const config = getEnvConfig({ DIMO_CLIENT_ID: "0xabc" });
    expect(config.transport).toBe("stdio");
    expect(config.consumerMode).toBe(false);
    expect(config.port).toBe(8080);
  });

  it("http transport forces consumer mode and parses auth config", () => {
    const config = getEnvConfig(HTTP_ENV);
    expect(config.transport).toBe("http");
    expect(config.consumerMode).toBe(true); // forced by http, even without CONSUMER_MODE
    expect(config.port).toBe(9090);
    expect(config.jwksUrl).toBe("https://auth.dev.dimo.zone/keys");
    expect(config.jwtIssuer).toBe("https://auth.dev.dimo.zone");
    expect(config.jwtAudience).toBe("dimo-mcp");
  });

  it("rejects CONSUMER_MODE=true over stdio", () => {
    expect(() =>
      getEnvConfig({ DIMO_CLIENT_ID: "0xabc", CONSUMER_MODE: "true" }),
    ).toThrow(/MCP_TRANSPORT=http/);
  });

  it("throws when http mode is missing JWK_KEY_SET_URL", () => {
    const { JWK_KEY_SET_URL, ...noJwks } = HTTP_ENV;
    expect(() => getEnvConfig(noJwks)).toThrow(/JWK_KEY_SET_URL/);
  });

  it("throws when http mode is missing JWT_ISSUER", () => {
    const { JWT_ISSUER, ...noIss } = HTTP_ENV;
    expect(() => getEnvConfig(noIss)).toThrow(/JWT_ISSUER/);
  });

  it("allows http mode without JWT_AUDIENCE (optional, warned at startup)", () => {
    const config = getEnvConfig(HTTP_ENV_NO_AUD);
    expect(config.transport).toBe("http");
    expect(config.jwtAudience).toBeUndefined();
  });

  it("throws on non-numeric PORT", () => {
    expect(() => getEnvConfig({ DIMO_CLIENT_ID: "0xabc", PORT: "abc" })).toThrow(/PORT/);
  });

  it("throws when DIMO_CLIENT_ID is missing", () => {
    expect(() => getEnvConfig({})).toThrow(/DIMO_CLIENT_ID/);
  });
});
