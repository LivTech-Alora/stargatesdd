# ADR-0044 — Minimal VS Code StarGate status extension

**Status:** Implemented  
**Date:** 2026-08-07  
**Architect:** NOW — exceptional PO priority for thin operator UX aid; does not expand lexical/graph MCP surface; messIA / answer / embeddings stay DEFER

## Objective

Ship a **minimal** VS Code extension that shows an honest config/doctor/active-context traffic light and one command to run `stargate-sdd doctor`. This is an **approved exceptional carve-out** from the deferred “operator UX polish” bucket — viable because it only aids operators on the existing CLI/MCP install path and does **not** reopen LLM, answer, embeddings, or MCP tool growth.

## Context

- Product cut **0025–0043** is Implemented (lexical + graph; six MCP tools).
- Operators still ask “is StarGate healthy?” without a lean in-IDE signal. Prior UX ideas (Restart MCP, tool catalogs, Claude session detection, webviews) remain **DEFER**.
- User explicitly approved taking **only** this deferred particle: status bar + Doctor command.
- **Viability (answer to PO):** Yes — exceptional NOW carve-out is viable when scope stays thin, honest (never “Claude MCP Running”), and owned under StarGate-SDD without skills-graph runtime dependency.

## Decision

1. **Ownership:** self-contained package at `extensions/vscode-stargate-status/` inside StarGate-SDD (not ALORA template, not skills-graph).
2. **MVP surface:**
   - Status bar item (right): icon + short text (`SG · OK` / `SG · warn` / `SG · err`).
   - Hover summary of registration / doctor / active-context (optional age of `primaryRoot`).
   - Command `StarGate: Run Doctor` — spawn CLI; stream to OutputChannel `StarGate`.
   - Refresh on activate and periodically (~45s). Status-bar click runs Doctor.
3. **Honest status semantics (never claim MCP process is running in Claude Code):**
   - **Green:** `stargate-sdd` MCP entry registered (project `.mcp.json` / `.vscode/mcp.json` and/or user `%APPDATA%\Code\User\mcp.json`) **and** doctor OK; prefer active-context present when only global registration is in play.
   - **Yellow:** registered and doctor OK, but missing active-context (global-only path) and/or index-not-ready signal when easy (e.g. no `.StarGate-SDD/index.sqlite` under workspace / primaryRoot).
   - **Red:** not registered **or** doctor fails (exit ≠ 0).
4. **CLI resolution:** `STARGATE_SDD_HOME` → probe `C:/Repo/StarGate-SDD`, `C:/Repo/stargatesdd` → `stargate-sdd` on PATH; prefer `node <home>/dist/adapters/cli/main.js doctor`.
5. **No skills-graph product dependency** — status-bar + command pattern inspiration only.
6. **Local-only distribution:** private publisher `stargate-local`; pack with `@vscode/vsce` via `npm run package` → `artifacts/stargate-status-<version>.vsix`. **Version SoT:** `package.json` `version` (bump before pack so VS Code accepts upgrades). **No marketplace publish.** Gitignore `out/` and `artifacts/` / `*.vsix` — generate on demand.

## Non-goals

- Restart MCP, Show tools / tool catalog, Claude session detection, sampling, webviews, wizards, marketplace publish
- Codegraph aliases; new MCP tools; messIA / `stargate_answer` / embeddings / semantic-hybrid
- Claiming “MCP Running” based on Claude Code UI state
- Complex multi-file versioning / CI publish pipelines (skills-graph-style packaging debt)

## Phases

- [x] Phase 1 — ADR intake + extension scaffold (package.json, tsconfig, `src/extension.ts`, README F5 notes)
- [x] Phase 2 — Status health: MCP registration detect + doctor spawn + optional active-context / index signals; status bar + hover
- [x] Phase 3 — `StarGate: Run Doctor` OutputChannel streaming; refresh timer; local/dev install notes
- [x] Phase 4 — Closeout: mark Implemented, archive ADR, refresh `docs/adr/README.md` + `docs/CONTINUITY.md`

## Exit criteria

- Extension builds (`npm run compile` in extension folder) with vscode API only (no skills-graph dep) — **met**
- Status bar shows green/yellow/red per Decision §3 — **met** (source)
- Doctor command streams to OutputChannel `StarGate` — **met** (source)
- ADR archived; CONTINUITY next-session prompt refreshed; six MCP tools unchanged; messIA/answer/embeddings still DEFER — **met**

## Pending decisions and gaps

### Core pending

- None.

### Open questions

- None.

### Nice-to-have

- Click → QuickPick with only Doctor (click currently runs Doctor directly)
- Richer index-ready probe beyond sqlite existence
- Doctor hint for gitignore excludes (ADR-0043 nice-to-have; separate)

## Local package workflow (operator)

```text
bump package.json version → npm run compile → npm run package → code --install-extension artifacts/stargate-status-x.y.z.vsix
```

(Cursor: `cursor --install-extension` with the same path.)

## Next-session prompt

1. **Starting state** — ADR-0044 Implemented/Archived; extension at `extensions/vscode-stargate-status/` compiles and packs local `.vsix` to `artifacts/`. Six MCP tools unchanged.
2. **Session objective** — Optional F5 / local VSIX install smoke of status lights; otherwise wait for explicit backlog OK.
3. **Core pending** / **Open questions** / **Nice-to-have** — as above; DEFER LLM/answer/embeddings unchanged.
4. **Exit criteria** — N/A until a new Pending ADR is approved.
