import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from 'zod';
import type { AuthState } from '../shared/types.js';
import { FETCH_URL } from '../shared/types.js';
import { accountDid, getAccountJwt } from '../helpers/account-jwt.js';

// Personal documents (driver's license, insurance card, ...) hang off the user's
// account DID rather than a vehicle. Access comes from the account-level SACD
// signed in the ACCOUNT_MANAGER flow, which grants privilege:GetRawData plus
// cloudevent agreements for dimo.document.driver.* and dimo.raw.driver.*.
const KNOWN_DOCUMENT_TYPES =
  "dimo.document.driver.license, dimo.document.driver.insurance, dimo.document.driver.id, " +
  "dimo.document.driver.membership, dimo.document.driver.other. Raw uploads use the paired dimo.raw.driver.* types";

const PREREQS =
  "**Prerequisites:** the user must have granted this developer license document access via the URL from generate_account_document_sharing_url.";

const BaseAccountSchema = z.object({
  walletAddress: z.string().optional().describe("User's DIMO wallet address; defaults to the logged-in user"),
  includeDeleted: z.boolean().optional().describe("Include tombstoned documents (hidden by default)"),
});

const ListDocumentsSchema = BaseAccountSchema.extend({
  types: z.array(z.string()).optional().describe(`Document types to match (OR semantics). Known types: ${KNOWN_DOCUMENT_TYPES}`),
  limit: z.number().optional().describe("Max results (default 10)"),
});

const GetDocumentSchema = BaseAccountSchema.extend({
  type: z.string().describe(`Document type to fetch, e.g. dimo.document.driver.license. Known types: ${KNOWN_DOCUMENT_TYPES}`),
});

async function executeAccountFetchQuery(
  authState: AuthState,
  walletAddress: string | undefined,
  query: string,
  variables: Record<string, any>
) {
  if (!authState.userOAuthToken && !walletAddress) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: "You are not logged in, please login.",
        },
      ],
    };
  }

  let accountJwt: string;
  const address = walletAddress ?? authState.userOAuthToken!.address;
  try {
    accountJwt = await getAccountJwt(authState, walletAddress);
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }

  try {
    const response = await fetch(FETCH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${accountJwt}`,
      },
      body: JSON.stringify({
        query,
        variables: { ...variables, did: accountDid(address) },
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

export function registerUserDocumentTools(server: McpServer, authState: AuthState) {

  server.tool(
    "list_user_document_types",
    `Summarize the personal document types stored for a DIMO user -- driver's license, insurance card, and other documents they uploaded -- with counts and first/last seen timestamps. Call this first to discover what documents exist before fetching them. Known types: ${KNOWN_DOCUMENT_TYPES}. ${PREREQS}`,
    BaseAccountSchema.shape,
    async (args: z.infer<typeof BaseAccountSchema>) => {
      const query = `query($did: String!, $includeDeleted: Boolean) { availableCloudEventTypes(did: $did, includeDeleted: $includeDeleted) { type count firstSeen lastSeen } }`;
      return executeAccountFetchQuery(authState, args.walletAddress, query, {
        includeDeleted: args.includeDeleted,
      });
    }
  );

  server.tool(
    "list_user_documents",
    `List a DIMO user's personal documents (driver's license, insurance card, ...) with their extracted JSON payloads. Filter with \`types\` to narrow to specific document types; omit it to list everything on the account. Scanned images and PDFs come back as a presigned S3 URL in dataUrl instead of inline data. Known types: ${KNOWN_DOCUMENT_TYPES}. ${PREREQS}`,
    ListDocumentsSchema.shape,
    async (args: z.infer<typeof ListDocumentsSchema>) => {
      const query = `query($did: String!, $limit: Int, $filter: CloudEventFilter, $includeDeleted: Boolean) { cloudEvents(did: $did, limit: $limit, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer tags } data dataUrl } }`;
      return executeAccountFetchQuery(authState, args.walletAddress, query, {
        limit: args.limit,
        filter: args.types ? { types: args.types } : undefined,
        includeDeleted: args.includeDeleted,
      });
    }
  );

  server.tool(
    "get_user_document",
    `Get the latest version of one personal document for a DIMO user, by CloudEvent type (e.g. dimo.document.driver.license for a driver's license, dimo.document.driver.insurance for an insurance card). Returns the header plus the extracted JSON payload, or a presigned S3 URL in dataUrl for scans and PDFs. Known types: ${KNOWN_DOCUMENT_TYPES}. ${PREREQS}`,
    GetDocumentSchema.shape,
    async (args: z.infer<typeof GetDocumentSchema>) => {
      const query = `query($did: String!, $filter: CloudEventFilter, $includeDeleted: Boolean) { latestCloudEvent(did: $did, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer tags } data dataUrl } }`;
      return executeAccountFetchQuery(authState, args.walletAddress, query, {
        filter: { type: args.type },
        includeDeleted: args.includeDeleted,
      });
    }
  );
}
