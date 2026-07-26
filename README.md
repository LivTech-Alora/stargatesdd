# StarGate-SDD v1

Standalone per-repository indexing and token-first hybrid retrieval for AI coding agents.

StarGate-SDD stores indexes at `<repo>/.StarGate-SDD/index.sqlite` (one DB per repo, no global collections) and exposes a lean MCP stdio surface with seven tools. It does **not** depend on skills-graph at runtime.

## Clean workspace

Open this package alone (no skills-graph / multi-root clutter):

- Open [`StarGate-SDD.code-workspace`](./StarGate-SDD.code-workspace), or open the `C:\Repo\StarGate-SDD` folder by itself.
- Session handoff: [`docs/CONTINUITY.md`](./docs/CONTINUITY.md)

## Requirements

- Node.js 20+
- Optional: [Ollama](https://ollama.com/) for embeddings (`nomic-embed-text` by default) and optional TranslateGemma query normalize
- Optional: messIA for `stargate_answer` generation (`MESSIA_BASE_URL`)

## Setup

```bash
cd C:\Repo\StarGate-SDD
npm install
npm run build
npm test
```

## MCP configuration (Cursor / Claude Desktop)

Add to your MCP config:

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "node",
      "args": ["C:/Repo/StarGate-SDD/dist/adapters/mcp/server.js"],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/path/to/your/workspace",
        "OLLAMA_BASE_URL": "http://127.0.0.1:11434",
        "MESSIA_BASE_URL": "http://127.0.0.1:3000"
      }
    }
  }
}
```

Development (without build):

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "npx",
      "args": ["tsx", "C:/Repo/StarGate-SDD/src/adapters/mcp/server.ts"],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/path/to/your/workspace"
      }
    }
  }
}
```

## MCP tools

| Tool | Purpose |
|------|---------|
| `stargate_discover` | Find repos, indexes, inferred specialists |
| `stargate_index` | Incremental/full index + resumable embeddings; deletes stale paths |
| `stargate_search` | Vertical specialist search (`query` + `specialist` required; pass `repo` when multiple repos; modes: lexical/semantic/hybrid) |
| `stargate_grep` | Raw FTS file/line search (no query translation) |
| `stargate_neighbors` | Code symbol graph neighbors |
| `stargate_status` | Index coverage, embedding queue, provider health |
| `stargate_answer` | Vertical retrieval + messIA synthesis (same `specialist`/`repo` contract as search) |

## CLI

```bash
npm run cli -- discover
npm run cli -- index
npm run cli -- status
```

## Architecture

- **Domain ports**: `EmbeddingProvider` (Ollama), `GenerationProvider` (messIA), specialists/`RetrievalEngine` (StarGate), `QueryNormalizer`, `TelemetrySink`
- **Specialists**: Code (structural parsing, optional in-repo enrichers, ranked search), Text (FTS snippets + ranked search)
- **Storage**: per-repo SQLite; workspace telemetry and translate cache under `<workspace>/.StarGate-SDD/`
- **Retrieval**: BM25/FTS first, optional semantic + RRF fusion; no silent cross-repo fan-out

Documentation index: [`docs/README.md`](docs/README.md). Start-to-finish operator validation: [`docs/guides/zero-to-operator-test.md`](docs/guides/zero-to-operator-test.md). Code enricher guide: [`docs/guides/code-enrichers.md`](docs/guides/code-enrichers.md). Active messIA contract: [`docs/messia-api-contract.md`](docs/messia-api-contract.md). Implemented ADRs: [`docs/Archive/adr/`](docs/Archive/adr/).

## Run MCP server

```bash
npm start
# or
node dist/adapters/mcp/server.js
```

Communicates over stdio (JSON-RPC). Do not run interactively in a terminal without an MCP client.

## Historical note

Early remake research lived outside this package. A non-normative research copy is archived at [`docs/Archive/architecture-start-point-research.md`](docs/Archive/architecture-start-point-research.md). StarGate-SDD is independent; there are no runtime imports from that research tree.
