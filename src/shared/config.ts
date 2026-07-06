// Helper function to get environment variables
export function getEnvConfig(env: Record<string, string | undefined> = process.env as Record<string, string | undefined>) {
  // Check for required environment variables
  if (!env.DIMO_CLIENT_ID) {
    throw new Error('DIMO_CLIENT_ID environment variable is required');
  }

  const transport = env.MCP_TRANSPORT === "http" ? ("http" as const) : ("stdio" as const);

  // HTTP is the public, multi-user surface: it always runs consumer mode (per-user
  // JWT required, privileged tools never registered). Over stdio, consumer mode is
  // opt-in but meaningless — there is no per-user JWT — so reject that combination.
  const consumerMode = transport === "http" ? true : env.CONSUMER_MODE === "true";
  if (consumerMode && transport !== "http") {
    throw new Error("CONSUMER_MODE=true requires MCP_TRANSPORT=http (consumer mode needs a per-user JWT)");
  }

  const jwksUrl = env.JWK_KEY_SET_URL;
  const jwtIssuer = env.JWT_ISSUER;
  const jwtAudience = env.JWT_AUDIENCE;
  if (transport === "http") {
    if (!jwksUrl) {
      throw new Error("MCP_TRANSPORT=http requires JWK_KEY_SET_URL");
    }
    // Issuer is the mandatory binding: it ties tokens to DIMO's Dex. Audience is
    // optional (its exact value must be confirmed against a real login token) but
    // strongly recommended — index.ts warns loudly when it is absent.
    if (!jwtIssuer) {
      throw new Error("MCP_TRANSPORT=http requires JWT_ISSUER (the DIMO login issuer, e.g. https://auth.dimo.zone)");
    }
  }

  const port = env.PORT ? Number.parseInt(env.PORT, 10) : 8080;
  if (Number.isNaN(port)) {
    throw new Error(`PORT must be a valid integer, got: "${env.PORT}"`);
  }

  return {
    clientId: env.DIMO_CLIENT_ID,
    loginBaseUrl: env.DIMO_LOGIN_BASE_URL || 'https://login.dimo.org',
    entryState: env.DIMO_ENTRY_STATE || 'LOGIN',
    domain: env.DIMO_DOMAIN,
    privateKey: env.DIMO_PRIVATE_KEY,
    FLEET_MODE: env.FLEET_MODE === 'true',
    // Transaction-related configuration
    rpcUrl: env.DIMO_RPC_URL,
    bundlerUrl: env.DIMO_BUNDLER_URL,
    paymasterUrl: env.DIMO_PAYMASTER_URL,
    mintingWalletPrivateKey: env.DIMO_MINTER_PRIVATE_KEY,
    // Consumer mode and transport configuration
    transport,
    consumerMode,
    port,
    jwksUrl,
    jwtIssuer: env.JWT_ISSUER,
    jwtAudience,
  };
}