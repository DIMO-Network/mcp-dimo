// Helper function to get environment variables
export function getEnvConfig(env: Record<string, string | undefined> = process.env as Record<string, string | undefined>) {
  // Check for required environment variables
  if (!env.DIMO_CLIENT_ID) {
    throw new Error('DIMO_CLIENT_ID environment variable is required');
  }

  const consumerMode = env.CONSUMER_MODE === "true";
  const jwksUrl = env.JWK_KEY_SET_URL;

  if (consumerMode && !jwksUrl) {
    throw new Error("CONSUMER_MODE=true requires JWK_KEY_SET_URL");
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
    transport: env.MCP_TRANSPORT === "http" ? ("http" as const) : ("stdio" as const),
    consumerMode,
    port,
    jwksUrl,
    jwtIssuer: env.JWT_ISSUER,
  };
}