import { describe, expect, it } from "bun:test";
import { getEnvConfig } from "../src/shared/config";

describe("consumer/http config", () => {
  it("defaults to stdio transport and developer mode", () => {
    const config = getEnvConfig({ DIMO_CLIENT_ID: "0xabc" });
    expect(config.transport).toBe("stdio");
    expect(config.consumerMode).toBe(false);
    expect(config.port).toBe(8080);
  });

  it("parses http transport + consumer mode + jwks url", () => {
    const config = getEnvConfig({
      DIMO_CLIENT_ID: "0xabc",
      MCP_TRANSPORT: "http",
      CONSUMER_MODE: "true",
      PORT: "9090",
      JWK_KEY_SET_URL: "https://auth.dev.dimo.zone/keys",
      JWT_ISSUER: "https://auth.dev.dimo.zone",
    });
    expect(config.transport).toBe("http");
    expect(config.consumerMode).toBe(true);
    expect(config.port).toBe(9090);
    expect(config.jwksUrl).toBe("https://auth.dev.dimo.zone/keys");
    expect(config.jwtIssuer).toBe("https://auth.dev.dimo.zone");
  });

  it("throws when consumer mode enabled without jwks url", () => {
    expect(() =>
      getEnvConfig({ DIMO_CLIENT_ID: "0xabc", CONSUMER_MODE: "true" }),
    ).toThrow(/JWK_KEY_SET_URL/);
  });

  it("throws on non-numeric PORT", () => {
    expect(() => getEnvConfig({ DIMO_CLIENT_ID: "0xabc", PORT: "abc" })).toThrow(/PORT/);
  });

  it("throws when DIMO_CLIENT_ID is missing", () => {
    expect(() => getEnvConfig({})).toThrow(/DIMO_CLIENT_ID/);
  });
});
