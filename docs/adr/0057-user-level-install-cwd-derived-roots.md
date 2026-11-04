# ADR-0057 — User-level install and cwd-derived index roots

**Status:** Accepted — implemented in-tree (Phases 1–4)
**Date:** 2026-11-03
**Architect:** NOW — correct index units for lexical + graph (product cut). One install per machine, location derived from where the operator stands, no stored "active" state.
**Supersedes:** [ADR-0041](../Archive/adr/0041-global-mcp-active-workspace-context.md) (machine-local active context) in full; ADR-0053 §lookup step 2 (`active-context.json` `epicRoot`) and the `STARGATE_DISCOVERY_CONFIG` / `STARGATE_DISCOVERY_HASH` env; ADR-0018 project-scope MCP writes.
**Related:** [ADR-0053](./0053-discovery-configuration-single-source-of-truth.md) (discovery.json stays the unit-set contract), [ADR-0051](../Archive/adr/0051-claude-code-lifecycle-hooks.md) (hooks), ADR-0019 (auto-index policy).

## Context

An operator working in a second clone of the same branch (`C:\Repo\ALORAMVC-32865\alora-plus` vs `C:\Repo\alora-plus`) got answers from the **other** clone's SQLite index. Three independent causes, all "stored state beats location":

1. `~/.stargate/active-context.json` (`stargate-sdd use`, `verify-stargate`) supplied the `epicRoot` used for the `discovery.json` lookup **before** the cwd walk, and the `discovery_config` tier outranks MCP roots. One stale file redirected every workspace.
2. Each workspace `.mcp.json` pinned an absolute `STARGATE_WORKSPACE_ROOT` / `STARGATE_EXTRA_ROOTS`. Copying a ticket folder or opening a second clone kept the first clone's paths.
3. `discovery.json` accepted only absolute paths, so a cloned epic folder still pointed at the original checkout.

Install was also per workspace: `setup`/`init`/`bootstrap` wrote one MCP entry per project file (`.mcp.json`, `.vscode/mcp.json`, `.cursor/mcp.json`), each pointing at a developer checkout (`node C:/Repo/stargatesdd/dist/...`) or at `npx -y stargate-sdd`, a package that was never published.

## Decision

### 1. Roots are derived from location only

`resolveIndexUnitRoots` precedence (first non-empty wins):

| # | Tier | Source |
|---|------|--------|
| 1 | `discovery_config` | `<dir>/.StarGate-SDD/discovery.json` found by walking **up** from the anchor (first MCP root → tool `workspaceRoot` → cwd). Stops at an epic marker (`.claude/repos.json`) without a contract. |
| 2 | `mcp_roots` | MCP client `roots/list`. |
| 3 | `tool` | Tool args `workspaceRoot` / `extraRoots` / `repos`. |
| 4 | `cwd_git` | `git rev-parse --show-toplevel` of the cwd. |
| 5 | `cwd` | The cwd itself (CLI only). |

The MCP server refuses tier 5 with `WorkspaceRootNotFoundError` (`no_workspace_root`): a user-level server launched from the home folder must not index the home folder.

Removed, with no compatibility layer: `active-context.json`, `stargate-sdd use|activate`, `--coach`, `NoActiveContextError`, the `active_context` tier, and the env `STARGATE_WORKSPACE_ROOT`, `STARGATE_EXTRA_ROOTS`, `STARGATE_CODE_PROFILE`, `STARGATE_DISCOVERY_CONFIG`, `STARGATE_DISCOVERY_HASH`. Operational toggles stay (`STARGATE_WATCH`, `STARGATE_CODE_LANGUAGES`, `STARGATE_CODE_ENRICHERS`, embeddings/provider URLs).

`stargate_status`, `status --brief` and `doctor` report the chosen tier, the anchor and the units.

### 2. discovery.json paths are relative to the epic

Unit and mount `path` values may be relative; they resolve against the epic directory (the parent of `.StarGate-SDD/`). Absolute paths stay valid. Generators write relative paths, so a copied or cloned epic folder points at its own siblings.

### 3. Code profile is per repo

`CodeSpecialist` resolves the profile per indexed repo: explicit `STARGATE_CODE_LANGUAGES` / `STARGATE_CODE_ENRICHERS` win; otherwise the discovery unit `codeProfile`; otherwise `alora` when the repo folder is `alora-plus`; otherwise defaults.

### 4. One install per machine

`stargate-sdd setup` (machine scope):

- Copies the running package to `~/.stargate/app/<version>-<hash>` (content hash of the payload) and points the `~/.stargate/app/current` junction at it; keeps the previous copy, prunes older ones. `--link` points `current` at a developer checkout instead. Runtime deps are installed in the copy with `npm install --omit=dev` from a runtime-only `package.json` (no scripts, no devDependencies).
- Writes `~/.stargate/bin/stargate-sdd(.cmd)` shims so `stargate-sdd init` works without npx.
- Registers one user-level MCP entry per selected client, with no `env`, by merging the user config file (atomic write; other keys untouched): Claude Code `~/.claude.json` `mcpServers`, VS Code user `mcp.json` `servers`, Cursor `~/.cursor/mcp.json`. Clients turned off lose their entry. Command: the absolute node that ran setup (native `better-sqlite3` ABI matches) + `~/.stargate/app/current/dist/adapters/mcp/server.js`.
- Merges Claude Code hooks (SessionStart briefing + PostToolUse telemetry) into `~/.claude/settings.json`, pointing at `app/current`, or strips them when hooks are off. The CwdChanged / DirectoryAdded coach is removed.
- Writes the user auto-index policy.
- Removes project-scope `stargate-sdd` entries (Phase 4) with a `.bak` per file.

`stargate-sdd uninstall --yes [--user-config] [--indexes]` reverses it (replaces `tools/uninstall.ps1` and `tools/fresh-start.ps1`).

`stargate-sdd init` (repo / epic scope) keeps the per-repo artifacts — Alora product template, `discovery.json` (written with relative paths when companions exist), mounts, text-exclude seeds, workspace auto-index policy, optional index-now — and never writes MCP config. `bootstrap` is removed; `init --workspace <file>` replaces it.

### 5. npx from the existing GitHub repo

No npm publish. The repo is internal to the organisation, so git credentials are enough:

```
npx github:LivTech-Alora/stargatesdd setup
```

`package.json` gains `"prepare": "npm run build"` so npm builds `dist/` when installing from git. The `npx -y stargate-sdd` server entry is removed; npx is the installer only, never the MCP launcher (native `better-sqlite3` per launch is too slow and fragile).

### 6. Interactive setup through an HTML page

In a TTY, `setup` starts a one-shot HTTP server on `127.0.0.1` (random port, random token), writes `~/.stargate/setup.html`, and opens it. The page lets the operator choose clients, hooks, auto-index policy and project-entry cleanup.

- **Apply** posts the JSON (with the token) to the waiting terminal, which applies it and closes the server.
- **Copy prompt** (fallback) copies a prompt for Claude Code with the configuration and the exact command to apply it (`stargate-sdd setup --config '<json>'`), with a `claude-cli://` deeplink when short enough and a selectable textarea when the clipboard is blocked.

Non-interactive: `--yes` (defaults) or `--config <json|file>`. `--terminal` skips the page and asks in the terminal.

## Phases

- [x] **Phase 1 — cwd-derived roots.** New precedence; relative discovery paths; per-repo code profile; root diagnostics; tests for two clones of the same branch; active-context and topology env removed.
- [x] **Phase 2 — user-level install.** `~/.stargate/app` + `current`; user-level MCP registration without env; hooks; `init` without MCP writes; `bootstrap` removed.
- [x] **Phase 3 — npx + HTML setup.** `prepare` script; localhost apply; copy-prompt fallback.
- [x] **Phase 4 — migration.** Setup strips project-scope `stargate-sdd` entries (`.mcp.json`, `.vscode/mcp.json`, `.cursor/mcp.json`, `~/.claude.json` `projects[*].mcpServers`) with backups; `doctor` flags any left. Operators delete `~/.stargate/active-context.json` by hand; nothing reads it.
- [x] **VS Code extension (0.4.0).** Environment panel shows per-folder roots (`status.roots`) instead of the active context; companion / classic-sticky actions removed (topology lives in `discovery.json`).

## Consequences

- Two clones of the same branch get two databases, always: the database lives in the resolved repo and the repo comes from where the operator stands.
- The template `verify-stargate` flow (template ADR-024) loses its activate step and its `.mcp.json` writes; it must call `stargate-sdd init` and rely on `discovery.json`. Tracked in the template repo.
- Clients that launch MCP servers outside a repo (no roots, cwd = home) get `no_workspace_root` instead of a silent wrong index.
- Updating is re-running `npx github:LivTech-Alora/stargatesdd setup` (optionally `#<tag>`).

## Non-goals

- npm registry publish; npx as the MCP launcher.
- Any compatibility read of `active-context.json` or the removed `STARGATE_*` env.
- New MCP tools (still six).

## Exit criteria

- [x] Unit: two real `git init` clones resolve to different roots (`test/unit/resolve-tool-roots.test.ts`); relative `discovery.json` resolves per clone (`discovery-config`, `cli-init`).
- [x] Unit: setup registers env-free user entries, hooks, removes project entries (`cli-setup`, `mcp-registration`); doctor / uninstall (`cli-doctor`).
- [x] Sandbox HOME: real `setup` + installed MCP server via the `current` junction answers `stargate_status` with `cwd_git` per repo and `no_workspace_root` outside a repo.
- [x] `npm run pack:smoke` green.
- [ ] Operator smoke on a clean machine: `npx github:LivTech-Alora/stargatesdd setup` → page Apply → two clones of one branch in VS Code + Claude Code show different `roots` / DBs. Then archive this ADR.

## Next-session prompt

1. **Starting state** — ADR-0057 code in-tree on branch `feat/adr-0057-user-level-install`; operator smoke pending.
2. **Session objective** — run the operator smoke above; fix findings; archive 0057 (phase-closure).
3. **Core pending** — template repo (ADR-024 twin): drop `verify-stargate` activate / `.mcp.json` writes, call `stargate-sdd init`. Watch npm `allow-scripts` (better-sqlite3 install script) in future npm releases.
4. **Exit criteria** — operator smoke PASS; CONTINUITY updated; ADR moved to `docs/Archive/adr/`.
