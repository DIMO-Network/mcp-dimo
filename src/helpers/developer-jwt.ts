import { DIMO } from '@dimo-network/data-sdk';
import { decodeJwt } from 'jose';
import type { AuthState } from '../shared/types.js';
import { getEnvConfig } from '../shared/config.js';

export interface DeveloperJWTConfig {
  clientId: string;
  domain: string;
  privateKey: string;
}

export interface DeveloperJWT {
  headers?: {
    Authorization?: string;
  };
  [key: string]: any;
}

/**
 * Authenticate with DIMO using developer JWT credentials
 * @param dimo DIMO SDK instance
 * @param config Developer JWT configuration
 * @returns Developer JWT token
 */
export async function getDeveloperJWT(dimo: DIMO, config: DeveloperJWTConfig): Promise<DeveloperJWT> {
  return await dimo.auth.getDeveloperJwt({
    client_id: config.clientId,
    domain: config.domain,
    private_key: config.privateKey
  });
}
/**
 * Get vehicle-specific JWT for API calls
 * @param dimo DIMO SDK instance
 * @param developerJWT Base developer JWT
 * @param tokenId Vehicle token ID
 * @returns Vehicle-specific JWT
 */
export async function getVehicleJWT(dimo: DIMO, developerJWT: DeveloperJWT, tokenId: number): Promise<DeveloperJWT> {
  return await dimo.tokenexchange.getVehicleJwt({
    ...developerJWT,
    tokenId: tokenId
  });
}

/** Decode the bearer inside a developer JWT and report whether it is expired
 * (30s skew). Returns false when the token can't be decoded — we don't force a
 * refetch on a shape we don't understand. */
function developerJwtExpired(jwt: DeveloperJWT): boolean {
  const bearer = jwt.headers?.Authorization?.replace(/^Bearer\s+/i, "");
  if (!bearer) return false;
  try {
    const { exp } = decodeJwt(bearer);
    return typeof exp === "number" && exp * 1000 <= Date.now() + 30_000;
  } catch {
    return false;
  }
}

/**
 * Fetch (and cache on the shared state) a valid developer JWT. The in-flight
 * promise is memoized on `base.developerJwtPromise` so concurrent HTTP requests
 * — and every tokenId inside one batch call — share a single auth flow instead
 * of each re-authenticating. Refreshes when the cached token is expired.
 *
 * Pass the SHARED (process-wide) AuthState so the write is not lost to a
 * per-request copy.
 */
export async function ensureDeveloperJwt(base: AuthState): Promise<DeveloperJWT> {
  if (base.developerJwt && !developerJwtExpired(base.developerJwt)) {
    return base.developerJwt;
  }
  if (!base.developerJwtPromise) {
    const config = getEnvConfig();
    base.developerJwtPromise = (async () => {
      try {
        const jwt = await getDeveloperJWT(base.dimo!, {
          clientId: config.clientId,
          domain: config.domain!,
          privateKey: config.privateKey!,
        });
        // Assign BEFORE clearing the promise so a concurrent caller that arrives
        // just after this resolves sees the fresh token and does not re-fetch.
        base.developerJwt = jwt;
        return jwt;
      } finally {
        base.developerJwtPromise = undefined;
      }
    })();
  }
  return base.developerJwtPromise;
}

/**
 * Ensure vehicle JWT exists with proper validation
 * @param authState The authentication state
 * @param tokenId Vehicle token ID
 * @returns Vehicle-specific JWT
 */
export async function ensureVehicleJwt(authState: AuthState, tokenId: number): Promise<DeveloperJWT> {
  if (!authState.dimo) {
    throw new Error("DIMO not initialized.");
  }
  
  // Use developer JWT for API calls
  if (!authState.developerJwt) {
    throw new Error("Developer JWT not configured. Please provide developer JWT credentials.");
  }

  // Developer/stdio mode requires an OAuth-authenticated user. Consumer mode
  // proves access via the JWT + assertVehicleAccess ownership guard instead, and
  // mints the vehicle JWT from the developer license — no user OAuth token needed.
  if (!authState.consumerMode && !authState.userOAuthToken) {
    throw new Error("User not authenticated, please login and share a vehicle with me.");
  }

  // Get new JWT with required privileges using developer credentials
  return await getVehicleJWT(authState.dimo, authState.developerJwt, tokenId);
}
