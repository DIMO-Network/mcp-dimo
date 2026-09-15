import type { AuthState } from '../shared/types.js';
import { POLYGON_CHAIN_ID, TOKEN_EXCHANGE_URL } from '../shared/types.js';

/**
 * Build the account DID used by account-level SACDs.
 * Login with DIMO returns the user's smart contract address as `walletAddress`,
 * and that address is the grantor of the account grant, so it is the DID subject.
 */
export function accountDid(address: string): string {
  return `did:ethr:${POLYGON_CHAIN_ID}:${address}`;
}

const EXPIRY_SKEW_MS = 30_000;

function jwtExpiresAt(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    if (payload.exp) {
      return payload.exp * 1000;
    }
  } catch (error) {
    // Unparseable token: fall through to a short conservative lifetime
  }
  return Date.now() + 5 * 60 * 1000;
}

/**
 * Exchange the developer JWT for an account JWT carrying privilege:GetRawData on
 * the user's account DID. The grant is signed in the ACCOUNT_MANAGER flow of
 * Login with DIMO -- see generate_account_document_sharing_url.
 * @param authState The authentication state
 * @param walletAddress Optional wallet address; defaults to the logged-in user
 * @returns Authorization header value for the Fetch API
 */
export async function getAccountJwt(authState: AuthState, walletAddress?: string): Promise<string> {
  const address = walletAddress ?? authState.userOAuthToken?.address;
  if (!address) {
    throw new Error("No wallet address available. Log in with init_oauth first, or pass walletAddress.");
  }

  const developerAuth = authState.developerJwt?.headers?.Authorization;
  if (!developerAuth) {
    throw new Error("Developer JWT not configured. Please set DIMO_DOMAIN and DIMO_PRIVATE_KEY environment variables.");
  }

  const cached = authState.accountJwt;
  if (
    cached &&
    cached.address.toLowerCase() === address.toLowerCase() &&
    cached.expiresAt > Date.now() + EXPIRY_SKEW_MS
  ) {
    return cached.token;
  }

  const response = await fetch(TOKEN_EXCHANGE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": developerAuth,
    },
    body: JSON.stringify({
      asset: accountDid(address),
      permissions: ["privilege:GetRawData"],
    }),
  });

  if (!response.ok) {
    const responseText = await response.text();
    if (response.status === 403) {
      throw new Error(
        `This developer license cannot access documents for ${address}. Ask the user to open the URL from generate_account_document_sharing_url and allow document sharing. (${responseText})`
      );
    }
    throw new Error(`Account token exchange failed: ${response.status} ${response.statusText}\n${responseText}`);
  }

  const { token } = await response.json() as { token?: string };
  if (!token) {
    throw new Error("Account token exchange returned no token");
  }

  authState.accountJwt = { token, address, expiresAt: jwtExpiresAt(token) };
  return token;
}
