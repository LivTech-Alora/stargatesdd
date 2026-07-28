# ADR-0017 — Operator distribution: npm package, npx MCP entry, opt-in init

**Status:** Pending  
**Date:** 2026-07-26 (amended 2026-07-27)  
**Architect:** NOW for MCP install / VS Code smoke (Beta exit item 1). Phase 2 npm publish is **DEFER** until auth/user asks (local `init`/`npx` from pack or source already supports install validation). No LLM / embeddings / `stargate_answer` / QueryNormalizer scope in this ADR.  
**Depends on:** None for core delivery  
**Related:** [ADR-0016](./0016-mcp-roots-multi-folder-index-units.md) (roots reduce `STARGATE_WORKSPACE_ROOT` gymnastics; do not block this ADR), [ADR-0018](./0018-interactive-setup-multi-client-mcp.md) (VS Code-first `setup` wizard; extends init — DEFER vs Beta lexical exit), [ADR-0019](./0019-workspace-sync-auto-index-policy.md) (post-install workspace; not init scope), [ADR-0020](./0020-durable-index-jobs-resume-on-boot.md) (durable index jobs / resume-on-boot; DEFER vs Beta — lexical-first when scheduled)  
**Docs:** [`../guides/zero-to-operator-test.md`](../guides/zero-to-operator-test.md), [`../guides/publish-npm.md`](../guides/publish-npm.md)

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

1. **Golden rule — VS Code first (2026-07-27 amendment):** **VS Code** is the primary MCP client for defaults, operator docs, setup validation, and pre-publish smoke. **Cursor** and **Claude Code** are secondary compatibility targets. Before Phase 2 live publish, pivot operator docs and validation from Cursor-first to VS Code-first; interactive onboarding moves to [ADR-0018](./0018-interactive-setup-multi-client-mcp.md) (`stargate-sdd setup`).
2. **Publish** StarGate-SDD as an npm package whose default bin runs the built stdio MCP server (no separate clone required for operators).
3. **Document the standard client entry** as `npx -y stargate-sdd` in user or project MCP config — one registration per machine or per project, same as other MCPs. VS Code project file: `.vscode/mcp.json` with `servers` key (implemented); Cursor: `.cursor/mcp.json` with `mcpServers`.
4. **Bin shape (Phase 1; `init` Phase 3; `setup` deferred to ADR-0018):**
   - `stargate-sdd` (default / no args, or `mcp`) → stdio MCP server
   - `stargate-sdd-mcp` → same server (explicit alias)
   - `stargate-sdd discover|index|status|doctor` → ops CLI
   - `stargate-sdd init` → low-level opt-in MCP JSON writer (not the primary onboarding path once ADR-0018 lands)
5. **Add an opt-in CLI command** (`stargate-sdd init`) that writes or merges project MCP config after explicit confirmation (or `--yes`). Default entry is `npx -y stargate-sdd`; local checkouts use `--source <abs-path>` only. It must not silently rewrite user-profile config unless `--global`. **Amendment:** global registration must **not** set `STARGATE_WORKSPACE_ROOT` (align with ADR-0016/0018); current code still sets env on all writes — fix in ADR-0018 Phase 5 or a targeted 0017 patch before CLOSEOUT.
6. **Keep source install** as the developer/contributor path; operator guide leads with published npm path once available, **VS Code-first**, with source as fallback.
7. **Separate concerns:** tool install location ≠ workspace under test. Guides teach that layout regardless of npm vs source.
8. **Do not** add `postinstall` hooks that mutate editor MCP config.
9. **Setup wizard scope (ADR-0018, not this ADR):** `stargate-sdd setup` orchestrates multi-client registration; `init` remains the explicit file writer. Auto-index and `.code-workspace` sync belong to [ADR-0019](./0019-workspace-sync-auto-index-policy.md).

## Non-goals

- Silent global MCP registration on `npm install` / `postinstall`
- Cursor Marketplace / one-click listing (nice-to-have later)
- Changing the seven MCP tools or search/grep contracts
- Implementing MCP `roots/list` (owned by ADR-0016)
- Removing the need for any client `mcp.json` entry (clients still own registration)
- Auto-indexing on init/setup (owned by ADR-0019; init/setup configure MCP only)
- Primary onboarding wizard in this ADR (use ADR-0018 `setup`)
- skills-graph compatibility layers

## Phases

- [x] Phase 1 — **Package entrypoints:** `bin` + `files` whitelist; default/`mcp`/`stargate-sdd-mcp` start stdio server; `npm run pack:smoke` installs the tarball and `tools/list`s seven tools; docs show source and `npx` `mcp.json` snippets.
- [ ] Phase 2 — **Publish pipeline:** name **`stargate-sdd`** (unscoped, available on npmjs); public `publishConfig`; README + [`publish-npm.md`](../guides/publish-npm.md) checklist; `prepublishOnly` = build + test + pack:smoke; **dry-run / pack:smoke verified**. **Pre-publish gate:** VS Code-first doc pivot (amendment 2026-07-27) applied in README + zero-to-operator. Live `npm publish` **blocked** — no npm auth/token on this machine (`npm whoami` → ENEEDAUTH). Versioning: bump on `develop`/tags before publish.
- [x] Phase 2b — **VS Code-first doc pivot (pre-closeout):** Operator guide and package README lead VS Code + `.vscode/mcp.json`; Cursor documented as secondary; note upcoming `setup` (ADR-0018). Verification: manual VS Code MCP connect via `npx` or `init --client vscode` without clone.
- [x] Phase 3 — **`stargate-sdd init` (project):** CLI writes `<cwd>/.cursor/mcp.json` with the standard `npx`/`bin` server block; refuse overwrite unless `--force`; English-only messages; tests for merge/write behavior. Verification: unit/integration tests + manual Cursor reload shows `stargate-sdd`.
- [x] Phase 4 — **Docs cutover:** zero-to-operator and package README lead with npm/`npx` + init; source checkout is “developers / contributors”; Alora lexical validation sections retained. Verification: guide no longer requires Absolute tool paths for routine operators.
- [x] Phase 5 — **Optional `--global` init:** explicit `--global` merges into `%USERPROFILE%\.cursor\mcp.json` with timestamped `.bak` when the file already exists; refuse overwrite of `stargate-sdd` without `--force`; still no `postinstall`. Verification: unit tests for global path, backup, and force.

## Exit criteria

- An operator can register StarGate with a standard `npx`-style `mcp.json` without cloning the repo (after publish), or with `init` / pack / source writing project config.
- No install path mutates editor config without an explicit CLI invocation.
- `npm test` passes; MCP smoke (discover → **index lexical** → **search lexical** text/code) works against a **separate** target repo — **no** Ollama, messIA, or `stargate_answer` required.
- Live guides describe tool-vs-target layout and do not require Absolute `C:\Repo\StarGate-SDD` for routine operators.
- ADR-0016 remains independent; this ADR does not block on roots.
- CLOSEOUT may proceed after Phase 2 publish **or** when the user accepts local/pack install as sufficient for Beta exit item 1 (publish remains DEFER until auth).

## Pending decisions and gaps

### Core pending

- **Live npm publish (Phase 2)** — blocked on registry login / publish token / first-publisher ownership of `stargate-sdd`. Prep + dry-run done; see [`../guides/publish-npm.md`](../guides/publish-npm.md).
- **Global init env fix** — omit `STARGATE_WORKSPACE_ROOT` on `--global`; tracked in ADR-0018 Phase 5 (may patch `init` earlier).

### Open questions

- Private vs public npm for the first release (checklist defaults to **public**; change only if product requires private).
- How `better-sqlite3` prebuilds behave under VS Code / Cursor Node vs shell Node when launched via `npx` (document same-Node rule; `stargate-sdd doctor` reports ABI).
- Project-scoped init: omit `STARGATE_WORKSPACE_ROOT` before ADR-0016 roots land, or keep transitional env until roots verified?

### Nice-to-have

- Cursor Marketplace listing — **deferred** (third-party approval); checklist owner = package maintainers; notes in [`../guides/publish-npm.md`](../guides/publish-npm.md)
- [x] `stargate-sdd doctor` (Node version, native module load, dist presence, ABI hint)
- Homebrew / winget — out of scope unless demanded
- [x] VS Code project `.vscode/mcp.json` writer (`init --client vscode`; `servers` key; not combined with `--global`)
- `stargate-sdd setup` interactive wizard — **ADR-0018** (primary onboarding after publish)

## Next-session prompt

1. **Starting state:** Phases 1, 3, 4, 5, **2b** done + doctor + VS Code `init --client vscode`. Local VS Code MCP smoke OK. Phase 2 prep/dry-run done; **live `npm publish` blocked on auth** (DEFER vs Beta unless user asks). ADR-0018/0016/0019/0020 DEFER vs Beta lexical exit. `init` still defaults Cursor and sets `STARGATE_WORKSPACE_ROOT` on all writes. LLM/answer/embeddings out of scope.
2. **Session objective:** Support Beta exit item 1 — MCP install path validated (**lexical** search smoke, no LLM). Publish only when auth unblocks **and** user schedules it. Do **not** start ADR-0016/0018/0019/0020 or any LLM work unless scheduled.
3. **Core pending:** Confirm VS Code lexical smoke green without Ollama/messIA; npm auth + publish when asked. **Open questions:** CLOSEOUT without registry publish (local/pack sufficient for Beta)? Transitional project env vs ADR-0016. **Nice-to-have / DEFER:** Marketplace; `setup` (0018); LLM paths.
4. **Exit criteria:** VS Code-first operator path documented; MCP connects (npx/pack/source); lexical discover→index→search smoke green without LLM; then archive when Phase 2 lands or user accepts pack/source for Beta.
