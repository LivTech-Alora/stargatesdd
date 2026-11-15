# Install StarGate-SDD from scratch

Canonical operator install: one machine install, optional per-repo `init`, index, smoke lexical search and neighbors ([ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md)).

**Product cut:** lexical search/grep + code-graph neighbors. **No** Ollama, LLM provider, or `stargate_answer` required. messIA is permanently deprecated.

**Primary client:** VS Code host + Claude Code extension. VS Code (Copilot agent) and Cursor are also registered by setup.

After install, run the human smoke in [`zero-to-operator-test.md`](./zero-to-operator-test.md). Mounts: [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md). Schema: [`satellite-mounts.md`](./satellite-mounts.md).

Examples use PowerShell on Windows. Paths like `<repos>\…` are **examples** — substitute your machine.

---

## 1. Prerequisites

| Requirement | Notes |
|-------------|--------|
| **Node.js 20+** | The `node` that runs setup is the one written into the MCP entries (`better-sqlite3` is native) |
| **npm**, **Git** | Git credentials for the `LivTech-Alora` organisation (the repo is internal) |
| **VS Code** + **Claude Code** | Primary host |
| **Cursor** (optional) | Secondary |

```powershell
node --version    # v20+
```

**Not required:** Ollama, an LLM provider, SQL credentials, embeddings. messIA is permanently deprecated.

---

## 2. Install once per machine

```powershell
npx github:LivTech-Alora/stargatesdd setup
```

npm fetches the repo from GitHub and builds `dist/` (`prepare`); there is no npm publish. Setup then:

| Step | Result |
|------|--------|
| App copy | `~/.stargate/app/<version>-<hash>`, junction `~/.stargate/app/current` → it (runtime deps installed there) |
| CLI | Shims in `~/.stargate/bin` (`stargate-sdd.cmd` + POSIX sh). Add that folder to `PATH`; setup tells you when it is missing |
| Choices | Opens a page on `127.0.0.1`: clients, Claude Code hooks, auto-index policy, removal of older per-project entries |
| MCP | One user-level `stargate-sdd` entry per client, **no `env`**: Claude Code `~/.claude.json` (`mcpServers`), VS Code user `mcp.json` (`servers`), Cursor `~/.cursor/mcp.json` (`mcpServers`) |
| Hooks | Claude Code SessionStart + PostToolUse telemetry merged into `~/.claude/settings.json` ([`claude-code-hooks.md`](./claude-code-hooks.md)) |
| Policy | User auto-index policy (ADR-0019) |
| Cleanup | Older per-project `stargate-sdd` entries (`.mcp.json`, `.vscode/mcp.json`, `.cursor/mcp.json`, `~/.claude.json` `projects[*].mcpServers`) are removed; a `.stargate-<stamp>.bak` is kept per file |

The MCP command is the absolute `node` that ran setup plus `~/.stargate/app/current/dist/adapters/mcp/server.js`. Other MCP servers are preserved.

### The setup page

- **Apply** posts the choices to the waiting terminal, which applies them and exits.
- **Copy prompt** is the fallback: it copies a prompt for Claude Code containing the exact `stargate-sdd setup --config '<json>'` command (with a `claude-cli://` link when short enough, and a selectable text box when the clipboard is blocked).

### Flags

| Flag | Meaning |
|------|---------|
| `--yes` | Apply defaults (detected clients, hooks when Claude Code is detected, policy `ask`, remove older project entries) without the page |
| `--config <json\|file>` | Apply an explicit configuration: `{"clients":["claude-code","vscode"],"hooks":true,"autoIndex":"ask","removeProjectEntries":true}` |
| `--terminal` | Ask in the terminal instead of opening the page |
| `--no-open` | Print the page URL instead of opening a browser |
| `--link` | Developer: point `~/.stargate/app/current` at the current checkout |

Without a TTY, setup requires `--yes` or `--config`.

Update: re-run `npx github:LivTech-Alora/stargatesdd setup` (optionally `github:LivTech-Alora/stargatesdd#<tag>`).

### Developer checkout

```powershell
git clone <stargate-remote-url> <repos>\StarGate-SDD
cd <repos>\StarGate-SDD
npm ci
npm run build
node dist/adapters/cli/main.js setup --link
```

With `--link`, rebuilding the checkout updates what the MCP clients run (reload after `npm run build`). Always use `npm run build` (not bare `tsc`) so assets copy into `dist/`.

### Reload and check

**Reload Window** in VS Code (or restart Claude Code), then start a **new** chat.

```powershell
stargate-sdd doctor
```

`doctor` checks Node, the app install, `better-sqlite3`, the user registrations (and that they carry no `env`), leftover project entries, and prints how roots resolve in the current folder.

---

## 3. How roots are chosen

Nothing is stored about an "active" workspace. Roots come from where you stand (first non-empty wins):

1. `<epic>/.StarGate-SDD/discovery.json`, walked up from the anchor (first MCP root, else tool `workspaceRoot`, else cwd)
2. MCP client roots
3. Tool args (`workspaceRoot` / `extraRoots` / `repos`)
4. Git toplevel of the cwd
5. The cwd (CLI only; the MCP server refuses with `no_workspace_root`)

So: a single repo needs nothing; open it and go. A multi-repo epic needs a `discovery.json` (written by `init`). Two clones of the same branch get two databases. Full matrix: [`configuration-precedence.md`](./configuration-precedence.md).

---

## 4. Per repo / epic: `init` (optional)

Run inside the repo or epic folder. `init` never writes MCP config and never rewrites an existing `discovery.json`.

### 4.1 Single repo

```powershell
cd <repos>\MyRepo
stargate-sdd init --yes
```

Seeds text excludes from the root `.gitignore`, writes the workspace auto-index policy, optionally indexes (`--index-now`). No `discovery.json` is needed: the git repo is the index unit.

### 4.2 Multi-root Alora epic

Open the ticket `.code-workspace` in VS Code so its folders are visible. Then, from the ticket folder:

```powershell
cd <repos>\workspaces\ALORAMVC-37165
stargate-sdd init --workspace .\ALORAMVC-37165.code-workspace
```

| Step | Behavior |
|------|----------|
| Epic folder | Directory of the `.code-workspace` (the ticket folder) |
| Alora template | Offered when the primary is `alora-plus` or the workspace contains it (alora plugin; `--no-template` to skip) |
| `discovery.json` | `<ticket>/.StarGate-SDD/discovery.json`, unit paths **relative to the ticket folder**; `alora-plus` gets `codeProfile: "alora"` |
| Companions | Workspace folders except the ticket `.` (`--include-workspace-dir` to include it — usually wrong) |
| Excludes | Alora seeds for `aloradatabase` / `aloraclassic` + `.gitignore` prefixes |
| Mounts | Classic satellites into the `alora-plus` parent DB when chosen |

Non-interactive flags (see `stargate-sdd` usage for the full list):

| Flag | Meaning |
|------|---------|
| `--yes` | No prompts |
| `--target <dir>` | Primary repo (default: the current repo) |
| `--workspace <file>` | Companions from a `.code-workspace` |
| `--extra-roots <csv>` | Companions by path (relative to the cwd or absolute) |
| `--include-db` / `--no-db` | Opt in/out `db` on `aloradatabase` index-now |
| `--index-now` / `--no-index-now` | Index after init (default off with `--yes`) |
| `--auto-index off\|ask\|missing-text` | Workspace auto-index policy |
| `--no-seed-defaults` / `--force-defaults` / `--no-gitignore-exclude` | Exclude seeding |
| `--mounts` / `--no-mounts` / `--classic-sticky` | Classic mounts vs a separate classic unit |

> **npm `--workspace` footgun:** from a checkout, `npm run cli -- init --workspace …` is swallowed by npm. Use the `stargate-sdd` shim or `node dist/adapters/cli/main.js init --workspace …`.

Typical ticket `.code-workspace` folders (paths relative to the file):

| Folder | StarGate role |
|--------|---------------|
| `.` | Epic folder (holds `.StarGate-SDD/discovery.json`) — not an index unit |
| `../../alora-plus` | Primary unit (`codeProfile: alora`) |
| `../../aloradatabase` | Companion (`code,text,db` opt-in) |
| `../../alora-central-documentation` | Companion |
| `../../alora-plus-ui` | Companion |
| `../../../Alora/Repository/aloraclassic` | Mounted into `alora-plus` or its own unit — adjust per machine |

Plan without writes: `stargate-sdd workspace plan <file.code-workspace>`.

Because paths are relative, copying the ticket folder or cloning the repos elsewhere keeps the contract pointing at its own siblings.

### 4.3 FS watcher (ADR-0040)

While MCP is running, StarGate watches index-unit roots and debounces incremental reindex (default **on**).

| Env | Default | Meaning |
|-----|---------|---------|
| `STARGATE_WATCH` | on (unset) | `0` / `false` / `off` / `no` disables |
| `STARGATE_WATCH_DEBOUNCE_MS` | `1500` | Coalesce edit/checkout bursts |

---

## 5. Index

One SQLite per unit: `<repo>/.StarGate-SDD/index.sqlite`.

```powershell
cd <repos>\workspaces\ALORAMVC-37165     # roots resolve from here
stargate-sdd tools                        # six operator tools
stargate-sdd discover                     # units from discovery.json; hasIndex false until indexed
stargate-sdd index <repos>\alora-plus --full
stargate-sdd index <repos>\aloradatabase --full --specialistIds code,text,db   # opt-in db (ADR-0035)
stargate-sdd index --resume               # interrupted jobs only
stargate-sdd list --limit 20
stargate-sdd search --specialist code --query ReportRepository --repo <repos>\alora-plus
```

- Progress / heartbeat on **stderr**. `--concurrency 2` pools across roots (default 1, max 3; ADR-0050). `init --index-now` defaults to 2 when there are ≥2 units.
- MCP: `stargate_index` with `resumeEmbeddings: false`.
- The code profile is per repo (discovery `codeProfile`, else `alora` for `alora-plus`); no env needed. See [`code-enrichers.md`](./code-enrichers.md).
- Optional offline FK catalog: `<repo>/.StarGate-SDD/db-catalog.json` — [`../../tools/db-catalog/README.md`](../../tools/db-catalog/README.md).

### 5.1 Satellite mounts (parent DB only)

Mounts put classic **VB.NET** satellites (AloraBP / AloraDL) into the **parent** sqlite via `mounts.json` — **not** companion units. `init` writes them from the Alora template or the discovery unit `mounts`. Never mount `aloradatabase`/dbo under plus. Hand-written example (machine-local, do not commit into product repos):

```json
{
  "walkRoots": [
    { "id": "AloraBP", "path": "<repos>/aloraclassic/AloraBP", "excludePathPrefixes": ["Deploy", "Alora"] },
    { "id": "AloraDL", "path": "<repos>/aloraclassic/AloraDL", "excludePathPrefixes": ["Deploy", "Alora"] }
  ]
}
```

Write to `<repos>/alora-plus/.StarGate-SDD/mounts.json`, then index the parent. Details: [`satellite-mounts.md`](./satellite-mounts.md). Smoke: [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md).

### 5.2 Path excludes

`<repo>/.StarGate-SDD/text-exclude.json` — repo-relative `pathPrefixes`. Hard-skips **text and code** collect. Manage with `stargate-sdd exclude list|add|remove [--repo <path>]`.

**Built-in junk** (always merged): `.vs`, `.vscode`, `.cursor`, `.git`, `.idea`, `node_modules`, `bin`, `obj` (path-segment match anywhere).

**Init auto-seed** (with `--workspace` / `--extra-roots`; opt out `--no-seed-defaults`):

| Basename | Seeded prefixes |
|----------|-----------------|
| `aloradatabase` | `Alora Databases/Scripts`, `Alora Databases/Snapshots`, dictionary/WebGlobal Scripts |
| `aloraclassic` | `Alora`, `Deploy` |
| `alora-plus` / docs / ui | none |

**ADR-0043:** `init` also merges simple root `.gitignore` directory prefixes into `text-exclude.json` (additive; opt out `--no-gitignore-exclude`). Re-index after editing excludes.

---

## 6. MCP tools

| Tool | Role |
|------|------|
| `stargate_discover` | Repos, indexes, mounts on parent |
| `stargate_index` | Lexical index; opt-in `db`; `resumeEmbeddings: false` |
| `stargate_search` | Lexical — `specialist`: `code` \| `text` \| `db`; pass `repo` when multi-unit |
| `stargate_grep` | Raw FTS (no query translate) |
| `stargate_neighbors` | Graph neighbors (`direction` out\|in\|both; `hops` 1–3) |
| `stargate_status` | Lexical readiness, durable index job, chosen roots |

Confirm with `stargate-sdd tools` (`--all` includes unlisted, e.g. `stargate_answer`). **Not part of install:** `stargate_answer`, an LLM provider, semantic/hybrid, Ollama. messIA is permanently deprecated.

---

## 7. Verification checklist

| Step | Pass |
|------|------|
| **Doctor** | `stargate-sdd doctor` OK; roots tier as expected for the folder |
| **Tools** | Six operator tools listed |
| **Status** | `stargate-sdd status --brief` shows `roots=discovery_config` in an epic, `roots=cwd_git` in a plain repo |
| **Discover** | Target + companions; paths match disk |
| **Index** | Job completes; sqlite under `.StarGate-SDD/` |
| **Search** | Lexical hit for a known symbol (`repo` when multi-unit) |
| **Neighbors** | Edges for a hit `id` |

Next: [`zero-to-operator-test.md`](./zero-to-operator-test.md).

---

## 8. Troubleshooting

| Symptom | Fix |
|---------|-----|
| No `stargate_*` tools | `stargate-sdd doctor`; re-run setup; **Reload Window** → **new** chat |
| `no_workspace_root` | The client launched MCP outside a repo (no roots, cwd = home). Open the repo / ticket workspace as the folder, or pass `workspaceRoot` |
| Wrong units / other clone's index | `stargate-sdd status` shows `roots.tier`, `anchor`, `discoveryPath`. Fix the `discovery.json` it found, or stand in the right folder |
| Two Running `stargate-sdd` servers | An older per-project entry remains: re-run setup (removes them) |
| `discovery_config_invalid` | Malformed `discovery.json` — fix or delete it, then `init` |
| `stargate-sdd` not found | Add `~/.stargate/bin` to `PATH`, or run `node ~/.stargate/app/current/dist/adapters/cli/main.js` |
| Tools stale after rebuild (`--link`) | `npm run build` → **Reload Window** → **new** chat |
| `repo_required` / `repo_unknown` | Pass the exact `repo` from discover — never invent nested paths |
| dbo under plus | Remove from plus `mounts.json`; index `aloradatabase` as its own unit |
| `better-sqlite3` ABI | Re-run setup with the Node you want the clients to use; `doctor` |
| Index interrupted | Next MCP boot or `index --resume` continues lexical work |
| Indexing tries Ollama | `resumeEmbeddings: false` |

### Uninstall / clean retry

Close MCP clients first so `index.sqlite` and the app folder are not locked.

```powershell
stargate-sdd uninstall --yes
# also the user config (~/.stargate-sdd) and .StarGate-SDD/ under the roots resolved from the cwd:
stargate-sdd uninstall --yes --user-config --indexes
```

`uninstall` removes the user-level client entries, the Claude Code hooks, per-project entries it finds, and `~/.stargate`. Other MCP servers are preserved. It does not remove the VS Code StarGate extension (VSIX) or a developer checkout. Then §2 again.

---

## 9. Copy-paste agent prompt (Alora)

```text
StarGate-SDD is installed per machine (stargate-sdd setup; one user-level MCP entry, no env). In the Alora ticket folder run: stargate-sdd init --workspace <ticket>.code-workspace (use the shim or node dist/adapters/cli/main.js, not npm run cli --, which swallows --workspace). That writes <ticket>/.StarGate-SDD/discovery.json with relative paths (alora-plus primary with codeProfile alora, companions from the workspace, ticket "." excluded), mounts and text-exclude seeds; it never writes MCP config. Optional: --include-db / --index-now. Reload Window, new chat, then stargate-sdd doctor → status --brief (expect roots=discovery_config) → tools → discover → index (aloradatabase with --specialistIds code,text,db; others as needed). Smoke with search. Do not put aloradatabase/dbo into alora-plus mounts.json. Do not call stargate_answer or embeddings. messIA is permanently deprecated.
```

---

## 10. Related

- Smoke / sign-off: [`zero-to-operator-test.md`](./zero-to-operator-test.md)
- Next-session Alora probes: [`next-session-alora-manual-checks.md`](./next-session-alora-manual-checks.md)
- Claude Code hooks: [`claude-code-hooks.md`](./claude-code-hooks.md)
- Precedence: [`configuration-precedence.md`](./configuration-precedence.md)
- Session handoff: [`../CONTINUITY.md`](../CONTINUITY.md)
- Package overview: [`../../README.md`](../../README.md)
- Mounts: [`satellite-mounts.md`](./satellite-mounts.md), [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md)
- Code enrichers: [`code-enrichers.md`](./code-enrichers.md)
- Index roots: [`../design/index-unit-roots.md`](../design/index-unit-roots.md)
- Generic LLM port (version 2, dormant): [`../llm-provider-port.md`](../llm-provider-port.md). messIA deprecation: [`../messia-api-contract.md`](../messia-api-contract.md)
