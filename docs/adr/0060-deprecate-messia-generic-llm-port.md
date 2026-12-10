# ADR-0060 — Deprecate messIA; generic LLM API port is version 2

**Status:** Pending
**Date:** 2026-11-14
**Architect: DEFER — generic LLM API port is v2; messIA is permanently deprecated; lexical product cut stays the operator surface.**

## Objective

Stop treating messIA as the future answer or LLM backend. Leave the existing answer scaffold wired, dormant, and named as a provider-agnostic LLM port that version 2 will implement. The operator surface stays the six lexical and graph tools.

## Context

### Evidence

- ADR-0025 unlists `stargate_answer`. CallTool rejects it with a product-cut error and does not generate.
- Composition still constructs a `GenerationProvider` and passes it to `AnswerUseCase`. That class was a messIA HTTP client (`POST /api/process`). The old base-URL env name is retired.
- An unwired embedding class called messIA `POST /api/v1/embeddings`. Composition always builds the Ollama embedder. Embeddings stay deferred.
- The operator approved this decision on 2026-11-14: deprecate messIA forever; keep the scaffold; do not implement provider clients or provider tests.

### Assumptions

- Version 2 will speak HTTP to any LLM provider (Anthropic, OpenAI, or another HTTP LLM API) behind one port.
- Lexical search, grep, and graph neighbors remain the operator product until an explicit version-2 decision.

### Decision drivers

- Leaving the class named and implemented as a messIA client would keep messIA as the future backend.
- Deleting `AnswerUseCase` or the generation port would drop the scaffold version 2 is supposed to fill.
- Shipping a real client or a provider test would pull LLM work into the lexical product cut.

## Decision

1. messIA is permanently deprecated. StarGate-SDD will not add a messIA client, contract, or environment variable.
2. The wired generation scaffold is `GenericLlmGenerationPort`. `generate` and `healthCheck` fail closed. They do not perform HTTP.
3. Generation config uses provider id `generic` and an unused `llmBaseUrl`. The only env name for that URL is `STARGATE_LLM_BASE_URL`. The port does not call it. The retired messIA env name is not read.
4. `stargate_answer` stays unlisted. CallTool still returns the ADR-0025 product-cut error and does not call the port.
5. The unwired remote embedding adapter fails closed. It is not a messIA client and not the version-2 LLM port. Ollama embeddings stay deferred and still wired.
6. The live contract stub is [`docs/llm-provider-port.md`](../llm-provider-port.md). [`docs/messia-api-contract.md`](../messia-api-contract.md) only records the deprecation.
7. Version 2 owns real provider clients and any test that contacts a provider. This ADR does not.

## Non-goals

- Calling Anthropic, OpenAI, messIA, or any other live LLM API
- Provider integration tests, or a unit suite that pretends the version-2 connection works
- Listing `stargate_answer` or adding an MCP tool
- Semantic or hybrid search, QueryNormalizer investment, embedding-queue work, npm publish
- Deleting `AnswerUseCase`, the generation port, or the six-tool operator surface
- Codegraph aliases

## Phases

- [x] Phase 1 — Retarget the dormant scaffold and live docs: generic port wired and fail-closed; messIA is not described as a future backend; six operator tools unchanged; no provider HTTP. Verified 2026-11-14: `tsc --noEmit` and focused unit tests (mcp-tools, cli-tools, status-index-job-hint) passed.
- [x] Phase 2 — Search the live tree for hardcoded messia / messIA / MESSIA identifiers in code, tests, config, scripts, and live docs, and clean leftover product wiring (env vars, class names, URLs, and comments that treat messIA as the future backend). Keep short deprecation records. Dormant base URL name is `STARGATE_LLM_BASE_URL` / `llmBaseUrl`. Verified 2026-11-14: live `src/`, `test/`, and `scripts/` have no product-wiring identifiers left; the port still fail-closes.
- [ ] Phase 3 — Version 2 only: provider-agnostic HTTP client and the tests that belong with it. Do not start during the lexical product cut. `STARGATE_LLM_BASE_URL` stays unused until this phase. Parked 2026-12-10: reopens when StarGate version 2 is approved.

## Exit criteria

- [x] Live docs and the wired scaffold do not present messIA as the future generation backend
- [x] `GenericLlmGenerationPort` is what composition constructs; `generate` / `healthCheck` fail closed with no network call
- [x] `stargate_answer` stays unlisted and product-cut rejected; operator tools remain discover, index, search, grep, neighbors, status
- [x] No live provider client and no provider integration tests
- [x] Live tree searched for hardcoded messia / messIA / MESSIA identifiers in code, tests, config, scripts, and live docs. Leftover product wiring cleaned. Deprecation records may remain. Dormant base URL env is `STARGATE_LLM_BASE_URL`.
- [ ] Phase 3 stays open. This ADR stays Pending until a version-2 decision implements the real client.

## Pending decisions and gaps

### Core pending

- Version 2 chooses the HTTP shape, authentication, and which providers the generic port accepts. Not decided. Not this product cut.

### Open questions

- None for the lexical product cut.

### Nice-to-have

- None.

## Next-session prompt

1. **Starting state** — ADR-0060 is Pending. Phases 1 and 2 are done (scaffold retargeted; live-tree messIA product-wiring cleanup done; dormant URL env is `STARGATE_LLM_BASE_URL` and is not called). Phase 3 is not started. Six MCP tools. messIA is permanently deprecated. Lexical product-cut queue is unchanged (0048 operator test, 0053 Phase 3, 0049 VSIX, 0054/0055 when asked).
2. **Session objective** — Do not implement an LLM client. Continue the lexical operator queue. Do not list `stargate_answer`. Do not reintroduce a messIA base-URL env name.
3. **Core pending** / **Open questions** / **Nice-to-have** — Core pending: version-2 generic HTTP client (do not start). Open questions: none for the product cut. Nice-to-have: none.
4. **Exit criteria** — This ADR stays Pending until version 2 implements Phase 3. The product cut does not depend on it. No provider calls and no provider tests in the meantime.
