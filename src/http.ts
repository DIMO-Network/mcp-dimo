import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createDimoServer } from "./server.js";
import { verifyUserJWT } from "./shared/user-auth.js";
import type { AuthState } from "./shared/types.js";

export interface HttpServerOptions {
  port: number;
  jwksUrl: string;
  /** Optional expected `iss` claim; recommended in production. */
  jwtIssuer?: string;
  consumerMode: boolean;
  /** Process-wide state: DIMO SDK instance + developer JWT + vehicle-JWT
   * cache, shared across requests. Vehicle JWTs are keyed by tokenId and are
   * user-independent (issued via the server's developer license), so sharing
   * the cache is safe — per-user isolation happens in the ownership guard. */
  baseAuthState: AuthState;
}

const MAX_BODY_BYTES = 4 * 1024 * 1024; // matches the SDK's own MAXIMUM_MESSAGE_SIZE

class BodyTooLargeError extends Error {}
class BodyParseError extends Error {}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    total += buf.byteLength;
    if (total > MAX_BODY_BYTES) {
      tooLarge = true; // drain without buffering so the client sees our response
    } else {
      chunks.push(buf);
    }
  }
  if (tooLarge) throw new BodyTooLargeError("request body too large");
  const raw = Buffer.concat(chunks).toString("utf-8");
  try {
    return raw.length ? JSON.parse(raw) : undefined;
  } catch {
    throw new BodyParseError("invalid JSON body");
  }
}

function deny(res: ServerResponse, status: number, message: string) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message }, id: null }));
}

/**
 * Stateless streamable-HTTP MCP endpoint. Every request gets a fresh
 * McpServer bound to the authenticated user's wallet.
 */
export async function startHttpServer(opts: HttpServerOptions) {
  const server = createServer(async (req, res) => {
    try {
      if (req.url === "/healthz") {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end("ok");
        return;
      }
      if (!req.url?.startsWith("/mcp")) {
        deny(res, 404, "not found");
        return;
      }
      const header = req.headers.authorization;
      if (!header?.startsWith("Bearer ")) {
        deny(res, 401, "missing bearer token");
        return;
      }
      let user;
      try {
        user = await verifyUserJWT(header.slice("Bearer ".length), opts.jwksUrl, opts.jwtIssuer);
      } catch {
        deny(res, 401, "invalid token");
        return;
      }

      // Per-request auth context over shared process-wide credentials.
      const authState: AuthState = {
        ...opts.baseAuthState,
        userAddress: user.address,
        consumerMode: opts.consumerMode,
      };
      const body = await readBody(req);
      const mcpServer = createDimoServer(authState, { consumerMode: opts.consumerMode });
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined, // stateless
        enableJsonResponse: true,
      });
      res.on("close", () => {
        void transport.close();
        void mcpServer.close();
      });
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        if (!res.headersSent) deny(res, 413, "request body too large");
      } else if (error instanceof BodyParseError) {
        if (!res.headersSent) deny(res, 400, "invalid JSON body");
      } else {
        if (!res.headersSent) deny(res, 500, "internal error");
        console.error(JSON.stringify({ level: "error", event: "http_request_failed", error: String(error) }));
      }
    }
  });

  server.requestTimeout = 30_000;
  await new Promise<void>(resolve => server.listen(opts.port, resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : opts.port;
  return {
    port,
    close: () => new Promise<void>((resolve, reject) =>
      server.close(err => (err ? reject(err) : resolve()))),
  };
}
