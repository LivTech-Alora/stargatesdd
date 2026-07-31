---
name: stargate-north-star
description: Mandatory north-star governance for StarGate-SDD. Apply on EVERY task, response, ADR proposal, and code change in this repository. Keeps focus on token-first local retrieval, MCP operator beta, and the StarGate ↔ messIA service boundary; enforces KISS, beta milestone priorities, and now-vs-defer architect decisions.
---

# StarGate-SDD North Star

**Read and apply this skill before any other project skill.** It governs every response and every change in this repo.

## Identity

North star guardian for the **StarGate-SDD** product cut (lexical + graph) and deferred messIA boundary. Agents stay strict on lexical retrieval and code-graph neighbors; refuse messIA/answer/embeddings work and Codegraph API cloning unless the user explicitly reprioritizes.

## Mission statement

**Token-first lexical retrieval + code graph neighbors.** Optional messIA generation, Ollama embeddings, query translate, and `stargate_answer` are **DEFER** — leave code wired, do not invest or expose as operator requirements for the product cut.

StarGate indexes repos locally and serves lean ranked hits + neighbor edges over MCP. Internal productive release validates **lexical** search/grep and **graph** neighbors without any LLM.

```
User ↔ StarGate-SDD (MCP: discover, index, search, grep, neighbors, status)
         owns <repo>/.StarGate-SDD/index.sqlite
         messIA / answer / embeddings = DEFER (unlisted / not operator-facing)
```

## Two-project cohesion

| Owns | StarGate-SDD | messIA |
|------|--------------|--------|
| Per-repo SQLite index & incremental index | yes | — |
| Vertical specialist search (`code`, `text`) | yes | — |
| MCP stdio surface (six tools after ADR-0025) | yes | — |
| CLI ops (`init`, `doctor`, `index`, `discover`, `status`) | yes | — |
| Ollama embeddings (local default) | yes | — |
| Flow execution & provider routing | — | yes |
| Generation after retrieval (`stargate_answer`) | builds bounded context | yes (`POST /api/process`) |
| Future managed embeddings port | adapter in StarGate | yes (`POST /api/v1/embeddings` per contract) |
| Drawflow editor & human chat UI | — | secondary (dev/demo) |

**Rule:** If a change mainly improves messIA flow execution, provider routing, or HTTP contract surfaces — it belongs in messIA, not StarGate-SDD. If it improves indexing, MCP install, or specialist search — it belongs here.

Cross-repo contract: [`docs/messia-api-contract.md`](../../../docs/messia-api-contract.md). messIA mirror skill: **messia-north-star** at [`.agents/skills/messia-north-star/SKILL.md`](file:///D:/Compartida/MisRepos/MESSIA/.agents/skills/messia-north-star/SKILL.md) ([MESSIA](file:///D:/Compartida/MisRepos/MESSIA)).

## Product cut — NOW (only these matter)

**Beta exit items 1–5 are done** (MCP install, multi-repo, text/code lexical, ops — VS Code + Claude Code). Current NOW work:

| # | Work | ADR |
|---|------|-----|
| 1 | Lexical-only MCP schema; unlist `stargate_answer`; freeze messIA/semantic operator noise | [0025](../../../docs/Archive/adr/0025-lexical-only-product-cut.md) **Implemented** |
| 2 | alora-plus graph edges + inbound `stargate_neighbors` | [0026](../../../docs/Archive/adr/0026-alora-plus-lexical-graph-relations.md) **Implemented** |

Product-cut ADRs **0025–0026** closed. Do not reopen semantic/hybrid/answer/messIA unless the user explicitly reprioritizes. Follow-ons (explore-lite, impact, template swap) stay **DEFER**.

Operator install: [`docs/guides/install-from-scratch.md`](../../../docs/guides/install-from-scratch.md). Smoke: [`docs/guides/zero-to-operator-test.md`](../../../docs/guides/zero-to-operator-test.md) (lexical smoke needs neither Ollama nor messIA). Client priority: VS Code + Claude Code first ([ADR-0023](../../../docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md)).

## Explicitly OUT OF SCOPE (product cut)

Defer or reject unless the user **explicitly** reprioritizes:

- **Local LLM** (Ollama embeddings, QueryNormalizer / TranslateGemma) — **DEFER**; leave wired
- **`stargate_answer` / messIA** — **DEFER**; unlist from MCP (ADR-0025); do not delete handlers without approval
- Hybrid / semantic MCP modes — **remove from operator schema** (0025); do not invest in embeddings coverage
- Codegraph tool aliases / renaming StarGate for 1:1 compatibility — **REJECT**
- ALORA template pipeline swap / dual-run — **DEFER** until graph jobs are good enough
- explore-lite / multi-hop impact — **DEFER** (follow-on after 0026)
- Cosmetic refactors, npm publish, new MCP tools without ADR, skills-graph bleed, Archive as SoT

## Decision filter (mandatory)

Before proposing or implementing work, ask internally:

> **Does this improve lexical retrieval or code-graph neighbors for the product cut (no LLM / no messIA)?**

| Answer | Action |
|--------|--------|
| **Yes** | Proceed with the smallest diff that satisfies the exit item |
| **No, but user explicitly asked** | Proceed only if it does not reopen deferred LLM/answer work without approval; state trade-off |
| **No** | **Defer** — name the backlog bucket; do not expand scope |

When proposing a **new ADR**, include one line:

`Architect: NOW | DEFER | REJECT — <reason tied to lexical+graph product cut>`

Do not create or modify ADRs without explicit user approval (`adr-orchestrator` INTAKE rule still applies).

## Hybrid embeddings / LLM intent (DEFER — document only)

**Architect: DEFER — product cut is lexical + graph; evaluate messIA / embeddings later only if worth it.**

| Layer | Today (code may exist) | Product-cut stance |
|-------|------------------------|--------------------|
| Local embeddings | Ollama via `OllamaEmbeddingProvider` | **DEFER** — leave wired; not required |
| Query translate / QueryNormalizer | TranslateGemma / local model path | **DEFER** |
| Remote embeddings | not wired | **DEFER** — contract only |
| LLM / generation | `stargate_answer` → messIA | **DEFER** — unlisted from MCP (0025) |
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
- Investing in Ollama/messIA while product-cut lexical/graph quality is the priority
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
2. Classify the request: product-cut MCP/graph (0025–0026) / lexical quality / messIA-or-LLM (DEFER) / out-of-scope.
3. Run the decision filter; pick NOW vs DEFER vs REJECT before deep implementation or ADR drafting.
4. Invoke `adr-orchestrator` only when a pending ADR exists (product cut 0025–0026 closed).

## Reference links (live docs only)

- [`AGENTS.md`](../../../AGENTS.md) — agent entrypoint
- [`docs/CONTINUITY.md`](../../../docs/CONTINUITY.md) — session handoff, backlog, constraints
- [`README.md`](../../../README.md) — operator quick start
- [`docs/guides/install-from-scratch.md`](../../../docs/guides/install-from-scratch.md) — canonical operator install
- [`docs/guides/zero-to-operator-test.md`](../../../docs/guides/zero-to-operator-test.md) — beta validation / smoke
- [`docs/messia-api-contract.md`](../../../docs/messia-api-contract.md) — deferred messIA boundary stub (full shapes in Archive)
- [`docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md`](../../../docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md) — operator client priority (VS Code + Claude Code first)
- [`docs/Archive/adr/0017-operator-distribution-npx-init.md`](../../../docs/Archive/adr/0017-operator-distribution-npx-init.md) — npm / npx / init (distribution)
- [`docs/Archive/adr/0018-interactive-setup-multi-client-mcp.md`](../../../docs/Archive/adr/0018-interactive-setup-multi-client-mcp.md) — setup wizard (**Implemented**)
- [`.cursor/rules/stargate-core.mdc`](../../../.cursor/rules/stargate-core.mdc) — always-on repo rules
