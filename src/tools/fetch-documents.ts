import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from 'zod';
import type { AuthState } from '../shared/types.js';
import { FETCH_URL, VEHICLE_NFT_ADDRESS, POLYGON_CHAIN_ID } from '../shared/types.js';
import { validateVehicleOperation, getVehicleJwtWithValidation } from '../shared/command-helpers.js';

// Mirrors the Fetch API's own MCP tools (fetch-api schema/base.graphqls @mcpTool
// definitions), except DID-scoped args are replaced with a vehicle tokenId.

const CloudEventFilterSchema = z.object({
  id: z.string().optional().describe("Exact CloudEvent id"),
  type: z.string().optional().describe("CloudEvent type (e.g. dimo.status, dimo.attestation for VCs)"),
  types: z.array(z.string()).optional().describe("List of event types to match (OR semantics). Combined with `type` if both are set"),
  dataversion: z.string().optional(),
  source: z.string().optional().describe("Source address that produced the event"),
  producer: z.string().optional(),
  before: z.string().optional().describe("RFC-3339 timestamp; only events before this time"),
  after: z.string().optional().describe("RFC-3339 timestamp; only events after this time"),
}).optional().describe("Optional CloudEvent filter");

const BaseFetchSchema = z.object({
  tokenId: z.number().describe("Vehicle token ID"),
  filter: CloudEventFilterSchema,
  includeDeleted: z.boolean().optional().describe("Include tombstoned attestations (hidden by default)"),
});

const ListFetchSchema = BaseFetchSchema.extend({
  limit: z.number().optional().describe("Max results (default 10)"),
});

function vehicleDid(tokenId: number): string {
  return `did:erc721:${POLYGON_CHAIN_ID}:${VEHICLE_NFT_ADDRESS}:${tokenId}`;
}

async function executeFetchQuery(
  authState: AuthState,
  tokenId: number,
  query: string,
  variables: Record<string, any>
) {
  // Validate vehicle operation (auth + ownership)
  const validationError = await validateVehicleOperation(authState, tokenId);
  if (validationError) {
    return validationError;
  }

  const jwtResult = await getVehicleJwtWithValidation(
    authState,
    tokenId,
    `Fetch API request failed due to a missing Authorization header. Ensure the vehicle is shared with the developer license and grants privilege:GetRawData (privilege 7).`
  );
  if (jwtResult.error) {
    return jwtResult.error;
  }

  try {
    const response = await fetch(FETCH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `${jwtResult.jwt!.headers?.Authorization}`,
      },
      body: JSON.stringify({
        query,
        variables: { ...variables, did: vehicleDid(tokenId) },
      }),
    });

    if (!response.ok) {
      const responseText = await response.text();
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `Fetch API request failed: ${response.statusText}\n${responseText}`,
          },
        ],
      };
    }

    const data = await response.json();
    if (data.errors && data.errors.length > 0) {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `The Fetch API response has errors: ${JSON.stringify(data, null, 2)}`,
          },
        ],
      };
    }

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(data, null, 2),
        },
      ],
    };
  } catch (error) {
    throw new Error(`Failed to execute Fetch API query: ${error}`);
  }
}

export function registerFetchDocumentTools(server: McpServer, authState: AuthState) {

  server.tool(
    "fetch_list_available_event_types",
    "Summarize the CloudEvent document types stored for a vehicle. Returns each type with its count, firstSeen, and lastSeen timestamps -- useful for discovering what documents exist (telemetry batches, attestations/VCs, etc.) before querying them. Attestations/VCs have type `dimo.attestation`. **Prerequisites:** Vehicle must be shared with the developer license with privilege:GetRawData (privilege 7).",
    BaseFetchSchema.shape,
    async (args: z.infer<typeof BaseFetchSchema>) => {
      const query = `query($did: String!, $filter: CloudEventFilter, $includeDeleted: Boolean) { availableCloudEventTypes(did: $did, filter: $filter, includeDeleted: $includeDeleted) { type count firstSeen lastSeen } }`;
      return executeFetchQuery(authState, args.tokenId, query, {
        filter: args.filter,
        includeDeleted: args.includeDeleted,
      });
    }
  );

  server.tool(
    "fetch_get_latest_cloud_event",
    "Get the latest full CloudEvent document (header + JSON payload) stored for a vehicle, optionally filtered by type, source, producer, or time range. Use filter `{\"type\": \"dimo.attestation\"}` to get the latest verifiable credential (VC). Large binary payloads are returned as a presigned S3 URL via dataUrl instead of inlined data. Units and scales in raw payloads depend on the device: for readings with known units use telemetry_query. **Prerequisites:** Vehicle must be shared with the developer license with privilege:GetRawData (privilege 7).",
    BaseFetchSchema.shape,
    async (args: z.infer<typeof BaseFetchSchema>) => {
      const query = `query($did: String!, $filter: CloudEventFilter, $includeDeleted: Boolean) { latestCloudEvent(did: $did, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer } data dataUrl } }`;
      return executeFetchQuery(authState, args.tokenId, query, {
        filter: args.filter,
        includeDeleted: args.includeDeleted,
      });
    }
  );

  server.tool(
    "fetch_list_cloud_events",
    "List full CloudEvent documents (headers + JSON payloads) stored for a vehicle, optionally filtered and limited (default 10). Use filter `{\"type\": \"dimo.attestation\"}` to list verifiable credentials (VCs). Large binary payloads are returned as presigned S3 URLs via dataUrl instead of inlined data. Units and scales in raw payloads depend on the device: for readings with known units use telemetry_query. **Prerequisites:** Vehicle must be shared with the developer license with privilege:GetRawData (privilege 7).",
    ListFetchSchema.shape,
    async (args: z.infer<typeof ListFetchSchema>) => {
      const query = `query($did: String!, $limit: Int, $filter: CloudEventFilter, $includeDeleted: Boolean) { cloudEvents(did: $did, limit: $limit, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer } data dataUrl } }`;
      return executeFetchQuery(authState, args.tokenId, query, {
        limit: args.limit,
        filter: args.filter,
        includeDeleted: args.includeDeleted,
      });
    }
  );

  server.tool(
    "fetch_get_latest_index",
    "Get the latest CloudEvent index entry (header + storage key) for a vehicle, optionally filtered by event type, source, producer, or time range. Returns metadata only -- use fetch_get_latest_cloud_event for the full payload. **Prerequisites:** Vehicle must be shared with the developer license with privilege:GetRawData (privilege 7).",
    BaseFetchSchema.shape,
    async (args: z.infer<typeof BaseFetchSchema>) => {
      const query = `query($did: String!, $filter: CloudEventFilter, $includeDeleted: Boolean) { latestIndex(did: $did, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer dataversion } indexKey } }`;
      return executeFetchQuery(authState, args.tokenId, query, {
        filter: args.filter,
        includeDeleted: args.includeDeleted,
      });
    }
  );

  server.tool(
    "fetch_list_indexes",
    "List CloudEvent index entries for a vehicle, optionally filtered and limited (default 10). Returns headers + storage keys without payloads -- cheaper than fetch_list_cloud_events when exploring. **Prerequisites:** Vehicle must be shared with the developer license with privilege:GetRawData (privilege 7).",
    ListFetchSchema.shape,
    async (args: z.infer<typeof ListFetchSchema>) => {
      const query = `query($did: String!, $limit: Int, $filter: CloudEventFilter, $includeDeleted: Boolean) { indexes(did: $did, limit: $limit, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer } indexKey } }`;
      return executeFetchQuery(authState, args.tokenId, query, {
        limit: args.limit,
        filter: args.filter,
        includeDeleted: args.includeDeleted,
      });
    }
  );
}
