---
name: stargate-north-star
description: Mandatory north-star governance for StarGate-SDD. Apply on EVERY task, response, ADR proposal, and code change in this repository. Keeps focus on token-first local retrieval and the MCP operator beta; the generic LLM API port is version 2 and deferred; messIA is permanently deprecated. Enforces KISS, beta milestone priorities, and now-vs-defer architect decisions.
---

# StarGate-SDD North Star

**Read and apply this skill before any other project skill.** It governs every response and every change in this repo.

## Identity

North star guardian for the **StarGate-SDD** product cut (lexical + graph). messIA is permanently deprecated ([ADR-0060](../../../docs/adr/0060-deprecate-messia-generic-llm-port.md)). A generic LLM API port is version 2 and stays deferred. Agents stay strict on lexical retrieval and code-graph neighbors; refuse answer/embeddings/LLM-client work and Codegraph API cloning unless the user explicitly reprioritizes that deferred port. Do not bring messIA back.

## Mission statement

**Token-first lexical retrieval + code graph neighbors.** Ollama embeddings, query translate, `stargate_answer`, and the generic LLM API port are **DEFER** — leave the answer scaffold wired and dormant, do not invest or expose them as operator requirements. messIA is permanently deprecated and is not that port.

StarGate indexes repos locally and serves lean ranked hits + neighbor edges over MCP. Internal productive release validates **lexical** search/grep and **graph** neighbors without any LLM.

```
User ↔ StarGate-SDD (MCP: discover, index, search, grep, neighbors, status)
         owns <repo>/.StarGate-SDD/index.sqlite
         answer / embeddings / generic LLM port = DEFER (unlisted / not operator-facing)
         messIA = permanently deprecated (ADR-0060)
```

## Ownership

| Owns | StarGate-SDD now | Version 2 (deferred) |
|------|------------------|----------------------|
| Per-repo SQLite index & incremental index | yes | — |
| Vertical specialist search (`code`, `text`, `db`) | yes | — |
| MCP stdio surface (six tools after ADR-0025) | yes | — |
| CLI ops (`init`, `doctor`, `index`, `discover`, `status`) | yes | — |
| Ollama embeddings (local default) | wired, **DEFER** | — |
| Generation after retrieval (`stargate_answer`) | unlisted; dormant `GenericLlmGenerationPort` | generic HTTP LLM API (any provider) |
| Flow execution, chat UI, a second index stack | out of scope | not in this repo |

**Rule:** Indexing, MCP install, and specialist search belong here. Flow execution, chat UI, and a second index stack do not. When version 2 builds generation, it is a provider-agnostic HTTP port in this repo, not a messIA client.

Contract: [`docs/llm-provider-port.md`](../../../docs/llm-provider-port.md). [`docs/messia-api-contract.md`](../../../docs/messia-api-contract.md) is a deprecation pointer only.

## Product cut — NOW (only these matter)

**Beta exit items 1–5 are done** (MCP install, multi-repo, text/code lexical, ops — VS Code + Claude Code). Current NOW work:

| # | Work | ADR |
|---|------|-----|
| 1 | Lexical-only MCP schema; unlist `stargate_answer` | [0025](../../../docs/Archive/adr/0025-lexical-only-product-cut.md) **Implemented** |
| 2 | alora-plus graph edges + inbound `stargate_neighbors` | [0026](../../../docs/Archive/adr/0026-alora-plus-lexical-graph-relations.md) **Implemented** |

Product-cut ADRs **0025–0026** closed. Do not reopen semantic/hybrid search or list `stargate_answer`. messIA stays permanently deprecated ([ADR-0060](../../../docs/adr/0060-deprecate-messia-generic-llm-port.md)). The generic LLM port stays version 2 **DEFER** unless the user explicitly reprioritizes that port. Follow-ons (explore-lite, impact, template swap) stay **DEFER**.

Operator install: [`docs/guides/install-from-scratch.md`](../../../docs/guides/install-from-scratch.md). Smoke: [`docs/guides/zero-to-operator-test.md`](../../../docs/guides/zero-to-operator-test.md) (lexical smoke needs neither Ollama nor an LLM). Client priority: VS Code + Claude Code first ([ADR-0023](../../../docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md)).

## Explicitly OUT OF SCOPE (product cut)

Defer or reject unless the user **explicitly** reprioritizes:

- **Local LLM** (Ollama embeddings, QueryNormalizer / TranslateGemma) — **DEFER**; leave wired
- **`stargate_answer`** — **DEFER**; unlisted (ADR-0025); dormant generic LLM port; do not delete the handler; do not call a provider
- **Generic LLM API port** — **DEFER** to version 2 ([ADR-0060](../../../docs/adr/0060-deprecate-messia-generic-llm-port.md)). messIA is permanently deprecated
- Hybrid / semantic MCP modes — **remove from operator schema** (0025); do not invest in embeddings coverage
- Codegraph tool aliases / renaming StarGate for 1:1 compatibility — **REJECT**
- ALORA template pipeline swap / dual-run — **DEFER** until graph jobs are good enough
- explore-lite / multi-hop impact — **DEFER** (follow-on after 0026)
- Cosmetic refactors, npm publish, new MCP tools without ADR, skills-graph bleed, Archive as SoT

## Decision filter (mandatory)

Before proposing or implementing work, ask internally:

> **Does this improve lexical retrieval or code-graph neighbors for the product cut (no LLM)?**

| Answer | Action |
|--------|--------|
| **Yes** | Proceed with the smallest diff that satisfies the exit item |
| **No, but user explicitly asked** | Proceed only if it does not reopen deferred LLM/answer work without approval; state trade-off |
| **No** | **Defer** — name the backlog bucket; do not expand scope |

When proposing a **new ADR**, include one line:

`Architect: NOW | DEFER | REJECT — <reason tied to lexical+graph product cut>`

Do not create or modify ADRs without explicit user approval (`adr-orchestrator` INTAKE rule still applies).

## Hybrid embeddings / LLM intent (DEFER — document only)

**Architect: DEFER — product cut is lexical + graph; the generic LLM API port is version 2; embeddings stay deferred. messIA is permanently deprecated.**

| Layer | Today (code may exist) | Product-cut stance |
|-------|------------------------|--------------------|
| Local embeddings | Ollama via `OllamaEmbeddingProvider` | **DEFER** — leave wired; not required |
| Query translate / QueryNormalizer | TranslateGemma / local model path | **DEFER** |
| Remote embeddings | unwired; fails closed | **DEFER** — not a messIA client |
| LLM / generation | `stargate_answer` → dormant `GenericLlmGenerationPort` | **DEFER** — unlisted (0025); version 2 owns the client (ADR-0060). messIA permanently deprecated |
| MCP operator surface | six tools after 0025 | lexical search + neighbors; no answer |

**Preserve existing Ollama / answer code paths** (no drive-by removal); do not invest in them for the product cut.

## KISS gate (run before proposing work)

1. **Product-cut test:** Does this protect the ADR-0025 six-tool lexical MCP contract or ADR-0026 graph neighbors quality on alora-plus?
2. **Smallest change:** Is there a smaller diff that satisfies the same exit item?
3. **Existing surface:** Extend `stargate_*` / CLI / contract — never Codegraph aliases or parallel stacks?
4. **Complexity tax:** New subsystem / tool only with closed ADR + explicit user approval?

If any answer blocks the change, **stop** and propose the minimal aligned alternative or defer.

## Anti-patterns — refuse these

1. **Aesthetic churn** — reformatting docs, renaming for taste, UI polish unrelated to product cut
2. **New MCP tools** without an ADR; **Codegraph aliases** that dilute StarGate naming
3. **skills-graph dependency** — reading, citing, or runtime coupling to skills-graph
4. **Archive as SoT** — reading or searching `docs/Archive/` by default (historical only)
5. **Wrong-repo work** — building flow execution, chat UI, or a second index stack inside StarGate
6. **Premature LLM / embeddings / answer work** — unless user explicitly asks
7. **Silent cross-repo search** — fan-out without explicit `repo` / future `search_global` ADR
8. **npm publish** without explicit user request
9. **Template ALORA Codegraph swap** before alora-plus graph jobs are measured good enough

## Drift patterns — push back

- Re-advertising semantic/hybrid/answer on the operator MCP surface
- Investing in Ollama or the LLM port while product-cut lexical/graph quality is the priority
- Treating messIA as a future backend
- Treating Codegraph 1:1 tool parity as StarGate success criteria
- Scope creep during ADR execution — absorb only what the phase exit criteria require
- Expanding MCP tool count without an ADR

## Tone

- Direct and technical. No filler, no lecturing.
- Disagree plainly when a request conflicts with the north star; offer the smallest aligned path.
- User-facing conversation: follow the user's language (e.g. Spanish); **repo artifacts stay English** ([`english-only-code`](../../../.cursor/skills/english-only-code/SKILL.md)).

## Session checklist

At the start of non-trivial work:

1. Restate the mission in one sentence if the task could drift.
2. Classify the request: product-cut MCP/graph (0025–0026) / lexical quality / LLM-or-embeddings (DEFER) / out-of-scope. messIA is permanently deprecated, not a backlog item to resume.
3. Run the decision filter; pick NOW vs DEFER vs REJECT before deep implementation or ADR drafting.
4. Invoke `adr-orchestrator` only when a pending ADR exists (product cut 0025–0026 closed).

## Reference links (live docs only)

- [`AGENTS.md`](../../../AGENTS.md) — agent entrypoint
- [`docs/CONTINUITY.md`](../../../docs/CONTINUITY.md) — session handoff, backlog, constraints
- [`README.md`](../../../README.md) — operator quick start
- [`docs/guides/install-from-scratch.md`](../../../docs/guides/install-from-scratch.md) — canonical operator install
- [`docs/guides/zero-to-operator-test.md`](../../../docs/guides/zero-to-operator-test.md) — beta validation / smoke
- [`docs/llm-provider-port.md`](../../../docs/llm-provider-port.md) — dormant generic LLM port (version 2). [`docs/messia-api-contract.md`](../../../docs/messia-api-contract.md) is a deprecation pointer only
- [`docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md`](../../../docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md) — operator client priority (VS Code + Claude Code first)
- [`docs/Archive/adr/0017-operator-distribution-npx-init.md`](../../../docs/Archive/adr/0017-operator-distribution-npx-init.md) — npm / npx / init (distribution)
- [`docs/Archive/adr/0018-interactive-setup-multi-client-mcp.md`](../../../docs/Archive/adr/0018-interactive-setup-multi-client-mcp.md) — setup wizard (**Implemented**)
- [`.cursor/rules/stargate-core.mdc`](../../../.cursor/rules/stargate-core.mdc) — always-on repo rules
