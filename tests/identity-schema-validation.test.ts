/**
 * DIMO Identity Schema Validation Test
 * 
 * All queries validate against: dimo-identity-schema.graphql
 */

import { describe, it, expect } from "bun:test";
import { buildSchema, parse, validate, type GraphQLSchema } from "graphql";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { ACCESS_QUERY } from "../src/shared/consumer-guard";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

// Load full schema
const schemaSDL = readFileSync(join(ROOT, "dimo-identity-schema.graphql"), "utf-8");
const schema = buildSchema(schemaSDL);

// ═══════════════════════════════════════════════════════════════
// CORE QUERIES (10)
// ═══════════════════════════════════════════════════════════════
const coreQueries = [
  {
    name: "Get vehicle by tokenId",
    query: `
      query GetVehicle($tokenId: Int!) {
        vehicle(tokenId: $tokenId) {
          tokenId
          name
          owner
          imageURI
          mintedAt
          definition { make model year }
        }
      }
    `,
  },
  {
    name: "Get vehicle with aftermarket device",
    query: `
      query GetVehicleWithDevice($tokenId: Int!) {
        vehicle(tokenId: $tokenId) {
          tokenId
          name
          aftermarketDevice {
            tokenId
            serial
            imei
            owner
            manufacturer { name }
          }
        }
      }
    `,
  },
  {
    name: "Get vehicle with synthetic device",
    query: `
      query GetVehicleWithSynthetic($tokenId: Int!) {
        vehicle(tokenId: $tokenId) {
          tokenId
          syntheticDevice {
            tokenId
            address
          }
        }
      }
    `,
  },
  {
    name: "List vehicles by owner",
    query: `
      query ListVehiclesByOwner($owner: Address!, $first: Int) {
        vehicles(first: $first, filterBy: { owner: $owner }) {
          totalCount
          nodes {
            tokenId
            name
            definition { make model year }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `,
  },
  {
    name: "List vehicles by privileged access",
    query: `
      query ListAccessibleVehicles($addr: Address!) {
        vehicles(first: 100, filterBy: { privileged: $addr }) {
          totalCount
          nodes {
            tokenId
            name
            owner
          }
        }
      }
    `,
  },
  {
    name: "Filter vehicles by make/model/year",
    query: `
      query FilterVehicles($make: String, $model: String, $year: Int) {
        vehicles(first: 20, filterBy: { make: $make, model: $model, year: $year }) {
          totalCount
          nodes {
            tokenId
            definition { make model year }
          }
        }
      }
    `,
  },
  {
    name: "Get manufacturer with device definitions",
    query: `
      query GetManufacturer($name: String!) {
        manufacturer(by: { name: $name }) {
          tokenId
          name
          owner
          deviceDefinitions(first: 10) {
            totalCount
            nodes {
              deviceDefinitionId
              model
              year
              imageURI
            }
          }
        }
      }
    `,
  },
  {
    name: "List all manufacturers",
    query: `
      query ListManufacturers {
        manufacturers {
          totalCount
          nodes {
            tokenId
            name
          }
        }
      }
    `,
  },
  {
    name: "Get aftermarket device by serial",
    query: `
      query GetAftermarketDevice($serial: String!) {
        aftermarketDevice(by: { serial: $serial }) {
          tokenId
          serial
          imei
          owner
          address
          manufacturer { name tokenId }
          vehicle {
            tokenId
            definition { make model year }
          }
        }
      }
    `,
  },
  {
    name: "Get developer license",
    query: `
      query GetDeveloperLicense($clientId: Address!) {
        developerLicense(by: { clientId: $clientId }) {
          tokenId
          owner
          clientId
          alias
          mintedAt
        }
      }
    `,
  },
  {
    name: "Consumer guard: vehicle owner",
    query: `
      query ($tokenId: Int!) {
        vehicle(tokenId: $tokenId) { tokenId owner }
      }
    `,
  },
];

// ═══════════════════════════════════════════════════════════════
// COMPLEX QUERIES (10) - Deep nesting, multiple relationships
// ═══════════════════════════════════════════════════════════════
const complexQueries = [
  {
    name: "Deep nesting: Vehicle → AftermarketDevice → Manufacturer → DeviceDefinitions",
    query: `
      query DeepNesting($tokenId: Int!) {
        vehicle(tokenId: $tokenId) {
          tokenId
          aftermarketDevice {
            tokenId
            serial
            manufacturer {
              tokenId
              name
              deviceDefinitions(first: 5) {
                totalCount
                nodes {
                  deviceDefinitionId
                  model
                  year
                }
              }
            }
          }
        }
      }
    `,
  },
  {
    name: "Vehicle with all connected devices and earnings",
    query: `
      query VehicleFullProfile($tokenId: Int!) {
        vehicle(tokenId: $tokenId) {
          tokenId
          tokenDID
          name
          owner
          mintedAt
          definition { make model year }
          aftermarketDevice {
            tokenId
            serial
            beneficiary
            earnings { totalTokens }
          }
          syntheticDevice {
            tokenId
            address
            connection { name address }
          }
          earnings { totalTokens }
          stake {
            tokenId
            level
            points
            amount
          }
        }
      }
    `,
  },
  {
    name: "DCN lookup with linked vehicle",
    query: `
      query GetDCN($name: String!) {
        dcn(by: { name: $name }) {
          tokenId
          tokenDID
          name
          owner
          expiresAt
          mintedAt
          vehicle {
            tokenId
            name
            definition { make model year }
          }
        }
      }
    `,
  },
  {
    name: "Stakes with attachable filter and vehicle details",
    query: `
      query GetStakes($owner: Address!) {
        stakes(first: 20, filterBy: { owner: $owner, attachable: true }) {
          totalCount
          nodes {
            tokenId
            level
            points
            amount
            stakedAt
            endsAt
            vehicle {
              tokenId
              definition { make model year }
            }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `,
  },
  {
    name: "Vehicle SACD permissions",
    query: `
      query GetVehicleSACDs($tokenId: Int!) {
        vehicle(tokenId: $tokenId) {
          tokenId
          sacds(first: 50) {
            totalCount
            nodes {
              grantee
              permissions
              source
              createdAt
              expiresAt
            }
          }
        }
      }
    `,
  },
  {
    name: "User rewards with earnings history",
    query: `
      query GetRewardsHistory($user: Address!) {
        rewards(user: $user) {
          totalTokens
          history(first: 10) {
            totalCount
            nodes {
              week
              beneficiary
              connectionStreak
              streakTokens
              aftermarketDeviceTokens
              syntheticDeviceTokens
              sentAt
              vehicle { tokenId }
            }
            pageInfo { hasNextPage }
          }
        }
      }
    `,
  },
  {
    name: "Developer license with signers and redirect URIs",
    query: `
      query GetDeveloperLicenseFull($clientId: Address!) {
        developerLicense(by: { clientId: $clientId }) {
          tokenId
          tokenDID
          owner
          clientId
          alias
          mintedAt
          signers(first: 10) {
            totalCount
            nodes { address enabledAt }
          }
          redirectURIs(first: 10) {
            totalCount
            nodes { uri enabledAt }
          }
        }
      }
    `,
  },
  {
    name: "Synthetic device with full connection details",
    query: `
      query GetSyntheticDeviceFull($tokenId: Int!) {
        syntheticDevice(by: { tokenId: $tokenId }) {
          id
          tokenId
          tokenDID
          name
          address
          mintedAt
          connection {
            name
            address
            owner
            tokenId
            tokenDID
            mintedAt
          }
          vehicle {
            tokenId
            owner
            definition { make model year }
          }
        }
      }
    `,
  },
  {
    name: "Aftermarket devices list with manufacturer filter",
    query: `
      query ListAftermarketDevices($manufacturerId: Int!, $owner: Address) {
        aftermarketDevices(first: 20, filterBy: { manufacturerId: $manufacturerId, owner: $owner }) {
          totalCount
          edges {
            cursor
            node {
              tokenId
              serial
              imei
              devEUI
              hardwareRevision
              claimedAt
              pairedAt
              vehicle { tokenId name }
            }
          }
          pageInfo {
            startCursor
            endCursor
            hasPreviousPage
            hasNextPage
          }
        }
      }
    `,
  },
  {
    name: "Manufacturer with aftermarket devices and device definitions filtered",
    query: `
      query GetManufacturerFull($name: String!, $model: String, $year: Int) {
        manufacturer(by: { name: $name }) {
          id
          tokenId
          tokenDID
          name
          owner
          tableId
          mintedAt
          aftermarketDevices(first: 5, filterBy: { beneficiary: "0x0000000000000000000000000000000000000000" }) {
            totalCount
            nodes {
              tokenId
              serial
              vehicle { tokenId }
            }
          }
          deviceDefinitions(first: 10, filterBy: { model: $model, year: $year }) {
            totalCount
            nodes {
              deviceDefinitionId
              legacyId
              model
              year
              deviceType
              imageURI
              attributes { name value }
            }
          }
        }
      }
    `,
  },
];

// ═══════════════════════════════════════════════════════════════
// PAGINATION QUERIES (10)
// ═══════════════════════════════════════════════════════════════
const paginationQueries = [
  {
    name: "Paginated vehicles with cursor-based pagination",
    query: `
      query PaginatedVehicles($first: Int!, $after: String) {
        vehicles(first: $first, after: $after) {
          totalCount
          nodes {
            tokenId
            name
            owner
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `,
  },
  {
    name: "Paginated vehicles with owner filter + pagination info",
    query: `
      query VehiclesByOwnerPaginated($owner: Address!, $first: Int!, $after: String) {
        vehicles(first: $first, after: $after, filterBy: { owner: $owner }) {
          totalCount
          nodes {
            tokenId
            tokenDID
            name
            imageURI
            mintedAt
            definition { make model year }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `,
  },
  {
    name: "Paginated vehicles with multiple filters",
    query: `
      query FilteredVehiclesPaginated($make: String, $model: String, $year: Int, $first: Int!) {
        vehicles(first: $first, filterBy: { make: $make, model: $model, year: $year }) {
          totalCount
          nodes {
            tokenId
            name
            manufacturer { tokenId name }
            definition { make model year }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `,
  },
  {
    name: "Paginated vehicles by manufacturer token ID",
    query: `
      query VehiclesByManufacturer($manufacturerTokenId: Int!, $first: Int!, $after: String) {
        vehicles(first: $first, after: $after, filterBy: { manufacturerTokenId: $manufacturerTokenId }) {
          totalCount
          nodes {
            tokenId
            name
            owner
            manufacturer { tokenId name }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `,
  },
  {
    name: "Paginated privileged vehicles access",
    query: `
      query PrivilegedVehiclesPaginated($privileged: Address!, $first: Int!, $after: String) {
        vehicles(first: $first, after: $after, filterBy: { privileged: $privileged }) {
          totalCount
          nodes {
            tokenId
            name
            owner
            aftermarketDevice { tokenId serial }
            syntheticDevice { tokenId address }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `,
  },
  {
    name: "Manufacturer with paginated device definitions",
    query: `
      query ManufacturerDeviceDefinitions($name: String!, $first: Int!) {
        manufacturer(by: { name: $name }) {
          tokenId
          name
          owner
          deviceDefinitions(first: $first) {
            totalCount
            nodes {
              deviceDefinitionId
              model
              year
              imageURI
            }
          }
        }
      }
    `,
  },
  {
    name: "Manufacturer device definitions with model filter",
    query: `
      query ManufacturerModelDefinitions($tokenId: Int!, $model: String, $first: Int!) {
        manufacturer(by: { tokenId: $tokenId }) {
          tokenId
          name
          deviceDefinitions(first: $first, filterBy: { model: $model }) {
            totalCount
            nodes {
              deviceDefinitionId
              model
              year
              manufacturer { name }
            }
          }
        }
      }
    `,
  },
  {
    name: "Manufacturer device definitions with year filter",
    query: `
      query ManufacturerYearDefinitions($tokenId: Int!, $year: Int!, $first: Int!) {
        manufacturer(by: { tokenId: $tokenId }) {
          tokenId
          name
          deviceDefinitions(first: $first, filterBy: { year: $year }) {
            totalCount
            nodes {
              deviceDefinitionId
              model
              year
            }
          }
        }
      }
    `,
  },
  {
    name: "Vehicle privileges with user filter",
    query: `
      query VehiclePrivilegesFiltered($tokenId: Int!, $user: Address) {
        vehicle(tokenId: $tokenId) {
          tokenId
          name
          owner
          privileges(filterBy: { user: $user }) {
            totalCount
            nodes {
              id
              user
              expiresAt
            }
          }
        }
      }
    `,
  },
  {
    name: "Vehicle privileges with privilege ID filter",
    query: `
      query VehiclePrivilegeById($tokenId: Int!, $privilegeId: Int) {
        vehicle(tokenId: $tokenId) {
          tokenId
          name
          privileges(filterBy: { privilegeId: $privilegeId }) {
            totalCount
            nodes {
              id
              user
              expiresAt
            }
          }
        }
      }
    `,
  },
];

// ═══════════════════════════════════════════════════════════════
// CONDENSED SCHEMA EXAMPLES (5)
// ═══════════════════════════════════════════════════════════════
const condensedSchemaExamples = [
  {
    name: "[Condensed L47] Get vehicle by tokenId",
    query: `{ vehicle(tokenId: 123) { tokenId name owner definition { make model year } aftermarketDevice { serial } syntheticDevice { tokenId } } }`,
  },
  {
    name: "[Condensed L50] List vehicles by owner",
    query: `{ vehicles(first: 20, filterBy: { owner: "0x0000000000000000000000000000000000000000" }) { totalCount nodes { tokenId name definition { make model year } } pageInfo { hasNextPage endCursor } } }`,
  },
  {
    name: "[Condensed L53] List vehicles by privileged access",
    query: `{ vehicles(first: 100, filterBy: { privileged: "0x0000000000000000000000000000000000000000" }) { nodes { tokenId name owner } } }`,
  },
  {
    name: "[Condensed L56] Get aftermarket device by serial",
    query: `{ aftermarketDevice(by: { serial: "abc-123" }) { tokenId owner serial manufacturer { name } vehicle { tokenId definition { make model year } } } }`,
  },
  {
    name: "[Condensed L59] Get vehicle privileges",
    query: `{ vehicle(tokenId: 123) { privileges(filterBy: { user: "0x0000000000000000000000000000000000000000" }) { nodes { id user expiresAt } } } }`,
  },
];

// ═══════════════════════════════════════════════════════════════
// EDGE CASE QUERIES (5)
// ═══════════════════════════════════════════════════════════════
const edgeCaseQueries = [
  {
    name: "Vehicle with privileges filter",
    query: `
      query GetVehiclePrivileges($tokenId: Int!, $user: Address) {
        vehicle(tokenId: $tokenId) {
          tokenId
          privileges(filterBy: { user: $user }) {
            totalCount
            nodes {
              id
              user
              expiresAt
            }
          }
        }
      }
    `,
  },
  {
    name: "Get user rewards",
    query: `
      query GetRewards($user: Address!) {
        rewards(user: $user) {
          totalTokens
        }
      }
    `,
  },
  {
    name: "Get device definition by ID",
    query: `
      query GetDeviceDefinition($id: String!) {
        deviceDefinition(by: { id: $id }) {
          deviceDefinitionId
          model
          year
          manufacturer { name }
        }
      }
    `,
  },
  {
    name: "Get synthetic device by address",
    query: `
      query GetSyntheticDevice($address: Address!) {
        syntheticDevice(by: { address: $address }) {
          tokenId
          address
          vehicle { tokenId }
        }
      }
    `,
  },
  {
    name: "Vehicle with earnings",
    query: `
      query GetVehicleEarnings($tokenId: Int!) {
        vehicle(tokenId: $tokenId) {
          tokenId
          earnings {
            totalTokens
          }
        }
      }
    `,
  },
];

// ═══════════════════════════════════════════════════════════════
// ADVANCED PAGINATION (5)
// ═══════════════════════════════════════════════════════════════
const advancedPaginationQueries = [
  {
    name: "Full vehicle list with nested manufacturer details",
    query: `
      query FullVehicleList($first: Int!, $after: String, $owner: Address) {
        vehicles(first: $first, after: $after, filterBy: { owner: $owner }) {
          totalCount
          nodes {
            tokenId
            tokenDID
            name
            owner
            imageURI
            mintedAt
            manufacturer {
              tokenId
              name
              owner
            }
            definition { make model year }
            earnings { totalTokens }
          }
          pageInfo { hasNextPage endCursor }
        }
      }
    `,
  },
  {
    name: "Manufacturers list with nested device definitions",
    query: `
      query ManufacturersWithDefinitions {
        manufacturers {
          totalCount
          nodes {
            tokenId
            name
            owner
            deviceDefinitions(first: 5) {
              totalCount
              nodes {
                deviceDefinitionId
                model
                year
              }
            }
          }
        }
      }
    `,
  },
  {
    name: "Vehicle with all relationships and privileges",
    query: `
      query VehicleFullRelationships($tokenId: Int!) {
        vehicle(tokenId: $tokenId) {
          tokenId
          tokenDID
          name
          owner
          imageURI
          mintedAt
          manufacturer {
            tokenId
            name
            deviceDefinitions(first: 3) {
              nodes { deviceDefinitionId model year }
            }
          }
          definition { make model year }
          aftermarketDevice {
            tokenId
            address
            owner
            serial
            imei
            manufacturer { name }
          }
          syntheticDevice {
            tokenId
            address
          }
          earnings { totalTokens }
          privileges {
            totalCount
            nodes { id user expiresAt }
          }
        }
      }
    `,
  },
  {
    name: "Paginated vehicles iterator pattern (page 1)",
    query: `
      query VehiclesPage1 {
        vehicles(first: 10) {
          totalCount
          nodes { tokenId name }
          pageInfo { hasNextPage endCursor }
        }
      }
    `,
  },
  {
    name: "Paginated vehicles iterator pattern (subsequent pages)",
    query: `
      query VehiclesNextPage($cursor: String!) {
        vehicles(first: 10, after: $cursor) {
          totalCount
          nodes { tokenId name owner definition { make model year } }
          pageInfo { hasNextPage endCursor }
        }
      }
    `,
  },
];

// ═══════════════════════════════════════════════════════════════
// TEST RUNNER
// ═══════════════════════════════════════════════════════════════
function validateQuery(queryStr: string): { valid: boolean; errors: string[] } {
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

function runTestGroup(groupName: string, queries: { name: string; query: string }[]): { passed: number; failed: number } {
  console.log(`\n📋 ${groupName} (${queries.length}):\n`);
  let passed = 0;
  let failed = 0;
  
  for (const { name, query } of queries) {
    const result = validateQuery(query);
    if (result.valid) {
      console.log(`  ✅ ${name}`);
      passed++;
    } else {
      console.log(`  ❌ ${name}`);
      result.errors.forEach((e) => console.log(`     └─ ${e}`));
      failed++;
    }
  }
  
  return { passed, failed };
}

// Run all tests
console.log("═══════════════════════════════════════════════════════════════");
console.log("DIMO Identity Schema Validation Test");
console.log("Schema: dimo-identity-schema.graphql");
console.log("═══════════════════════════════════════════════════════════════");

let totalPassed = 0;
let totalFailed = 0;

const groups = [
  { name: "Core Queries", queries: coreQueries },
  { name: "Complex Queries", queries: complexQueries },
  { name: "Pagination Queries", queries: paginationQueries },
  { name: "Condensed Schema Examples", queries: condensedSchemaExamples },
  { name: "Edge Case Queries", queries: edgeCaseQueries },
  { name: "Advanced Pagination", queries: advancedPaginationQueries },
];

for (const { name, queries } of groups) {
  const { passed, failed } = runTestGroup(name, queries);
  totalPassed += passed;
  totalFailed += failed;
}

console.log("\n═══════════════════════════════════════════════════════════════");
console.log(`Results: ${totalPassed} passed, ${totalFailed} failed`);
console.log("═══════════════════════════════════════════════════════════════");

// Real bun:test cases so a failure is attributed and counted (and does not
// process.exit and abort other suites), and so the queries the code actually
// SENDS are validated — not just hand-copied fixtures.
describe("identity schema validation", () => {
  it("all curated example queries validate against the schema", () => {
    expect(totalFailed).toBe(0);
  });

  it("consumer-guard ACCESS_QUERY validates against the identity schema", () => {
    const result = validateQuery(ACCESS_QUERY);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });
});
