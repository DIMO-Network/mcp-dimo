import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerServerIdentityTools } from "./tools/server-identity.js";
import { registerVehicleDataTools } from "./tools/vehicle-data.js";
import { registerVehicleCommandTools } from "./tools/vehicle-commands.js";
import { registerUtilityTools } from "./tools/utilities.js";
import { registerAttestationTools } from "./tools/attestations.js";
import { registerVehicleMintingTools } from "./tools/vehicle-minting.js";
import type { AuthState } from "./shared/types.js";

export interface ServerOptions {
  consumerMode: boolean;
}

/**
 * Builds an McpServer with the tool surface for the given mode.
 * Consumer mode = telemetry-read only.
 */
export function createDimoServer(authState: AuthState, opts: ServerOptions): McpServer {
  const server = new McpServer({ name: "dimo-mcp-server", version: "1.0.0" });
  registerServerIdentityTools(server, authState, { includeOAuthTools: !opts.consumerMode });
  // identity_query / identity_introspect are fleet-wide and unscoped by tokenId,
  // so they are excluded from the consumer surface (which is per-user isolated).
  registerVehicleDataTools(server, authState, { includeIdentityTools: !opts.consumerMode });
  if (!opts.consumerMode) {
    registerVehicleCommandTools(server, authState);
    registerUtilityTools(server, authState);
    registerAttestationTools(server, authState);
    registerVehicleMintingTools(server, authState);
  }
  return server;
}
