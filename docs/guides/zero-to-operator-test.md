# Zero-to-operator test guide

This guide installs StarGate-SDD from source, registers its stdio MCP server, and validates it from package health to the Alora-specific lexical path. Runtime code under `src/` is the source of truth.

Examples use PowerShell on Windows. Replace paths with your local paths and use forward slashes inside JSON.

## 1. Prerequisites

- Git.
- Node.js 20 or newer. `package.json` declares `node >=20`; it does not pin an npm version.
- npm (included with standard Node.js distributions).
- An MCP client that can launch a local stdio process.
- Optional only:
  - Ollama for semantic embeddings. The default model is `nomic-embed-text`.
  - messIA for `stargate_answer`.

The lexical-only procedure does not require Ollama, messIA, a database specialist, or `aloradatabase`.

Verify the required tools:

```powershell
git --version
node --version
npm --version
```

Use the same Node executable for installation, tests, CLI runs, and the MCP client. This matters because `better-sqlite3` is a native module.

## 2. Clone and install

```powershell
Set-Location C:\Repo
git clone --branch develop https://github.com/LivTech-Alora/stargatesdd.git StarGate-SDD
Set-Location C:\Repo\StarGate-SDD
git branch --show-current
npm ci
```

Expected:

- the branch is `develop`;
- `npm ci` completes using `package-lock.json`;
- `node_modules\` is created.

Use `npm install` instead of `npm ci` only when intentionally updating dependency resolution. There is no package `postinstall` script and no StarGate installer runs during npm installation.

## 3. Build and test the package

```powershell
npm run build
npm test
```

`npm run build` runs TypeScript compilation and copies the SQLite runtime SQL assets into `dist/`. `npm test` runs Vitest once. For local test development, `npm run test:watch` runs Vitest in watch mode.

Expected:

- `dist/adapters/mcp/server.js` exists after the build;
- the build exits with code 0;
- all tests pass.

The development server command is `npm run dev`; it runs `src/adapters/mcp/server.ts` with `tsx`. Prefer the built server for operator validation.

## 4. Understand the executable surfaces

### MCP server

The production stdio entrypoint is:

```powershell
node C:\Repo\StarGate-SDD\dist\adapters\mcp\server.js
```

Equivalent package command, when the current directory is the StarGate-SDD checkout:

```powershell
npm start
```

The process speaks JSON-RPC over stdin/stdout. A quiet terminal is not an interactive prompt; normally let the MCP client launch it.

### CLI

The built CLI intentionally exposes only three commands:

```powershell
npm run cli -- discover
npm run cli -- index [repoPath]
npm run cli -- status
```

Its complete usage is `stargate-sdd <discover|index|status> [repoPath]`. Search, grep, neighbors, and answer are MCP/application surfaces, not CLI commands.

The CLI and MCP choose a workspace root in this order:

1. a request's `workspaceRoot` (MCP only);
2. `STARGATE_WORKSPACE_ROOT`;
3. the server process working directory.

Search and answer also accept an explicit `repo`. Pass it whenever discovery returns more than one repository; StarGate never silently searches across repositories.

## 5. Register the MCP server

StarGate does not install or register itself in Cursor or another MCP client. Add it manually to the client's MCP configuration, then reload/restart the client MCP server.

For Cursor, add this server object through Cursor's MCP configuration UI or the `mcpServers` object used by your Cursor installation:

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "node",
      "args": [
        "C:/Repo/StarGate-SDD/dist/adapters/mcp/server.js"
      ],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Repo/StarGate-SDD"
      }
    }
  }
}
```

The same `mcpServers` server object can be used by clients that support this stdio configuration shape, including Claude Desktop. Client-specific config file locations are intentionally not assumed here.

If the client cannot find Node, replace `"node"` with the absolute path returned by:

```powershell
(Get-Command node).Source
```

Do not configure Ollama or messIA for the initial lexical smoke test.

### Installation versus discovery

There is no automatic install, client registration, workspace registration command, or dynamic external plugin installation in the current code.

`stargate_discover` is automatic **repository discovery**, not installation. It:

- treats the selected workspace root as a repository candidate;
- scans below it for nested `.git` repositories, up to the implemented depth limit;
- accepts optional `extraRoots`;
- reports whether each repository already has an index and which specialists are inferred.

Discovery does not edit client configuration or create an index. Index creation occurs only when `stargate_index` runs.

## 6. Know the seven MCP tools

| Tool | Operator purpose |
|------|------------------|
| `stargate_discover` | List repository candidates, existing indexes, and inferred specialists. |
| `stargate_index` | Build an incremental or full per-repository index. |
| `stargate_status` | Report index readiness, counts, queues, and provider health. |
| `stargate_search` | Search one specialist in one repository using lexical, semantic, or hybrid mode. |
| `stargate_grep` | Search raw indexed file/line text through FTS; it never translates the query. |
| `stargate_neighbors` | Return graph edges for one code artifact ID. |
| `stargate_answer` | Retrieve vertically, then ask messIA to synthesize an answer. |

`stargate_search` and `stargate_answer` require `specialist` (`code` or `text`). When multiple repositories are discovered, they also require `repo`.

## 7. First MCP smoke test

Run these calls through the MCP client in order. The JSON shown is the tool argument object.

### 7.1 Discover

Call `stargate_discover`:

```json
{}
```

Expected: `ok: true`; the StarGate-SDD checkout appears with a normalized path, `hasIndex`, and scored `code`/`text` specialists.

### 7.2 Index without processing embeddings

Call `stargate_index`:

```json
{
  "repos": ["C:/Repo/StarGate-SDD"],
  "specialistIds": ["code", "text"],
  "resumeEmbeddings": false
}
```

Expected: a completed result, nonzero files/artifacts on the first run, and an index at `C:\Repo\StarGate-SDD\.StarGate-SDD\index.sqlite`.

### 7.3 Check status

Call `stargate_status`:

```json
{}
```

Expected: the repository is `lexicalReady: true`. `semanticReady: false`, pending embeddings, and unavailable Ollama/messIA health are acceptable in this lexical-only test. Status performs provider health checks even when the providers are not needed.

### 7.4 Lexical specialist search

Call `stargate_search`:

```json
{
  "query": "loadConfig workspaceRoot",
  "specialist": "code",
  "repo": "C:/Repo/StarGate-SDD",
  "mode": "lexical",
  "limit": 10
}
```

Expected: `ok: true`, `mode: "lexical"`, and ranked code artifacts. Save a result `id` for the neighbors call.

### 7.5 Raw grep

Call `stargate_grep`:

```json
{
  "repos": ["C:/Repo/StarGate-SDD"],
  "query": "STARGATE_WORKSPACE_ROOT",
  "limit": 10
}
```

Expected: raw file/line hits. Grep is lexical-only and bypasses query normalization/translation.

### 7.6 Graph neighbors

Call `stargate_neighbors`, replacing the ID:

```json
{
  "repoPath": "C:/Repo/StarGate-SDD",
  "artifactId": "<id from stargate_search>",
  "limit": 20
}
```

Expected: `ok: true`. An empty `neighbors` array is valid for an artifact with no persisted edges; choose a class/function result with relationships to test a nonempty graph.

### 7.7 Optional answer

Skip this step unless a working messIA provider is configured with `MESSIA_BASE_URL`.

Call `stargate_answer`:

```json
{
  "query": "How is the workspace root resolved?",
  "specialist": "code",
  "repo": "C:/Repo/StarGate-SDD",
  "mode": "lexical",
  "limit": 5,
  "task": "synthesize"
}
```

Expected with messIA available: an answer plus the retrieved hits and generation metadata. Without messIA, provider failure is expected; this does not invalidate indexing or lexical retrieval.

## 8. Embeddings-off behavior

The configuration schema has `embeddings.enabled`, and its default is `true`. However, the current production CLI/MCP entrypoints do not load a configuration file and do not map an environment variable to this setting. In particular, `STARGATE_EMBEDDINGS_ENABLED` is not a supported variable.

For MCP operator tests, reliably avoid embedding work by applying both rules:

1. pass `"resumeEmbeddings": false` on every `stargate_index` call;
2. pass `"mode": "lexical"` on every search (and answer, if used).

The first rule skips the embedding queue processor for that index operation. Artifact writes still enqueue pending embedding IDs, so status may show a nonzero pending count. That is expected and does not mean embeddings ran. The second rule prevents query embedding calls.

Strict process-level `embeddings.enabled: false` is currently available only to code that composes StarGate with a parsed `StarGateConfig`; it is not a global MCP operator setting. Do not infer strict disablement merely because Ollama is absent: omitting `resumeEmbeddings: false` would attempt the provider and record failures.

## 9. Validate `alora-plus` from general to particular

This procedure indexes `C:\Repo\alora-plus` itself. It does not discover, open, join, or index `aloradatabase`.

### 9.1 Confirm the target is clean

```powershell
Set-Location C:\Repo\alora-plus
git status --short
```

Record the output. The procedure does not require an edit to source files.

### 9.2 Select the Alora profile

Update the MCP server configuration and reload/restart it:

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "node",
      "args": [
        "C:/Repo/StarGate-SDD/dist/adapters/mcp/server.js"
      ],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Repo/alora-plus",
        "STARGATE_CODE_PROFILE": "alora"
      }
    }
  }
}
```

The `alora` profile enables JavaScript, TypeScript, TSX, C#, VB.NET, Razor, and XML parsing plus the in-repository Alora enricher. It remains the `code` specialist; there is no `db` specialist in the MCP schema.

Do not set the workspace root to `C:/Repo` for this test. A broad root can discover unrelated repositories and requires more explicit routing.

### 9.3 Discover only the intended target

Call `stargate_discover`:

```json
{}
```

Expected: `C:/Repo/alora-plus` is present and the `code` specialist is inferred. Inspect the result before indexing. If unrelated repositories appear, continue to pass `repos`/`repo` explicitly.

### 9.4 Build the lexical code index

For a fresh or ordinary incremental index, call `stargate_index`:

```json
{
  "repos": ["C:/Repo/alora-plus"],
  "specialistIds": ["code"],
  "resumeEmbeddings": false
}
```

Use `"full": true` only when intentionally replacing/reconciling all code artifacts, such as after changing the profile or enricher implementation:

```json
{
  "repos": ["C:/Repo/alora-plus"],
  "specialistIds": ["code"],
  "full": true,
  "resumeEmbeddings": false
}
```

Expected: status `completed`, `embeddingsDone: 0`, and `embeddingsFailed: 0`. Pending IDs are expected. Large repositories can take time; do not interrupt the client while the call is active.

### 9.5 Verify general readiness

Call `stargate_status` with `{}`.

Pass criteria:

- the `alora-plus` repository has an index version and `lastIndexed`;
- file and artifact counts are nonzero;
- `code` appears in `specialists`;
- `lexicalReady` is true;
- `semanticReady` may be false;
- provider-unavailable messages are informational for this path.

### 9.6 Verify broad lexical retrieval

Call `stargate_search` with representative terms:

```json
{
  "query": "CommandSolver PRC_GET_OASIS",
  "specialist": "code",
  "repo": "C:/Repo/alora-plus",
  "mode": "lexical",
  "limit": 20
}
```

Repeat with project-relevant controller, Ninject binding, and JavaScript action names. Verify that each hit path belongs to `alora-plus`, the result has `rankChannel: "lexical"`, and names/snippets are plausible.

### 9.7 Compare raw source hits

Call `stargate_grep`:

```json
{
  "repos": ["C:/Repo/alora-plus"],
  "query": "PRC_GET_OASIS",
  "limit": 20
}
```

Compare grep file/line hits with specialist results. Different counts are normal: grep returns raw text snippets, while search ranks parsed code artifacts.

### 9.8 Inspect Alora relationships

Choose an artifact ID from a relevant lexical search and call `stargate_neighbors`. Test these relation filters separately:

```json
{
  "repoPath": "C:/Repo/alora-plus",
  "artifactId": "<controller or action artifact id>",
  "relation": "exposes-endpoint",
  "limit": 50
}
```

```json
{
  "repoPath": "C:/Repo/alora-plus",
  "artifactId": "<SQL caller artifact id>",
  "relation": "calls-sql-strong",
  "limit": 50
}
```

```json
{
  "repoPath": "C:/Repo/alora-plus",
  "artifactId": "<binding artifact id>",
  "relation": "interface-binding",
  "limit": 50
}
```

```json
{
  "repoPath": "C:/Repo/alora-plus",
  "artifactId": "<JavaScript caller artifact id>",
  "relation": "calls-action",
  "limit": 50
}
```

Expected: representative endpoint, strong SQL, Ninject binding, and JavaScript action edges where the selected source artifact has that relation. Empty results for one ID mean “no matching edge for this source artifact,” not necessarily an indexing failure; search for a more specific source symbol and retry.

Spot-check precision:

- `calls-sql-strong` should represent strong `PRC_*`/`FN_*` evidence;
- constraint-like names such as `FK_*` or `PK_*` should not be treated as strong SQL calls;
- routes/actions and bindings should correspond to plausible source declarations;
- paths must remain inside `alora-plus`.

### 9.9 Verify the incremental no-change path

Run the same non-full `stargate_index` call again with `resumeEmbeddings: false`.

Expected for an unchanged checkout: the repository is visited, but parsed/written counts should be zero or otherwise reflect only real filesystem changes. Re-run:

```powershell
Set-Location C:\Repo\alora-plus
git status --short
```

Its source-change output should match the starting state. Generated `.StarGate-SDD\` files are expected; they may appear as untracked when the target repository does not ignore them. Do not commit them.

## 10. Generated files and reset

Per repository, indexing creates:

```text
<repo>/.StarGate-SDD/index.sqlite
<repo>/.StarGate-SDD/manifest.json
```

SQLite may also create temporary `-wal` and `-shm` files while the process is open.

At workspace level, normal operation can create:

```text
<workspace>/.StarGate-SDD/telemetry.sqlite
<workspace>/.StarGate-SDD/translate-cache.sqlite
```

The translation cache is used only when query translation is enabled. Telemetry is enabled by default. When the workspace root and repository are the same path, these files share one `.StarGate-SDD` directory.

To reset a target completely:

1. stop/reload the MCP server so SQLite handles are closed;
2. verify the exact target path;
3. remove only that target's generated directory.

```powershell
$target = "C:\Repo\alora-plus\.StarGate-SDD"
Resolve-Path $target
Remove-Item -LiteralPath $target -Recurse -Force
```

Do not delete a parent workspace directory by mistake. A full reset removes the index, manifest, queues, embeddings, telemetry, and translation cache stored in that directory. The next index is fresh. Prefer ordinary incremental indexing when a reset is not required.

## 11. Troubleshooting

### `node` is not found

Install Node.js 20+ or fix `PATH`. Confirm `(Get-Command node).Source`, then use that absolute executable in the MCP configuration. Restart the client after changing its environment.

### `better-sqlite3` reports an ABI or `NODE_MODULE_VERSION` mismatch

The native binary was installed/built for a different Node runtime. Ensure the terminal and MCP client launch the same Node major version, then reinstall under that runtime:

```powershell
Set-Location C:\Repo\StarGate-SDD
Remove-Item -LiteralPath node_modules -Recurse -Force
npm ci
npm run build
npm test
```

Do not point the MCP client at an unrelated bundled Node executable.

### Runtime SQL asset is missing

Run `npm run build`, not `tsc` alone. The package build copies `schema.sql` and `telemetry-schema.sql` into `dist`.

### MCP server exits immediately

Run the exact configured command once in PowerShell to expose startup errors, then stop it; stdio has no interactive UI. Check that the built entrypoint exists and that all JSON paths use valid escaping/forward slashes.

### Search returns `repo_required`

Discovery found zero or multiple repositories. Pass both the intended `workspaceRoot` and explicit `repo`, or narrow `STARGATE_WORKSPACE_ROOT`.

### Indexing attempts Ollama

The index call omitted `"resumeEmbeddings": false`. Stop the operation, repeat with that flag, and use lexical search mode. Pending queue entries are harmless in the lexical-only path.

### Lexical search is empty

Check `stargate_status` for `lexicalReady`, confirm the explicit `repo` path, confirm that the index used `specialistIds: ["code"]`, and verify the Alora profile was present in the MCP server environment before the process started. Rebuild/reload the server after configuration changes.

### Neighbors are empty

Use the exact artifact `id` returned by `stargate_search`, the same absolute `repoPath`, and a relation owned by that source artifact. Remove the `relation` filter once to inspect all available edges.

### Provider health is red

Unavailable Ollama and messIA are expected for lexical-only validation. They matter only for semantic/hybrid embedding work or `stargate_answer`, respectively.
