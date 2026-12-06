import assert from "node:assert/strict";
import { createHealthCheck } from "./health.mjs";

const hc = createHealthCheck("galatea-test");
const res = hc.check();
assert.equal(res.service, "galatea-test");
assert.equal(res.ok, true);
assert.ok(typeof res.uptimeMs === "number");
console.log("PASS:", JSON.stringify(res));
