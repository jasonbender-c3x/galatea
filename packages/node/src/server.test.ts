import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createGalateaNodeServer, type GalateaNodeHandle } from "./server";

describe("@galatea/node authenticated bridge", () => {
  let handle: GalateaNodeHandle | null = null;

  afterEach(async () => {
    if (handle) {
      await handle.close();
      handle = null;
    }
  });

  it("rejects unauthenticated HTTP and WS connections", async () => {
    handle = await createGalateaNodeServer({ port: 0, token: "secret-123" });
    const res = await fetch(`http://localhost:${handle.port}/api/tabs`);
    expect(res.status).toBe(401);

    const ws = new WebSocket(`ws://localhost:${handle.port}/ws`);
    const closedCode = await new Promise<number>((resolve) => {
      ws.on("open", () => ws.send(JSON.stringify({ type: "auth", token: "wrong", client: "extension" })));
      ws.on("close", (code) => resolve(code));
    });
    expect(closedCode).toBe(4001);
  });

  it("pairs extension over WS and round-trips DOM ops via POST /api/dom", async () => {
    handle = await createGalateaNodeServer({ port: 0, token: "secret-456" });
    const ws = new WebSocket(`ws://localhost:${handle.port}/ws?token=secret-456`);

    await new Promise<void>((resolve) => {
      ws.on("message", (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "auth_ok") resolve();
        if (msg.type === "dom_request") {
          ws.send(
            JSON.stringify({
              type: "dom_response",
              requestId: msg.requestId,
              result: { ok: true, data: { tag: "body", children: [{ tag: "h1", text: "Hello" }] } },
            }),
          );
        }
      });
    });

    const domRes = await fetch(`http://localhost:${handle.port}/api/dom`, {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-456",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ op: { type: "read_tree", includeShadowDom: true } }),
    });
    expect(domRes.status).toBe(200);
    const json = await domRes.json();
    expect(json.ok).toBe(true);
    expect(json.data.children[0].text).toBe("Hello");
    ws.close();
  });
});
