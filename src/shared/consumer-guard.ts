import type { AuthState } from "./types";
import { IDENTITY_URL } from "./types";

const OWNER_QUERY = `
query ($tokenId: Int!) {
  vehicle(tokenId: $tokenId) { tokenId owner }
}`;

/**
 * Consumer-mode row-level security: a tool may only touch a vehicle whose
 * on-chain owner is the authenticated wallet. Developer mode (no userAddress,
 * consumerMode false) is exempt — existing FLEET_MODE/ownership logic applies.
 */
export async function assertVehicleAccess(
  authState: Pick<AuthState, "userAddress" | "consumerMode">,
  tokenId: number,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  // Developer/stdio mode (neither field set) is exempt; any other state must
  // prove ownership. Every failure below denies — the guard is fail-closed.
  if (!authState.consumerMode && !authState.userAddress) return;
  const user = authState.userAddress?.toLowerCase();
  if (!user) throw new Error(`Vehicle ${tokenId} is not accessible: no authenticated user`);

  let json: {
    data?: { vehicle?: { owner?: string } };
    errors?: { message: string }[];
  };
  try {
    const res = await fetchImpl(IDENTITY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: OWNER_QUERY, variables: { tokenId } }),
    });
    json = (await res.json()) as typeof json;
  } catch {
    throw new Error(`Vehicle ${tokenId} is not accessible: ownership could not be verified`);
  }
  if (json.errors?.length) {
    throw new Error(`Vehicle ${tokenId} is not accessible to this account.`);
  }
  const owner = json.data?.vehicle?.owner?.toLowerCase();
  if (!owner || owner !== user) {
    throw new Error(
      `Vehicle ${tokenId} is not accessible to this account. ` +
        `Share it with DIMO via the DIMO app first.`,
    );
  }
}
