# ADR-0012: Split Alora DB grill into live pending ideas

| Field | Value |
|-------|-------|
| Status | Implemented |
| Date | 2026-07-24 |

## Context

Grill note [`docs/Archive/alora-db-specialist-grill-2026-07-24.md`](../alora-db-specialist-grill-2026-07-24.md) mixed **aloradatabase schema evidence** with **StarGate platform / EF / watcher / search_global** pendings. Keep research lean: split so later sessions can open a real `db` specialist ADR (or skip it) without re-reading the whole grill.

## Decision

1. Extract **database-related** content into one live pending idea.
2. Extract **other pendings** into a second live pending idea.
3. Move the original grill into [`docs/Archive/`](../) with a supersession banner (historical only; not SoT).
4. English-only; keep folder name `pendig-ideas` as-is.
5. No code / indexer / MCP changes in this ADR.

## Non-goals

- Pending ADR for `db` specialist implementation (later, if chosen)
- Reading skills-graph docs or treating Archive as SoT
- Merging alora-plus / aloradatabase indexes
- Adding a file watcher

## Phases

- [x] **Phase 1** — Write [`docs/pendig-ideas/alora-database-schema-index-2026-07-24.md`](../../pendig-ideas/alora-database-schema-index-2026-07-24.md) (DB evidence + schema/index leanings/forks; link sibling + this ADR)
- [x] **Phase 2** — Write [`docs/pendig-ideas/alora-db-specialist-other-pendings-2026-07-24.md`](../../pendig-ideas/alora-db-specialist-other-pendings-2026-07-24.md) (StarGate facts, EF↔SQL, watcher, cross-repo / `search_global`; link sibling + this ADR)
- [x] **Phase 3** — Move original grill → [`docs/Archive/alora-db-specialist-grill-2026-07-24.md`](../alora-db-specialist-grill-2026-07-24.md); supersession banner; row in [`docs/Archive/README.md`](../README.md)
- [x] **Phase 4** — Update [`docs/adr/README.md`](../../adr/README.md) during Pending; on close move ADR → `docs/Archive/adr/`, Status Implemented; refresh [`docs/CONTINUITY.md`](../../CONTINUITY.md) (Closed ADRs + next-session if needed)

## Exit criteria

- `docs/pendig-ideas/` has the two live docs; original grill is gone from that folder
- Archived grill exists under `docs/Archive/` with supersession note
- ADR-0012 phases all `[x]`, file in `docs/Archive/adr/` with Status Implemented
- `docs/adr/README.md` and CONTINUITY Closed ADRs updated
- `npm test` still green (no `src/` changes expected)

## Next-session prompt

1. **Starting state** — ADR-0012 archived; grill split live under `pendig-ideas/`
2. **Session objective** — Finish DB grill forks or open a pending ADR for `db` specialist / hybrid (or decide not yet)
3. **Core / Open / Nice** — dbo scope + sqlproj surface; retrieval ranking; EF join via `[Table]` only; watcher orthogonal
4. **Exit criteria** — pending ADR opened or explicit “not yet”; no silent cross-repo
