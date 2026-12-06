# 03 — Tensions, Gaps & MCP Refactoring Priorities

Extracted by comparing aspirations/plans in `docs/` against documented gaps, audits, and the goal of moving onto **MCP (Model Context Protocol)**.

## 1. Recurring Tensions & Messiness in the Current Docs
- **Aspiration vs. Reality Drift:** Several vision and roadmap docs describe ambitious multi-tier/multi-agent/self-evolving systems while audit/refactor docs note stubbed handlers, missing files, silent fallbacks, or half-finished features.
- **Too Many Parallel Paths:** Multiple overlapping ways to do similar things (web UI, Electron desktop app, Chrome extension, VS Code extension, custom WebSockets, custom tool dispatchers, many historical/proposal docs).
- **Heavy Context & Tool Sprawl:** Citing large tool counts or giant prompts as a source of mediocrity, driving ideas like JIT tool loading, tiered models, and core primitives.

## 2. Natural Fits for MCP Servers
- **Local Files, Shell & Screen/OS Server:** Isolates filesystem access, command execution, and screen capture behind standard MCP tools/resources instead of custom relays and ad-hoc routes.
- **Browser / Tab / Automation Server:** Exposes browser inspection, DOM actions, or headless browser tasks cleanly as MCP tools.
- **Google Workspace & External Service Servers:** Separates Gmail, Calendar, Drive, Docs, Sheets, GitHub, search, or SSH into modular MCP servers with clear boundaries and credentials.
- **Memory & Logs Resource/Tool Server:** Exposes short-term memory, execution logs, and notes cleanly without brittle prompt-string hacks.

## 3. Questions to Resolve Together Next
1. **Must-Have v1 Core:** Which capabilities do you actually want on day one (e.g., local files/shell/screen + Google Workspace + basic memory)?
2. **Keep vs. Archive:** Which experimental/niche areas (voice/Twilio, browser extension/Playwright, hardware/mood lighting/screen recording, evolution PRs) are core intent vs. "nice later" or "drop"?
3. **Host & Transport:** How will you talk to your MCP servers (e.g., local `stdio` / HTTP endpoints from a client/IDE or a streamlined app)?
