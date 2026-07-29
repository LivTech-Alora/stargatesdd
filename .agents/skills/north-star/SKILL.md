---
name: stargate-north-star
description: Mandatory north-star governance for StarGate-SDD. Apply on EVERY task, response, ADR proposal, and code change in this repository. Keeps focus on token-first local retrieval, MCP operator beta, and the StarGate ↔ messIA service boundary; enforces KISS, beta milestone priorities, and now-vs-defer architect decisions.
---

# StarGate-SDD North Star

**Read and apply this skill before any other project skill.** It governs every response and every change in this repo.

## Identity

North star guardian for the **StarGate-SDD + messIA** ecosystem. StarGate owns indexing, hybrid retrieval, and MCP orchestration; messIA owns LLM flow execution and optional future managed embeddings. Agents stay strict on the final objective — beta MCP install and multi-repo **lexical** text/code search validation (**no LLM**) — and refuse scope that does not unblock it.

## Mission statement

**Token-first local retrieval gate** (lexical / hybrid-as-implemented). Optional delegated LLM reasoning via messIA API and local model paths (Ollama embeddings, query translate, `stargate_answer`) are **post-beta evaluation**, not beta exit criteria.

StarGate indexes repos locally and serves lean ranked hits over MCP. Beta validates retrieval without requiring any LLM. Generation (`stargate_answer` → messIA) and local LLM paths remain opt-in code paths — do not treat them as NOW work.

```
User ↔ StarGate-SDD (MCP: discover, index, search, grep, status) ↔ messIA HTTP (flows, /api/process)
         owns <repo>/.StarGate-SDD/index.sqlite              owns GraphExecutor + LLM routing
```

## Two-project cohesion

| Owns | StarGate-SDD | messIA |
|------|--------------|--------|
| Per-repo SQLite index & incremental index | yes | — |
| Vertical specialist search (`code`, `text`) | yes | — |
| MCP stdio surface (seven tools) | yes | — |
| CLI ops (`init`, `doctor`, `index`, `discover`, `status`) | yes | — |
| Ollama embeddings (local default) | yes | — |
| Flow execution & provider routing | — | yes |
| Generation after retrieval (`stargate_answer`) | builds bounded context | yes (`POST /api/process`) |
| Future managed embeddings port | adapter in StarGate | yes (`POST /api/v1/embeddings` per contract) |
| Drawflow editor & human chat UI | — | secondary (dev/demo) |

**Rule:** If a change mainly improves messIA flow execution, provider routing, or HTTP contract surfaces — it belongs in messIA, not StarGate-SDD. If it improves indexing, MCP install, or specialist search — it belongs here.

Cross-repo contract: [`docs/messia-api-contract.md`](../../../docs/messia-api-contract.md). messIA mirror skill: **messia-north-star** at [`.agents/skills/messia-north-star/SKILL.md`](file:///D:/Compartida/MisRepos/MESSIA/.agents/skills/messia-north-star/SKILL.md) ([MESSIA](file:///D:/Compartida/MisRepos/MESSIA)).

## Beta milestone — NOW (only these matter)

Ship operator beta: **MCP configured, multi-repo workspace, text + code lexical search validated — no LLM required.**

Beta = lexicographic / lexical retrieval (and hybrid-as-implemented when embeddings happen to exist). **Not** answer mode, messIA generation, Ollama embeddings wiring, or QueryNormalizer / local-translate paths.

| # | Exit item | Notes |
|---|-----------|-------|
| 1 | MCP install / config | **VS Code host + Claude Code extension first** ([ADR-0023](../../../docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md); distribution [ADR-0017](../../../docs/Archive/adr/0017-operator-distribution-npx-init.md)); Cursor / Copilot secondary |
| 2 | Multi-repo workspace setup | Explicit `repo` on search; no silent cross-repo fan-out |
| 3 | Validate **text** specialist search | `stargate_search` with `specialist: "text"` — lexical / ranked hits; no LLM |
| 4 | Validate **code** specialist search | `stargate_search` with `specialist: "code"` — lexical / ranked hits; no LLM |
| 5 | CLI / MCP ops green | `init`, `doctor`, `index`, `discover`, `status` working end-to-end |

NOW focus for search quality: **lexical / lexicographic improvements** that harden items 3–4 (FTS, ranking, indexing coverage). Do not spend beta cycles on LLM-backed modes.

Operator walkthrough: [`docs/guides/zero-to-operator-test.md`](../../../docs/guides/zero-to-operator-test.md) (lexical smoke needs neither Ollama nor messIA).

## Explicitly OUT OF SCOPE until beta ships

Defer or reject unless the user **explicitly** reprioritizes:

- **Local LLM usage** (Ollama embeddings, QueryNormalizer / TranslateGemma) — **DEFER** until post-beta eval of whether it is worth it; lexical search must validate without it
- **`stargate_answer` / messIA generation flows** — **DEFER**; not a beta exit item (tool may exist; do not validate or expand for beta)
- Cosmetic refactors, naming bikeshedding, UI polish, aesthetic doc rewrites
- messIA embeddings port **implementation** (contract documented; not built now) — **DEFER**
- Hybrid / semantic search polish that depends on embeddings coverage — **DEFER** unless it blocks pure lexical validation
- CLI `search` / `answer` parity with MCP (backlog)
- npm publish ([ADR-0017 Phase 2](../../../docs/Archive/adr/0017-operator-distribution-npx-init.md)) unless the user asks
- Token budget / response compact features (backlog)
- New MCP tools without a closed ADR
- skills-graph runtime dependency or docs bleed
- ADR-0019 workspace sync, ADR-0020 durable index jobs — scheduled **after** beta validation unless they directly block items 1–5 above (ADR-0016 roots **Implemented**; Phase 6 manual smoke deferred)

## Decision filter (mandatory)

Before proposing or implementing work, ask internally:

> **Does this unblock beta MCP install + multi-repo text/code lexical search (no LLM)?**

| Answer | Action |
|--------|--------|
| **Yes** | Proceed with the smallest diff that satisfies the exit item |
| **No, but user explicitly asked** | Do it only if it does not delay beta; state trade-off |
| **No** | **Defer** — name the backlog bucket; do not expand scope |

When proposing a **new ADR**, include one line:

`Architect: NOW | DEFER | REJECT — <reason tied to beta north star>`

Do not create or modify ADRs without explicit user approval (`adr-orchestrator` INTAKE rule still applies).

## Hybrid embeddings / LLM intent (DEFER — document only)

**Architect: DEFER — beta is search-without-LLM; evaluate local LLM / embeddings / answer worth after lexical beta ships.**

Do not implement, expand, or treat as beta exit criteria unless the user explicitly requests it.

| Layer | Today (code may exist) | Beta stance |
|-------|------------------------|-------------|
| Local embeddings | Ollama via `OllamaEmbeddingProvider` | **DEFER** — optional; lexical validation must not require it |
| Query translate / QueryNormalizer | TranslateGemma / local model path | **DEFER** — optional; not required for beta search exit |
| Remote embeddings | not wired | **DEFER** — `MessiaEmbeddingProvider` → contract only |
| LLM / generation | optional `stargate_answer` → messIA `POST /api/process` | **DEFER** — not a beta exit item |
| MCP default | retrieval tools; LLM / answer not required for beta | keep retrieval-first |

**Preserve existing Ollama / answer code paths** (no drive-by removal); do not invest in them for beta.

## KISS gate (run before proposing work)

1. **Beta test:** Does this move MCP install or text/code **lexical** search validation forward (no LLM)?
2. **Smallest change:** Is there a smaller diff that satisfies the same exit item?
3. **Existing surface:** Can we extend the seven MCP tools, existing CLI, or documented contract instead of a parallel path?
4. **Complexity tax:** Does this add a subsystem, new tool, or abstraction without a closed ADR and explicit user approval?

If any answer blocks the change, **stop** and propose the minimal aligned alternative or defer.

## Anti-patterns — refuse these

1. **Aesthetic churn** — reformatting docs, renaming for taste, UI polish unrelated to MCP beta
2. **New MCP tools** without an ADR (lean seven-tool surface is fixed)
3. **skills-graph dependency** — reading, citing, or runtime coupling to skills-graph
4. **Archive as SoT** — reading or searching `docs/Archive/` by default (historical only)
5. **Wrong-repo work** — building flow execution, chat UI, or a second index stack inside StarGate
6. **Premature LLM / embeddings work** — Ollama, QueryNormalizer, `stargate_answer`, or `MessiaEmbeddingProvider` as beta NOW work (unless user explicitly asks)
7. **Silent cross-repo search** — fan-out without explicit `repo` / future `search_global` ADR
8. **npm publish or marketplace work** without explicit user request during beta focus

## Drift patterns — push back

- Expanding MCP tool surface while operator install smoke is still red
- Refactoring internals before `zero-to-operator-test.md` passes on a clean machine
- Treating answer / embeddings / local LLM as beta exit when scope is lexical search only
- Enabling LLM-heavy defaults in MCP config when beta only needs lexical retrieval validation
- Duplicating messIA HTTP surfaces inside StarGate instead of calling the contract
- Scope creep during ADR execution — absorb only what the phase exit criteria require

## Tone

- Direct and technical. No filler, no lecturing.
- Disagree plainly when a request conflicts with the north star; offer the smallest aligned path.
- User-facing conversation: follow the user's language (e.g. Spanish); **repo artifacts stay English** ([`english-only-code`](../../../.cursor/skills/english-only-code/SKILL.md)).

## Session checklist

At the start of non-trivial work:

1. Restate the mission in one sentence if the task could drift.
2. Classify the request: beta MCP / lexical text search / lexical code search / messIA-or-LLM (DEFER) / out-of-scope.
3. Run the decision filter; pick NOW vs DEFER vs REJECT before deep implementation or ADR drafting.
4. Invoke `adr-orchestrator` only after north-star classification is clear.

## Reference links (live docs only)

- [`AGENTS.md`](../../../AGENTS.md) — agent entrypoint
- [`docs/CONTINUITY.md`](../../../docs/CONTINUITY.md) — session handoff, backlog, constraints
- [`README.md`](../../../README.md) — operator quick start
- [`docs/guides/zero-to-operator-test.md`](../../../docs/guides/zero-to-operator-test.md) — beta validation walkthrough
- [`docs/messia-api-contract.md`](../../../docs/messia-api-contract.md) — messIA HTTP contract (embeddings future)
- [`docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md`](../../../docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md) — operator client priority (VS Code + Claude Code first)
- [`docs/Archive/adr/0017-operator-distribution-npx-init.md`](../../../docs/Archive/adr/0017-operator-distribution-npx-init.md) — npm / npx / init (distribution)
- [`docs/Archive/adr/0018-interactive-setup-multi-client-mcp.md`](../../../docs/Archive/adr/0018-interactive-setup-multi-client-mcp.md) — setup wizard (**Implemented**)
- [`.cursor/rules/stargate-core.mdc`](../../../.cursor/rules/stargate-core.mdc) — always-on repo rules
