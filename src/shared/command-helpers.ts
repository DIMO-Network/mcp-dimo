import type { AuthState } from './types.js';
import { getEnvConfig } from './config.js';
import { checkVehicleOwnership } from '../helpers/identity-queries.js';
import { ensureVehicleJwt, ensureDeveloperJwt } from '../helpers/developer-jwt.js';
import { assertVehicleAccess } from './consumer-guard.js';

function toolError(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

/**
 * Common validation pattern for vehicle operations
 * Returns error response or null if validation passes
 */
export async function validateVehicleOperation(authState: AuthState, tokenId: number) {
  // Consumer mode: the single per-vehicle access chokepoint. Enforcing the guard
  // here (rather than beside each tool) means every tool that already calls
  // validateVehicleOperation is covered — no per-handler copy to forget.
  if (authState.consumerMode && authState.userAddress) {
    try {
      await assertVehicleAccess(authState, tokenId, { clientId: getEnvConfig().clientId });
      return null;
    } catch (guardError) {
      return toolError(guardError instanceof Error ? guardError.message : String(guardError));
    }
  }

  // Check user authentication
  if (!authState.userOAuthToken) {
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

  // Check vehicle ownership with fleet mode support
  const config = getEnvConfig();
  const ownership = await checkVehicleOwnership(authState.userOAuthToken?.address, tokenId);
  if (!config.FLEET_MODE && !ownership.isOwner) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: "You are not the owner of this vehicle, sorry.",
        },
      ],
    };
  }

  return null; // Validation passed
}

/**
 * Get vehicle JWT with proper error handling
 */
export async function getVehicleJwtWithValidation(authState: AuthState, tokenId: number, customErrorMessage?: string) {
  try {
    // Ensure a valid developer JWT. Called unconditionally so an expired cached
    // token is refreshed (ensureDeveloperJwt checks expiry + memoizes); the old
    // truthy-only guard reused a stale token forever in a long-running server.
    try {
      await ensureDeveloperJwt(authState);
    } catch (devJwtError) {
      return {
        error: {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Developer JWT not configured. Please set DIMO_DOMAIN and DIMO_PRIVATE_KEY environment variables. Current configuration is missing required credentials for API access.`,
            },
          ],
        }
      };
    }

    const jwt = await ensureVehicleJwt(authState, tokenId);
    if (!jwt.headers || !jwt.headers.Authorization) {
      return {
        error: {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: customErrorMessage || `Request failed due to a missing Authorization header. Ensure the vehicle is shared with the developer license and has the required privileges.`,
            },
          ],
        }
      };
    }
    return { jwt };
  } catch (error) {
    return {
      error: {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `Failed to get vehicle JWT: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
      }
    };
  }
}
