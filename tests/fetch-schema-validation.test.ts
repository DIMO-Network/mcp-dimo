/**
 * DIMO Fetch API Schema Validation Test
 *
 * Validates the exact queries issued by src/tools/fetch-documents.ts
 * against: dimo-fetch-schema.graphql
 */

import { buildSchema, parse, validate, type GraphQLSchema } from "graphql";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const schemaSDL = readFileSync(join(ROOT, "dimo-fetch-schema.graphql"), "utf-8");
const schema = buildSchema(schemaSDL);

// ═══════════════════════════════════════════════════════════════
// TOOL QUERIES (must stay in sync with src/tools/fetch-documents.ts)
// ═══════════════════════════════════════════════════════════════
const toolQueries = [
  {
    name: "fetch_list_available_event_types",
    query: `query($did: String!, $filter: CloudEventFilter, $includeDeleted: Boolean) { availableCloudEventTypes(did: $did, filter: $filter, includeDeleted: $includeDeleted) { type count firstSeen lastSeen } }`,
  },
  {
    name: "fetch_get_latest_cloud_event",
    query: `query($did: String!, $filter: CloudEventFilter, $includeDeleted: Boolean) { latestCloudEvent(did: $did, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer } data dataUrl } }`,
  },
  {
    name: "fetch_list_cloud_events",
    query: `query($did: String!, $limit: Int, $filter: CloudEventFilter, $includeDeleted: Boolean) { cloudEvents(did: $did, limit: $limit, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer } data dataUrl } }`,
  },
  {
    name: "fetch_get_latest_index",
    query: `query($did: String!, $filter: CloudEventFilter, $includeDeleted: Boolean) { latestIndex(did: $did, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer dataversion } indexKey } }`,
  },
  {
    name: "fetch_list_indexes",
    query: `query($did: String!, $limit: Int, $filter: CloudEventFilter, $includeDeleted: Boolean) { indexes(did: $did, limit: $limit, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer } indexKey } }`,
  },
];

// ═══════════════════════════════════════════════════════════════
// VC / ATTESTATION QUERIES (filter usage examples)
// ═══════════════════════════════════════════════════════════════
const vcQueries = [
  {
    name: "Latest VC via attestation type filter",
    query: `
      query LatestVC($did: String!) {
        latestCloudEvent(did: $did, filter: { type: "dimo.attestation" }) {
          header { type source id time producer signature tags }
          data
          dataUrl
        }
      }
    `,
  },
  {
    name: "List VCs with time range and limit",
    query: `
      query ListVCs($did: String!, $after: Time, $before: Time) {
        cloudEvents(did: $did, limit: 25, filter: { type: "dimo.attestation", after: $after, before: $before }) {
          header { type source id time producer }
          data
        }
      }
    `,
  },
  {
    name: "List VCs including tombstoned",
    query: `
      query DeletedVCs($did: String!) {
        cloudEvents(did: $did, filter: { types: ["dimo.attestation", "dimo.tombstone"] }, includeDeleted: true) {
          header { type id time }
          data
        }
      }
    `,
  },
];

// ═══════════════════════════════════════════════════════════════
// ACCOUNT DOCUMENT QUERIES (must stay in sync with src/tools/user-documents.ts)
// ═══════════════════════════════════════════════════════════════
const accountDocumentQueries = [
  {
    name: "list_user_document_types",
    query: `query($did: String!, $includeDeleted: Boolean) { availableCloudEventTypes(did: $did, includeDeleted: $includeDeleted) { type count firstSeen lastSeen } }`,
  },
  {
    name: "list_user_documents",
    query: `query($did: String!, $limit: Int, $filter: CloudEventFilter, $includeDeleted: Boolean) { cloudEvents(did: $did, limit: $limit, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer tags } data dataUrl } }`,
  },
  {
    name: "get_user_document",
    query: `query($did: String!, $filter: CloudEventFilter, $includeDeleted: Boolean) { latestCloudEvent(did: $did, filter: $filter, includeDeleted: $includeDeleted) { header { type source subject id time producer tags } data dataUrl } }`,
  },
];

function validateQuery(
  schema: GraphQLSchema,
  queryName: string,
  queryStr: string
): { valid: boolean; errors: string[] } {
  try {
    const doc = parse(queryStr);
    const errors = validate(schema, doc);
    return {
      valid: errors.length === 0,
      errors: errors.map((e) => e.message),
    };
  } catch (e) {
    return {
      valid: false,
      errors: [(e as Error).message],
    };
  }
}

let passed = 0;
let failed = 0;

console.log("\n📋 Fetch Tool Queries (5):\n");
for (const { name, query } of toolQueries) {
  const result = validateQuery(schema, name, query);
  if (result.valid) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}`);
    result.errors.forEach((e) => console.log(`     └─ ${e}`));
    failed++;
  }
}

console.log("\n📋 VC / Attestation Queries (3):\n");
for (const { name, query } of vcQueries) {
  const result = validateQuery(schema, name, query);
  if (result.valid) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}`);
    result.errors.forEach((e) => console.log(`     └─ ${e}`));
    failed++;
  }
}

console.log("\n📋 Account Document Queries (3):\n");
for (const { name, query } of accountDocumentQueries) {
  const result = validateQuery(schema, name, query);
  if (result.valid) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}`);
    result.errors.forEach((e) => console.log(`     └─ ${e}`));
    failed++;
  }
}

console.log("\n═══════════════════════════════════════════════════════════════");
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log("═══════════════════════════════════════════════════════════════");

if (failed > 0) {
  process.exit(1);
}
