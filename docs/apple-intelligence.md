# Apple Intelligence — DIMO MCP Server

This document covers three scenarios: end-users registering the DIMO-hosted endpoint with Apple Intelligence & Siri, fleet operators and developers running their own instance, and the security model that applies in both cases.

---

## 1. Consumers — hosted endpoint

DIMO operates a hosted MCP endpoint that Apple Intelligence can call directly. No server setup required.

### Registration

1. Open **Settings → Apple Intelligence & Siri → Model Context Protocol → Add Server**.
2. Enter the server URL:
   - **Staging:** `https://mcp-gateway.dev.dimo.zone/dimo/mcp`
   - **Production:** announced at iOS 27 GA
3. Tap **Connect**. Safari opens a DIMO OAuth sheet — sign in with your DIMO account.
4. If prompted to grant vehicle sharing, follow the in-app flow to share your vehicles with the DIMO MCP developer license.
5. Return to Settings — the server should show as connected.

<!-- TODO screenshot: settings-add-server.png (captured during staging verification) -->
<!-- TODO screenshot: dimo-oauth-safari-sheet.png (captured during staging verification) -->
<!-- TODO screenshot: vehicle-sharing-grant.png (captured during staging verification) -->

### Example Siri asks

- "What's my car's battery at?"
- "How far can my car go on the current charge?"
- "Where's my car right now?"
- "Show me my car's recent location history."
- "What signals does my car report?"

### Available tools

The hosted endpoint exposes a read-only telemetry surface. Commands, minting, and attestation tools are not available on the consumer endpoint.

| Tool | Description |
|---|---|
| `telemetry_query` | Query the DIMO Telemetry GraphQL API for real-time or historical data for a specific vehicle. Requires vehicle to be shared with the developer license. |
| `batch_telemetry_query` | Execute the same telemetry query across multiple vehicles in parallel; returns combined results. |
| `vehicle_data_summary` | Get a summary of available telemetry signals, data ranges, and signal counts for a single vehicle. |
| `batch_vehicle_data_summary` | Get telemetry data summaries for multiple vehicles in one request. |
| `identity_query` | Query the DIMO Identity GraphQL API for public data — vehicle details, manufacturer info, device definitions. No authentication required. |
| `identity_introspect` | Fetch the Identity API schema SDL. Call before `identity_query` to understand available fields and types. |
| `telemetry_introspect` | Fetch the Telemetry API schema SDL. Call before `telemetry_query` to understand available signal types and time-series structures. |
| `check_vehicle_access_status` | Show which vehicles are shared with this developer license and how many are accessible for the authenticated user. |
| `generate_vehicle_data_sharing_url` | Generate a DIMO login URL so a user can share their vehicle(s) with this developer license. |

### Troubleshooting

**401 Unauthorized / authentication error**
Remove the server from Settings and re-add it. The OAuth token may have expired or been revoked. Go through the Sign in with DIMO flow again.

**"Vehicle not accessible" or empty results**
The vehicle is not shared with the DIMO MCP developer license. Open the DIMO app, go to your vehicle settings, and share it with the developer. Then retry.

**Stale or missing data**
The vehicle may be offline. All telemetry values carry timestamps — check the `timestamp` field in the response. Data reflects the last time the vehicle was online and reporting.

**Server shows "not connected"**
Verify your internet connection and that `https://mcp-gateway.dev.dimo.zone` is reachable. During the staging period, the endpoint may experience scheduled maintenance windows.

---

## 2. Fleets & developers — bring your own server

If you hold a DIMO developer license, you can run mcp-dimo yourself and register your own endpoint with Apple Intelligence. This gives you the full tool surface — including vehicle commands, attestations, and minting — and lets you control data residency and access policies.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `DIMO_CLIENT_ID` | Yes | Your DIMO developer license client ID from [console.dimo.org](https://console.dimo.org/). |
| `DIMO_DOMAIN` | Yes | Domain registered with your developer license, used for developer JWT signing. |
| `DIMO_PRIVATE_KEY` | Yes | Private key corresponding to your developer license, used for developer JWT signing. |
| `MCP_TRANSPORT` | No | Set to `http` to enable the Streamable HTTP transport. Defaults to `stdio`. |
| `PORT` | No | HTTP listen port. Defaults to `8080`. |
| `CONSUMER_MODE` | No | Set to `true` to enable consumer mode (see below). Default is `false`. |
| `JWK_KEY_SET_URL` | Conditional | Required when `CONSUMER_MODE=true`. JWKS endpoint for verifying per-user JWTs (e.g., from mcp-gateway). |
| `JWT_ISSUER` | No | Expected `iss` claim for per-user JWTs. Recommended in production to prevent token substitution. |
| `FLEET_MODE` | No | Set to `true` to skip vehicle ownership checks and operate on any vehicle shared with the developer license. Default is `false`. |

**Consumer mode vs. BYO default**

When `CONSUMER_MODE=false` (the default for a self-hosted instance), mcp-dimo exposes the full tool surface: telemetry queries, vehicle commands (`lock_doors`, `unlock_doors`, `start_charge`, `stop_charge`), attestation creation, vehicle minting, and VIN decode. The developer's own license credentials authenticate all API calls. This is the appropriate mode for fleet operators and direct API integrations.

When `CONSUMER_MODE=true`, mcp-dimo restricts the tool surface to the read-only telemetry and identity tools listed in the consumer table above. In addition, every request must carry a per-user Bearer JWT; the server verifies it against `JWK_KEY_SET_URL` and pins the authenticated wallet address into every vehicle access check. This mode is used by the DIMO-hosted gateway so that individual end-users can only see their own vehicles.

### Per-device registration

The registration flow is identical to the consumer case:

1. Deploy your mcp-dimo instance with `MCP_TRANSPORT=http` and a public HTTPS URL.
2. On the iOS device, go to **Settings → Apple Intelligence & Siri → Model Context Protocol → Add Server**.
3. Enter your server URL (e.g., `https://mcp.yourcompany.com/mcp`).
4. Complete the OAuth / authentication flow appropriate for your setup.

### MDM registration

For managed device fleets, you can push the MCP server configuration via a configuration profile.

> **WARNING: Payload key unverified against shipping iOS 27 — confirm against Apple's Device Management documentation at GA. The payload type `com.apple.mcp.servers` used below is a placeholder derived from convention and has not been verified against Apple's Device Management profile reference. Do not deploy to production without confirming the correct payload key.**

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key>
      <!-- PLACEHOLDER: verify this key against Apple Device Management docs at iOS 27 GA -->
      <string>com.apple.mcp.servers</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>com.yourcompany.mcp.dimo</string>
      <key>PayloadUUID</key>
      <string>A1B2C3D4-E5F6-7890-ABCD-EF1234567890</string>
      <key>Servers</key>
      <array>
        <dict>
          <key>Name</key>
          <string>DIMO Vehicle Data</string>
          <key>URL</key>
          <string>https://mcp.yourcompany.com/mcp</string>
          <key>AuthenticationType</key>
          <string>OAuth2</string>
        </dict>
      </array>
    </dict>
  </array>
  <key>PayloadDisplayName</key>
  <string>DIMO MCP Server</string>
  <key>PayloadIdentifier</key>
  <string>com.yourcompany.profiles.dimo-mcp</string>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>B2C3D4E5-F6A7-8901-BCDE-F12345678901</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
```

Replace `https://mcp.yourcompany.com/mcp` with your actual server URL and generate fresh UUIDs for each profile.

---

## 3. Security model

The hosted DIMO endpoint applies multiple independent defense layers so that a single misconfiguration cannot expose vehicle data across users.

- **Dual JWT verification.** Every request passes through mcp-gateway, which validates the user's Bearer token (RS256, issuer-pinned) at the network edge before the request reaches mcp-dimo. mcp-dimo re-verifies the same token against `JWK_KEY_SET_URL` independently — defense-in-depth rather than trust propagation.
- **Row-level vehicle ownership guard.** `assertVehicleAccess` in `src/shared/consumer-guard.ts` queries the DIMO Identity API on every telemetry tool call to confirm that the on-chain owner of the requested vehicle matches the authenticated wallet address. The guard is fail-closed: any network error, missing `userAddress`, or owner mismatch results in an immediate denial. Developer/stdio mode (neither `consumerMode` nor `userAddress` set) is exempt; all HTTP consumer requests are subject to the check without exception.
- **Reduced tool surface.** The hosted endpoint runs with `CONSUMER_MODE=true`, which limits the registered tools to read-only telemetry and identity operations. Vehicle commands (`lock_doors`, `unlock_doors`, `start_charge`, `stop_charge`), attestation creation, and vehicle minting are not registered and cannot be called.
- **Request size and deadline limits.** The HTTP server rejects bodies larger than 4 MB (`MAX_BODY_BYTES = 4 * 1024 * 1024`) and enforces a 30-second request timeout (`server.requestTimeout = 30_000`). Oversized requests receive a 413 before any MCP parsing occurs.
- **DCX billing unchanged.** Telemetry calls pass through to `telemetry-api.dimo.zone` under the server's developer license. DCX consumption is attributed to the developer license as usual; this integration does not bypass or alter the billing path.

### Hosted endpoint architecture

```
iPhone
  │  Bearer JWT (per-user, RS256)
  ▼
mcp-gateway.dimo.zone
  │  OAuth token validation + rate limiting
  │  Forwards verified request with user context
  ▼
mcp-dimo (consumer mode)
  │  Re-verifies JWT (JWK_KEY_SET_URL)
  │  assertVehicleAccess — on-chain ownership check per call
  │  Read-only tool surface only
  ▼
identity-api.dimo.zone   telemetry-api.dimo.zone
```

---

## Verified

Pending: staging verification on iOS 27 beta device (results + screenshots to be added).
