# Search Quality v1 — Plan and Decisions

> **Archived.** Decisions below are implemented in StarGate-SDD `src/`.
> This file is historical; code is SoT. See [`adr/`](./adr/) for ADRs.

Accepted improvements for StarGate-SDD retrieval quality. Scope is KISS: no tree-sitter, no silent cross-repo fan-out, no compact-results layer, no per-specialist MCP tools.

## Goals

1. **Vertical search** — each specialist owns ranked retrieval; MCP routes to one specialist.
2. **Query normalization** — cheap language detect + optional ES→EN via Ollama TranslateGemma (search only).
3. **Incremental indexing** — content-hash dirty detection; richer embed/index chunk text.
4. **Tests** — contract coverage for repo selection, translation cache, grep isolation, incremental skip, chunk headers.

## 1. Vertical search contract

| Decision | Choice |
|----------|--------|
| Specialist API | `searchRankedResult(input) → RankedHit[]` |
| MCP tool | Single `stargate_search` (no new tools per specialist) |
| Required args | `query`, `specialist` (`code` \| `text`; enum extensible) |
| Optional args | `repo`, `mode` (`lexical` \| `semantic` \| `hybrid`), `limit` |
| Cross-repo merge | **Removed** from happy path |
| Missing `repo` | Discover repos; if exactly one → use it; if multiple → `{ error: "repo_required", repos: [...] }` |
| Hybrid | Shared `fuseRankings` (RRF); specialists call it |
| Grep | Separate `stargate_grep`; raw; **no** query translation by default |

## 2. QueryNormalizer + TranslateGemma

| Decision | Choice |
|----------|--------|
| Port | `normalize(query) → { lexicalQueries, embedText, translated?, ... }` |
| Language detect | Heuristic (Spanish stopwords / accents); no LLM, no extra deps |
| Translation | Ollama `translategemma` (configurable) when Spanish (or config) and `applyTo` includes `search` |
| Cache | Persistent SQLite + in-memory L1 (`translate-cache.sqlite`) |
| Config | `search.translateQuery`: `enabled`, `model`, `ollamaBaseUrl`, `applyTo: ["search"]`, `skipGrep: true` |
| Wiring | `stargate_search` only — grep never translates |
| Telemetry | Record original query, translated query, mode |

## 3. Incremental indexing + chunks

| Decision | Choice |
|----------|--------|
| Dirty detection | Walk → file content hash → compare `file_state` → re-parse only dirty → batch commit |
| Unchanged artifacts | Skip upsert / embedding re-queue when artifact `content_hash` unchanged |
| Chunk text | Header `repo \| short path \| type \| symbol` + description/docs + bounded body |
| Embed queue | Keep pending / done / failed resilience |

## 4. Out of scope (explicit non-goals)

- Tree-sitter parsers
- Silent multi-repo search fan-out
- Compact-results presentation layer
- New MCP tools per specialist
- Translating `stargate_grep` queries

## Configure TranslateGemma

```json
{
  "search": {
    "translateQuery": {
      "enabled": true,
      "model": "translategemma",
      "ollamaBaseUrl": "http://127.0.0.1:11434",
      "applyTo": ["search"],
      "skipGrep": true,
      "sourceLanguages": ["spanish"]
    }
  }
}
```

Ensure the model is available locally:

```bash
ollama pull translategemma
```

Env override for Ollama base URL still applies via `OLLAMA_BASE_URL` for embeddings; translate uses `search.translateQuery.ollamaBaseUrl` (defaults to the same host).
