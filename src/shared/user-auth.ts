import { createRemoteJWKSet, jwtVerify } from "jose";

export interface AuthenticatedUser {
  /** Lowercased 0x wallet address from the DIMO login JWT. */
  address: string;
  subject?: string;
}

// One JWKS fetcher per URL for the process lifetime (jose caches + refreshes).
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function jwks(url: string) {
  let set = jwksCache.get(url);
  if (!set) {
    set = createRemoteJWKSet(new URL(url));
    jwksCache.set(url, set);
  }
  return set;
}

/**
 * Verifies a Login-with-DIMO (Dex) JWT against the configured JWKS and
 * extracts the user's wallet. Gateway also validates at the edge; this is
 * defense in depth so mcp-dimo never trusts an unverified header.
 *
 * jwksUrl/issuer MUST come from server config, never from request data —
 * the per-URL JWKS cache assumes operator-controlled URLs.
 */
export async function verifyUserJWT(
  token: string,
  jwksUrl: string,
  issuer?: string,
): Promise<AuthenticatedUser> {
  let payload;
  try {
    ({ payload } = await jwtVerify(token, jwks(jwksUrl), {
      algorithms: ["RS256"],
      ...(issuer ? { issuer } : {}),
    }));
  } catch {
    // Don't leak jose's verbose diagnostics to unauthenticated callers.
    throw new Error("JWT verification failed");
  }
  const address = payload.ethereum_address;
  if (typeof address !== "string" || !address.startsWith("0x")) {
    throw new Error("JWT missing ethereum_address claim");
  }
  return { address: address.toLowerCase(), subject: payload.sub };
}
