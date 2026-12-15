# Improvements backlog (StarGate-SDD)

**Status:** Living draft. Not a Pending NOW ADR track. Prefer shipping via small PRs or a future ADR only when an item graduates.

**Architect filter:** Keep items that improve **lexical retrieval**, **graph neighbors**, or **operator path** without implementing the generic LLM port, embeddings, or answer. messIA is permanently deprecated. Discard overbuilt or wrong-repo ideas.

**Primary NOW ADR:** [ADR-0048](../adr/0048-interactive-alora-product-setup-index-policies.md) (interactive Alora product template CLI TTY). Phase 0 locked — implement via adr-orchestrator. Handoff: [`handoff-implement-adr-0048.md`](./handoff-implement-adr-0048.md). Do not absorb these into 0048 phases unless exit criteria truly require them.

---

## Priority legend

| Tag | Meaning |
|-----|---------|
| **P1** | Worth implementing soon after 0048 (or in parallel as small docs/tools) |
| **P2** | Valuable; schedule when operator pain is measured |
| **P3** | Nice-to-have / park until evidence |
| **DEFER** | Explicitly out of product-cut investment until user reprioritizes |
| **REJECT** | Do not build |

---

## Kept (worth draft / implement later)

### P1 — Database daily readiness (former ADR-0047)

**Pointer:** Slim deferred ADR [0047](../adr/0047-database-specialist-alora-daily-readiness.md). Full intent lives here.

Make `db` **production-comfortable for daily Alora** against `aloradatabase` without silent global default:

1. Offline **catalog export helper** under `tools/db-catalog/` (PowerShell-first OK) producing `.StarGate-SDD/db-catalog.json` shape already ingested.
2. Single **“Alora db daily”** recipe in `guides/install-from-scratch.md` (index with `code,text,db`, optional catalog, search + neighbors examples; never mount dbo under plus).
3. Minimal **db lexical goldens** + optional FK neighbors check under `tools/search-quality/` (hermetic fixtures + optional live script).
4. Keep `defaultIndexSpecialistIds` **excluding `db`**; tests assert opt-in.

**Non-goals (stay REJECT):** live `Invoke-Sqlcmd` in indexer; dbo mounts under plus; silent `db` for all repos.

**Conditional later (only if goldens fail exit):** catalog drift report; multi-SSDT note; narrow proc→table edge experiment — else leave DEFER.

**Note:** ADR-0048 menu may still offer **Include db?** and index with `specialistIds` — catalog export / goldens are **not** blocking the menu ADR.

### P1 — Discover / doctor hint when `.sqlproj` present but index omitted `db`

Surface a one-line hint on `discover` / `doctor` so operators notice empty `db` search after indexing without `specialistIds` including `db`. KISS: message only; no auto-enable.

### P2 — Sandbox-db-verify → StarGate goldens cross-link

Document / script bridge: Alora template `sandbox-db-verify` (or epic DB smoke) → known object names that should appear in StarGate `db` goldens. Reduces drift between app-team DB checks and retrieval regression.

### P2 — Narrow Handlebars (`.hbs`) custom parser

Small tree-sitter or regex collector for Alora UI templates — **only** if lexical code hits miss critical partial/helper names. Not a full UI specialist. Scope: names + path artifacts; no new MCP tool.

### P2 — Shared .NET API enricher (loginportal / CNS family)

Generalize Alora SQL / API call-site patterns used on plus to sibling .NET products (loginportal, CNS) when those trees are indexed as companions. Prefer extending existing enricher passes over a new specialist.

### P3 — CSS enable in code profile (plus-ui)

Opt-in `css` (and related) language enable under a profile for `alora-plus-ui` — parked from menu ADR; revisit after UI indexing pain is measured.

### P3 — Idle pause after N minutes (watcher)

Not day-based sleep (**REJECT**). Optional pause after N minutes with no session activity — only if measured need after roots-bound watcher (0048) ships.

### P3 — Non-interactive JSON product path profile

`~/.stargate/alora-products.json` (or similar) for CI / `--yes` path mapping without TTY. Escape hatch for ADR-0048; not required for Phase 0–2.

### Parked from closed ADRs (0054, 0055, 0060)

- **ADR-0054 Phase 4 (Parked):** Guide `/mcp` fail-tree (`doctor` → `discover` → `index` → `search`) without duplicating ADR-0053 `discovery-stale` checks.
- **ADR-0055 Phase 4 (Parked):** Claude Code `SessionStart` hook matcher `compact|resume`, JSON `additionalContext` with string fallback, UTF-8 BOM strip, and 2s stdin timeout (keeping `<= 500` chars).
- **ADR-0060 v2 HTTP LLM client (Deferred v2):** Provider-agnostic HTTP client implementing `GenericLlmGenerationPort` (`STARGATE_LLM_BASE_URL`) and its integration tests; deferred until StarGate version 2 is approved (`messIA` remains permanently deprecated).

---

## Parked (do not absorb into 0048)

| Item | Why parked |
|------|------------|
| Full **UI specialist** | Wrong grain vs lexical `code`/`text`; no product-cut pressure |
| **html/css** as first-class specialist surface | User park; profile enable is P3 only |
| **Plus graph dogfood campaign** | Separate quality pass; not setup menu |
| **Roslyn compiler signals for C# ranking** | DEFER — see [`roslyn-lexical-ranking-opportunity.md`](./roslyn-lexical-ranking-opportunity.md); measure existing-edge ranking first |
| **Text noise tuning** | Search-quality backlog; not menu |
| **setup/db hygiene post-hook** (old framing) | Superseded by ADR-0048 menu |
| Proc→table / uses-table edges | Known dogfood gap; only if P1 daily readiness exit fails |
| Catalog drift CLI report | Same as above |
| Multi-SSDT index units | One unit = one sqlite sufficient for primary `aloradatabase` |

---

## Discarded / REJECT (do not draft as ADR)

| Idea | Reason |
|------|--------|
| Dump-all remote Alora products into every epic MCP | Token/noise, lock, wrong-repo — REJECT in 0048 |
| Day-based watcher sleep / always-on OS index service | Fragile calendar state — REJECT |
| Silent `db` in global defaults | Violates ADR-0035 |
| Live SQL Server connection in StarGate indexer | REJECT v1 |
| New MCP tools for setup / index policy | Extend CLI `setup` / ADR-0019 |
| messIA client, or re-enabling embeddings / `stargate_answer` | messIA permanently deprecated (ADR-0060). LLM port and embeddings stay DEFER |
| Codegraph tool aliases | REJECT |
| Cherry-pick Roslyn compiler source into StarGate | REJECT — NuGet public APIs or nothing; see roslyn opportunity note |

---

## Sequencing vs ADR-0048

| When | Work |
|------|------|
| **NOW** | ADR-0048 only (menu UX → path map → specialists → index-now → attach → watcher roots → mounts) |
| **After / beside 0048** | P1 improvements (db daily readiness + sqlproj hint) as tools/docs PRs or a future ADR if scope grows |
| **Later** | P2–P3 as evidence warrants |

Research fact-check (still useful): [`alora-db-and-interactive-setup-research.md`](./alora-db-and-interactive-setup-research.md).
