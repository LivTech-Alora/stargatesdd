# Install StarGate-SDD from scratch

Canonical operator install: clone/build, wire MCP, index, smoke lexical search and neighbors.

**Product cut:** lexical search/grep + code-graph neighbors. **No** Ollama, messIA, or `stargate_answer` required.

**Primary client:** VS Code (`.vscode/mcp.json` → `servers`). **Claude Code:** project **`.mcp.json`** (leading dot) → `mcpServers`. Cursor secondary.

After install, run human smoke via [`zero-to-operator-test.md`](./zero-to-operator-test.md). Mounts: [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md). Schema: [`satellite-mounts.md`](./satellite-mounts.md).

Examples use PowerShell on Windows. Paths like `C:\Repo\…` are **examples** — substitute your machine. Prefer forward slashes inside JSON.

**Validated:** Alora multi-root install on **NBJAVIGALAXY** with ticket workspace **ALORAMVC-37165** (`bootstrap --workspace` → ticket-only MCP → discover/index/search).

---

## Alora happy path — `bootstrap --workspace`

After [§3 Clone and build](#3-clone-and-build-stargate-sdd) once:

```powershell
cd C:\Repo\StarGate-SDD
# Prefer node direct — npm owns `--workspace` and can swallow it from `npm run cli -- …`
node dist/adapters/cli/main.js bootstrap --workspace C:\Repo\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace
```

| Step | Behavior |
|------|----------|
| Infer `--target` | First workspace folder basename `alora-plus` |
| Clients | `vscode` + `claude-code` |
| Flags | `--yes --quick --force`; seed Alora text-excludes; `STARGATE_CODE_PROFILE=alora` |
| MCP home | **Ticket folder only** (dirname of `.code-workspace`): `.vscode/mcp.json` + `.mcp.json` — **not** `alora-plus` |
| Env | `STARGATE_WORKSPACE_ROOT` = **alora-plus**; `EXTRA_ROOTS` = companions (ticket `.` excluded) |
| Verify | Fails on undotted `mcp.json`; repairs missing ticket `.mcp.json` |

**Done in 3 steps:**

1. **Reload Window** (VS Code: Developer: Reload Window; trust project MCP).
2. Start a **new chat** (old sessions keep stale tools).
3. `npm run cli -- tools` — then in chat ask for `stargate_discover`.

**Tip (Claude hooks):** When clients include `claude-code`, interactive `setup` asks `Install Claude Code lifecycle hooks? [Y/n]` (default Y). Non-interactive/`bootstrap` leave hooks **off** unless `--hooks`. Hooks ≠ MCP — see [`claude-code-hooks.md`](./claude-code-hooks.md).

### IDE workspace ≠ StarGate roots ≠ MCP home

| Concept | What it is |
|---------|------------|
| **IDE workspace** | Open `ALORAMVC-*.code-workspace` so folders appear in the explorer |
| **`STARGATE_WORKSPACE_ROOT`** | Always **`alora-plus`** (primary index unit) |
| **`STARGATE_EXTRA_ROOTS`** | Companion units (db, docs, ui, classic) — **not** the ticket folder |
| **MCP file home** | **Ticket folder** only (one `stargate-sdd` in the VS Code MCP picker) |

Do **not** dual-write MCP into `alora-plus` when using `--workspace` (legacy opt-in: `--also-target-mcp`). If you previously dual-wrote, delete `alora-plus\.vscode\mcp.json` and `alora-plus\.mcp.json` (or remove the `stargate-sdd` entry).

### If Claude Code shows no `stargate_*` tools

1. File must be **`.mcp.json`** (leading dot) — Claude Code ignores undotted `mcp.json`.
2. MCP must be in the **ticket folder**, not only under `alora-plus`.
3. **Reload Window**, then a **new** chat.
4. Re-run bootstrap if ticket `.mcp.json` is missing.
5. Remove duplicate MCP under `alora-plus` so the picker shows one Running server.

Advanced / non-Alora: [§4](#4-init--mcp-wiring).

### `discovery.json` (ADR-0053)

When `<epic>/.StarGate-SDD/discovery.json` exists, it **is** the index-unit set — no Alora basename matching. Generate it from the Alora template (`configure-stargate.ps1 -Action generate-discovery` / Step 1 `-InstallMcp`), then:

```powershell
node dist/adapters/cli/main.js setup --yes --from-discovery-config --local --clients vscode,claude-code --workspace <ticket.code-workspace> --target <alora-plus>
```

Lookup: `STARGATE_DISCOVERY_CONFIG` → active-context `epicRoot` → cwd/parents. Global MCP must not carry `STARGATE_EXTRA_ROOTS` / `STARGATE_CODE_PROFILE` / `STARGATE_WORKSPACE_ROOT`. Without a contract, the bootstrap table above is unchanged. Full matrix: [`configuration-precedence.md`](./configuration-precedence.md).

---

## 1. Prerequisites

| Requirement | Notes |
|-------------|--------|
| **Node.js 20+** | Same `node` for install, CLI, and MCP (`better-sqlite3` is native) |
| **npm**, **Git** | |
| **VS Code** | Primary host |
| **Claude Code** | Needs `.mcp.json` (not covered by VS Code-only setup) |
| **Cursor** (optional) | Secondary |

```powershell
node --version    # v20+
npm --version
```

**Not required:** Ollama, messIA, SQL credentials, embeddings.

---

## 2. Layout

| Role | Example | Open in MCP client? |
|------|---------|---------------------|
| StarGate **tool** checkout | `C:\Repo\StarGate-SDD` | Usually **no** while dogfooding a target |
| **Target** (primary) | `C:\Repo\alora-plus` | Indexed as `STARGATE_WORKSPACE_ROOT` |
| Companions | `aloradatabase`, docs, ui, classic | Via `STARGATE_EXTRA_ROOTS` — each owns its sqlite |
| Ticket folder | `C:\Repo\workspaces\ALORAMVC-37165` | Holds MCP JSON when using `--workspace` |

---

## 3. Clone and build StarGate-SDD

Publish is **DEFER** — use a source checkout. Clean retry: [§8](#8-troubleshooting).

```powershell
git clone <your-stargate-remote-url> C:\Repo\StarGate-SDD
cd C:\Repo\StarGate-SDD
git checkout develop

npm ci
npm run build
npm run cli -- doctor   # gate that matters
```

- After uninstall, doctor `mcp-config` **FAIL** is expected until setup.
- `npm test` is optional (host pollution can fail tests while install is fine).
- Always `npm run build` after pull (not bare `tsc`) so assets copy into `dist/`.

```powershell
npm run cli -- tools           # six operator tools
npm run cli -- tools --json
npm run cli -- tools --all     # include unlisted (e.g. stargate_answer)
npm run cli -- discover
npm run cli -- status
npm run cli -- index C:\Repos\MyRepo
npm run cli -- index C:\Repos\MyRepo --concurrency 2   # cross-root pool (default 1, max 3)
# stderr shows live progress / heartbeat (TTY spinner when concurrency=1; specialists run text→code→db)
npm run cli -- search --specialist code --query MySymbol --repo C:\Repos\MyRepo
```

MCP stdio: `node C:\Repo\StarGate-SDD\dist\adapters\mcp\server.js`

---

## 4. Init / MCP wiring

Clients do **not** auto-discover local stdio servers.

**Portability:** project `.mcp.json`, `.vscode/mcp.json`, and `.cursor/mcp.json` are **machine-local** (setup/init writes absolute `node …/server.js` paths). They are gitignored in this checkout; committed shapes live in `*.mcp.json.example`. Prefer regenerating via setup — do not commit another machine’s absolute paths.

### 4.1 Single-repo target (no `.code-workspace`)

```powershell
cd C:\Repo\StarGate-SDD
npm run cli -- setup --yes --quick --clients vscode,claude-code --target C:\Repos\MyRepo --force
```

Writes `<target>\.vscode\mcp.json` (`servers`) and `<target>\.mcp.json` (`mcpServers`). Reload Window; trust project MCP.

> **Purge duplicate MCP (setup):** Interactive Alora/`--workspace` setup asks `Purge duplicate stargate-sdd MCP registrations?` (**default Y**). Non-interactive: `--purge-duplicate-mcp` / `--no-purge-duplicate-mcp` (default **on** when `--workspace` or Alora template). Keeps the ticket MCP home (`.mcp.json` + `.vscode/mcp.json`) and any chosen globals; strips `stargate-sdd` from companions, StarGate checkout, undotted `mcp.json`, and Cursor leftovers (unless Cursor is selected). Other MCP servers are preserved. Aligns with `tools/uninstall.ps1` strip behavior.

> **npm `--workspace` footgun:** `npm run cli -- setup --workspace …` is **swallowed by npm** (npm owns `--workspace`). Use one of:
> ```powershell
> node dist/adapters/cli/main.js setup --workspace C:\Repo\workspaces\ALORAMVC-XXXX\ALORAMVC-XXXX.code-workspace --target C:\Repo\alora-plus --local
> # or (after build):
> npm run setup -- --workspace C:\Repo\workspaces\ALORAMVC-XXXX\ALORAMVC-XXXX.code-workspace --target C:\Repo\alora-plus --local
> ```
> Prefer the direct `node dist/…` path when in doubt — it never fights npm flag parsing.

Hand-edit Claude Code example (replace placeholders; or copy from `.mcp.json.example`):

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "node",
      "args": ["<STARGATE_SDD_HOME>/dist/adapters/mcp/server.js"],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "<TARGET_REPO>"
      }
    }
  }
}
```

Alora companions example:

```json
"env": {
  "STARGATE_WORKSPACE_ROOT": "C:/Repos/alora-plus",
  "STARGATE_EXTRA_ROOTS": "C:/Repos/aloradatabase",
  "STARGATE_CODE_PROFILE": "alora"
}
```

### 4.2 Multi-root Alora (preferred: bootstrap)

Prefer [bootstrap](#alora-happy-path--bootstrap---workspace) above. Explicit `setup` when you need custom flags:

```powershell
cd C:\Repo\StarGate-SDD
$ws = "C:\Repo\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace"

# Reliable (npm does not eat --workspace):
node dist/adapters/cli/main.js setup --yes --quick --clients vscode,claude-code --force `
  --target C:\Repo\alora-plus `
  --workspace $ws

# Also OK: npm run setup -- --workspace $ws ...  (script bypasses `npm run cli --`)
# Avoid: npm run cli -- setup --workspace $ws   (npm swallows --workspace)
# Optional: --also-target-mcp (legacy dual-write under alora-plus — avoid)
# Optional: --no-workspace-mcp (target-only MCP)
# Optional: --no-seed-defaults / --force-defaults
# Optional: --include-workspace-dir (put ticket "." in EXTRA_ROOTS — usually wrong)
```

**ADR-0048 flags** (non-interactive / `--yes` / bootstrap — add to the `node dist/…` examples above):

| Flag | Meaning |
|------|---------|
| `--include-db` / `--no-db` | Opt in/out `db` on aloradatabase index-now |
| `--index-now` / `--no-index-now` | Run index after setup (default **off** for `--yes`) |
| `--no-alora-template` | Escape hatch → generic setup (skip Alora product template) |
| `--hooks` | Opt in Claude Code lifecycle hooks (`--yes`/bootstrap leave hooks **off** otherwise) |

| Location | Files | Role |
|----------|--------|------|
| Ticket folder (dirname of `$ws`) | `.vscode\mcp.json`, `.mcp.json` | **MCP home** (default with `--workspace`) |
| `--target` (`alora-plus`) | (none by default) | `STARGATE_WORKSPACE_ROOT` / index unit |

Typical ticket `.code-workspace` folders (paths relative to the file’s directory):

| Folder | Example absolute | StarGate role |
|--------|------------------|---------------|
| `.` | ticket folder | IDE only — **not** `--target`, **not** in `EXTRA_ROOTS` |
| `../../alora-plus` | `C:\Repo\alora-plus` | Primary `--target` / `STARGATE_WORKSPACE_ROOT` |
| `../../aloradatabase` | `C:\Repo\aloradatabase` | Companion |
| `../../alora-central-documentation` | docs companion | Companion |
| `../../alora-plus-ui` | UI companion | Companion |
| `../../../Alora/Repository/aloraclassic` | classic root | Companion — adjust per machine |

Prefer drive letters over UNC for MCP env / `--extra-roots`. Plan without writes:

```powershell
npm run cli -- workspace plan $ws
```

**Resolution order** (see [`../design/index-unit-roots.md`](../design/index-unit-roots.md)): MCP roots → tool args → `STARGATE_*` env → **active context** → `cwd` (CLI only; MCP fails `no_active_context`). Sticky env extras and active-context primary+companions merge into non-empty MCP roots. Pass `repo` when multi-unit. CLI only sees `EXTRA_ROOTS` if set in the **same shell**.

### 4.3 Global MCP + active context (ADR-0041)

Prefer a **user-profile / global** `stargate-sdd` MCP entry **without** sticky `STARGATE_WORKSPACE_ROOT` / `EXTRA_ROOTS` on that entry. The epic map lives in a machine-local pointer:

| Path | Writer |
|------|--------|
| `%USERPROFILE%\.stargate\active-context.json` (Unix: `$HOME/.stargate/…`) | Alora `/cmd-verify-stargate` / `verify-stargate.ps1`, or `stargate-sdd use` / `activate` |
| Override | `STARGATE_ACTIVE_CONTEXT` |

```powershell
# Dogfood / non-Alora activate
npm run cli -- use --epic C:\Repo\workspaces\ALORAMVC-37165 --primary C:\Repo\alora-plus `
  --extra-roots C:\Repo\aloradatabase,C:\Repo\alora-plus-ui --code-profile alora

# Alora pipeline (preferred)
powershell -File C:\Repo\workspaces\ALORAMVC-37165\tools\verify-stargate.ps1
# Activate-only: … -Activate -SkipMcpFix -SkipIndex
```

**Single active** per machine — last write wins. Switch epic → re-run verify/`use`.

**Global registration:** `setup --global` / `init --global` for **VS Code** and **Cursor** (omits sticky `STARGATE_WORKSPACE_ROOT`). Claude Code has no StarGate global file path — keep project ticket `.mcp.json` (template default) and still run verify so the pointer exists for any global-capable host.

**Migration (avoid duplicate `stargate-sdd`):** if you add a VS Code/Cursor global entry, remove or disable the project-scoped `stargate-sdd` in the ticket `.mcp.json` / `.vscode/mcp.json` (or keep project pin and skip global — both remain valid). Two Running servers on the same repos contend on index locks.

Optional sticky on the global entry only: `STARGATE_CODE_PROFILE=alora`. Project-scoped sticky env remains supported for operators who prefer it.

### 4.4 FS watcher (ADR-0040)

While MCP is running, StarGate watches index-unit roots and debounces incremental reindex (default **on**).

| Env | Default | Meaning |
|-----|---------|---------|
| `STARGATE_WATCH` | on (unset) | `0` / `false` / `off` / `no` disables |
| `STARGATE_WATCH_DEBOUNCE_MS` | `1500` | Coalesce edit/checkout bursts |

### 4.5 Reload

After MCP JSON edit or `dist/` rebuild: **Reload Window** → **new** Claude Code chat.

### 4.6 Smoke: discover → index → list → search → tools

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
$env:STARGATE_EXTRA_ROOTS = "C:/Repo/aloradatabase,C:/Repo/alora-central-documentation,C:/Repo/alora-plus-ui,C:/Alora/Repository/aloraclassic"
$env:STARGATE_CODE_PROFILE = "alora"

npm run cli -- tools
npm run cli -- discover          # expect ~5 units; hasIndex false until indexed
npm run cli -- index C:\Repo\alora-plus --full
npm run cli -- list --limit 20
npm run cli -- search --specialist code --query ReportRepository --repo C:\Repo\alora-plus
```

Index companions as needed (`aloradatabase` with `--specialistIds code,text,db`). Progress on **stderr**. Discover does not create sqlite.

Full human sign-off: [`zero-to-operator-test.md`](./zero-to-operator-test.md).

---

## 5. Index

One SQLite per unit: `<repo>/.StarGate-SDD/index.sqlite`

**ADR-0050 tip:** Setup **Index-now** defaults to `--concurrency 2` when ≥2 units (cross-root pool; max 3) and prints an OK/fail summary. Manual CLI: `npm run cli -- index <path> --concurrency 2`.

### 5.1 Default (`code` + `text`)

```powershell
$env:STARGATE_CODE_PROFILE = "alora"   # when targeting alora-plus
npm run cli -- index C:\Repo\alora-plus --full
# Progress on stderr; optional --concurrency 2 when indexing multiple roots
```

MCP: `stargate_index` with `resumeEmbeddings: false`.

### 5.2 Opt-in `db` (ADR-0035)

```powershell
npm run cli -- index C:\Repo\aloradatabase --full --specialistIds code,text,db
```

Optional offline FK catalog: `<repo>/.StarGate-SDD/db-catalog.json` — [`../../tools/db-catalog/README.md`](../../tools/db-catalog/README.md).

### 5.3 Satellite mounts (parent DB only)

Mounts put classic **VB.NET** satellites (AloraBP / AloraDL) into the **parent** sqlite via `mounts.json` — **not** companion units. Prefer this over text-only for BP/DL. Index the **parent** with `STARGATE_CODE_PROFILE=alora` (profile includes `vbnet` + Alora SQL pass for C# and VB). Never mount `aloradatabase`/dbo under plus.

**Docs-only bootstrap** (do not commit machine-local `mounts.json` into product repos). Example paths under `C:/Repo/aloraclassic` — adjust to your classic root (`D:/…`, `R:/…`, etc.):

```json
{
  "walkRoots": [
    {
      "id": "AloraBP",
      "path": "C:/Repo/aloraclassic/AloraBP",
      "excludePathPrefixes": ["Deploy", "Alora"]
    },
    {
      "id": "AloraDL",
      "path": "C:/Repo/aloraclassic/AloraDL",
      "excludePathPrefixes": ["Deploy", "Alora"]
    }
  ]
}
```

Write to `C:/Repo/alora-plus/.StarGate-SDD/mounts.json`, then index the parent. Details / ownership: [`satellite-mounts.md`](./satellite-mounts.md). Smoke: [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md).

### 5.4 Path excludes

`<repo>/.StarGate-SDD/text-exclude.json` — repo-relative `pathPrefixes`. Hard-skips **text and code** collect.

**Built-in junk** (always merged): `.vs`, `.vscode`, `.cursor`, `.git`, `.idea`, `node_modules`, `bin`, `obj` (path-segment match anywhere).

**Setup auto-seed** (with `--workspace` / `--extra-roots`; opt out `--no-seed-defaults`):

| Basename | Seeded prefixes |
|----------|-----------------|
| `aloradatabase` | `Alora Databases/Scripts`, `Alora Databases/Snapshots`, dictionary/WebGlobal Scripts |
| `aloraclassic` | `Alora`, `Deploy` |
| `alora-plus` / docs / ui / ticket `.` | none (plus uses `STARGATE_CODE_PROFILE=alora`) |

**ADR-0043:** setup/bootstrap also merges simple root `.gitignore` directory prefixes into `text-exclude.json` (additive; on by default). Opt out with `--no-gitignore-exclude`. Full walk-time `.gitignore` parser stays DEFER.

Re-index after editing excludes.

---

## 6. MCP tools

| Tool | Role |
|------|------|
| `stargate_discover` | Repos, indexes, mounts on parent |
| `stargate_index` | Lexical index; opt-in `db`; `resumeEmbeddings: false` |
| `stargate_search` | Lexical — `specialist`: `code` \| `text` \| `db`; pass `repo` when multi-unit |
| `stargate_grep` | Raw FTS (no query translate) |
| `stargate_neighbors` | Graph neighbors (`direction` out\|in\|both; `hops` 1–3) |
| `stargate_status` | Lexical readiness + durable index job |

Confirm with `npm run cli -- tools`. **Not part of install:** `stargate_answer`, messIA, semantic/hybrid, Ollama.

---

## 7. Verification checklist

| Step | Pass |
|------|------|
| **Tools** | Six operator tools listed |
| **Discover** | Target + companions; paths match disk |
| **Index** | Job completes; sqlite under `.StarGate-SDD/` |
| **List** | Indexed paths from `file_state` |
| **Search** | Lexical hit for known symbol (`repo` when multi-unit) |
| **Neighbors** | Edges for a hit `id` |
| **Status** | Lexical ready — no provider/embedding health needed |

Next: [`zero-to-operator-test.md`](./zero-to-operator-test.md).

---

## 8. Troubleshooting

| Symptom | Fix |
|---------|-----|
| No `stargate_*` in Claude Code | Need **`.mcp.json`** (leading dot), not `mcp.json`; must be on **ticket** folder with `--workspace` |
| Duplicate MCP / two Running servers | Ticket-only MCP; remove `stargate-sdd` from `alora-plus` MCP files |
| Clone exists but verify fails / no `dist/` | From the epic folder: `verify-stargate.ps1 -EnsureBuild -InstallMcp -StargateHome <checkout>`. If Claude Code auto-mode blocks `npm`, run `npm ci` + `npm run build` in an **external** terminal inside the StarGate checkout, then re-verify with `-StargateHome` |
| Tools missing / stale after rebuild | Rebuild `dist/` → **Reload Window** → **new** chat |
| Wrong / empty discover | Set `STARGATE_WORKSPACE_ROOT` to target; reload; do not rely on tool cwd |
| `repo_required` / `repo_unknown` | Pass exact `repo` from discover — never invent nested paths |
| Bad `EXTRA_ROOTS` on new PC | Edit MCP JSON or re-setup with paths that exist here |
| Cloned StarGate; MCP paths wrong / missing | Run `setup`/`init` locally (MCP JSON is gitignored here); do not copy another machine’s absolute paths |
| Ticket `.` in extras | Re-run bootstrap/setup (excluded by default) |
| Alora dogfood layout incomplete (classic / mounts / companions) | From the epic template folder: `/cmd-configure-stargate` preset **C** (path remaps + plus `mounts.json`). Step 1 verify only prints `RECOMMENDED:` warnings — see template `docs/stargate-setup.md` |
| dbo under plus | Remove from plus `mounts.json`; index `aloradatabase` as its own unit |
| `better-sqlite3` ABI | Same Node for terminal and IDE; `npm ci` + rebuild; `doctor` |
| Index interrupted | Next MCP boot or `index --resume` continues lexical work |
| Indexing tries Ollama | `resumeEmbeddings: false` |
| VS Code wrong key | Project needs `servers`, not `mcpServers` |

### Clean retry

**Does not delete the StarGate-SDD source checkout.** Close VS Code/Cursor (or pass `-StopMcpProcesses`) so `index.sqlite` is not locked. Does not remove the VS Code StarGate extension (VSIX) — uninstall that separately if needed.

**Canonical multi-root (Alora ticket) wipe** — preferred when MCP lives on the ticket and indexes live under companions:

```powershell
cd C:\Repo\StarGate-SDD
# Dry-run first:
.\tools\fresh-start.ps1 -WorkspacePath C:\Repo\workspaces\ALORAMVC-XXXX\ALORAMVC-XXXX.code-workspace
# Real wipe (stop MCP node holding locks; clear global MCP + active-context):
.\tools\fresh-start.ps1 -WorkspacePath C:\Repo\workspaces\ALORAMVC-XXXX\ALORAMVC-XXXX.code-workspace `
  -Force -StopMcpProcesses -RemoveGlobal -RemoveActiveContext
```

`fresh-start` runs `uninstall.ps1` against the **ticket** MCP home (cleans ticket `.mcp.json` / `.vscode\mcp.json`), then wipes `<root>\.StarGate-SDD` under every discovered index root. VS Code `.code-workspace` is **JSONC** (`//` / `/* */` comments); `fresh-start.ps1` strips comments before parse — do not hand-feed the file to strict `ConvertFrom-Json` without that step.

**Single-target uninstall** (one repo / MCP home path):

```powershell
cd C:\Repo\StarGate-SDD
.\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -WhatIf
.\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -Force
# Fuller: -RemoveGlobal -RemoveNpxCache -RemoveActiveContext -Force
# -RemoveActiveContext deletes %USERPROFILE%\.stargate\ (active-context.json); -RemoveGlobal covers ~/.stargate-sdd + user MCP
```

Then §3–§4 again (prefer `node dist/adapters/cli/main.js setup|bootstrap …` so npm does not swallow `--workspace`). Wrapper: [`uninstall-clean-slate.ps1`](./uninstall-clean-slate.ps1).

---

## 9. Copy-paste agent prompt (Alora)

```text
Open the Alora multi-root ticket workspace (folders: ".", docs, aloradatabase, alora-plus, alora-plus-ui, aloraclassic). From StarGate-SDD run: node dist/adapters/cli/main.js bootstrap --workspace <path-to.code-workspace> (do NOT use npm run cli -- bootstrap --workspace — npm swallows --workspace; npm run setup -- --workspace … is also OK for setup). That writes MCP only into the ticket folder (.vscode/mcp.json + .mcp.json), sets STARGATE_WORKSPACE_ROOT=alora-plus, EXTRA_ROOTS=companions (ticket "." excluded), CODE_PROFILE=alora, and seeds text-exclude for aloradatabase/aloraclassic. Optional: --hooks for Claude lifecycle hooks; --include-db / --index-now per ADR-0048. Reload Window, new chat, then doctor → tools → discover → index (plus with profile alora; aloradatabase with specialistIds code,text,db; other companions as needed). Smoke with search. Do not dual-write MCP into alora-plus. Do not treat ticket "." as --target. Do not put aloradatabase/dbo into alora-plus mounts.json. Do not call stargate_answer / messIA / embeddings.
```

---

## 10. Related

- Smoke / sign-off: [`zero-to-operator-test.md`](./zero-to-operator-test.md)
- Next-session Alora probes: [`next-session-alora-manual-checks.md`](./next-session-alora-manual-checks.md)
- Claude Code hooks: [`claude-code-hooks.md`](./claude-code-hooks.md)
- Session handoff: [`../CONTINUITY.md`](../CONTINUITY.md)
- Package overview: [`../../README.md`](../../README.md)
- Mounts: [`satellite-mounts.md`](./satellite-mounts.md), [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md)
- Code enrichers: [`code-enrichers.md`](./code-enrichers.md)
- Index roots: [`../design/index-unit-roots.md`](../design/index-unit-roots.md)
- Deferred messIA: [`../messia-api-contract.md`](../messia-api-contract.md)
