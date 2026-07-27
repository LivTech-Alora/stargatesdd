# ADR-0017 — Operator distribution: npm package, npx MCP entry, opt-in init

**Status:** Pending  
**Date:** 2026-07-26  
**Depends on:** None for core delivery  
**Related:** [ADR-0016](./0016-mcp-roots-multi-folder-index-units.md) (roots reduce `STARGATE_WORKSPACE_ROOT` gymnastics; do not block this ADR)  
**Docs:** [`../guides/zero-to-operator-test.md`](../guides/zero-to-operator-test.md)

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

1. **Publish** StarGate-SDD as an npm package whose default bin runs the built stdio MCP server (no separate clone required for operators).
2. **Document the standard client entry** as `npx -y stargate-sdd` in user or project `mcp.json` — one registration per machine or per project, same as other MCPs.
3. **Bin shape (resolved in Phase 1):**
   - `stargate-sdd` (default / no args, or `mcp`) → stdio MCP server
   - `stargate-sdd-mcp` → same server (explicit alias)
   - `stargate-sdd discover|index|status` → ops CLI
4. **Add an opt-in CLI command** (working name: `stargate-sdd init`) that writes or merges a **project** `.cursor/mcp.json` pointing at the package entry, after explicit confirmation (or `--yes`). It must not silently rewrite `%USERPROFILE%\.cursor\mcp.json` unless the operator passes an explicit `--global` flag in a later phase.
5. **Keep source install** as the developer/contributor path (`git` + `npm ci` + `npm run build`); operator guide leads with the published path once available, with source as fallback.
6. **Separate concerns:** tool install location ≠ Cursor workspace under test. Guides teach that layout regardless of npm vs source.
7. **Do not** add `postinstall` hooks that mutate Cursor/Claude config.

## Non-goals

- Silent global MCP registration on `npm install` / `postinstall`
- Cursor Marketplace / one-click listing (nice-to-have later)
- Changing the seven MCP tools or search/grep contracts
- Implementing MCP `roots/list` (owned by ADR-0016)
- Removing the need for any client `mcp.json` entry (clients still own registration)
- Auto-indexing on init (init configures the client; `stargate_index` remains explicit)
- skills-graph compatibility layers

## Phases

- [x] Phase 1 — **Package entrypoints:** `bin` + `files` whitelist; default/`mcp`/`stargate-sdd-mcp` start stdio server; `npm run pack:smoke` installs the tarball and `tools/list`s seven tools; docs show source and `npx` `mcp.json` snippets.
- [ ] Phase 2 — **Publish pipeline:** decide registry package name/access, versioning from `develop`/tags, and a short operator publish checklist (who publishes, how to verify). Verification: dry-run or private registry trial; README + zero-to-operator guide updated for the published path.
- [ ] Phase 3 — **`stargate-sdd init` (project):** CLI writes `<cwd>/.cursor/mcp.json` with the standard `npx`/`bin` server block; refuse overwrite unless `--force`; English-only messages; tests for merge/write behavior. Verification: unit/integration tests + manual Cursor reload shows `stargate-sdd`.
- [ ] Phase 4 — **Docs cutover:** zero-to-operator and package README lead with npm/`npx` + init; source checkout becomes “developers / contributors”; keep Alora lexical validation sections. Verification: guide walkthrough on a clean PC without opening the tool as the workspace.
- [ ] Phase 5 — **Optional `--global` init:** explicit flag to merge into `%USERPROFILE%\.cursor\mcp.json` with backup/prompt; still no `postinstall`. Verification: documented safety behavior + tests for merge/backup.

## Exit criteria

- An operator can register StarGate with a standard `npx`-style `mcp.json` without cloning the repo (after publish), or with `init` writing project config.
- No install path mutates editor config without an explicit CLI invocation.
- `npm test` passes; MCP smoke (discover → index lexical → search) works against a **separate** target repo.
- Live guides describe tool-vs-target layout and do not require Absolute `C:\Repo\StarGate-SDD` for routine operators.
- ADR-0016 remains independent; this ADR does not block on roots.

## Pending decisions and gaps

### Core pending

- Exact npm package name (unscoped `stargate-sdd` vs scoped `@livtech/…`) and registry access.
- Init default: always `npx -y` vs prefer globally installed bin when present.

### Open questions

- Private vs public npm for the first release.
- How `better-sqlite3` prebuilds behave under Cursor’s Node vs shell Node when launched via `npx` (document same-Node rule).
- Interaction with ADR-0016: after roots land, should init omit `STARGATE_WORKSPACE_ROOT` by default?

### Nice-to-have

- Cursor Marketplace listing
- `stargate-sdd doctor` (Node version, native module ABI, dist presence)
- Homebrew / winget (out of scope unless demanded)

## Next-session prompt

1. **Starting state:** Phase 1 done — packable bins + `pack:smoke` green; docs show source and `npx` snippets. Publish and `init` not started.
2. **Session objective:** Execute Phase 2 — registry name/access decision, versioning/publish checklist, dry-run or private trial.
3. **Core pending:** package name/access; init `npx` vs global bin. **Open questions:** private/public; Node ABI under `npx`; ADR-0016 env defaults. **Nice-to-have:** doctor, marketplace.
4. **Exit criteria:** Agreed publish path documented; dry-run/private verify; guides mention how operators get the package after publish.
