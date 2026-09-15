import { DIMO } from '@dimo-network/data-sdk';
import type { StoredOAuthToken } from '../helpers/oauth.js';
import type { DeveloperJWT } from '../helpers/developer-jwt.js';

export interface VehicleJwtCacheEntry {
  token: any;
  privileges: number[];
  expiresAt: number; // Unix timestamp in ms
}

export interface AccountJwtCacheEntry {
  token: string;
  address: string; // Account DID subject the token was minted for
  expiresAt: number; // Unix timestamp in ms
}

export interface AuthState {
  dimo?: DIMO;
  developerJwt?: DeveloperJWT;
  userOAuthToken?: StoredOAuthToken; // User's OAuth token for authorization
  vehicleJwts: Map<number, VehicleJwtCacheEntry>;
  accountJwt?: AccountJwtCacheEntry; // Account-level JWT for personal documents
  kernelSigner?: any; // DIMO transactions SDK KernelSigner instance
}

export interface PrivilegeDefinition {
  id: number;
  name: string;
  description: string;
}

export interface ServerIdentityInfo {
  clientId: string;
  totalVehiclesWithAccess?: number;
  isUserLoggedIn: boolean;
  totalOfYourVehiclesWithAccess?: number;
  vehicles?: any[];
}

// Transaction-related types
export interface VehicleMintParams {
  make: string;
  model: string;
  year: number;
  deviceDefinition?: string;
  vin?: string;
}

export interface KernelSignerConfig {
  rpcUrl: string;
  bundlerUrl: string;
  paymasterUrl: string;
  privateKey: string;
  environment: 'prod';
}

// API URLs
export const IDENTITY_URL = "https://identity-api.dimo.zone/query";
export const TELEMETRY_URL = "https://telemetry-api.dimo.zone/query";
export const DEVICES_API_URL = "https://devices-api.dimo.zone";
export const FETCH_URL = "https://fetch-api.dimo.zone/query";
export const TOKEN_EXCHANGE_URL = "https://token-exchange-api.dimo.zone/v1/tokens/exchange";

// Vehicle NFT contract on Polygon, used to build ERC-721 DIDs for the Fetch API
export const VEHICLE_NFT_ADDRESS = "0xbA5738a18d83D41847dfFbDC6101d37C69c9B0cF";
export const POLYGON_CHAIN_ID = 137;
