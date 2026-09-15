// Helper function to get environment variables
export function getEnvConfig() {
  const env = process.env as Record<string, string | undefined>;
  
  // Check for required environment variables
  if (!env.DIMO_CLIENT_ID) {
    throw new Error('DIMO_CLIENT_ID environment variable is required');
  }
  
  return {
    clientId: env.DIMO_CLIENT_ID,
    loginBaseUrl: env.DIMO_LOGIN_BASE_URL || 'https://login.dimo.org',
    entryState: env.DIMO_ENTRY_STATE || 'LOGIN',
    // Named brand for multi-brand developer licenses; omit to use the default brand
    brandName: env.DIMO_BRAND_NAME,
    domain: env.DIMO_DOMAIN,
    privateKey: env.DIMO_PRIVATE_KEY,
    FLEET_MODE: env.FLEET_MODE === 'true',
    // Transaction-related configuration
    rpcUrl: env.DIMO_RPC_URL,
    bundlerUrl: env.DIMO_BUNDLER_URL,
    paymasterUrl: env.DIMO_PAYMASTER_URL,
    mintingWalletPrivateKey: env.DIMO_MINTER_PRIVATE_KEY,
  };
}