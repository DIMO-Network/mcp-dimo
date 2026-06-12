import { DIMO } from '@dimo-network/data-sdk';
import type { StoredOAuthToken } from '../helpers/oauth.js';
import type { DeveloperJWT } from '../helpers/developer-jwt.js';

export interface VehicleJwtCacheEntry {
  token: any;
  privileges: number[];
  expiresAt: number; // Unix timestamp in ms
}

export interface AuthState {
  dimo?: DIMO;
  developerJwt?: DeveloperJWT;
  userOAuthToken?: StoredOAuthToken; // User's OAuth token for authorization
  vehicleJwts: Map<number, VehicleJwtCacheEntry>;
  kernelSigner?: any; // DIMO transactions SDK KernelSigner instance
  /** Set in consumer (per-user HTTP) mode: verified wallet of the requester. */
  userAddress?: string;
  /** True when running the reduced consumer tool surface. */
  consumerMode?: boolean;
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
