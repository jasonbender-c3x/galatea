# Galatea

Personal developer browser-agent extension (Chrome MV3 Side Panel) + authenticated local execution node.

- **Muse.ai parity**: Side panel (`Alt+Shift+G`), dedicated **Galatea** tab group, multi-tab automation, context menus, approval modes, full activity log, and instant `Esc` / page-click / tab-ungroup takeover.
- **Full Raw R/W DOM Tree Engine**: Recursive DOM + open Shadow DOM inspection, `[data-galatea-id]` interactive element indexing + visual hint overlays, live `MutationObserver` stream, framework-safe writes, direct DOM/HTML/CSS mutations, rollback stack, and CDP (`chrome.debugger`) pass-through.
- **Authenticated Local Node (`@galatea/node`)**: Paired-token WebSocket + HTTP hub on `localhost:5177` so any local script, CLI, or MCP client can drive your live Chrome DOM tree and run local commands.

## Quick Start

```bash
pnpm install
pnpm run build
pnpm test
pnpm run dev:node
```

Then load `packages/extension/dist` in `chrome://extensions` (Developer mode → **Load unpacked**), open the side panel (`Alt+Shift+G`), and paste the pairing token printed by `galatea-node`.

## Docs & Exhibits
- Architecture notes, collaboration paper, and historical exhibits live under [`docs/`](docs/index.md).
- The original December 2026 starter prototype is preserved as an archive in [`docs/exhibits/exhibit-d-galatea-starter-archive.md`](docs/exhibits/exhibit-d-galatea-starter-archive.md).
