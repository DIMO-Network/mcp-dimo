/**
 * Identity API queries for vehicle access and sharing status
 */

import { IDENTITY_URL } from '../shared/types.js';

export interface VehicleAccessResult {
  totalVehiclesWithAccess: number;
  vehicles?: any[];
  error?: string;
}

export interface VehicleOwnershipResult {
  tokenId: number;
  owner?: string;
  isOwner: boolean;
  error?: string;
}

/**
 * Query to get all vehicles that have shared data with a specific developer license
 * @param clientId - The developer license client ID
 * @returns Promise with vehicle count and any errors
 */
export async function vehiclesSharedWithAgent(clientId: string): Promise<VehicleAccessResult> {
  try {
    const vehicleCountQuery = `
      query GetVehicleCount($clientId: Address!) {
        vehicles(filterBy: {privileged: $clientId} first: 10) {
          totalCount
        }
      }
    `;
    
    const response = await fetch(IDENTITY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: vehicleCountQuery,
        variables: { clientId }
      }),
    });

    if (response.ok) {
      const data = await response.json();
      if (data.data?.vehicles) {
        return {
          totalVehiclesWithAccess: data.data.vehicles.totalCount || 0
        };
      } else {
        return {
          totalVehiclesWithAccess: 0,
          error: "No vehicle data returned"
        };
      }
    } else {
      return {
        totalVehiclesWithAccess: 0,
        error: "Failed to query vehicles"
      };
    }
  } catch (error) {
    return {
      totalVehiclesWithAccess: 0,
      error: "Could not query vehicle access"
    };
  }
}

/**
 * Query to get vehicles owned by a specific user that have shared data with a developer license
 * @param clientId - The developer license client ID
 * @param userAddress - The user's wallet address
 * @returns Promise with vehicle count and any errors
 */
export async function currentUserVehiclesSharedWithAgent(clientId: string, userAddress: string): Promise<VehicleAccessResult> {
  try {
    const vehicleCountQuery = `
      query GetVehicleCount($clientId: Address!, $owner: Address!) {
        vehicles(filterBy: {privileged: $clientId, owner: $owner} first: 100) {
          totalCount
          nodes {
            tokenId
            name
            tokenDID
            owner
            mintedAt
            manufacturer {
              name
              tokenId
            }
            definition {
              make
              model
              year
            }
            imageURI
            aftermarketDevice {
              tokenId
              serial
              manufacturer {
                name
              }
            }
            syntheticDevice {
              tokenId
              name
              connection {
                name
              }
            }
          }
        }
      }
    `;
    
    const response = await fetch(IDENTITY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: vehicleCountQuery,
        variables: { 
          clientId, 
          owner: userAddress 
        }
      }),
    });

    if (response.ok) {
      const data = await response.json();
      if (data.data?.vehicles) {
        return {
          totalVehiclesWithAccess: data.data.vehicles.totalCount || 0,
          vehicles: data.data.vehicles.nodes
        };
      } else {
        return {
          totalVehiclesWithAccess: 0,
          error: "No vehicle data returned"
        };
      }
    } else {
      return {
        totalVehiclesWithAccess: 0,
        error: "Failed to query vehicles"
      };
    }
  } catch (error) {
    return {
      totalVehiclesWithAccess: 0,
      error: "Could not query vehicle access"
    };
  }
}

/**
 * Consumer-mode listing: vehicles the user can actually query through this app —
 * ones they OWN or hold an active grant on, AND that are shared with our developer
 * license. Queried from the user side (a user has few vehicles, so this scales)
 * and filtered to our license in code, keeping it consistent with the
 * grantee-aware access guard. `userAddress` should be checksummed by the caller.
 */
export async function userQueryableVehiclesForLicense(clientId: string, userAddress: string): Promise<VehicleAccessResult> {
  try {
    const query = `
      query UserVehicles($user: Address!) {
        granted: vehicles(filterBy: { privileged: $user }, first: 100) {
          nodes {
            tokenId name owner definition { make model year }
            sacds(first: 100) { nodes { grantee expiresAt } }
            privileges(first: 100) { nodes { user expiresAt } }
          }
        }
        owned: vehicles(filterBy: { owner: $user }, first: 100) {
          nodes {
            tokenId name owner definition { make model year }
            sacds(first: 100) { nodes { grantee expiresAt } }
            privileges(first: 100) { nodes { user expiresAt } }
          }
        }
      }
    `;

    const response = await fetch(IDENTITY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { user: userAddress } }),
    });

    if (!response.ok) {
      return { totalVehiclesWithAccess: 0, error: "Failed to query vehicles" };
    }
    const data = await response.json();
    if (data.errors?.length) {
      return { totalVehiclesWithAccess: 0, error: "Failed to query vehicles" };
    }

    const client = clientId.toLowerCase();
    const now = Date.now();
    const grantsMatch = (nodes: any[] | undefined, key: "grantee" | "user") =>
      (nodes ?? []).some(g => {
        if (g[key]?.toLowerCase() !== client) return false;
        const t = g.expiresAt ? Date.parse(g.expiresAt) : NaN;
        return !Number.isNaN(t) && t > now;
      });

    const owned = data.data?.owned?.nodes ?? [];
    const granted = data.data?.granted?.nodes ?? [];
    const byId = new Map<number, any>();
    for (const v of [...owned, ...granted]) {
      if (byId.has(v.tokenId)) continue;
      // Only list vehicles actually shared with THIS license (else telemetry would
      // fail the guard's shared-with-license check).
      if (grantsMatch(v.sacds?.nodes, "grantee") || grantsMatch(v.privileges?.nodes, "user")) {
        const { sacds, privileges, ...rest } = v;
        byId.set(v.tokenId, rest);
      }
    }
    const vehicles = [...byId.values()];
    return { totalVehiclesWithAccess: vehicles.length, vehicles };
  } catch (error) {
    return { totalVehiclesWithAccess: 0, error: "Could not query vehicle access" };
  }
}

/**
 * Query to get all vehicles shared with a developer license (with detailed info for fleet mode)
 * @param clientId - The developer license client ID
 * @returns Promise with detailed vehicle information
 */
export async function allVehiclesSharedWithAgent(clientId: string): Promise<VehicleAccessResult> {
  try {
    const vehicleQuery = `
      query GetAllVehicles($clientId: Address!) {
        vehicles(filterBy: {privileged: $clientId} first: 100) {
          totalCount
          nodes {
            tokenId
            name
            tokenDID
            owner
            mintedAt
            manufacturer {
              name
              tokenId
            }
            definition {
              make
              model
              year
            }
            imageURI
            aftermarketDevice {
              tokenId
              serial
              manufacturer {
                name
              }
            }
            syntheticDevice {
              tokenId
              name
              connection {
                name
              }
            }
          }
        }
      }
    `;
    
    const response = await fetch(IDENTITY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: vehicleQuery,
        variables: { clientId }
      }),
    });

    if (response.ok) {
      const data = await response.json();
      if (data.data?.vehicles) {
        return {
          totalVehiclesWithAccess: data.data.vehicles.totalCount || 0,
          vehicles: data.data.vehicles.nodes
        };
      } else {
        return {
          totalVehiclesWithAccess: 0,
          error: "No vehicle data returned"
        };
      }
    } else {
      return {
        totalVehiclesWithAccess: 0,
        error: "Failed to query vehicles"
      };
    }
  } catch (error) {
    return {
      totalVehiclesWithAccess: 0,
      error: "Could not query vehicle access"
    };
  }
}

/**
 * Query to check if a specific address owns a vehicle
 * @param address - The address to check ownership for
 * @param tokenId - The vehicle token ID to check
 * @returns Promise with ownership verification result
 */
export async function checkVehicleOwnership(address: string, tokenId: number): Promise<VehicleOwnershipResult> {
  try {
    const ownershipQuery = `
      query CheckVehicleOwnership($tokenId: Int!) {
        vehicle(tokenId: $tokenId) {
          owner
        }
      }
    `;
    
    const response = await fetch(IDENTITY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: ownershipQuery,
        variables: { tokenId }
      }),
    });

    if (response.ok) {
      const data = await response.json();
      if (data.data?.vehicle) {
        const owner = data.data.vehicle.owner;
        return {
          tokenId,
          owner,
          isOwner: owner?.toLowerCase() === address.toLowerCase()
        };
      } else {
        return {
          tokenId,
          isOwner: false,
          error: "Vehicle not found or no data returned"
        };
      }
    } else {
      return {
        tokenId,
        isOwner: false,
        error: "Failed to query vehicle ownership"
      };
    }
  } catch (error) {
    return {
      tokenId,
      isOwner: false,
      error: "Could not query vehicle ownership"
    };
  }
}