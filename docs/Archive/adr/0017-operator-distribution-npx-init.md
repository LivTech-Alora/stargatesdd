# ADR-0017 — Operator distribution: npm package, npx MCP entry, opt-in init

**Status:** Implemented  
**Date:** 2026-07-26 (amended 2026-07-27; closed 2026-07-28)  
**Architect:** NOW for MCP install / VS Code smoke (Beta exit item 1). Phase 2 npm publish is **DEFER** until auth/user asks (local `init`/`npx` from pack or source supports Beta install validation). No LLM / embeddings / `stargate_answer` / QueryNormalizer scope in this ADR.  
**Depends on:** None for core delivery  
**Related:** [ADR-0016](../../adr/0016-mcp-roots-multi-folder-index-units.md) (roots reduce `STARGATE_WORKSPACE_ROOT` gymnastics; do not block this ADR), [ADR-0018](./0018-interactive-setup-multi-client-mcp.md) (VS Code-first `setup` wizard; extends init — **Implemented**), [ADR-0019](../../adr/0019-workspace-sync-auto-index-policy.md) (post-install workspace; not init scope), [ADR-0020](../../adr/0020-durable-index-jobs-resume-on-boot.md) (durable index jobs / resume-on-boot; DEFER vs Beta — lexical-first when scheduled)  
**Docs:** [`../../guides/zero-to-operator-test.md`](../../guides/zero-to-operator-test.md), [`../../guides/publish-npm.md`](../../guides/publish-npm.md)

## Objective

Distribute StarGate-SDD the way most stdio MCP servers are consumed: **installable package + one-time client `mcp.json` entry via `npx`**, with an optional **explicit** CLI that can write project MCP config. Remove the operator burden of clone-path-absolute-build for routine use, without silent mutation of the editor on `npm install`.

## Context

### Evidence

- Current operator path is source checkout → `npm ci` → `npm run build` → paste absolute `node …/dist/adapters/mcp/server.js` into Cursor `mcp.json`.
- Cursor (and Claude Desktop) require a client MCP registration; that one-time JSON paste is normal for local/stdio MCPs.
- What is *not* normal is forcing every operator through git clone + TypeScript build + machine-specific absolute paths.
- `npm install` / `postinstall` does not register MCP servers today; ADR-0016 already lists auto-rewriting client MCP config as a non-goal for roots work.
- Opening the tool checkout and the target repo in one Cursor workspace confuses discovery and validation (operator feedback).

### Assumptions

- The package name on the registry can be `stargate-sdd` (confirm on publish; scoped name is an open question).
- Native dependency `better-sqlite3` remains acceptable for npm consumers on Node 20+.
- Operators will still reload/restart the MCP server after config changes.

### Decision drivers

- Match the common MCP pattern: `"command": "npx", "args": ["-y", "stargate-sdd"]`.
- Prefer opt-in config writers over install-time side effects.
- Keep the seven-tool MCP surface unchanged.
- Stay KISS: ship distribution and a small `init`; do not build a plugin marketplace.

## Decision

1. **Golden rule — VS Code first (2026-07-27 amendment):** **VS Code** is the primary MCP client for defaults, operator docs, setup validation, and pre-publish smoke. **Cursor** and **Claude Code** are secondary compatibility targets. Operator docs and validation are VS Code-first; interactive onboarding is [ADR-0018](./0018-interactive-setup-multi-client-mcp.md) (`stargate-sdd setup`, **Implemented**).
2. **Publish** StarGate-SDD as an npm package whose default bin runs the built stdio MCP server (no separate clone required for operators).
3. **Document the standard client entry** as `npx -y stargate-sdd` in user or project MCP config — one registration per machine or per project, same as other MCPs. VS Code project file: `.vscode/mcp.json` with `servers` key (implemented); Cursor: `.cursor/mcp.json` with `mcpServers`.
4. **Bin shape (Phase 1; `init` Phase 3; `setup` per ADR-0018):**
   - `stargate-sdd` (default / no args, or `mcp`) → stdio MCP server
   - `stargate-sdd-mcp` → same server (explicit alias)
   - `stargate-sdd discover|index|status|doctor` → ops CLI
   - `stargate-sdd init` → low-level opt-in MCP JSON writer (not the primary onboarding path; use `setup` per ADR-0018)
5. **Add an opt-in CLI command** (`stargate-sdd init`) that writes or merges project MCP config after explicit confirmation (or `--yes`). Default entry is `npx -y stargate-sdd`; local checkouts use `--source <abs-path>` only. It must not silently rewrite user-profile config unless `--global`. **Amendment:** global registration must **not** set `STARGATE_WORKSPACE_ROOT` (align with ADR-0016/0018) — **fixed in ADR-0018 Phase 5**; project writes keep transitional env until ADR-0016 roots land.
6. **Keep source install** as the developer/contributor path; operator guide leads with published npm path once available, **VS Code-first**, with source as fallback.
7. **Separate concerns:** tool install location ≠ workspace under test. Guides teach that layout regardless of npm vs source.
8. **Do not** add `postinstall` hooks that mutate editor MCP config.
9. **Setup wizard scope ([ADR-0018](./0018-interactive-setup-multi-client-mcp.md), not this ADR):** `stargate-sdd setup` orchestrates multi-client registration (**Implemented**); `init` remains the explicit file writer. Auto-index and `.code-workspace` sync belong to [ADR-0019](../../adr/0019-workspace-sync-auto-index-policy.md).

## Non-goals

- Silent global MCP registration on `npm install` / `postinstall`
- Cursor Marketplace / one-click listing (nice-to-have later)
- Changing the seven MCP tools or search/grep contracts
- Implementing MCP `roots/list` (owned by ADR-0016)
- Removing the need for any client `mcp.json` entry (clients still own registration)
- Auto-indexing on init/setup (owned by ADR-0019; init/setup configure MCP only)
- Primary onboarding wizard in this ADR (use ADR-0018 `setup` — **Implemented**)
- skills-graph compatibility layers

## Phases

- [x] Phase 1 — **Package entrypoints:** `bin` + `files` whitelist; default/`mcp`/`stargate-sdd-mcp` start stdio server; `npm run pack:smoke` installs the tarball and `tools/list`s seven tools; docs show source and `npx` `mcp.json` snippets.
- [~] Phase 2 — **Publish pipeline:** prep complete (`publishConfig`, `prepublishOnly`, [`publish-npm.md`](../../guides/publish-npm.md) checklist, dry-run / `pack:smoke` verified). Live `npm publish` **DEFER** — no registry auth on operator machine (`npm whoami` → ENEEDAUTH). Run publish when credentials available; Beta exit item 1 satisfied via pack/source + local auto-detect.
- [x] Phase 2b — **VS Code-first doc pivot (pre-closeout):** Operator guide and package README lead VS Code + `.vscode/mcp.json`; Cursor documented as secondary; `setup` shipped (ADR-0018). Verification: manual VS Code MCP connect via `npx` or `init --client vscode` without clone.
- [x] Phase 3 — **`stargate-sdd init` (project):** CLI writes `<cwd>/.cursor/mcp.json` with the standard `npx`/`bin` server block; refuse overwrite unless `--force`; English-only messages; tests for merge/write behavior. Verification: unit/integration tests + manual Cursor reload shows `stargate-sdd`.
- [x] Phase 4 — **Docs cutover:** zero-to-operator and package README lead with npm/`npx` + init; source checkout is “developers / contributors”; Alora lexical validation sections retained. Verification: guide no longer requires absolute tool paths for routine operators.
- [x] Phase 5 — **Optional `--global` init:** explicit `--global` merges into `%USERPROFILE%\.cursor\mcp.json` with timestamped `.bak` when the file already exists; refuse overwrite of `stargate-sdd` without `--force`; still no `postinstall`. Verification: unit tests for global path, backup, and force.

## Exit criteria

- An operator can register StarGate with a standard `npx`-style `mcp.json` without cloning the repo (after publish), or with `init` / pack / source writing project config. **Met** via pack/source + `init`/`setup` + local checkout auto-detect (2026-07-28).
- No install path mutates editor config without an explicit CLI invocation. **Met.**
- `npm test` passes; MCP smoke (discover → **index lexical** → **search lexical** text/code) works against a **separate** target repo — **no** Ollama, messIA, or `stargate_answer` required. **Met** (149/149 tests; Beta checklist items 1–5 green).
- Live guides describe tool-vs-target layout and do not require absolute `C:\Repo\StarGate-SDD` for routine operators. **Met.**
- ADR-0016 remains independent; this ADR does not block on roots. **Met.**
- CLOSEOUT on pack/source acceptance for Beta exit item 1. **Met** — `npm run pack:smoke` pass (2026-07-28).

## Pending decisions and gaps

### Core pending

(none — closeout complete)

### Resolved at closeout

- **Beta distribution without registry publish** — `npm run pack:smoke` installs tarball and lists all seven MCP tools via `stargate-sdd-mcp`, default bin, and `mcp` subcommand; `init`/`setup` auto-detect local built checkout (`node …/dist/adapters/mcp/server.js`) when run from source.
- **Global init env fix** — global writes omit `STARGATE_WORKSPACE_ROOT` (ADR-0018 Phase 5).

### Deferred

- **Live npm publish (Phase 2)** — registry login / publish token required; checklist in [`../../guides/publish-npm.md`](../../guides/publish-npm.md). Does not block Beta lexical exit.
- **Cursor Marketplace listing** — third-party approval; notes in publish guide.
- **Homebrew / winget** — out of scope unless demanded.

### Open questions

- Private vs public npm for the first release (checklist defaults to **public**; change only if product requires private).
- How `better-sqlite3` prebuilds behave under VS Code / Cursor Node vs shell Node when launched via `npx` (document same-Node rule; `stargate-sdd doctor` reports ABI).
- Project-scoped init: omit `STARGATE_WORKSPACE_ROOT` before ADR-0016 roots land, or keep transitional env until roots verified? **Resolved (closeout):** project writes **keep** transitional env until ADR-0016 roots land; global omits it.

### Nice-to-have (deferred)

- [x] `stargate-sdd doctor` (Node version, native module load, dist presence, ABI hint)
- [x] VS Code project `.vscode/mcp.json` writer (`init --client vscode`; `servers` key; not combined with `--global`)
- [x] `stargate-sdd setup` interactive wizard — **ADR-0018** (primary onboarding; **Implemented**)

## Next-session prompt

1. **Starting state:** ADR-0017 **closed** (2026-07-28). `npm test` **149/149** green; `npm run pack:smoke` pass; Beta exit items 1–5 green. npm publish Phase 2 **DEFER** until auth/user asks.
2. **Session objective:** **ADR-0016** (MCP roots / multi-folder index units) when post-Beta work is scheduled, or continue backlog **0020 → 0019 → 0021** Phase 2+ per CONTINUITY.
3. **Core pending** / **Open questions** / **Nice-to-have**
   - **Core:** ADR-0016 roots when prioritized; npm publish when credentials available
   - **Open questions:** Transitional project env vs ADR-0016 roots (keep env until roots land)
   - **Nice-to-have / DEFER:** ADR-0020 → 0019; 0021 Phase 2+; Marketplace; LLM/embeddings/answer paths
4. **Exit criteria:** Next ADR phases verified; `npm test` green; no regression on Beta lexical exit items 1–5
