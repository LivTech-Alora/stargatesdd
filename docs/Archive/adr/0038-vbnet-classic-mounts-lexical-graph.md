# ADR-0038 — VB.NET classic mounts: lexical + graph quality

**Status:** Implemented  
**Date:** 2026-08-01

## Objective

Make classic VB.NET (AloraBP / AloraDL via parent `mounts.json`) first-class for the product cut: reliable **lexical** hits on mounted `.vb` symbols and **graph** neighbors (`calls` / `calls-sql*`) so classic VB ↔ alora-plus and classic VB ↔ aloradatabase work without treating classic as text-only.

## Context

- Clean-slate install + alora-plus (~149k artifacts, `STARGATE_CODE_PROFILE=alora`) already deliver good C# code/neighbors.
- Classic is **VB.NET** and must be **mounted** into the plus parent DB (ADR-0032/0033), not a text-only companion for BP/DL satellites.
- Today: profile `alora` includes `vbnet`; custom regex parser `parseVbnet` exists; Alora enricher passes are **C#-centric** — `runSqlPass` returns early unless `languageId === 'csharp'` (no VB SQL call-sites). MVC5 / EF / Ninject remain C#-only by design.
- Preferred operator path: `alora-plus/.StarGate-SDD/mounts.json` → `AloraBP` / `AloraDL` under `<repos>/aloraclassic` (or machine-local classic root); index **parent** with `STARGATE_CODE_PROFILE=alora`.
- User **explicitly** reprioritized VB out of DEFER for the lexical + graph product cut.

## Decision

**Architect: NOW — user reprioritized VB for classic mounts / neighbors quality (lexical + graph; no messIA/answer/embeddings).**

1. **Keep one workstream** — VB parser gaps + Alora SQL (and minimal strong-call) enricher coverage for `vbnet` + operator mount bootstrap docs in one ADR.
2. **Extend existing surface** — improve `parseVbnet` only where measured gaps hurt lexical/graph; extend Alora SQL pass (or a thin VB body path inside the same pass) to emit `calls-sql-strong` / `calls-sql` under the same confidence rules as ADR-0037 (API-first + `PRC_`/`FN_`/`RPT_`; skip weak-body `SP_`). Prefer reuse of shared confidence helpers over a parallel enricher id.
3. **Operator path** — document and smoke that classic BP/DL are mounted by default in Alora workspace bootstrap guidance (`install-from-scratch`, `smoke-vscode-claude-code-mounts`, `satellite-mounts`); example `mounts.json` paths under `<repos>/aloraclassic` (machine-local; not a StarGate core default).
4. **Verification** — unit fixtures for VB SQL sites; mount goldens / smoke include at least one VB lexical hit and one neighbors probe (plus↔VB and/or VB→SQL name). Regression recipe remains parent index + goldens.

## Non-goals

- Tree-sitter VB WASM (keep custom regex parser unless already trivial — it is not).
- Full MVC5 / EF6 / Ninject VB ports.
- DLL / IL reflection (REJECT — ADR-0032/0033).
- messIA / `stargate_answer` / embeddings / QueryNormalizer.
- Codegraph aliases, skills-graph, new MCP tools.
- Mounting classic `Alora` / `Deploy` product trees; committing machine-local `mounts.json` into product repos as SoT.
- Remounting `aloradatabase`/dbo under plus.

## Phases

- [x] **Phase 1 — Measure gaps** — On a mounted AloraBP sample (or fixture clones): list symbol types from `parseVbnet`; confirm `runSqlPass` skips `vbnet`; note 2–3 real VB SQL / call patterns (e.g. `ExecuteNonQuery`, `SqlCommand`, string SP/`RPT_`/`PRC_` literals). Write a short evidence note under `tools/search-quality/runs/` (English). No product code change required unless a trivial probe script helps.
- [x] **Phase 2 — VB parser (smallest fix)** — **Skipped** — Phase 1 showed `parseVbnet` already sufficient (class/method/function + `calls` + body ranges; goldens M1–M3 names present).
- [x] **Phase 3 — Alora SQL + VB call-sites** — Extended `runSqlPass` for `vbnet` with regex API-first (`extractSqlApiSitesFromText`) + shared weak body path (ADR-0037 confidence). Fixture `alora-sql.vb` + unit tests. Optional VB `calls` enricher skipped (parser already emits `calls`).
- [x] **Phase 4 — Operator docs + goldens/smoke** — Updated install §5.3, satellite-mounts, smoke-vscode-claude-code-mounts, code-enrichers. Docs-only mounts bootstrap (`<repos>/aloraclassic` examples). Mount goldens M1–M4; smoke Step D2 for VB SQL.
- [x] **Phase 5 — Closeout** — `npm test` green (379); archive this ADR; refresh `docs/adr/README.md` + `docs/CONTINUITY.md`. Commit/push only if user asks.

## Exit criteria

- `vbnet` files under parent mounts produce usable class/method (or function) symbols for lexical search (`mount/AloraBP/…` paths).
- Alora profile indexing emits SQL edges from representative VB call-sites with the same confidence contract as C# (ADR-0037).
- Focused unit tests cover VB SQL (and any parser fixes); `npm test` green.
- Operator guides describe classic BP/DL mounts + profile `alora` as the default Alora path (example paths `<repos>/aloraclassic/...`).
- Smoke/goldens: at least one VB mount lexical hit; at least one neighbors probe involving a mounted VB artifact (ids may drift — trust names/paths).

## Pending decisions and gaps

### Core pending

- Phase 1 measurement before inventing VB AST APIs (regex/body scan is enough if it matches C# confidence).
- Whether VB needs any extra execute-API names beyond the existing C# allowlist regex (case-insensitive today).

### Open questions

- Do classic VB SQL sites mostly use the same `CommandSolver` / `Execute*` surface as plus, or mostly stringly ADO? Measure in Phase 1.
- Should mount bootstrap **seed** an example `mounts.json` from `stargate-sdd setup`/`bootstrap`, or docs-only copy-paste? Prefer **docs-only** unless setup already has a hook — avoid new setup surface without evidence.

### Nice-to-have

- Extra mount goldens beyond the existing 3/3 set.
- VB `ProjectReference` basename edges if BP↔DL topology still weak after Phase 3 (only if measured).

## Next-session prompt

1. **Starting state** — ADR-0038 Pending under `docs/adr/0038-vbnet-classic-mounts-lexical-graph.md`. Product cut 0025–0037 Implemented. Profile `alora` already lists `vbnet`; `runSqlPass` is csharp-only. Mounts ADR-0032/0033 exist; smoke guide already expects VB `GenerateClaim_AloraPlus` when mounts are indexed.
2. **Session objective** — EXECUTE ADR-0038 phases 1→5 (measure → parser if needed → VB SQL enricher → docs/goldens → closeout). Then continue remote client tests: VS Code + Claude Code, `R:`/`C:` repo paths, mounts, smokes including `ReportRepository` + VB mount hit + neighbors out. No messIA/answer/embeddings. Do not commit/push unless user asks.
3. **Core pending** / **Open questions** / **Nice-to-have** — See sections above. Prefer smallest diff; docs-only mounts bootstrap unless setup already seeds mounts.
4. **Exit criteria** — All phase checkboxes `[x]`; exit criteria above met; CONTINUITY next-session points at post-0038 dogfood if still needed.
