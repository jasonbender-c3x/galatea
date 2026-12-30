import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createGalateaNodeServer } from "./server.js";

function loadOrCreateToken(): string {
  if (process.env.GALATEA_TOKEN) return process.env.GALATEA_TOKEN;
  const dir = path.join(os.homedir(), ".galatea");
  const file = path.join(dir, "token");
  if (fs.existsSync(file)) {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing) return existing;
  }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const fresh = crypto.randomBytes(24).toString("hex");
  fs.writeFileSync(file, `${fresh}\n`, { mode: 0o600 });
  return fresh;
}

const port = Number(process.env.PORT || 5177);
const host = process.env.HOST || "localhost";
const token = loadOrCreateToken();

createGalateaNodeServer({ port, host, token }).then((handle) => {
  console.log("========================================");
  console.log(`Galatea Node online: http://${host}:${handle.port}`);
  console.log(`WebSocket bridge:    ws://${host}:${handle.port}/ws`);
  console.log(`Pairing token:       ${handle.token}`);
  console.log("========================================");
});
