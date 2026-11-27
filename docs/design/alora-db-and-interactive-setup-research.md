# Research — Alora db daily readiness + interactive setup (2026-08-09)

> Superseded in part by ADR-0057 (user-level install, cwd-derived roots): [ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md).

**Status:** Living research / critique. **Sole Pending NOW implementation:** [ADR-0048](../adr/0048-interactive-alora-product-setup-index-policies.md) (Alora **epic default template** setup menu — confirm/remap). Former [ADR-0047](../adr/0047-database-specialist-alora-daily-readiness.md) is **Deferred** → [`improvements-backlog.md`](./improvements-backlog.md) P1. Not SoT for runtime — trust `src/`. Template shape: [`alora-epic-default-template.md`](./alora-epic-default-template.md).

**Architect filter:** Menu track improves **operator path** for lexical/graph indexing (no LLM). messIA is permanently deprecated. Overbuilt UX (calendar watcher sleep, dump-all-org-products MCP) is **REJECT**. Db catalog export / goldens are **improvements**, not a second NOW ADR.

**Supersession note (2026-08-09):** Early “grayed = only plus+db activate” wording below is **historical critique**. ADR-0048 now defaults to the **filled epic companion template** (ui, docs, classic, database present; specialist activation still prompt-gated for `db`).

---

## 1. Fact check (code)

### 1.1 Is `text` always indexed?

| Path | Behavior |
|------|----------|
| Default (`specialistIds` omitted) | **Yes — always includes `text`.** `defaultIndexSpecialistIds()` adds `text`, may add `code` when discovery score ≥ threshold, and **deletes `db`** (opt-in). See `src/infrastructure/discovery/repo-discovery.ts`. |
| Explicit `specialistIds` | **Operator can exclude `text`.** e.g. `["code"]` or `["code","db"]` skips the text corpus. Documented in [`index-unit-roots.md`](./index-unit-roots.md). |
| MCP tool copy | `stargate_index` description: when omitted, always indexes text + applicable code. |

**Verdict:** `text` is mandatory on the **default** index path; it is **not** mandatory when the operator passes an explicit list. Product UX should keep default = text+code; allow advanced omit.

### 1.2 `db` specialist — what exists vs “100% Alora daily”

**Shipped (ADR-0035/0036 family, closed):**

- SSDT `.sql` collect → typed artifacts (`table` / `procedure` / `function` / `view` / `type`)
- FK edges `references-table` from DDL (`FOREIGN KEY` / `ALTER TABLE`)
- Optional offline ingest: `<repo>/.StarGate-SDD/db-catalog.json` (no live SQL Server)
- Lexical ranking floor / type boost (`db-lexical-ranking.ts`)
- Discovery score for `.sql` / `.sqlproj` / dbo layout (informational — still **not** in default index)
- Unit tests (`test/unit/db-specialist.test.ts`); dogfood smokes found known SP objects
- Docs: install §5.2, `tools/db-catalog/README.md`, smoke guides

**Still incomplete for “daily Alora” (honest gaps) — improvements P1, not menu blockers:**

| Gap | Severity | Notes |
|-----|----------|--------|
| Opt-in friction | High (ops) | Every index of `aloradatabase` needs `--specialistIds code,text,db`. **ADR-0048 menu** addresses via Include db + index-now. |
| Catalog export tooling | Medium | README + fixture exist; **no** shipped export script — improvements P1. |
| Catalog drift | Medium | No report — improvements / park. |
| Proc → table edges | Medium (known) | Dogfood gap — park unless P1 exit fails. |
| Multi-SSDT units | Low–Medium | Park. |
| Setup / init integration | High (ops) | **Owned by ADR-0048 menu.** |
| Goldens / regression for db | Medium | Improvements P1. |
| Docs “daily recipe” | Low | Improvements P1. |

**Explicit non-gaps (do not reopen):** live `Invoke-Sqlcmd` inside indexer (**REJECT**); mounting dbo under plus (**forbidden**); embeddings / answer.

### 1.3 Interactive setup today vs greenfield ask

| Capability | Today | Greenfield ask (0048 menu) |
|------------|-------|------------------------------|
| MCP client pick | Yes (`setup`; user-level only since ADR-0057) | Keep; VS Code + Claude Code first |
| Workspace / `--extra-roots` companions | Yes (flags / `.code-workspace`) | **Epic default template** path remap |
| Alora basename text-exclude seed | Yes (`alora-defaults.ts`) | Keep |
| Auto code profile `alora` for plus | Yes | Keep; now per repo (folder `alora-plus` or discovery `codeProfile`) |
| Specialist picker per repo | **No** | Template defaults + **Include db** prompt; companions not grayed-hidden |
| Mounts.json wizard (BP/DL paths) | **No** | Offer under plus (default recipe) |
| Index now after setup | **No** | Explicit confirm (sticky template units) |
| Index when added to workspace | Partial: `off` / `ask` / `missing-text` | Extend carefully; no silent dump-all |
| FS watcher | Yes while MCP runs; `STARGATE_WATCH=0` | Roots-bound; **REJECT** day-sleep |
| Bootstrap | Removed by ADR-0057 | Replaced by `init --workspace` |

---

## 2. Technical critique of user ideas

### Strong (keep) — baked into ADR-0048

1. Interactive local path mapping for Alora epic template (filled first)
2. Explicit `db` opt-in during setup (user decides)
3. Index now (explicit confirm)
4. Epic companions sticky by default; exclude per row (grayed-only-plus+db **superseded**)
5. Watcher roots-bound (not day-sleep)
6. Classic BP/DL as folder mounts under plus — removed by ADR-0061. Classic is an optional companion.

### Overbuilt / risky

| Idea | Risk | Superior alternative |
|------|------|----------------------|
| Catalog of **all** Alora remote org products in every epic MCP | Token/noise, lock, wrong-repo | **Epic default template** companions only (see [`alora-epic-default-template.md`](./alora-epic-default-template.md)) |
| Empty multi-screen invent-from-scratch catalog | Friction vs dogfood | Show filled template → remap |
| Per-repo specialist multi-picker for every language | Decision fatigue | Template specialist stance + Include db prompt only |
| Index-on-add for every workspace folder | Silent CPU | `ask` / `missing-index`; never silent full |
| Watcher “sleep after X days” | Fragile calendar state | Roots-bound; MCP lifetime |
| Mounts UX as new subsystem | Removed by ADR-0061 | Companion units keep their own indexes |
| Setup/db hygiene post-hook | Overlap | **Superseded by ADR-0048** |
| Dual NOW ADRs (0047 + 0048) | Split focus | **0048 only**; 0047 → improvements |

### North-star / KISS alignment

- Prefer extending `init` / ADR-0019 over new MCP tools.
- Keep six MCP tools; no Codegraph aliases; no LLM client. messIA is permanently deprecated.
- VS Code + Claude Code first.

---

## 3. Parked / improvements (not 0048 phases)

See [`improvements-backlog.md`](./improvements-backlog.md):

- **P1** db daily readiness (former 0047), discover/doctor sqlproj hint
- **P2** hbs narrow parser, sandbox-db-verify↔goldens, shared .NET API enricher
- **P3** css profile enable, idle-N-minutes, JSON path profile
- **Parked:** UI specialist, html/css specialist surface, plus graph dogfood, text-noise, proc→table unless P1 fails

---

## 4. Recommended sequencing (updated 2026-08-09)

1. **ADR-0048** — sole NOW: Phase 0 menu UX → path map → specialists → index-now → attach → watcher roots → mounts.
2. **Improvements P1** — db catalog export / goldens / daily recipe (optional after or beside menu; not blocking Phase 0–2).

---

## 5. What NOT to build

- Silent `db` on every repo default index
- Always-on OS service / day-based watcher sleep
- Dump-all Alora products into epic MCP extras
- Live SQL Server connection in StarGate
- New MCP tools for setup/index policy
- Second Pending NOW ADR for db daily readiness
- html/css specialist, text-noise overhaul, plus graph dogfood campaign (parked)
- LLM client, embeddings, or `stargate_answer` (messIA is permanently deprecated)
