# StarGate-SDD v1

Standalone per-repository indexing and token-first **lexical** retrieval (+ code graph neighbors) for AI coding agents.

StarGate-SDD stores indexes at `<repo>/.StarGate-SDD/index.sqlite` (one DB per repo, no global collections) and exposes a lean MCP stdio surface with **six** tools. It does **not** depend on skills-graph at runtime.

## Clean workspace

Open this package alone (no skills-graph / multi-root clutter):

- Open [`StarGate-SDD.code-workspace`](./StarGate-SDD.code-workspace), or open the package folder by itself.
- Session handoff: [`docs/CONTINUITY.md`](./docs/CONTINUITY.md)

## Requirements

- Node.js 20+ (same `node` for install, `npx`, and your MCP client — `better-sqlite3` is native)
- **Beta:** lexical text/code search needs neither Ollama nor messIA
- Optional later (**DEFER**): [Ollama](https://ollama.com/) for embeddings (`nomic-embed-text` by default) and optional TranslateGemma query normalize
- Optional later (**DEFER**): messIA for `stargate_answer` generation (`MESSIA_BASE_URL`) — **unlisted** from MCP after ADR-0025

## Quick start (operators)

**VS Code host + Claude Code extension first** — preferred path once the package is on npm (see [publish checklist](./docs/guides/publish-npm.md) — **first publish may still be pending**):

```powershell
# In the target repo (not a tool clone)
npx -y stargate-sdd setup --yes --clients claude-code
npx -y stargate-sdd doctor
```

Or paste this into the target repo `.mcp.json`:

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

Reload MCP in VS Code (**Developer: Reload Window** or restart Claude Code / MCP). Trust project MCP when prompted. Open **only** the target repo. Then: discover → index (`resumeEmbeddings: false`) → search.

Full walkthrough: [`docs/guides/install-from-scratch.md`](./docs/guides/install-from-scratch.md). Smoke / sign-off: [`docs/guides/zero-to-operator-test.md`](./docs/guides/zero-to-operator-test.md) ([§4.0b](./docs/guides/zero-to-operator-test.md#40b-human-sign-off--claude-code-vs-code-plugin)).

`stargate-sdd setup` is the preferred onboarding wizard ([ADR-0018](./docs/Archive/adr/0018-interactive-setup-multi-client-mcp.md)); `init` remains the explicit low-level writer for Cursor/Copilot. Client priority: [ADR-0023](./docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md).

Until the package is published, use a local pack (`npm pack` / `npm run pack:smoke`) or the source fallback below with `init --source`.

### Cursor / Copilot (secondary)

```powershell
# Cursor project .cursor/mcp.json:
npx -y stargate-sdd init --yes --client cursor
# optional user-profile Cursor config:
# npx -y stargate-sdd init --yes --global
# Copilot / VS Code Agent (.vscode/mcp.json, servers key):
npx -y stargate-sdd init --yes --client vscode
```

Project `.cursor/mcp.json` (Cursor) uses `mcpServers`; `.vscode/mcp.json` (Copilot) uses `servers` — see [MCP configuration](#mcp-configuration) below.

## Setup (developers / contributors)

Install the **tool** checkout once; keep it out of the MCP client workspace under test.

```bash
# Example tool location
cd C:\Tools\StarGate-SDD
npm ci
npm run build
npm test
npm run pack:smoke
```

Register MCP from a built checkout:

```powershell
npx --yes stargate-sdd init --yes --client vscode --source C:\Tools\StarGate-SDD --target C:\Repos\MyRepo
# or hand-edit mcp.json with node …/dist/adapters/mcp/server.js
```

Publisher steps: [`docs/guides/publish-npm.md`](./docs/guides/publish-npm.md). Distribution ADR: [ADR-0017](./docs/Archive/adr/0017-operator-distribution-npx-init.md).

## MCP configuration

One-time client registration. No `postinstall` mutates editor config.

**Default (published / packed):** `npx -y stargate-sdd`

### VS Code (primary)

Project file: `<target>/.vscode/mcp.json` with **`servers`** key:

```json
{
  "servers": {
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

Or: `npx -y stargate-sdd init --yes --client vscode`

### Cursor / Claude Desktop (secondary)

Uses **`mcpServers`** key — project `.cursor/mcp.json` or user `%USERPROFILE%\.cursor\mcp.json`:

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

Or: `npx -y stargate-sdd init --yes` (default client is Cursor; prefer `stargate-sdd setup` per [ADR-0018](./docs/Archive/adr/0018-interactive-setup-multi-client-mcp.md)).

### Source fallback

```json
{
  "servers": {
    "stargate-sdd": {
      "command": "node",
      "args": ["C:/Tools/StarGate-SDD/dist/adapters/mcp/server.js"],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Repos/MyRepo"
      }
    }
  }
}
```

(Cursor/Claude: same block under `mcpServers` instead of `servers`.)

Development without build:

```json
{
  "servers": {
    "stargate-sdd": {
      "command": "npx",
      "args": ["tsx", "C:/Tools/StarGate-SDD/src/adapters/mcp/server.ts"],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Repos/MyRepo"
      }
    }
  }
}
```

Optional later (**DEFER**): `OLLAMA_BASE_URL`, `MESSIA_BASE_URL`. Profile: `STARGATE_CODE_PROFILE=alora`.

Sticky companion repos (no per-call `extraRoots`): `setup` / `init` write `STARGATE_EXTRA_ROOTS` when a multi-folder `.code-workspace` is present (or via `--extra-roots` CSV). Prefer CSV of absolute paths:

```json
"env": {
  "STARGATE_WORKSPACE_ROOT": "C:/Repo/StarGate-SDD",
  "STARGATE_EXTRA_ROOTS": "C:/Repo/alora-plus"
}
```

CSV example: `"C:/Repo/alora-plus,C:/Repo/other"`. Paths merge with MCP roots and optional tool `extraRoots` (see [`docs/design/index-unit-roots.md`](./docs/design/index-unit-roots.md)).

When `<epic>/.StarGate-SDD/discovery.json` is present, that file **is** the unit set (ADR-0053). `setup --from-discovery-config` derives the `stargate-sdd` MCP block, mounts, and exclude seeds. Without it, the Alora table / `.code-workspace` companion detection above is unchanged. Precedence: [`docs/guides/configuration-precedence.md`](./docs/guides/configuration-precedence.md). VS Code + Claude Code first (project `.mcp.json`); Cursor secondary.

```powershell
# Auto-detect companions from StarGate-SDD.code-workspace (alora-plus):
npm run cli -- setup --yes --quick --clients claude-code --force
# Or explicit:
npm run cli -- init --yes --client cursor --force --extra-roots C:/Repo/alora-plus
```

## MCP tools

| Tool | Purpose |
|------|---------|
| `stargate_discover` | Find repos, indexes, inferred specialists |
| `stargate_index` | Incremental/full **lexical** index (+ optional embeddings queue — **DEFER** investment); deletes stale paths |
| `stargate_search` | Vertical specialist **lexical** search (`query` + `specialist` required; pass `repo` when multiple repos; optional `detail: "lean"\|"full"`, default **lean**; mode = lexical only after ADR-0025) |
| `stargate_grep` | Raw FTS file/line search (no query translation); optional `detail: "lean"\|"full"`, default **lean** |
| `stargate_neighbors` | Code symbol graph neighbors; optional `detail: "lean"\|"full"`, default **lean** |
| `stargate_status` | Lexical readiness, durable index job (product cut — no provider/embedding health probes) |

`stargate_answer` is **unlisted** from MCP `tools/list` (ADR-0025) — messIA synthesis **DEFER**. Application code may remain for a later re-enable.

## CLI

```bash
stargate-sdd                 # MCP stdio (default; same as `mcp`)
stargate-sdd init --yes --client vscode   # project .vscode/mcp.json (preferred)
stargate-sdd init --yes      # project .cursor/mcp.json (Cursor default until ADR-0018)
stargate-sdd init --yes --global          # user-profile %USERPROFILE%\.cursor\mcp.json (+ backup)
stargate-sdd init --yes --source <toolRoot>
stargate-sdd setup --yes --auto-index ask # MCP onboarding + persist auto-index policy
stargate-sdd doctor
stargate-sdd discover | index | index --resume | status
stargate-sdd workspace plan <file|dir>              # list units + policy (no writes)
stargate-sdd workspace sync [--yes] <file|dir>      # index missing lexical text per policy
stargate-sdd workspace enable <off|ask|missing-text> [--user] [path]
```

From a checkout: `npm start`, `npm run cli -- …`. Install: [`docs/guides/install-from-scratch.md`](docs/guides/install-from-scratch.md). Post-install workspace ops: [`docs/guides/zero-to-operator-test.md`](docs/guides/zero-to-operator-test.md#post-install-workspace-cli-adr-0019).

### Uninstall / clean slate (Windows)

Shipped as [`tools/uninstall.ps1`](./tools/uninstall.ps1). Removes `.StarGate-SDD/`, the `stargate-sdd` MCP entry from project configs (`.vscode/mcp.json`, `.cursor/mcp.json`, `.mcp.json`), optional global Cursor profile, `STARGATE_*` env vars, and optional npx cache. Other MCP servers are preserved. If you run it from the package `tools/` folder without `-TargetRepo`, it warns and prompts for the indexed repo path (use `-Force` to skip the prompt).

```powershell
.\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -WhatIf
.\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo -RemoveGlobal -RemoveNpxCache
# after npm install in the target repo:
.\node_modules\stargate-sdd\tools\uninstall.ps1 -TargetRepo C:\Repos\MyRepo
```

## Architecture

- **Domain ports**: specialists/`RetrievalEngine` (StarGate); optional (**DEFER**) `EmbeddingProvider` (Ollama), `GenerationProvider` (messIA), `QueryNormalizer`; `TelemetrySink`
- **Specialists**: Code (structural parsing, optional in-repo enrichers, ranked search), Text (FTS snippets + ranked search)
- **Storage**: per-repo SQLite; workspace telemetry and translate cache under `<workspace>/.StarGate-SDD/`
- **Retrieval (product cut):** BM25/FTS **lexical** only on the MCP path; optional semantic + RRF fusion **DEFER**; no silent cross-repo fan-out

Documentation index: [`docs/README.md`](docs/README.md). **Install from scratch:** [`docs/guides/install-from-scratch.md`](docs/guides/install-from-scratch.md). Smoke: [`docs/guides/zero-to-operator-test.md`](docs/guides/zero-to-operator-test.md). Code enricher guide: [`docs/guides/code-enrichers.md`](docs/guides/code-enrichers.md). Deferred messIA stub: [`docs/messia-api-contract.md`](docs/messia-api-contract.md). Implemented ADRs: [`docs/Archive/adr/`](docs/Archive/adr/).

## Historical note

Early remake research lived outside this package. A non-normative research copy is archived at [`docs/Archive/architecture-start-point-research.md`](docs/Archive/architecture-start-point-research.md). StarGate-SDD is independent; there are no runtime imports from that research tree.
