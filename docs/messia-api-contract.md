# messIA API contract (deferred)

**Status:** Live stub only. Full HTTP shapes live in [`Archive/messia-api-contract.md`](./Archive/messia-api-contract.md).

## Product-cut stance

StarGate-SDD’s operator product cut is **lexical search/grep + code-graph neighbors** (six MCP tools). messIA, Ollama embeddings, QueryNormalizer, and `stargate_answer` are **DEFER** — not required to install or run StarGate.

| Need | Action |
|------|--------|
| Install / index / search / neighbors | Follow [`guides/install-from-scratch.md`](./guides/install-from-scratch.md). **Do not** install messIA. |
| Boundary contract (generation / future embeddings) | Read the [archived contract](./Archive/messia-api-contract.md) only when working the deferred integration. |
| Ownership split | StarGate owns per-repo SQLite indexes and retrieval. messIA owns flow execution / generation when re-enabled. |

## Non-goals for operators

- Do not set `MESSIA_BASE_URL` for the product cut.
- Do not expect `stargate_answer` in MCP `tools/list` (unlisted after ADR-0025).
- Do not treat the archived contract as an install prerequisite.
