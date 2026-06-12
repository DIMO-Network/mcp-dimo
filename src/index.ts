#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DIMO } from '@dimo-network/data-sdk';

// Shared utilities
import type { AuthState } from './shared/types.js';
import { getEnvConfig } from './shared/config.js';
import { getDeveloperJWT } from './helpers/developer-jwt.js';
import { initializeKernelSignerFromEnv } from './helpers/kernel-signer.js';

// Server factory
import { createDimoServer } from './server.js';
import { startHttpServer } from './http.js';

// Initialize auth state
const authState: AuthState = {
  vehicleJwts: new Map()
};

// Main function to start the server
async function main() {
  // Initialize DIMO with Production environment
  authState.dimo = new DIMO("Production");

  // Get environment configuration
  let config;
  try {
    config = getEnvConfig();
  } catch (error) {
    console.error(JSON.stringify({
      level: "warn",
      event: "no_client_id",
      message: "DIMO_CLIENT_ID is required. Please configure your DIMO credentials."
    }));
    authState.consumerMode = false;
    const server = createDimoServer(authState, { consumerMode: false });
    const transport = new StdioServerTransport();
    await server.connect(transport);
    return;
  }

  authState.consumerMode = config.consumerMode;

  // Set up developer JWT if credentials are available
  try {
    authState.developerJwt = await getDeveloperJWT(authState.dimo, {
      clientId: config.clientId,
      domain: config.domain!,
      privateKey: config.privateKey!
    });
    console.error(JSON.stringify({
      level: "info",
      event: "dimo_dev_jwt_success",
      message: "Developer JWT configured successfully"
    }));
  } catch (error) {
    console.error(JSON.stringify({
      level: "error",
      event: "dimo_dev_jwt_failed",
      message: "Failed to configure developer JWT",
      error: error instanceof Error ? error.message : String(error)
    }));
  }

  // Auto-initialize KernelSigner if transaction credentials are available
  // Skip in consumer mode — minting tools are not registered
  if (!config.consumerMode) {
    await initializeKernelSignerFromEnv(authState, config);
  }

  // Log authentication status
  const hasDevJwt = !!authState.developerJwt;

  if (hasDevJwt) {
    console.error(JSON.stringify({
      level: "info",
      event: "auth_configured",
      message: "Developer JWT configured. Ready for DIMO operations."
    }));
  } else {
    console.error(JSON.stringify({
      level: "warn",
      event: "no_dev_jwt",
      message: "Developer JWT not configured. Please provide credentials (DIMO_DOMAIN, DIMO_PRIVATE_KEY)."
    }));
  }

  if (config.transport === "http") {
    if (!config.jwksUrl) {
      console.error(JSON.stringify({
        level: "error",
        event: "missing_jwks_url",
        message: "MCP_TRANSPORT=http requires JWK_KEY_SET_URL to be set"
      }));
      process.exit(1);
    }
    const { port } = await startHttpServer({
      port: config.port,
      jwksUrl: config.jwksUrl,
      jwtIssuer: config.jwtIssuer,
      consumerMode: config.consumerMode,
      baseAuthState: authState,
    });
    console.error(JSON.stringify({ level: "info", event: "http_listening", port, consumerMode: config.consumerMode }));
  } else {
    const server = createDimoServer(authState, { consumerMode: config.consumerMode });
    const transport = new StdioServerTransport();
    await server.connect(transport);
  }
}

// Handle errors
main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});