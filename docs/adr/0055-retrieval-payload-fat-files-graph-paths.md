# ADR-0055 — Retrieval payload for fat files and graph paths

**Status:** Accepted — implemented (Phases 1–3); Phase 4 parked (not required)
**Date:** 2026-08-17
**Architect: NOW — lexical+graph quality on existing stargate_search / stargate_neighbors; oversized Alora hits waste tokens on FTS windows; multi-hop has hop but no compact path. No new tool. MarkItDown DEFER.**

## Objective

Oversized code hits return a **signature / skeleton snippet** (tree-sitter tags already exist) instead of a long FTS window. For `hops` > 1, add a **compact relation-path string** on each neighbor. Keep lean default caps.

## Context

### Evidence

Code, 2026-08-17 (`src/`):

- Search lean cap is 240 chars (`DEFAULT_SNIPPET_CAP` in `src/adapters/mcp/lean-response.ts`). FTS `snippet(text_fts, …)` is the body even when the hit is a class in a large Alora file.
- Parsers already store symbol `body` truncated at `BODY_MAX` 8000 (`src/specialists/code/parsers/tree-sitter-loader.ts`); `ParsedSymbol` has name/type/lines, not a dedicated `signature` field.
- `NeighborHit` (`src/domain/types.ts`) has `relation`, `hop`, `sourceId`, `targetName` — no `pathString` like `Foo.M -calls-> Bar.N`. `hop` is omitted on hop-1 today (bit-compat).
- SessionStart hook (`src/adapters/claude-code/scripts/session-start.mjs`) already caps 500 chars; `additionalContext` is a **string**; SessionStart has **no matcher** (fires on compact/resume too); `readStdinJson` does not strip UTF-8 BOM; stdin read has no timeout (CLI spawn does, 5s).

### Assumptions

- Skeleton is derived from **already-indexed** artifacts/tags; no extra LLM; no MarkItDown.
- Ranking stays ADR-0052; this ADR changes payload shape only.
- Can land in parallel with ADR-0054 (0054 owns description wording of `detail`; 0055 owns snippet/path fields).

### Decision drivers

- Fat Alora files burn tokens on FTS windows that do not help the next edit.
- Multi-hop already walks the graph (`hop` present) but the agent cannot see the path without reconstructing it.

## Decision

1. **Fat-file search snippet (code specialist):** if source file size **or** artifact body exceeds a locked threshold (propose **32 KiB file** or **body ≥ 2 KiB** — lock in Phase 1 tests), lean `snippet` = signature line + up to N child names (propose **8**), not the FTS window. `detail: full` may keep a capped FTS snippet in addition.
2. **Do not** change ranking (0052). Payload only.
3. **Neighbor `pathString`:** when `hops` ≥ 2 (or `hop` present), add optional `pathString` (≤ 160 chars), e.g. `A.M -calls-> B.N`. Omit on hop-1 to keep bit-compat (same spirit as omitting `hop` today).
4. **SessionStart matcher / `additionalContext` JSON / BOM / stdin timeout = PARKED (not NOW).** Existing hook polish stays Phase 4: matcher `compact|resume`, JSON `additionalContext` only with string fallback, UTF-8 BOM strip, stdin timeout (propose **2s**). Keep ≤500 chars; no transcript dump.
5. Thresholds and `pathString` format locked in Phase 1 tests; no schema version bump of `discovery.json`.

## Non-goals

- **MarkItDown / Office→markdown ingest — DEFER** (not this ADR; not NOW; do not add to `src/`)
- 7th tool; explore-lite; multi-hop impact product (north-star DEFER)
- Raising `BODY_MAX` or re-parsing at query time as a second AST stack
- Changing BM25/RRF scores

## Phases

- [x] Phase 1 — Lock threshold + `pathString` grammar in unit tests (fixtures: small file unchanged; fat file skeleton; hop-1 omits `pathString`; hop-2 includes it)
- [x] Phase 2 — Search lean mapper: skeleton snippet for oversized code hits; grep/text unchanged unless the same file-size gate is trivial to share (prefer code-only)
- [x] Phase 3 — Neighbors: populate `pathString` on hop>1; lean mapper keeps the field
- [ ] Phase 4 — **Parked (not NOW)** — SessionStart matcher `compact|resume` (or host-documented equivalent); `additionalContext` JSON only with string fallback; BOM strip + stdin timeout (propose 2s); keep ≤500 chars; no transcript dump

## Exit criteria

Phases 1–3 only. Phase 4 is parked and is **not** required to close this ADR.

- [x] Golden: fat-file code hit snippet contains signature/skeleton, length ≤ lean cap
- [x] Golden: small-file snippet behavior unchanged (FTS window)
- [x] Hop-1 neighbor JSON has no `pathString`; hop-2 has `pathString` matching grammar (≤ 160 chars)
- [x] Six MCP tools unchanged; MarkItDown not in `src/`
- [x] Focused retrieval + MCP lean tests green

## Pending decisions and gaps

### Core pending

Exact byte threshold (32 KiB vs 16 KiB) — **locked 2026-12-11** by direct user decision (debate `001-adr-0055-phase1-locks.md` follow-up): 32 KiB file / body ≥ 2 KiB, matching this ADR's own proposal.

### Open questions

- VB.NET custom parser: signature already exists in `vbnet.ts` — reuse, do not add WASM.
- `additionalContext` JSON vs string — **prefer string** if any host is picky; JSON only with a fallback string field. Parked with Phase 4.

### Nice-to-have

- Phase 4 SessionStart matcher compact|resume — **Parked (not NOW)**; not required to close
- Phase 4 Windows BOM + stdin timeout — **Parked (not NOW)**; not required to close
- Skeleton child-name cap 8 vs 12 — **locked 2026-12-11** at 8 by direct user decision, matching this ADR's own proposal

## Next-session prompt

1. **Starting state** — File written at `docs/adr/0055-retrieval-payload-fat-files-graph-paths.md`. Status Pending. Phases 1–3 `[ ]` NOW; Phase 4 **Parked (not NOW)**. Index row in `docs/adr/README.md`. No code yet. Independent of 0054 except description wording of `detail`.
2. **Session objective** — After the user asks: EXECUTE Phase 1 (lock threshold + `pathString` grammar in unit tests). Do not unpark Phase 4. Do not add MarkItDown.
3. **Core pending** / **Open questions** / **Nice-to-have** — lock 32 KiB / body ≥ 2 KiB / 8 children in Phase 1 unless tests force a smaller gate; Phase 4 stays parked.
4. **Exit criteria** — Phases 1–3 only: fat-file skeleton, small-file unchanged, hop-1 no `pathString`, hop-2 has it; six tools; MarkItDown not in `src/`.
