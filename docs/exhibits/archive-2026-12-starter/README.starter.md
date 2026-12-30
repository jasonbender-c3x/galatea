# Galatea

Successor project workspace built around focused domain modules, clean Git/Google Cloud workflows, and GitHub Pages documentation.

## Modules

- `docs/` — Architecture notes and GitHub Pages site (`index.md` / site source)
- `src/` — Domain-scoped modules (planned cleanly without monolithic bloat)

## Recovery & Uptime Chain

1. **BIOS / Firmware**: Enable AC Power Loss / Power On After Power Fail so power returns automatically.
2. **OS Power Policy**: Mask sleep/suspend targets on Linux (`debian13`) while keeping display blanking/DPMS separate from system sleep.
3. **Session & Agent**: Auto-login / persistent session plus auto-starting Desktop Commander agent so the node comes back online unattended.
