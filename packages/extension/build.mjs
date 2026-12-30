import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

const distDir = path.resolve("dist");
fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

const common = {
  bundle: true,
  format: "esm",
  target: "chrome124",
  sourcemap: true,
};

await Promise.all([
  esbuild.build({ ...common, entryPoints: ["src/background/service-worker.ts"], outfile: "dist/background.js" }),
  esbuild.build({ ...common, format: "iife", entryPoints: ["src/content/content-entry.ts"], outfile: "dist/content.js" }),
  esbuild.build({ ...common, entryPoints: ["src/sidepanel/sidepanel.ts"], outfile: "dist/sidepanel.js" }),
]);

for (const [src, dst] of [
  ["manifest.json", "dist/manifest.json"],
  ["src/sidepanel/sidepanel.html", "dist/sidepanel.html"],
  ["src/sidepanel/sidepanel.css", "dist/sidepanel.css"],
]) {
  fs.copyFileSync(src, dst);
}

console.log("Built @galatea/extension ->", distDir);
