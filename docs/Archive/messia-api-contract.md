# messIA API contract for StarGate-SDD

**Status:** Archived (2026-07-31). Forward-looking HTTP boundary for deferred messIA / embeddings / `stargate_answer`. **Not required for StarGate install or the lexical+graph product cut.** Live pointer: [`../messia-api-contract.md`](../messia-api-contract.md).

This document specifies the HTTP endpoints messIA **should expose** so StarGate-SDD can swap direct Ollama embedding calls for messIA-managed embeddings and keep generation on a single provider chain. It is a forward-looking contract — messIA may not implement every endpoint today.

## Design principles

1. **StarGate owns retrieval** — indexes live in `<repo>/.StarGate-SDD/index.sqlite`; messIA never reads them.
2. **Embeddings are synchronous batch HTTP** — no webhooks in the retrieval path.
3. **Generation is opt-in** — only `stargate_answer` calls messIA after local retrieval.
4. **Telemetry is split** — StarGate stores retrieval/MCP metrics locally; messIA keeps generation history.

## Adapter mapping

| StarGate port | v1 default | Future messIA adapter |
|---------------|------------|------------------------|
| `OllamaEmbeddingProvider` | `POST {ollama}/api/embeddings` | `MessiaEmbeddingProvider` → `POST /api/v1/embeddings` |
| `MessiaGenerationProvider` | `POST /api/process` | Same + optional `POST /api/v1/flow/stargate-answer/run` |
| Health checks | Ollama `/api/tags`, messIA `/api/status` | Unified `/api/status` |

---

## 1. Health and configuration

### `GET /api/status`

Returns provider readiness for clients.

**Response 200**

```json
{
  "success": true,
  "activeProvider": "ollama",
  "model": "llama3.2",
  "baseUrl": "http://127.0.0.1:11434",
  "ready": true
}
```

**Errors**

| Code | Meaning |
|------|---------|
| 503 | No provider available |

### `GET /api/settings` (read-only for clients)

Returns non-secret configuration: provider chain, Ollama base URL, model aliases.

**Response 200**

```json
{
  "providers": ["ollama", "mistral"],
  "ollama": { "baseUrl": "http://127.0.0.1:11434" },
  "models": { "embed": "nomic-embed-text", "chat": "llama3.2" }
}
```

---

## 2. Embeddings (new — primary future adapter target)

### `POST /api/v1/embeddings`

OpenAI-compatible semantics: batch document or query embeddings in one request.

**Request**

```json
{
  "texts": ["path/to/file.ts\nfunction foo() {}", "another chunk"],
  "kind": "document",
  "model": "nomic-embed-text",
  "provider": "ollama"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `texts` | `string[]` | yes | 1–128 texts (recommended batch limit) |
| `kind` | `"document"` \| `"query"` | yes | Affects prefix/normalization if provider supports it |
| `model` | `string` | no | Override default embedding model |
| `provider` | `string` | no | Force provider in messIA chain |

**Response 200**

```json
{
  "success": true,
  "model": "nomic-embed-text",
  "dim": 768,
  "embeddings": [[0.01, -0.02, "..."]],
  "usage": { "tokens": 120, "latencyMs": 45 }
}
```

**Errors**

| HTTP | Code | StarGate behavior |
|------|------|-------------------|
| 503 | `PROVIDER_UNAVAILABLE` | Keep embedding queue `pending`; retry on next index/resume |
| 422 | `DIMENSION_MISMATCH` | Surface `EmbeddingSpaceMismatchError`; require vector rebuild |
| 400 | `INVALID_BATCH` | Fail batch; increment attempt counter per artifact |
| 504 | `TIMEOUT` | Treat as 503 (pending) |

**Contract rules**

- Synchronous request/response only — no webhook callback.
- All vectors in a batch share the same `model` and `dim`.
- Idempotent for identical `(texts, model, kind)` within TTL (optional server cache).
- Recommended timeout: 60s batch, 10s single query.

---

## 3. Generation (existing — formalized for StarGate)

### `POST /api/process`

Primary synthesis endpoint used by `stargate_answer`.

**Request**

```json
{
  "text": "How does helloWorld work?",
  "task": "synthesize",
  "options": {
    "stream": false,
    "provider": "ollama",
    "model": "llama3.2"
  }
}
```

StarGate sends **bounded retrieval context** in the prompt body (never full repo dumps):

```
Context:
[1] src/math.ts — helloWorld
export function helloWorld(): string { ... }

Question:
How does helloWorld work?
```

**Response 200**

```json
{
  "success": true,
  "result": "helloWorld returns the string 'hello'.",
  "metadata": {
    "provider": "ollama",
    "model": "llama3.2",
    "stats": {
      "latencyMs": 820,
      "usage": { "promptTokens": 400, "completionTokens": 32 },
      "trace": "optional-trace-id"
    }
  }
}
```

### `POST /api/v1/flow/stargate-answer/run` (optional dedicated flow)

Same request/response shape as `/api/process` but routed through a named flow module for StarGate-specific prompting and guardrails.

**Headers**

| Header | Purpose |
|--------|---------|
| `X-Correlation-Id` | Join StarGate telemetry with messIA `logTransaction()` rows |

**Streaming**

When `options.stream === true`, respond with `text/event-stream` chunks; StarGate v1 uses `stream: false`.

**Errors**

| HTTP | Code |
|------|------|
| 503 | Provider chain exhausted |
| 400 | Empty or oversized prompt |

---

## 4. Optional telemetry ingest (future)

### `POST /api/v1/telemetry/events`

Append-only batch export for cross-service analytics. **Not required for StarGate v1.**

**Request**

```json
{
  "source": "stargate-sdd",
  "events": [
    {
      "type": "answer",
      "ts": "2026-07-23T12:00:00.000Z",
      "correlationId": "uuid",
      "payload": { "queryHash": "abc", "retrievalLatencyMs": 12 }
    }
  ]
}
```

**Response 202**

```json
{ "success": true, "accepted": 1 }
```

StarGate remains authoritative for retrieval telemetry at `<workspace>/.StarGate-SDD/telemetry.sqlite`.

---

## 5. Explicit non-goals

- messIA does **not** own StarGate indexes or execute retrieval over repo SQLite files.
- No webhook-based search/retrieval path.
- No replacement of StarGate's local Q&A telemetry store.
- No collection registry — StarGate discovers per-repo `.StarGate-SDD` indexes only.

---

## 6. Error code reference

| Code | HTTP | Description |
|------|------|-------------|
| `PROVIDER_UNAVAILABLE` | 503 | Upstream LLM/embed provider down |
| `DIMENSION_MISMATCH` | 422 | Model/dim incompatible with index space |
| `INVALID_BATCH` | 400 | Batch size or payload invalid |
| `TIMEOUT` | 504 | Provider exceeded deadline |
| `PROMPT_TOO_LARGE` | 413 | Context exceeds server limit |

---

## 7. Idempotency and retries

- **Embeddings**: StarGate retries `pending` rows on startup/index; messIA should tolerate duplicate batches (same text → same vector).
- **Generation**: Not idempotent; StarGate passes `X-Correlation-Id` for audit only.
- **Retry guidance**: 503/504 → exponential backoff, max 3 attempts per batch; 422 → stop and require reindex.

---

## 8. JSON schema snippets

### EmbeddingRequest

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["texts", "kind"],
  "properties": {
    "texts": { "type": "array", "items": { "type": "string" }, "minItems": 1, "maxItems": 128 },
    "kind": { "enum": ["document", "query"] },
    "model": { "type": "string" },
    "provider": { "type": "string" }
  }
}
```

### GenerationRequest

```json
{
  "type": "object",
  "required": ["text"],
  "properties": {
    "text": { "type": "string", "maxLength": 100000 },
    "task": { "enum": ["synthesize", "correct", "translate"] },
    "options": {
      "type": "object",
      "properties": {
        "stream": { "type": "boolean" },
        "provider": { "type": "string" },
        "model": { "type": "string" }
      }
    }
  }
}
```

---

## 9. Research baseline (messIA today)

| Capability | Status in messIA |
|------------|------------------|
| `POST /api/process` | Implemented |
| `POST /api/v1/flow/:name/run` | Implemented |
| `GET /api/status`, `/api/settings` | Implemented |
| `GET /api/history` | Generation history (SQLite) |
| `GET/POST /api/v1/telemetry` | Eval JSON file (100 entries cap) |
| `POST /api/v1/embeddings` | **Not implemented** |
| StarGate event ingest | **Not implemented** |

StarGate v1 uses Ollama directly for embeddings and messIA for generation where configured.
