# 01 — Core Philosophy & Identity Intent

Extracted from `docs/` across active specs, v2 vision notes, and forward-looking roadmaps.

## 1. The Big Picture: "Natural Language Computer" (NLC) & Meta-Agent Control Plane
- Move beyond passive text chat to an **action-taking personal control plane** where natural language and voice drive real work across files, browsers, desktops, external APIs, and devices.
- Treat the system as a personal collaborator ("Catpilot" / "Meowstik") rather than a generic SaaS chatbot.
- Favor **documentation-driven clarity**: write down what a component should do and how it behaves before building it ("if you write the docs right, the code writes itself").

## 2. Personal / Single-User & Local-First Bias
- Built primarily for **personal / single-user operation** ("God Mode" / Home Dev Mode), removing multi-tenant friction where unnecessary so personal data and workflows are directly accessible.
- Prefer **local execution and local storage/files** where practical for privacy, low latency, and zero/low marginal cost, escalating to cloud models or external APIs when needed.
- Keep **human-in-the-loop** guardrails for destructive or consequential actions.

## 3. Core Architectural Principles Found Across the Docs
- **Small Core Primitives Over Bloat:** Many docs point out that dozens/hundreds of overlapping tools or heavy prompts create noise; a compact set of core primitives (files, shell/execution, chat/output, voice, logging/memory) handles most daily work.
- **Persistence Over Statelessness:** Because LLMs start fresh each turn, continuity depends on explicit state—logs, memory files, structured summaries, and verifiable execution history.
- **Objective Truth vs. Speculation:** Separate *what actually happened* (tool outputs, execution logs, file state) from *what the model thinks or plans* (`thoughts_forward`, drafts, proposals).
- **Modularity & Swappability:** Keep interfaces clean so underlying models, storage backends, browser runners, or device agents can be swapped without rewriting everything.
