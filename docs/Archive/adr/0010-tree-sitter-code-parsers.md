# ADR-0010: Tree-sitter tags queries for code specialist

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

StarGate-SDD v1 indexed JS/TS with a pragmatic regex parser (`parseJsTsSource`). That was enough to bootstrap retrieval but under-extracted symbols, truncated bodies coarsely, and emitted noisy call edges.

skills-graph (and upstream Codegraph) already proved a better pattern: **language registry + tree-sitter WASM + tags queries (`.scm`) + innermost-definition edge attribution**, with optional **custom** parsers when no ABI-compatible grammar exists. The output shape stays `{ artifact, edges }` so indexing / embeddings / search / neighbors stay unchanged.

We intend to deprecate skills-graph as a product dependency while keeping the best of that design — **not** Alora-specific extractors (MVC5, Ninject, `$.url`, SQL naming heuristics, opinionated Razor render graphs).

## Decision

1. Replace the code specialist regex collect path with a **StarGate-owned** parser module inspired by the Codegraph/skills-graph design:
   - `languages` registry: extension → language id → `{ wasm, queryFile }` or `{ custom }`
   - tags query convention: `@definition.<kind>`, `@name`, `@reference.call|class|…`
   - language-agnostic loader: parse → collect defs/refs → attribute each ref to the innermost enclosing def
   - file-level artifact fallback when a file yields no named symbols
   - bounded body size (token-first; keep existing embedding-text header pattern)
2. **v1 languages:** `javascript`, `typescript`, `tsx` only (current specialist surface). Add further languages (e.g. C#) only when a real consumer needs them.
3. **Custom parsers:** allowed only when tree-sitter WASM is missing or ABI-incompatible; same `{ artifact, edges }` contract. No domain/product extractors in core.
4. **Dependencies:** pin exact `web-tree-sitter@0.25.10` + `tree-sitter-wasms@0.1.13` (ABI-compatible pair); load grammars lazily for enabled languages only. No runtime import from skills-graph.
5. **MCP surface unchanged** — still seven tools; richer symbols/edges improve `stargate_search` / `stargate_neighbors` quality only.
6. Delete production regex collector; do not maintain two collectors.

## Non-goals (explicit)

- Porting Alora MVC5 / Ninject / SQL-candidate / Alora JS URL extractors into StarGate core
- Silent multi-repo fan-out or new MCP tools for parsing
- Full type-aware resolution (TypeScript language service, Roslyn, etc.)

## Phases

- [x] Add deps; `src/specialists/code/parsers/` with `languages.ts`, `tree-sitter-loader.ts`, `queries/*.scm`
- [x] Wire `CodeSpecialist.collect` through the loader; preserve `ArtifactRecord` / `EdgeRecord` fields StarGate already stores
- [x] Fixture tests: one JS + one TS file asserting defs, call edges, file fallback
- [x] Re-index smoke via CLI/integration tests; confirm neighbors/search without schema break
- [x] Move this ADR to `docs/Archive/adr/`; update CONTINUITY Closed ADRs / Backlog

## Exit criteria

- `npm test` green
- JS/TS (and TSX if in scope) collect path uses tree-sitter tags; regex collector not dual-maintained in production
- MCP surface still seven tools; no skills-graph runtime import

## Consequences

- Better symbol boundaries and call graphs for retrieval and `stargate_neighbors`
- Larger install / first-index cost (WASM); mitigated by lazy load + JS/TS-only defaults
- Domain-specific graph enrichment (if ever needed) lands as optional specialist post-passes, not in the core loader
