#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DIMO } from '@dimo-network/data-sdk';

// Shared utilities
import type { AuthState } from './shared/types.js';
import { getEnvConfig } from './shared/config.js';
import { getDeveloperJWT, ensureDeveloperJwt } from './helpers/developer-jwt.js';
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
    // The only intentional degraded case is a missing client id → run a
    // credential-less stdio server. Every other config error (bad PORT,
    // consumer/transport mismatch, missing JWKS/audience) is a real
    // misconfiguration and must fail loudly, not silently downgrade.
    if (!process.env.DIMO_CLIENT_ID) {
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
    console.error(JSON.stringify({
      level: "error",
      event: "invalid_config",
      message: error instanceof Error ? error.message : String(error)
    }));
    process.exit(1);
  }

  authState.consumerMode = config.consumerMode;

  // HTTP mode: bring the listener (and /healthz) up FIRST so k8s readiness is not
  // blocked on an upstream auth call, then warm the developer JWT in the
  // background (it is also fetched lazily + memoized per request). Consumer/HTTP
  // never needs the KernelSigner, so minting init is skipped.
  if (config.transport === "http") {
    if (!config.jwtAudience) {
      console.error(JSON.stringify({
        level: "warn",
        event: "no_jwt_audience",
        message: "JWT_AUDIENCE is not set: user tokens are validated by signature + issuer only. Set JWT_AUDIENCE to the DIMO login audience to close the confused-deputy gap."
      }));
    }
    const { port } = await startHttpServer({
      port: config.port,
      jwksUrl: config.jwksUrl!,
      jwtIssuer: config.jwtIssuer,
      jwtAudience: config.jwtAudience,
      consumerMode: config.consumerMode,
      baseAuthState: authState,
    });
    console.error(JSON.stringify({ level: "info", event: "http_listening", port, consumerMode: config.consumerMode }));
    // Warm the developer JWT without blocking readiness.
    ensureDeveloperJwt(authState)
      .then(() => console.error(JSON.stringify({ level: "info", event: "dimo_dev_jwt_success", message: "Developer JWT configured" })))
      .catch((error) => console.error(JSON.stringify({ level: "warn", event: "dimo_dev_jwt_deferred", message: "Developer JWT not ready at startup; will retry on demand", error: error instanceof Error ? error.message : String(error) })));
    return;
  }

  // stdio (developer) mode: set up the developer JWT up front.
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
  // (developer mode only — minting tools are not registered in consumer mode).
  if (!config.consumerMode) {
    await initializeKernelSignerFromEnv(authState, config);
  }

  if (authState.developerJwt) {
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

  const server = createDimoServer(authState, { consumerMode: config.consumerMode });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// Handle errors
main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});