# Zero-to-operator test guide

Install StarGate-SDD once as a **tool**, register its stdio MCP server **once** in the client (Cursor standard), then open and index a **separate target repository**. Runtime code under `src/` is the source of truth.

Examples use PowerShell on Windows. Use forward slashes inside JSON.

**Distribution:** Phase 1 of [ADR-0017](../adr/0017-operator-distribution-npx-init.md) makes the package packable (`npx stargate-sdd` → MCP). Registry publish and `init` are still pending — until then use the source install below (or `npm pack` + local install).

## Recommended layout (KISS)

| Role | Example path | Open in Cursor? |
|------|----------------|-----------------|
| StarGate tool checkout | `C:\Tools\StarGate-SDD` | No (keep it closed) |
| Repo under test | `C:\Repos\MyRepo` or `C:\Repo\alora-plus` | Yes |

Do not open the tool and the target in the same workspace. That mixes discovery paths and makes it unclear what you are validating.

## 1. Prerequisites

- Git
- Node.js 20+ (same `node` for install, CLI, and Cursor — `better-sqlite3` is native)
- npm
- An MCP client that can launch a local stdio process (Cursor)

Optional later: Ollama (embeddings / translate), messIA (`stargate_answer`). Lexical smoke needs neither.

```powershell
git --version
node --version
npm --version
(Get-Command node).Source
```

## 2. Install the tool (once per machine)

```powershell
New-Item -ItemType Directory -Force -Path C:\Tools | Out-Null
Set-Location C:\Tools
git clone --branch develop https://github.com/LivTech-Alora/stargatesdd.git StarGate-SDD
Set-Location C:\Tools\StarGate-SDD
git branch --show-current
npm ci
npm run build
npm test
```

Expected:

- branch is `develop`
- `dist\adapters\mcp\server.js` exists
- tests pass

Optional local pack check (no registry): `npm run pack:smoke`.

There is no `postinstall` and no automatic Cursor registration. `npm start` / default `stargate-sdd` runs the stdio MCP server (quiet terminal is normal; let Cursor launch it).

## 3. Register the MCP server (once per machine)

Cursor does not auto-discover local stdio servers. Add one server entry, then reload MCP.

**Global (recommended for operators):**

```text
%USERPROFILE%\.cursor\mcp.json
```

Example: `C:\Users\<you>\.cursor\mcp.json`

**Or project-only** (on the *target* repo, not the tool): `<target>\.cursor\mcp.json`

### Source checkout (current operator path)

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "node",
      "args": [
        "C:/Tools/StarGate-SDD/dist/adapters/mcp/server.js"
      ],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Repos/MyRepo"
      }
    }
  }
}
```

### Packed / published package (ADR-0017 target)

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "npx",
      "args": ["-y", "stargate-sdd"],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Repos/MyRepo"
      }
    }
  }
}
```

`npx -y stargate-sdd` with no extra args starts the MCP server. Explicit aliases: `stargate-sdd mcp` or the `stargate-sdd-mcp` bin.

Rules:

1. Source `args` point at the **tool** build output; `npx` uses the package bin instead.
2. `STARGATE_WORKSPACE_ROOT` points at the **target** you will open and index.
3. If Cursor cannot find `node`/`npx`, set `"command"` to the absolute path from `(Get-Command node).Source` or `(Get-Command npx).Source`.
4. Do not set Ollama/messIA env vars for the first lexical smoke.

UI check: **Customize → MCPs** → `stargate-sdd` connected. On failure: **Output → MCP Logs**.

### Discovery is not installation

`stargate_discover` lists repository candidates under the workspace root. It does not edit client config or create an index. Indexes appear only after `stargate_index`.

## 4. Open the target and smoke-test

1. Open `C:\Repos\MyRepo` alone in Cursor (not the StarGate tool folder).
2. Confirm MCP `stargate-sdd` is connected.
3. Call tools in order (arguments are JSON objects).

### 4.1 Discover

```json
{}
```

Expected: `ok: true` and the target path with `hasIndex` / specialists.

### 4.2 Index (lexical only)

```json
{
  "repos": ["C:/Repos/MyRepo"],
  "specialistIds": ["code", "text"],
  "resumeEmbeddings": false
}
```

Expected: completed index at `C:\Repos\MyRepo\.StarGate-SDD\index.sqlite`.

### 4.3 Status

```json
{}
```

Expected: `lexicalReady: true`. Red Ollama/messIA health is OK for lexical-only.

### 4.4 Search / grep / neighbors

```json
{
  "query": "your search terms",
  "specialist": "code",
  "repo": "C:/Repos/MyRepo",
  "mode": "lexical",
  "limit": 10
}
```

```json
{
  "repos": ["C:/Repos/MyRepo"],
  "query": "exact token",
  "limit": 10
}
```

```json
{
  "repoPath": "C:/Repos/MyRepo",
  "artifactId": "<id from stargate_search>",
  "limit": 20
}
```

Pass `repo` whenever discovery returns more than one repository. StarGate never silently searches across repos.

### 4.5 Optional answer

Only if `MESSIA_BASE_URL` is configured:

```json
{
  "query": "How does X work?",
  "specialist": "code",
  "repo": "C:/Repos/MyRepo",
  "mode": "lexical",
  "limit": 5,
  "task": "synthesize"
}
```

## 5. Executable surfaces (reference)

| Surface | How | Purpose |
|---------|-----|---------|
| MCP server | Cursor launches `node …/server.js` or `npx -y stargate-sdd` | Seven tools (search, grep, …) |
| CLI | `stargate-sdd discover \| index \| status` (or `npm run cli -- …`) | Ops only; no search/grep/answer |

Workspace root resolution order:

1. tool argument `workspaceRoot` (MCP)
2. `STARGATE_WORKSPACE_ROOT`
3. server process cwd

## 6. The seven MCP tools

| Tool | Operator purpose |
|------|------------------|
| `stargate_discover` | List repository candidates, indexes, inferred specialists |
| `stargate_index` | Incremental or full per-repo index |
| `stargate_status` | Readiness, counts, queues, provider health |
| `stargate_search` | Vertical specialist search (`lexical` / `semantic` / `hybrid`) |
| `stargate_grep` | Raw FTS; never translates the query |
| `stargate_neighbors` | Graph edges for one code artifact ID |
| `stargate_answer` | Vertical retrieval + messIA synthesis |

`stargate_search` and `stargate_answer` require `specialist` (`code` or `text`). Multi-repo discovery also requires `repo`.

## 7. Embeddings-off behavior

Production MCP/CLI entrypoints do not map `STARGATE_EMBEDDINGS_ENABLED`. For lexical-only tests:

1. pass `"resumeEmbeddings": false` on every `stargate_index`
2. pass `"mode": "lexical"` on search (and answer, if used)

Pending embedding queue rows after an index are expected; they do not mean embeddings ran. Omitting `resumeEmbeddings: false` will try Ollama and record failures.

## 8. Validate `alora-plus` from general to particular

Index `C:\Repo\alora-plus` only. Do not open or index `aloradatabase`.

### 8.1 Confirm the target is clean

```powershell
Set-Location C:\Repo\alora-plus
git status --short
```

### 8.2 Select the Alora profile

Update MCP env and reload the server:

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "node",
      "args": [
        "C:/Tools/StarGate-SDD/dist/adapters/mcp/server.js"
      ],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Repo/alora-plus",
        "STARGATE_CODE_PROFILE": "alora"
      }
    }
  }
}
```

Open **only** `C:\Repo\alora-plus` in Cursor. The `alora` profile stays on the `code` specialist (JS/TS/TSX, C#, VB.NET, Razor, XML + Alora enricher). There is no `db` specialist in the MCP schema.

### 8.3 Discover → index → status

`stargate_discover` with `{}`.

Incremental index:

```json
{
  "repos": ["C:/Repo/alora-plus"],
  "specialistIds": ["code", "text"],
  "resumeEmbeddings": false
}
```

Full rebuild only when intentionally resetting enrichment:

```json
{
  "repos": ["C:/Repo/alora-plus"],
  "specialistIds": ["code", "text"],
  "full": true,
  "resumeEmbeddings": false
}
```

`stargate_status` with `{}` → `lexicalReady: true` for `alora-plus`.

### 8.4 Lexical search and grep

Use representative terms from the product (controllers, services, Ninject bindings, SQL call-sites, Razor/JS actions). Always `"mode": "lexical"` and explicit `"repo": "C:/Repo/alora-plus"`.

Grep for exact tokens (never translated):

```json
{
  "repos": ["C:/Repo/alora-plus"],
  "query": "exact identifier",
  "limit": 20
}
```

### 8.5 Neighbors

Pick an artifact `id` from search. Optionally filter `relation` (for example MVC5 / SQL / Ninject / JS-action relations owned by that artifact). Empty neighbors are valid when no edges exist.

### 8.6 Incremental re-index

Run the same non-full `stargate_index` again with `resumeEmbeddings: false`. Expect a quick pass when nothing is dirty; dirty paths should replace edges and reconcile artifacts for those files only.

## 9. What gets written on disk

Per repository:

```text
<repo>/.StarGate-SDD/index.sqlite
<repo>/.StarGate-SDD/manifest.json
```

SQLite may also create `-wal` / `-shm` while the process is open.

At workspace level:

```text
<workspace>/.StarGate-SDD/telemetry.sqlite
<workspace>/.StarGate-SDD/translate-cache.sqlite
```

Full reset (stop MCP first):

```powershell
$target = "C:\Repo\alora-plus\.StarGate-SDD"
Resolve-Path $target
Remove-Item -LiteralPath $target -Recurse -Force
```

## 10. Troubleshooting

### `node` is not found

Fix `PATH` or put the absolute Node path in MCP `"command"`. Restart Cursor after changing the environment.

### `better-sqlite3` ABI / `NODE_MODULE_VERSION` mismatch

Same Node major for terminal and Cursor, then:

```powershell
Set-Location C:\Tools\StarGate-SDD
Remove-Item -LiteralPath node_modules -Recurse -Force
npm ci
npm run build
npm test
```

### Runtime SQL asset missing

Run `npm run build` (not `tsc` alone).

### MCP server exits immediately

Run the configured `node …\server.js` once in PowerShell to see startup errors, then stop it. Confirm the file exists and JSON paths use forward slashes.

### Search returns `repo_required`

Zero or multiple repos discovered. Pass explicit `repo` (and `workspaceRoot` if needed), or narrow `STARGATE_WORKSPACE_ROOT`.

### Indexing attempts Ollama

Missing `"resumeEmbeddings": false`. Retry with that flag and lexical search mode.

### Lexical search empty

Check `lexicalReady`, explicit `repo`, `specialistIds: ["code"]`, and that `STARGATE_CODE_PROFILE=alora` was set before the MCP process started.

### Neighbors empty

Use the exact search `id`, same `repoPath`, and a relation that artifact owns — or omit `relation` once.

### Provider health red

Expected without Ollama/messIA on the lexical path.

## Related

- Package overview: [`../../README.md`](../../README.md)
- Pending distribution DX: [ADR-0017](../adr/0017-operator-distribution-npx-init.md)
- Later: MCP roots / multi-folder units — [ADR-0016](../adr/0016-mcp-roots-multi-folder-index-units.md)
