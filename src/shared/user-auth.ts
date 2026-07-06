import { createRemoteJWKSet, jwtVerify } from "jose";
import { isAddress } from "viem";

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
 * jwksUrl/issuer/audience MUST come from server config, never from request data —
 * the per-URL JWKS cache assumes operator-controlled URLs.
 *
 * `audience` binds the token to this deployment: without it, any DIMO login JWT
 * minted for another app on the same Dex issuer would authenticate here
 * (confused-deputy). It is required in HTTP/consumer mode (enforced in config).
 */
export async function verifyUserJWT(
  token: string,
  jwksUrl: string,
  issuer?: string,
  audience?: string,
): Promise<AuthenticatedUser> {
  let payload;
  try {
    ({ payload } = await jwtVerify(token, jwks(jwksUrl), {
      algorithms: ["RS256"],
      clockTolerance: "5s", // tolerate minor issuer clock skew
      ...(issuer ? { issuer } : {}),
      ...(audience ? { audience } : {}),
    }));
  } catch {
    // Don't leak jose's verbose diagnostics to unauthenticated callers.
    throw new Error("JWT verification failed");
  }
  const address = payload.ethereum_address;
  // Require a real 20-byte hex address (not just a 0x prefix) so downstream
  // normalization can't throw on a malformed claim. strict:false skips EIP-55
  // checksum enforcement — we lowercase anyway, and DIMO tokens may send a
  // non-checksummed address we'd otherwise wrongly reject.
  if (typeof address !== "string" || !isAddress(address, { strict: false })) {
    throw new Error("JWT missing or invalid ethereum_address claim");
  }
  return { address: address.toLowerCase(), subject: payload.sub };
}
