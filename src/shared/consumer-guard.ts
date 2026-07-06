import type { AuthState } from "./types";
import { IDENTITY_URL } from "./types";
import { getEnvConfig } from "./config";

/**
 * One round-trip that returns everything needed to authorize a consumer: the
 * on-chain owner, every privilege grant, and every SACD grant. We fetch the full
 * lists (no server-side address filter) and compare in code, because the identity
 * Address scalar is EIP-55 checksummed and a lowercased filter variable can miss.
 */
export const ACCESS_QUERY = `
query ($tokenId: Int!) {
  vehicle(tokenId: $tokenId) {
    owner
    privileges(first: 1000) { nodes { user expiresAt } }
    sacds(first: 1000) { nodes { grantee expiresAt } }
  }
}`;

interface Grant {
  user?: string;
  grantee?: string;
  expiresAt?: string;
}

interface AccessResponse {
  data?: {
    vehicle?: {
      owner?: string;
      privileges?: { nodes?: Grant[] };
      sacds?: { nodes?: Grant[] };
    } | null;
  };
  errors?: { message: string }[];
}

/** True only when `expiresAt` parses to a future time. Missing/malformed dates
 * fail closed (identity grants always carry a non-null expiresAt). */
function unexpired(expiresAt: string | undefined, now: number): boolean {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  return Number.isNaN(t) ? false : t > now;
}

/**
 * Consumer-mode row-level security. A tool may only touch a vehicle when BOTH:
 *  - the authenticated wallet is entitled to it (owner, or an unexpired
 *    privilege/SACD grantee), and
 *  - the vehicle is shared with this developer license (an unexpired grant whose
 *    grantee is our clientId) — otherwise token-exchange would fail later with a
 *    confusing error, so we surface a clear "share it first" message instead.
 *
 * Developer/stdio mode (neither field set) is exempt. Every failure denies —
 * the guard is fail-closed.
 */
export async function assertVehicleAccess(
  authState: Pick<AuthState, "userAddress" | "consumerMode">,
  tokenId: number,
  opts: { clientId?: string; fetchImpl?: typeof fetch } = {},
): Promise<void> {
  if (!authState.consumerMode && !authState.userAddress) return;
  const user = authState.userAddress?.toLowerCase();
  if (!user) throw new Error(`Vehicle ${tokenId} is not accessible: no authenticated user`);
  const clientId = (opts.clientId ?? getEnvConfig().clientId).toLowerCase();
  const fetchImpl = opts.fetchImpl ?? fetch;

  let json: AccessResponse;
  try {
    const res = await fetchImpl(IDENTITY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: ACCESS_QUERY, variables: { tokenId } }),
      signal: AbortSignal.timeout(5000),
    });
    json = (await res.json()) as AccessResponse;
  } catch {
    throw new Error(`Vehicle ${tokenId} is not accessible: ownership could not be verified`);
  }
  if (json.errors?.length) {
    throw new Error(`Vehicle ${tokenId} is not accessible to this account.`);
  }
  const vehicle = json.data?.vehicle;
  if (!vehicle) {
    throw new Error(`Vehicle ${tokenId} is not accessible to this account.`);
  }

  const now = Date.now();
  const privileges = vehicle.privileges?.nodes ?? [];
  const sacds = vehicle.sacds?.nodes ?? [];
  const owner = vehicle.owner?.toLowerCase();

  const userEntitled =
    owner === user ||
    privileges.some(p => p.user?.toLowerCase() === user && unexpired(p.expiresAt, now)) ||
    sacds.some(s => s.grantee?.toLowerCase() === user && unexpired(s.expiresAt, now));

  if (!userEntitled) {
    throw new Error(`Vehicle ${tokenId} is not accessible to this account.`);
  }

  const sharedWithLicense =
    privileges.some(p => p.user?.toLowerCase() === clientId && unexpired(p.expiresAt, now)) ||
    sacds.some(s => s.grantee?.toLowerCase() === clientId && unexpired(s.expiresAt, now));

  if (!sharedWithLicense) {
    throw new Error(
      `Vehicle ${tokenId} is not shared with this app. ` +
        `Share it with DIMO via the DIMO app first.`,
    );
  }
}
