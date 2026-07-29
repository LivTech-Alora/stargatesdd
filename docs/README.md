# StarGate-SDD documentation

Live documentation for the **StarGate-SDD** standalone package: per-repository indexing and **lexical** retrieval (+ code graph neighbors) for AI coding agents.

**New session?** Start with [`CONTINUITY.md`](./CONTINUITY.md) (handoff, MCP contract, backlog, constraints).

**Code is the source of truth.** Docs explain intent and contracts; when they disagree with `src/`, trust the code.

## Layout

| Path | Role |
|------|------|
| [`messia-api-contract.md`](./messia-api-contract.md) | Active HTTP contract StarGate expects from messIA (generation / future embeddings) |
| [`guides/`](./guides/) | Operator and configuration guides |
| [`design/`](./design/) | Living design notes (not yet archived) |
| [`adr/`](./adr/) | **Pending** Architecture Decision Records only |
| [`Archive/`](./Archive/) | **Historical** — implemented decisions, superseded plans, research baselines |

### Archive policy

`docs/Archive/` holds decisions and plans that are **already implemented or superseded**. Do **not** treat Archive as SoT for runtime behavior. Agents must **not** read/list/search it unless the user asks for historical review; exclude `docs/Archive/**` from repo-wide searches. Prefer:

1. Current code under `src/`
2. Active docs at docs root / `guides/` / `design/` / pending `adr/` / `CONTINUITY.md`
3. Archive only when explicitly reviewing history

Pre-commit / milestone hygiene: project skill **doc-keeper** (`.cursor/skills/doc-keeper`).

## Quick links

- Session handoff: [`CONTINUITY.md`](./CONTINUITY.md)
- Package overview: [`../README.md`](../README.md)
- Zero-to-operator test guide: [`guides/zero-to-operator-test.md`](./guides/zero-to-operator-test.md)
- npm publish checklist: [`guides/publish-npm.md`](./guides/publish-npm.md)
- Code enricher contract and activation: [`guides/code-enrichers.md`](./guides/code-enrichers.md)
- Search quality decisions (implemented): [`Archive/search-quality-v1.md`](./Archive/search-quality-v1.md)
- Research baseline (copied for independence): [`Archive/architecture-start-point-research.md`](./Archive/architecture-start-point-research.md)
- Implemented ADRs: [`Archive/adr/`](./Archive/adr/) (closed through **0023**)
- Pending ADRs: [`adr/`](./adr/) (queue empty; see [`adr/README.md`](./adr/README.md))
