# Install StarGate-SDD from scratch

Canonical **step-by-step** operator install for StarGate-SDD: clone/build (or pack), wire MCP, index a target repo, smoke lexical search and neighbors.

**Product cut:** lexical search/grep + code-graph neighbors. **No** Ollama, messIA, or `stargate_answer` required.

**Primary client:** VS Code host (`.vscode/mcp.json` → `servers`). **Claude Code** needs project **`.mcp.json`** (leading dot) → `mcpServers`. Cursor is secondary.

After install, use [`zero-to-operator-test.md`](./zero-to-operator-test.md) for human sign-off / smoke phases. Mounts dogfood: [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md). Schema: [`satellite-mounts.md`](./satellite-mounts.md).

Examples use PowerShell on Windows. Paths like `C:\Repo\…` are **examples only** — substitute your machine paths. Prefer forward slashes inside JSON.

---

## Alora happy path — one command (`bootstrap`)

After [§3 Clone and build](#3-clone-and-build-stargate-sdd) once, wire a ticket multi-root with a single command. Bootstrap absorbs the mistakes that made first-time install painful (wrong `mcp.json` name, ticket vs `alora-plus` roots, missing Claude Code ticket MCP, missing `CODE_PROFILE`).

```powershell
cd C:\Repo\StarGate-SDD
npm run cli -- bootstrap --workspace C:\Repo\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace
```

What bootstrap does (no hand-edit required):

| Step | Behavior |
|------|----------|
| Infer `--target` | First workspace folder basename `alora-plus` |
| Clients | `vscode` + `claude-code` (project writes) |
| Flags | `--yes --quick --force`; seed text-exclude for known Alora units; `STARGATE_CODE_PROFILE=alora` |
| MCP home | **Ticket folder only** (dirname of `.code-workspace`): `.vscode/mcp.json` + `.mcp.json` — not `alora-plus` |
| Env | `STARGATE_WORKSPACE_ROOT` = alora-plus (not the ticket); `EXTRA_ROOTS` excludes ticket `.` |
| Verify | Fails loudly on wrong `mcp.json` (no leading dot); repairs missing `.mcp.json` in the ticket |

**Done in 3 steps** (printed by bootstrap):

1. **Reload Window** (VS Code: Developer: Reload Window; trust project MCP).
2. Start a **new chat** / agent session (old sessions keep stale tools).
3. Verify: `npm run cli -- tools` — then in chat ask for `stargate_*` / `stargate_discover`.

**IDE workspace ≠ StarGate roots.** Opening `ALORAMVC-*.code-workspace` is for the IDE. StarGate’s primary root is always **`alora-plus`** (`STARGATE_WORKSPACE_ROOT`), with companions in `STARGATE_EXTRA_ROOTS`. **MCP file home** is the ticket folder — that keeps one `stargate-sdd` entry in the VS Code MCP picker (multi-root discovers MCP in every folder).

### If Claude Code shows no `stargate_*` tools

1. Confirm the file is **`.mcp.json`** (leading dot), **not** `mcp.json` — Claude Code ignores the undotted name.
2. Confirm MCP landed in the **ticket folder** (dirname of the `.code-workspace`), not only under `alora-plus`.
3. **Reload Window**, then open a **new** chat (do not reuse the old session).
4. Re-run bootstrap if ticket `.mcp.json` is still missing.
5. If you previously dual-wrote into `alora-plus`, delete `alora-plus\.vscode\mcp.json` and `alora-plus\.mcp.json` (or remove the `stargate-sdd` entry) so the picker shows one Running server.

Advanced / non-Alora wiring stays in [§4 Init / MCP wiring](#4-init--mcp-wiring-primary-path) (`setup` flags, hand-edit, explicit `--extra-roots`).

---

## Honest install complexity (NOW vs DEFER)

First-time Alora multi-root install was painful because setup left too much hand-editing (ticket `.` in `EXTRA_ROOTS`, missing `STARGATE_CODE_PROFILE`, dual vscode/claude-code configs, wrong `mcp.json` filename). That is ops debt — **`bootstrap` is the fix**.

| Priority | Item | Effort | Impact |
|----------|------|--------|--------|
| **NOW (shipped)** | `bootstrap --workspace` one-command Alora path + verify | S | High — single happy path |
| **NOW (shipped)** | Index progress on stderr (CLI + MCP) | S | High — know indexing is alive |
| **NOW (shipped)** | `--workspace` excludes ticket `.` from `EXTRA_ROOTS` (`--include-workspace-dir` opt-in) | S | High — stops bad companion |
| **NOW (shipped)** | `--code-profile` + auto `alora` when `--target` is `alora-plus` | S | High — no hand-edit MCP env |
| **NOW (shipped)** | Post-setup next-steps banner + CLI `search` smoke | S | Medium — fewer “what next?” stalls |
| **NOW (shipped)** | Auto text-exclude stubs for known Alora units (`aloradatabase` / `aloraclassic`) on setup | S | Medium — skips noisy trees without hand-edit |
| **NOW (shipped)** | `--workspace` writes project MCP into the ticket / workspace folder only (`--also-target-mcp` opt-in dual-write; `--no-workspace-mcp` = target-only) | S | High — one MCP home; no multi-root picker duplicates |
| **DEFER** | Full wizard TUI / one client config only | L | Medium — dual vscode+claude-code drift remains |
| **DEFER** | Auto-install skills, npm global publish, IDE progress UI | L | Low for product cut |

**Happy path (typical Alora, after clone+build once):** `bootstrap --workspace` → Reload → new chat → index primary (companions as needed). Advanced `setup` details: [§4.2](#42-multi-root--extra-roots).

---

## 1. Prerequisites

| Requirement | Notes |
|-------------|--------|
| **Node.js 20+** | Same `node` binary for install, CLI, and the MCP client (`better-sqlite3` is native). See `package.json` `engines.node`. |
| **npm** | Ships with Node. |
| **Git** | Needed to clone StarGate (and target repos). |
| **VS Code** | Primary host. |
| **Claude Code extension** | Optional; needs its own `.mcp.json` (not covered by VS Code-only setup). |
| **Cursor** (optional) | Secondary; project `.cursor/mcp.json` or user profile. |
| **Network** | Only if cloning remotes / using `npx` against the registry. Local source dogfood works offline after clone. |

```powershell
node --version    # expect v20.x or newer
npm --version
(Get-Command node).Source
(Get-Command npm).Source
```

**Not required for install or lexical smoke:** Ollama, messIA, SQL Server credentials, embeddings models.

---

## 2. Layout (keep tool and target separate)

| Role | Example path | Open in MCP client? |
|------|----------------|---------------------|
| StarGate **tool** checkout | `C:\Repo\StarGate-SDD` or `C:\Tools\StarGate-SDD` | Usually **no** while dogfooding a target (or open alone for package work) |
| **Target** repo under test | `C:\Repo\alora-plus` | **Yes** — this is what you index |
| Companion units (optional) | `C:\Repo\aloradatabase`, … | Via `STARGATE_EXTRA_ROOTS` / MCP roots — each owns its own sqlite |

Do not mix an unclear “tool + target” multi-root without sticky `STARGATE_EXTRA_ROOTS` / explicit `repo` on every call.

---

## 3. Clone and build StarGate-SDD

Until the package is published to npm (publish is **DEFER** — see [`publish-npm.md`](./publish-npm.md)), use a **source checkout**.

If a previous install left bad MCP/index state, clean first — see [§8 Clean retry](#clean-retry).

```powershell
# Example — adjust remote/path as needed
git clone <your-stargate-remote-url> C:\Repo\StarGate-SDD
cd C:\Repo\StarGate-SDD
git checkout develop   # or the branch you were given

npm ci
npm run build
npm test               # optional — can fail from host pollution; not required to install
npm run cli -- doctor  # gate that matters: Node, dist layout, better-sqlite3
```

**Doctor notes (clean PC):**

- After uninstall, `mcp-config` **FAIL** is **expected** until you run setup (§4).
- Doctor may report `unreadable mcp.json skipped: …\.cursor\mcp.json` — that does **not** block the VS Code path; fix or rename the Cursor file separately if you use Cursor.
- `npm test` is optional. Host noise (corrupt `%USERPROFILE%\.cursor\mcp.json`, unexpected `code` on PATH) can fail tests even when the install is fine — trust **doctor**, then proceed.

### Verify tools (CLI, not IDE UI)

Reliable operator check of the MCP surface — do **not** rely on IDE “Sessions / Send to agent”:

```powershell
npm run cli -- tools           # six operator tools + descriptions
npm run cli -- tools --json    # optional machine-readable
npm run cli -- tools --all     # include unlisted (e.g. stargate_answer)
```

### CLI from the checkout

```powershell
cd C:\Repo\StarGate-SDD
npm run cli -- discover
npm run cli -- status
npm run cli -- index C:\Repos\MyRepo
# progress lines appear on stderr while indexing, e.g.:
#   [StarGate index] starting C:/Repos/MyRepo (specialists: code,text)
#   [StarGate index] walking src/Foo.cs (200 files)
#   [StarGate index] 100% walk done — 1234 files …
npm run cli -- search --specialist code --query MySymbol --repo C:\Repos\MyRepo
# help:
npm run cli --
```

Equivalent after global/link install: `stargate-sdd discover` (bin points at `dist/adapters/cli/main.js`).

MCP stdio entry (same as `npm start`):

```powershell
node C:\Repo\StarGate-SDD\dist\adapters\mcp\server.js
```

Always run `npm run build` after pulling (not bare `tsc`) so SQL/query assets are copied into `dist/`.

---

## 4. Init / MCP wiring (primary path)

Clients do **not** auto-discover local stdio servers. Register once, then reload MCP.

### 4.1 Preferred: VS Code project MCP

From the **built** StarGate checkout, wire the **target** repo (writes `<target>\.vscode\mcp.json` with `servers`):

```powershell
cd C:\Repo\StarGate-SDD
npm run cli -- setup --yes --quick --clients vscode --target C:\Repos\MyRepo --force
```

Then in VS Code: **Developer: Reload Window**, trust project MCP when prompted.

`setup` / `init` from a built checkout auto-writes a **local** `node …/dist/adapters/mcp/server.js` entry (avoids npm 404 while unpublished). Use `--npx` only when testing the published package.

**Claude Code extension:** `.vscode/mcp.json` alone is **not** enough. Also wire Claude Code (writes `<target>\.mcp.json` with `mcpServers`):

```powershell
npm run cli -- setup --yes --quick --clients claude-code --target C:\Repos\MyRepo --force
# or both: --clients vscode,claude-code
```

#### Hand-edit (Claude Code `.mcp.json`)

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

Optional companions (CSV of absolute paths — **not** nested under another unit):

```json
"env": {
  "STARGATE_WORKSPACE_ROOT": "C:/Repos/alora-plus",
  "STARGATE_EXTRA_ROOTS": "C:/Repos/aloradatabase",
  "STARGATE_CODE_PROFILE": "alora"
}
```

**`STARGATE_EXTRA_ROOTS` caution:** setup may auto-fill extras from local detection. On a new PC those paths often **do not exist** — edit `.vscode/mcp.json` (or `.mcp.json`) and remove bad entries, or re-run setup with explicit `--extra-roots` (only paths that exist on this machine).

### 4.2 How StarGate finds the target

Resolution order (see [`../design/index-unit-roots.md`](../design/index-unit-roots.md)):

1. MCP `roots/list` (if the client advertises roots)
2. Tool args (`workspaceRoot`, `extraRoots`, `repos`)
3. Env: `STARGATE_WORKSPACE_ROOT`, sticky `STARGATE_EXTRA_ROOTS`
4. `process.cwd()` of the MCP server

**Operator rule:** set `STARGATE_WORKSPACE_ROOT` to the target you intend to index. Pass `repo` on search/index when multiple units are visible. Copy exact paths from `stargate_discover` — never invent nested paths like `…/StarGate-SDD/alora-plus`.

CLI `discover` / `status` only see `STARGATE_EXTRA_ROOTS` if that env is set **in the same shell** (or via config). MCP-wired extras in `.vscode/mcp.json` apply to the MCP server process, not automatically to a bare CLI session. CLI `search` / `list` need `STARGATE_EXTRA_ROOTS` **or** an absolute `--repo` / path to an indexed unit.

**Multi-root `.code-workspace` (typical Alora ticket workspace):** Folder paths are relative to the **directory that contains** the `.code-workspace` file (not to StarGate, and not to `cwd`).

Canonical example — `ALORAMVC-37165.code-workspace` (or similar ticket name):

```json
{
	"folders": [
		{ "path": "." },
		{ "path": "../../alora-central-documentation" },
		{ "path": "../../aloradatabase" },
		{ "path": "../../alora-plus" },
		{ "path": "../../alora-plus-ui" },
		{ "path": "../../../Alora/Repository/aloraclassic" }
	],
	"settings": {}
}
```

Typical absolute mapping (adjust drive/layout to your machine):

| Workspace folder | Example absolute path | Role for StarGate |
|------------------|----------------------|-------------------|
| `.` | ticket folder (e.g. `C:\Repo\workspaces\ALORAMVC-37165`) | IDE folder only — **not** the StarGate `--target` / **not** in `EXTRA_ROOTS` |
| `../../alora-plus` | `C:\Repo\alora-plus` | Primary **`--target`** (MCP JSON lives here) |
| `../../aloradatabase` | `C:\Repo\aloradatabase` | Companion index unit (`EXTRA_ROOTS`) |
| `../../alora-central-documentation` | `C:\Repo\alora-central-documentation` | Companion index unit |
| `../../alora-plus-ui` | `C:\Repo\alora-plus-ui` | Companion index unit |
| `../../../Alora/Repository/aloraclassic` | `C:\Alora\Repository\aloraclassic` (or e.g. `D:\Compartida\MisRepos\aloraclassic`) | Companion index unit — adjust to your machine |

**Drive letter vs UNC:** Prefer `C:\Repo\…` / `C:\Alora\…` on the machine that owns the disks. Opening the same tree as `\\HOST\Repo\…` can break Node path equality and native modules; `path.resolve` also cannot climb above a UNC share root, so `../../../Alora/...` may resolve wrong under UNC. Use local drive letters for MCP env and `--extra-roots`.

Resolve with `workspace plan`, or in PowerShell:

```powershell
$ws = "C:\Repo\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace"  # adjust ticket
$base = Split-Path -Parent $ws
Join-Path $base "."
Join-Path $base "..\..\alora-plus"   # → typically C:\Repo\alora-plus
npm run cli -- workspace plan $ws    # lists resolved units (no writes)
```

#### Mounts vs `EXTRA_ROOTS` vs index units

| Concept | Config | What it does | SQLite |
|---------|--------|--------------|--------|
| **Primary target** | `--target` / `STARGATE_WORKSPACE_ROOT` | App unit you wire MCP on (usually `alora-plus`) | `<target>/.StarGate-SDD/index.sqlite` |
| **Companion units** (`EXTRA_ROOTS`) | setup `--workspace` or `--extra-roots` CSV → sticky `STARGATE_EXTRA_ROOTS` in MCP env | Sibling repos discoverable/searchable with their own `repo` | **One sqlite per companion** |
| **Satellite mounts** | `<parent>/.StarGate-SDD/mounts.json` | Extra walk roots written into the **parent** index only (`mount/<id>/…`) | Same parent sqlite — see §5.3 |

Wiring companions from a `.code-workspace` is **not** the same as `mounts.json`. Setup `--workspace` / `--extra-roots` only fill `STARGATE_EXTRA_ROOTS`. Satellite mounts (AloraBP / AloraDL into plus) are a separate optional file — [`satellite-mounts.md`](./satellite-mounts.md).

Wire MCP on the **ticket** folder when using a `.code-workspace` (one MCP home). `--target` (`alora-plus`) remains `STARGATE_WORKSPACE_ROOT` — index root, not MCP file home. Without `--workspace`, setup still writes MCP under `--target` only.

**Preferred (Alora):** use [`bootstrap`](#alora-happy-path--one-command-bootstrap) — one command, no `--target` needed.

```powershell
cd C:\Repo\StarGate-SDD
$ws = "C:\Repo\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace"  # adjust ticket
npm run cli -- bootstrap --workspace $ws
```

**Advanced (explicit `setup`):** when you need custom clients, global scope, or non-Alora targets:

```powershell
cd C:\Repo\StarGate-SDD
$ws = "C:\Repo\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace"  # adjust ticket

# setup writes EXTRA_ROOTS (skips ticket "."), STARGATE_CODE_PROFILE=alora when
# --target is alora-plus, seeds text-exclude.json for known companions, and
# writes MCP into the ticket folder only. Opt out: --no-seed-defaults / --no-workspace-mcp.
npm run cli -- setup --yes --quick --clients vscode,claude-code --force `
  --target C:\Repo\alora-plus `
  --workspace $ws
# Optional: --code-profile alora   (redundant when target is alora-plus)
# Optional: --include-workspace-dir   (only if you really want ticket "." in EXTRA_ROOTS)
# Optional: --also-target-mcp         (legacy: also write MCP under alora-plus)
# Optional: --no-workspace-mcp        (write MCP under --target only; skip ticket)
# Optional: --no-seed-defaults        (skip Alora text-exclude stubs)
# Optional: --force-defaults          (overwrite existing text-exclude stubs)

# Or explicit CSV of absolute companions that exist on THIS PC
# (never include the ticket folder C:\Repo\workspaces\<ticket>):
npm run cli -- setup --yes --quick --clients vscode,claude-code --force `
  --target C:\Repo\alora-plus `
  --extra-roots "C:/Repo/aloradatabase,C:/Repo/alora-central-documentation,C:/Repo/alora-plus-ui,C:/Alora/Repository/aloraclassic"
```

With `--workspace`, that writes project MCP on the **ticket folder** (dirname of `$ws`) by default, with env pointing at `alora-plus`:

| Location | Files | Role |
|----------|--------|------|
| workspace folder (dirname of `$ws`) | `.vscode\mcp.json`, `.mcp.json` | **MCP home** (default with `--workspace`) |
| `--target` (`alora-plus`) | (none by default) | `STARGATE_WORKSPACE_ROOT` / index unit — use `--also-target-mcp` only if you want MCP files here too |

Opt out of ticket writes: `--no-workspace-mcp` (target-only). Open the multi-root workspace **or** the ticket folder so Claude Code / VS Code load those project files. **Reload Window**, then verify CLI companions in the **same** shell (setup banner prints these):

```powershell
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
$env:STARGATE_EXTRA_ROOTS = "C:/Repo/aloradatabase,C:/Repo/alora-central-documentation,C:/Repo/alora-plus-ui,C:/Alora/Repository/aloraclassic"
$env:STARGATE_CODE_PROFILE = "alora"
npm run cli -- discover   # copy exact repo paths — never invent nested paths under StarGate
npm run cli -- index C:\Repo\alora-plus
npm run cli -- search --specialist code --query Patient --repo C:\Repo\alora-plus
```

Index order: `alora-plus` (code+text, profile `alora`) → optional `aloradatabase` with `--specialistIds code,text,db` → docs / UI / `aloraclassic` as separate units (default text/code). Each unit owns its own `<unit>/.StarGate-SDD/index.sqlite`. Setup with `--workspace` / `--extra-roots` seeds `text-exclude.json` for known basenames (`aloradatabase`, `aloraclassic`) when missing — see §5.4. Index prints throttled progress on **stderr**.

### 4.3 Reload MCP

After any MCP JSON edit or `dist/` rebuild:

- VS Code: **Developer: Reload Window**
- Trust project MCP when prompted
- If using Claude Code: open a **new** chat so tools reload

### 4.4 Secondary clients (brief)

| Client | Config file | Key |
|--------|-------------|-----|
| Claude Code | ticket `.mcp.json` (with `--workspace`) or `<target>/.mcp.json` | `mcpServers` |
| Cursor | `<target>/.cursor/mcp.json` or `%USERPROFILE%\.cursor\mcp.json` | `mcpServers` |

```powershell
npm run cli -- setup --yes --quick --clients claude-code --target C:\Repos\MyRepo --force
npm run cli -- init --yes --client cursor --source C:\Repo\StarGate-SDD --target C:\Repos\MyRepo
```

### 4.5 Smoke: discover → index → search

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_WORKSPACE_ROOT = "C:\Repos\MyRepo"

npm run cli -- discover
# expect hasIndex: false (no sqlite yet)

npm run cli -- status
# empty / not-ready counts are fine before first index

npm run cli -- index C:\Repos\MyRepo --full

npm run cli -- discover
# expect hasIndex: true and indexPath under <repo>/.StarGate-SDD/

npm run cli -- list --limit 20
# expect indexed file paths from file_state (what’s indexed)
```

Then smoke lexical search via `npm run cli -- search --query <symbol> --specialist code` or MCP `stargate_search`.

Discover does **not** create sqlite. Indexes appear only after an index run.

---

## 5. Index a target repo from scratch

One SQLite per unit:

```text
<repo>/.StarGate-SDD/index.sqlite
```

### 5.1 Default specialists (`code` + `text`)

Omit `specialistIds` for normal operator use (always indexes `text` + applicable `code`):

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_WORKSPACE_ROOT = "C:\Repos\MyRepo"
# Alora MVC5 / C# enrichers when targeting alora-plus:
$env:STARGATE_CODE_PROFILE = "alora"

npm run cli -- index C:\Repos\MyRepo --full
# later: incremental (omit --full)
npm run cli -- index C:\Repos\MyRepo
```

Via MCP: `stargate_index` with `resumeEmbeddings: false` (product cut — do not drain embeddings). Prefer incremental after the first full index.

### 5.2 Opt-in `db` specialist (ADR-0035)

`db` is **not** in the default list. Pass it explicitly when indexing an SSDT / schema unit (e.g. `aloradatabase`):

```powershell
npm run cli -- index C:\Repo\aloradatabase --full --specialistIds code,text,db
```

MCP: `specialistIds: ["code","text","db"]`. After a server rebuild that added the `db` enum, **reload MCP** or search/`tools/list` may show a stale schema.

Optional offline FK catalog (never live SQL from the indexer):

```text
<repo>/.StarGate-SDD/db-catalog.json
```

See [`../../tools/db-catalog/README.md`](../../tools/db-catalog/README.md).

### 5.3 Satellite mounts (AloraBP / AloraDL) — parent DB only

Mounts put classic satellites into the **parent** sqlite via `<parent>/.StarGate-SDD/mounts.json`. They are **not** companion units.

**Never** mount `aloradatabase` / dbo under `alora-plus`. Plus mounts = satellites such as AloraBP + AloraDL only. Index `aloradatabase` as its **own** unit with `--specialistIds` including `db`.

Example (operator paths — adjust):

```json
{
  "walkRoots": [
    { "id": "AloraBP", "path": "D:/Compartida/MisRepos/aloraclassic/AloraBP" },
    { "id": "AloraDL", "path": "D:/Compartida/MisRepos/aloraclassic/AloraDL" }
  ],
  "excludePathPrefixes": ["Deploy", "Alora"]
}
```

Then index the **parent**:

```powershell
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
npm run cli -- index C:\Repo\alora-plus --full
```

Details: [`satellite-mounts.md`](./satellite-mounts.md). Operator smoke: [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md).

When indexing **aloraclassic as its own companion unit** (EXTRA_ROOTS) instead of mounting satellites into plus, put `Alora` / `Deploy` in that unit’s `text-exclude.json` — see §5.4. Do not confuse the two mechanisms.
### 5.4 Companion units + path excludes (`text-exclude.json`)

Companions from §4.2 are separate index units. Sticky CSV on the app MCP env (example):

```json
"STARGATE_EXTRA_ROOTS": "C:/Repo/aloradatabase,C:/Repo/alora-central-documentation,C:/Repo/alora-plus-ui,C:/Alora/Repository/aloraclassic"
```

```powershell
# DB unit — own sqlite; opt-in db specialist
npm run cli -- index C:\Repo\aloradatabase --full --specialistIds code,text,db

# Classic companion — own sqlite (after excludes below)
npm run cli -- index C:\Alora\Repository\aloraclassic --full
```

#### Path excludes (per unit)

Supported mechanism: `<repo>/.StarGate-SDD/text-exclude.json` — repo-relative `pathPrefixes`. Despite the filename, the same prefixes hard-skip **text and code** collect (and ranking / re-index purge). There is no separate “code-only” exclude file. Mount walk excludes use `mounts.json` `excludePathPrefixes` instead (§5.3) and apply only to satellite paths in the **parent** index.

Built-in junk segments always apply (merged with the per-repo file): `.vs`, `.vscode`, `.cursor`, `.git`, `.idea`, `node_modules`, `bin`, `obj` — path-segment match anywhere (e.g. `Project/bin/Debug`). Auto-applying `.gitignore` is deferred.

**Setup auto-seed (known Alora basenames):** when `setup` runs with `--workspace` or `--extra-roots` (default ON; opt out `--no-seed-defaults`), it matches each companion / target **folder basename** (case-insensitive) and writes missing stubs only — never invents `mounts.json`, never touches the ticket `"."` folder, never overwrites without `--force-defaults`.

| Basename | Seeded file | Notes |
|----------|-------------|--------|
| `aloradatabase` | `text-exclude.json` (Scripts/Snapshots prefixes below) | Log: `Seeded text-exclude for aloradatabase → …` |
| `aloraclassic` | `text-exclude.json` (`Alora`, `Deploy`) | Log: `Seeded text-exclude for aloraclassic → …` |
| `alora-plus` | none | Profile via `STARGATE_CODE_PROFILE=alora` only |
| `alora-plus-ui` / `alora-central-documentation` | none | No clear default stub |
| unknown / ticket `.` | none | Skipped |

**aloraclassic** — skip `Alora\` and `Deploy\` under that unit only (adjust absolute classic root to your machine):

`C:\Alora\Repository\aloraclassic\.StarGate-SDD\text-exclude.json`

```json
{
  "pathPrefixes": [
    "Alora",
    "Deploy"
  ]
}
```

Those prefixes match paths relative to the aloraclassic root (e.g. `Alora/...`, `Deploy/...`). They do **not** affect `alora-plus` or other companions. Re-index that unit after editing.

**aloradatabase** — skip SSDT Scripts / Snapshots noise under that unit only:

`C:\Repo\aloradatabase\.StarGate-SDD\text-exclude.json`

```json
{
  "pathPrefixes": [
    "Alora Databases/Scripts",
    "Alora Databases/Snapshots",
    "AloraDictionary/AloraDictionary/Scripts",
    "WebGlobal/Scripts"
  ]
}
```

Prefixes are repo-relative (forward slashes preferred; backslashes also work). Matching is case-insensitive prefix: exact path or `prefix/…`. Parent `AloraDictionary/AloraDictionary/Scripts` already covers `Scripts/Scripts_Post_Deploy` — no separate entry needed. After editing, re-index that unit (`index` or `index --full`); excluded paths are omitted from the walk and purged from the sqlite like deleted files.

Generic / StarGate-repo example:

```json
{
  "pathPrefixes": [
    "docs/Archive"
  ]
}
```

alora-plus Grunt noise example (`C:\Repo\alora-plus\.StarGate-SDD\text-exclude.json`):

```json
{
  "pathPrefixes": [
    "AloraWebApp.WebUI/Scripts/site.js",
    "AloraWebApp.WebUI/Scripts/site.min.js",
    "AloraWebApp.WebUI/Scripts/site-basic.js",
    "AloraWebApp.WebUI/Scripts/site-basic.min.js",
    "AloraWebApp.WebUI/Content/site.css",
    "AloraWebApp.WebUI/Content/site.min.css",
    "AloraWebApp.WebUI/Scripts/templates/js"
  ]
}
```

Re-index after editing excludes.
### 5.5 Cross-repo neighbors (brief)

With plus + db companion indexed:

- App call sites (`calls-sql*`) and EF `maps-to-table` edges can resolve to companion `xref:…` artifacts via `stargate_neighbors`.
- Always pass the correct `repo` for the artifact’s unit. Mounts share the parent repo path; companions are separate `repo` values from discover.

---

## 6. MCP tools operators should use

| Tool | Role |
|------|------|
| `stargate_discover` | Repos, indexes, inferred specialists, mount metadata on parent |
| `stargate_index` | Lexical index; default code+text; opt-in `db`; `resumeEmbeddings: false` |
| `stargate_search` | Vertical lexical search — `specialist`: `code` \| `text` \| `db`; pass `repo` when multi-unit |
| `stargate_grep` | Raw FTS (no query translate) |
| `stargate_neighbors` | Graph neighbors (`direction` out\|in\|both; `hops` 1–3) |
| `stargate_status` | Lexical readiness + durable index job |

Confirm the listed surface with `npm run cli -- tools` (§3) before fighting IDE UI.

**Not part of install:** `stargate_answer`, messIA, semantic/hybrid modes, Ollama. See [`../messia-api-contract.md`](../messia-api-contract.md) (deferred stub).

Playbook: discover → index (if needed) → search → neighbors (optional) → status.

---

## 7. Verification checklist

| Step | Pass criteria |
|------|----------------|
| **Tools** | `npm run cli -- tools` lists the six operator tools |
| **Discover** | Target (and companions) appear; paths match disk; `hasIndex` flips after index |
| **Index** | Completes (`completed` job); `<repo>/.StarGate-SDD/index.sqlite` exists |
| **Search** | Lexical hit for a known symbol/file (`specialist` code or text; `db` after db index) |
| **Neighbors** | Known artifact `id` returns edges (`direction: in` or `out`) |
| **Status** | `lexicalReady` / healthy job state; no need for provider/embedding health |

CLI sketch:

```powershell
npm run cli -- tools
npm run cli -- discover
npm run cli -- index C:\Repos\MyRepo --full
npm run cli -- status
```

MCP: same sequence with tools; copy `repo` from discover into search/neighbors.

Full human sign-off phases: [`zero-to-operator-test.md`](./zero-to-operator-test.md).

---

## 8. Troubleshooting

| Symptom | Fix |
|---------|-----|
| Wrong / empty discover | Set `STARGATE_WORKSPACE_ROOT` to the target; reload MCP; do not rely on tool cwd alone |
| MCP tools missing / stale enums (no `db`) | Rebuild `dist/`, reload VS Code window / new Claude Code chat; confirm with `npm run cli -- tools` |
| IDE “Sessions” empty | Wrong place — use `npm run cli -- tools` or MCP tools/list after Reload Window |
| `repo_required` | Multiple units — pass exact `repo` from discover |
| `repo_unknown` | Invented or nested path — copy a listed unit path |
| Bad `STARGATE_EXTRA_ROOTS` on new PC | Edit MCP JSON or re-setup with `--extra-roots` for paths that exist here |
| Mounts missing | Confirm `mounts.json` on **parent**; index parent, not the satellite alone |
| dbo under plus | Remove dbo from plus `mounts.json`; index `aloradatabase` as its own unit |
| Windows path JSON | Use forward slashes in MCP JSON (`C:/Repo/...`) |
| `better-sqlite3` ABI mismatch | Same Node for terminal and IDE; `npm ci` + rebuild; `npm run cli -- doctor` |
| Doctor `mcp-config` FAIL after uninstall | Expected until §4 setup |
| Unreadable `~\.cursor\mcp.json` | Soft-skipped; does not block VS Code — fix/rename Cursor file if needed |
| Index interrupted | Expected if IDE closed mid-run; next MCP boot or `index --resume` continues lexical work |
| Indexing tries Ollama | Pass `resumeEmbeddings: false` on MCP index |
| Empty lexical search | Confirm index finished, correct `specialist`/`repo`, and `STARGATE_CODE_PROFILE=alora` for Alora code when needed |
| VS Code wrong key | Project Copilot / Agent config needs `servers`, not `mcpServers` |

### Clean retry

Stop MCP clients first. From the **StarGate checkout** (not the target):

```powershell
cd C:\Repo\StarGate-SDD

# Dry run
.\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -WhatIf

# Target MCP/index wipe
.\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -Force

# Fuller wipe (user-profile MCP + npx/global package hints)
.\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -RemoveGlobal -RemoveNpxCache -Force
```

- Does **not** delete the StarGate source checkout.
- PowerShell: pass only named parameters — no stray positional args (e.g. a typo like `… stargatesdd 4 …` will fail oddly).
- Wrapper: [`uninstall-clean-slate.ps1`](./uninstall-clean-slate.ps1).
- Then re-run §3–§4 (`npm ci` → `build` → `doctor` → `setup` → Reload Window).

---

## 9. Copy-paste agent prompt (typical Alora workspace)

Paste into an IDE agent after StarGate is built (`npm ci` + `npm run build` in the StarGate checkout):

```text
Open the typical Alora multi-root ticket workspace (folders: ".", alora-central-documentation, aloradatabase, alora-plus, alora-plus-ui, aloraclassic — relative to the .code-workspace file). From the StarGate-SDD checkout run setup with --target pointing at alora-plus, --clients vscode,claude-code, and --workspace <path-to.code-workspace> (or --extra-roots CSV of absolute companions). Setup excludes the ticket "." folder from EXTRA_ROOTS by default, dual-writes project MCP (`.vscode/mcp.json` + `.mcp.json`) into both --target and the directory containing the .code-workspace file (same STARGATE_WORKSPACE_ROOT=target env; opt out --no-workspace-mcp), writes STARGATE_CODE_PROFILE=alora when --target is alora-plus (override with --code-profile), and seeds missing text-exclude.json for known companions (aloraclassic: ["Alora","Deploy"]; aloradatabase: Scripts/Snapshots prefixes) — opt out with --no-seed-defaults; overwrite with --force-defaults. Run doctor, tools, discover, then index units (alora-plus with profile alora; aloradatabase with specialistIds code,text,db; other companions as needed). Smoke with `npm run cli -- search`. Do not treat the ticket "." folder as --target. Do not put aloradatabase/dbo into alora-plus mounts.json.
```

---

## 10. Related

- Package overview: [`../../README.md`](../../README.md)
- Session handoff: [`../CONTINUITY.md`](../CONTINUITY.md)
- Smoke / sign-off: [`zero-to-operator-test.md`](./zero-to-operator-test.md)
- Mounts: [`satellite-mounts.md`](./satellite-mounts.md), [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md)
- Code enrichers: [`code-enrichers.md`](./code-enrichers.md)
- Index roots design: [`../design/index-unit-roots.md`](../design/index-unit-roots.md)
- Deferred messIA boundary: [`../messia-api-contract.md`](../messia-api-contract.md)
