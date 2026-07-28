# ADR-0016 — MCP roots and multi-folder index units

**Status:** Pending  
**Date:** 2026-07-26  
**Architect:** DEFER vs Beta lexical-search exit (schedule after 0017 + 0018 unless it blocks multi-repo lexical validation). LLM / embeddings / `stargate_answer` work in this ADR is **DEFER** further — Beta = search without LLM; eval local LLM later only if worth it.  
**Depends on:** ADR-0001 (one DB per repo), ADR-0002 (vertical search), ADR-0003 (grep separate)  
**Blocked by / after:** [ADR-0015](../Archive/adr/0015-alora-plus-code-manual-validation.md) closed (alora-plus lexical validation 18/18). Single-root `alora-plus` lexical validation is the established manual path.  
**Related:** [ADR-0019](./0019-workspace-sync-auto-index-policy.md) (CLI `.code-workspace` fallback + auto-index; post-install; depends on this ADR for MCP roots path)

## Objective

Make StarGate treat **IDE workspace folders** as the primary index units so a multi-root workspace (documentation without Git plus several Git-backed products) works without manual `STARGATE_WORKSPACE_ROOT` gymnastics, while keeping one SQLite index per folder and vertical search.

## Context

Today the MCP adapter resolves a single workspace root as:

`tool.workspaceRoot` → `STARGATE_WORKSPACE_ROOT` → `process.cwd()`

Discovery then adds that root plus **nested `.git` directories**. That heuristic is useful inside one parent tree, but it is the wrong primary model for a VS Code / Cursor multi-root workspace such as:

| Folder | SCM | Intended role |
|--------|-----|----------------|
| `docs/` | none | documentation / text |
| `alora-plus/` | git | application code (`code` + Alora profile) |
| `aloradatabase/` | git | future `db` specialist (out of scope here) |
| `alora-plus-ui/` | git | UI code |
| `otro-proyecto-api-externa/` | git | external API |

In that layout, folders are siblings of equal rank. A docs folder without `.git` must still be a first-class index unit. Nested-`.git` scanning does not describe how the IDE presents the workspace.

The MCP specification defines **Roots**: clients expose filesystem boundaries; servers call `roots/list` (and may handle root-list change notifications). VS Code documents providing workspace root folder(s) to MCP servers. That protocol surface—not a third-party product—is the intended client contract.

StarGate already has the right **storage** model for multi-product work: one `<unit>/.StarGate-SDD/index.sqlite` per unit, vertical `stargate_search` (no silent cross-repo), and `stargate_grep` that may cover multiple indexed units. (`stargate_answer` shares the same vertical `repo` contract when used later — **DEFER** for Beta; not an exit item.) The gap is **root resolution and discovery**, not a new MCP tool.

## Decision

1. **Primary roots = MCP client roots** when the client advertises the roots capability. On session start (and on roots change), call `roots/list` and treat each `file://` root as an index-unit candidate.
2. **Index unit = one workspace folder** (or explicit extra root). Persist at `<unit>/.StarGate-SDD/index.sqlite` whether or not `.git` exists.
3. **Keep vertical search.** Multiple units ⇒ require explicit `repo` for `stargate_search`, or return `repo_required`. Do not merge graphs or silently fan out ranked search. (`stargate_answer` same `repo` rule when that path is re-evaluated post Beta — **DEFER**.)
4. **Keep grep multi-unit.** `stargate_grep` may search all indexed units discovered from the active roots (or an explicit `repos` list). No QueryNormalizer on grep (QueryNormalizer / local translate remains **DEFER** for Beta).
5. **Always index `text` for every unit** in the default index path (non-binary text into `text_fts`) so grep has a full-text corpus. `code` (and profiles such as `alora`) remain additional specialists where inferred or requested.
6. **Demote nested `.git` discovery** to a **secondary** heuristic used only when:
   - the operator opened a single parent directory that contains nested clones, and
   - those clones are not already listed as MCP roots.
7. **Fallback order** when roots are unavailable or empty:
   1. per-tool `workspaceRoot` / `repos` / `extraRoots`
   2. `STARGATE_WORKSPACE_ROOT` (and optional future `STARGATE_EXTRA_ROOTS`)
   3. `process.cwd()`
8. **CLI stays path-explicit.** CLI has no MCP roots; operators pass workspace/repo paths. Do not invent a fake roots protocol for CLI.
9. **Seven MCP tools unchanged.** Improve discover/index/status/search/grep behavior only.

## Non-goals

- Merging multiple products into one graph/index (anti-pattern for Alora code vs database vs UI)
- Implementing `search_global` in this ADR (remains backlog; grep multi-unit is enough for raw FTS)
- `db` / UI / Docs specialists beyond existing `code` + `text`
- Embeddings / Ollama / messIA / `stargate_answer` changes (**DEFER** — Beta = search without LLM)
- Auto-installing or rewriting the client MCP config
- Changing the seven-tool surface
- Making Git required for indexing
- Treating any external product as architectural SoT

## Target operator shape

Example multi-root workspace (documentation only; not runtime config):

```json
{
  "folders": [
    { "path": "docs", "name": "docs" },
    { "path": "alora-plus", "name": "alora-plus" },
    { "path": "aloradatabase", "name": "aloradatabase" },
    { "path": "alora-plus-ui", "name": "alora-plus-ui" },
    { "path": "otro-proyecto-api-externa", "name": "external-api" }
  ]
}
```

Expected after this ADR:

- `stargate_discover` lists each folder as its own unit (docs included, no `.git` required).
- Indexing each unit writes its own `.StarGate-SDD/index.sqlite`.
- Default index includes `text`; Alora code units also run `code` with `STARGATE_CODE_PROFILE=alora` when configured.
- Search in `alora-plus` requires `specialist` + `repo` when more than one unit exists.
- Grep can answer across indexed units without claiming ranked multi-repo search.

## Phases

- [x] **Phase 1 — Contract and tests** — Define the index-unit descriptor and root-resolution order in code/tests (including “docs folder without `.git`” and “multi-root siblings”). Document fallback when `roots/list` is unsupported.
- [x] **Phase 2 — MCP roots integration** — Advertise/consume client roots; cache the list; refresh on `notifications/roots/list_changed` when supported; map `file://` URIs to absolute paths safely.
- [ ] **Phase 3 — Discovery rewrite** — Prefer MCP roots (plus tool `extraRoots`) as the candidate set; keep nested-`.git` scan only as secondary expansion under a single parent root; ensure `hasIndex` / status remain per unit.
- [ ] **Phase 4 — Default text indexing** — Default `stargate_index` without `specialistIds` (and operator docs) always run `text` alongside applicable `code`; fix guide examples that index `code` only when the goal includes grep corpus coverage.
- [ ] **Phase 5 — Operator docs** — Update `docs/guides/zero-to-operator-test.md` (and CONTINUITY MCP notes) with: single-root smoke, multi-root Alora-shaped workspace, roots vs env fallback, and explicit non-goals (`search_global`, db specialist).
- [ ] **Phase 6 — Validation** — Automated tests for resolution order + a manual multi-folder smoke (docs + at least one Git-backed folder) proving discover → index(`text`[+`code`]) → grep → vertical search with `repo`.

## Exit criteria

- `npm test` green; focused tests cover roots fallback and a no-git docs unit.
- With a roots-capable client, discover lists workspace folders without requiring `STARGATE_WORKSPACE_ROOT`.
- A folder without `.git` can receive `<folder>/.StarGate-SDD/index.sqlite` and appear in grep via `text_fts`.
- Vertical search still returns `repo_required` when multiple units exist and `repo` is omitted.
- Nested-`.git` expansion does not duplicate a folder already present as an MCP root.
- Operator guide documents single-root and multi-root paths; seven MCP tools unchanged.
- This ADR moves to `docs/Archive/adr/` on completion.

## Pending decisions and gaps

### Core pending

- Implement Phases 3–6 (discovery rewrite → default text index → operator docs → validation). Phase 1–2 done.
- Confirm **VS Code first**, then Cursor, roots behavior in the operator’s real multi-root workspace (not only unit tests) — primary manual validation target per ADR-0017/0018 amendment (Phase 6; currently deferred/cancelled as a separate smoke).

### Open questions

- Should `STARGATE_EXTRA_ROOTS` (env CSV/JSON) ship as a bridge for clients without roots, or wait until a real non-roots client appears?
- When roots change mid-session, should in-flight index jobs be cancelled or allowed to finish against the old set?
- Exact URI decoding / Windows drive-letter normalization for `file://` roots — Phase 1 `defaultUriToPath` covers drive letters; Phase 6 may record edge cases.
- VS Code vs Cursor: do both expose the same `roots/list` shape for sibling folders (docs without `.git`)? Record findings in Phase 6 validation.
- How does [ADR-0019](./0019-workspace-sync-auto-index-policy.md) CLI `workspace plan` relate to roots once both land — document operator choice tree in Phase 5 docs.
- MCP roots are deprecated in protocol revision 2026-07-28 (SEP-2577) with a long deprecation window; keep consuming while clients still advertise them, and retain tool/env fallbacks.

### Nice-to-have

- CLI `search` / `grep` parity for operator scripts.
- Suppress embedding-queue enqueue when embeddings are disabled — **DEFER** (LLM/embeddings path; post Beta eval).
- `search_global` explicit multi-repo ranked search (backlog; do not sneak in here).

## Related backlog (do not absorb)

- `search_global`
- DB / UI / Docs specialists
- External enricher plugin loader
- Edge evidence JSON

## Next-session prompt

1. **Starting state** — ADR-0016 Phase 1–2 **done** (2026-07-28): `resolveIndexUnitRoots()` + MCP `roots/list` cache/refresh wired into tool handlers; `npm test` green. Discovery still uses nested-`.git` expansion (Phase 3).
2. **Session objective** — ADR-0016 **Phase 3** (discovery rewrite: prefer MCP/tool roots; demote nested-`.git` to secondary under a single parent). Do not start Phase 4–5 until Phase 3 lands.
3. **Core pending** / **Open questions** / **Nice-to-have** — Phase 3–6 as in Phases above; Phase 6 manual multi-root smoke deferred/cancelled unless re-authorized; `STARGATE_EXTRA_ROOTS` bridge TBD.
4. **Exit criteria** — Phase 3 discovery prefers MCP roots without duplicating them via nested-`.git`; tests green; no LLM/answer/embeddings required.
