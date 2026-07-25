# ADR-0011: Code languages, enrichers, and profiles

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-23 |

## Context

ADR-0010 landed tree-sitter tags for JS/TS/TSX. Real consumers (e.g. Alora) need C# / Razor / XML / VB and product-specific heuristics (MVC5, Ninject, `$.url`, SQL naming). Mixing those into the core loader would violate KISS and pollute non-Alora repos.

Industry pattern (ESLint plugins, Roslyn analyzers, Travsr Phase A/B): **structural languages** stay generic; **domain enrichers** are optional.

## Decision

1. **Languages** — registry entries (tree-sitter wasm+query or custom parser). Enabled via `config.code.languages` (default: `javascript`, `typescript`, `tsx`).
2. **Enrichers** — optional post-passes with id + `enrich({ filePath, content, languageId, symbols, edges, tree? })`. Emit same `{ symbols, edges }` contract. Default: none.
3. **Profiles** — sugar only. `profile: "alora"` expands to the languages + enrichers Alora needs. Explicit `languages` / `enrichers` override profile defaults when set.
4. **No skills-graph runtime import** — port code into StarGate. No new MCP tools.
5. **Alora heuristics** live only under enricher id `alora`, never hard-wired into the default collect path.

## Non-goals

- Plugin marketplace / subprocess sandbox
- Separate MCP specialist for Alora
- SQL/UI specialist collectors (later backlog)

## Phases

- [x] Config + profile resolve + enricher interface; wire into `CodeSpecialist`
- [x] Port C# tree-sitter (`csharp.scm` + wasm) + heritage `extends`/`implements`
- [x] Port custom `razor`, `xml`, `vbnet` parsers
- [x] Port enricher `alora` (MVC5, Ninject, `$.url`, SQL candidates)
- [x] Fixture tests + `npm run build` / `npm test`
- [x] Archive this ADR; refresh CONTINUITY

## Exit criteria

- Default config still indexes JS/TS/TSX only
- `profile: "alora"` (or env) enables C#/Razor/XML/VB + Alora enricher
- `npm test` green; no skills-graph import; seven MCP tools unchanged

## Consequences

- alora-plus becomes indexable with a profile flag (`STARGATE_CODE_PROFILE=alora`)
- Generic .NET repos can enable `csharp`/`razor`/`xml` without Alora noise
- Slightly more config surface; mitigated by one profile knob
