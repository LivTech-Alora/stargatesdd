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
npm run cli -- bootstrap --workspace C:\Repo\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace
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
npm run cli -- search --specialist code --query MySymbol --repo C:\Repos\MyRepo
```

MCP stdio: `node C:\Repo\StarGate-SDD\dist\adapters\mcp\server.js`

---

## 4. Init / MCP wiring

Clients do **not** auto-discover local stdio servers.

### 4.1 Single-repo target (no `.code-workspace`)

```powershell
cd C:\Repo\StarGate-SDD
npm run cli -- setup --yes --quick --clients vscode,claude-code --target C:\Repos\MyRepo --force
```

Writes `<target>\.vscode\mcp.json` (`servers`) and `<target>\.mcp.json` (`mcpServers`). Reload Window; trust project MCP.

Hand-edit Claude Code example:

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "node",
      "args": ["C:/Repo/StarGate-SDD/dist/adapters/mcp/server.js"],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Repos/MyRepo"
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

npm run cli -- setup --yes --quick --clients vscode,claude-code --force `
  --target C:\Repo\alora-plus `
  --workspace $ws
# Optional: --also-target-mcp (legacy dual-write under alora-plus — avoid)
# Optional: --no-workspace-mcp (target-only MCP)
# Optional: --no-seed-defaults / --force-defaults
# Optional: --include-workspace-dir (put ticket "." in EXTRA_ROOTS — usually wrong)
```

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

**Resolution order** (see [`../design/index-unit-roots.md`](../design/index-unit-roots.md)): MCP roots → tool args → `STARGATE_*` env → `cwd`. Pass `repo` when multi-unit. CLI only sees `EXTRA_ROOTS` if set in the **same shell**.

### 4.3 Reload

After MCP JSON edit or `dist/` rebuild: **Reload Window** → **new** Claude Code chat.

### 4.4 Smoke: discover → index → list → search → tools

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

### 5.1 Default (`code` + `text`)

```powershell
$env:STARGATE_CODE_PROFILE = "alora"   # when targeting alora-plus
npm run cli -- index C:\Repo\alora-plus --full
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
| Ticket `.` in extras | Re-run bootstrap/setup (excluded by default) |
| dbo under plus | Remove from plus `mounts.json`; index `aloradatabase` as its own unit |
| `better-sqlite3` ABI | Same Node for terminal and IDE; `npm ci` + rebuild; `doctor` |
| Index interrupted | Next MCP boot or `index --resume` continues lexical work |
| Indexing tries Ollama | `resumeEmbeddings: false` |
| VS Code wrong key | Project needs `servers`, not `mcpServers` |

### Clean retry

```powershell
cd C:\Repo\StarGate-SDD
.\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -WhatIf
.\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -Force
# Fuller: -RemoveGlobal -RemoveNpxCache -Force
```

Does not delete the StarGate checkout. Then §3–§4 again. Wrapper: [`uninstall-clean-slate.ps1`](./uninstall-clean-slate.ps1).

---

## 9. Copy-paste agent prompt (Alora)

```text
Open the Alora multi-root ticket workspace (folders: ".", docs, aloradatabase, alora-plus, alora-plus-ui, aloraclassic). From StarGate-SDD run: npm run cli -- bootstrap --workspace <path-to.code-workspace>. That writes MCP only into the ticket folder (.vscode/mcp.json + .mcp.json), sets STARGATE_WORKSPACE_ROOT=alora-plus, EXTRA_ROOTS=companions (ticket "." excluded), CODE_PROFILE=alora, and seeds text-exclude for aloradatabase/aloraclassic. Reload Window, new chat, then doctor → tools → discover → index (plus with profile alora; aloradatabase with specialistIds code,text,db; other companions as needed). Smoke with search. Do not dual-write MCP into alora-plus. Do not treat ticket "." as --target. Do not put aloradatabase/dbo into alora-plus mounts.json. Do not call stargate_answer / messIA / embeddings.
```

---

## 10. Related

- Smoke / sign-off: [`zero-to-operator-test.md`](./zero-to-operator-test.md)
- Next-session Alora probes: [`next-session-alora-manual-checks.md`](./next-session-alora-manual-checks.md)
- Session handoff: [`../CONTINUITY.md`](../CONTINUITY.md)
- Package overview: [`../../README.md`](../../README.md)
- Mounts: [`satellite-mounts.md`](./satellite-mounts.md), [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md)
- Code enrichers: [`code-enrichers.md`](./code-enrichers.md)
- Index roots: [`../design/index-unit-roots.md`](../design/index-unit-roots.md)
- Deferred messIA: [`../messia-api-contract.md`](../messia-api-contract.md)
