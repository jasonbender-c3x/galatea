import http from "node:http";
import crypto from "node:crypto";
import { exec as execCb } from "node:child_process";
import { promisify } from "node:util";
import { WebSocketServer, WebSocket } from "ws";
import type {
  ActivityEntry,
  DomOp,
  DomOpResult,
  TabInfo,
  WsMessage,
} from "@galatea/protocol";

const execAsync = promisify(execCb);

export interface GalateaNodeOptions {
  host?: string;
  port?: number;
  token?: string;
  cwd?: string;
}

export interface GalateaNodeHandle {
  server: http.Server;
  wss: WebSocketServer;
  token: string;
  port: number;
  close: () => Promise<void>;
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

async function readJsonBody(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

export async function createGalateaNodeServer(
  options: GalateaNodeOptions = {},
): Promise<GalateaNodeHandle> {
  const host = options.host ?? "localhost";
  const requestedPort = options.port ?? 5177;
  const token = options.token ?? crypto.randomBytes(24).toString("hex");
  const defaultCwd = options.cwd ?? process.cwd();
  const startedAt = Date.now();
  const nodeId = `galatea-node-${crypto.randomBytes(4).toString("hex")}`;

  let extensionSocket: WebSocket | null = null;
  let tabs: TabInfo[] = [];
  let activeTabId: number | undefined;
  let halted = false;
  const activityLog: ActivityEntry[] = [];
  const pendingDom = new Map<
    string,
    { resolve: (r: DomOpResult) => void; timer: NodeJS.Timeout }
  >();

  function recordActivity(entry: ActivityEntry) {
    activityLog.unshift(entry);
    if (activityLog.length > 500) activityLog.length = 500;
  }

  function dispatchDom(op: DomOp, tabId?: number, timeoutMs = 15000): Promise<DomOpResult> {
    if (!extensionSocket || extensionSocket.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ ok: false, error: "No Galatea browser extension connected" });
    }
    const requestId = crypto.randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingDom.delete(requestId);
        resolve({ ok: false, error: "DOM request timed out" });
      }, timeoutMs);
      pendingDom.set(requestId, { resolve, timer });
      const msg: WsMessage = { type: "dom_request", requestId, tabId, op };
      extensionSocket!.send(JSON.stringify(msg));
    });
  }

  function isAuthorized(req: http.IncomingMessage): boolean {
    const auth = req.headers.authorization || "";
    if (auth.startsWith("Bearer ") && safeEqual(auth.slice(7).trim(), token)) {
      return true;
    }
    return false;
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || "/", `http://${host}`);

    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200);
      res.end(
        JSON.stringify({
          ok: true,
          nodeId,
          extensionConnected: Boolean(extensionSocket && extensionSocket.readyState === WebSocket.OPEN),
          tabCount: tabs.length,
          halted,
          uptimeMs: Date.now() - startedAt,
        }),
      );
      return;
    }

    if (!isAuthorized(req)) {
      res.writeHead(401);
      res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
      return;
    }

    try {
      if (req.method === "GET" && url.pathname === "/api/tabs") {
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, tabs, activeTabId, halted }));
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/activity") {
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, entries: activityLog }));
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/dom") {
        const body = await readJsonBody(req);
        if (!body?.op?.type) {
          res.writeHead(400);
          res.end(JSON.stringify({ ok: false, error: "Missing op.type" }));
          return;
        }
        const result = await dispatchDom(body.op as DomOp, body.tabId, body.timeoutMs);
        res.writeHead(result.ok ? 200 : 502);
        res.end(JSON.stringify(result));
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/exec") {
        const body = await readJsonBody(req);
        if (typeof body?.command !== "string" || !body.command.trim()) {
          res.writeHead(400);
          res.end(JSON.stringify({ ok: false, error: "Missing command" }));
          return;
        }
        const cwd = typeof body.cwd === "string" ? body.cwd : defaultCwd;
        const timeout = typeof body.timeoutMs === "number" ? body.timeoutMs : 30000;
        try {
          const { stdout, stderr } = await execAsync(body.command, { cwd, timeout, maxBuffer: 4 * 1024 * 1024 });
          res.writeHead(200);
          res.end(JSON.stringify({ ok: true, exitCode: 0, stdout, stderr }));
        } catch (err: any) {
          res.writeHead(200);
          res.end(
            JSON.stringify({
              ok: false,
              exitCode: typeof err?.code === "number" ? err.code : 1,
              stdout: err?.stdout ?? "",
              stderr: err?.stderr ?? err?.message ?? String(err),
            }),
          );
        }
        return;
      }

      res.writeHead(404);
      res.end(JSON.stringify({ ok: false, error: "Not found" }));
    } catch (err: any) {
      res.writeHead(500);
      res.end(JSON.stringify({ ok: false, error: err?.message ?? String(err) }));
    }
  });

  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws, req) => {
    const url = new URL(req.url || "/ws", `http://${host}`);
    const queryToken = url.searchParams.get("token") || "";
    let authed = Boolean(queryToken && safeEqual(queryToken, token));

    const finalizeAuth = () => {
      extensionSocket = ws;
      const okMsg: WsMessage = { type: "auth_ok", nodeId, version: "0.1.0" };
      ws.send(JSON.stringify(okMsg));
    };

    if (authed) {
      finalizeAuth();
    }

    ws.on("message", (raw) => {
      let msg: WsMessage;
      try {
        msg = JSON.parse(raw.toString("utf8"));
      } catch {
        return;
      }

      if (!authed) {
        if (msg.type === "auth" && safeEqual(msg.token, token)) {
          authed = true;
          finalizeAuth();
        } else {
          const errMsg: WsMessage = { type: "auth_error", error: "Invalid pairing token" };
          ws.send(JSON.stringify(errMsg));
          ws.close(4001, "Unauthorized");
        }
        return;
      }

      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" } satisfies WsMessage));
      } else if (msg.type === "tab_state") {
        tabs = msg.tabs;
        activeTabId = msg.activeTabId;
        halted = msg.halted;
      } else if (msg.type === "dom_response") {
        const pending = pendingDom.get(msg.requestId);
        if (pending) {
          clearTimeout(pending.timer);
          pendingDom.delete(msg.requestId);
          pending.resolve(msg.result);
        }
      } else if (msg.type === "activity_event") {
        recordActivity(msg.entry);
      }
    });

    ws.on("close", () => {
      if (extensionSocket === ws) {
        extensionSocket = null;
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(requestedPort, host, resolve));
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : requestedPort;

  return {
    server,
    wss,
    token,
    port: actualPort,
    close: async () => {
      for (const [, p] of pendingDom) clearTimeout(p.timer);
      pendingDom.clear();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
