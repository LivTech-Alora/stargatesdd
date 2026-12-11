# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Product cut (NOW):** lexical search/grep + graph neighbors + **identifier hop-1 ranking (ADR-0052)** + **database specialist** + EF entity graph + Alora SQL confidence + VB.NET SQL pass + **lexical text+code(+db) fusion** + **FS watcher auto-reindex** + **user-level install + cwd-derived roots (ADR-0057)** + **watcher ignore harden / NuGet packages walk skip** + **simple gitignore → text-exclude seed** + **VS Code status + Environment panel** + **Claude Code lifecycle adapter O1–O3** + **opt-in hooks in setup** (**ADR-0025–0046, 0051–0052 Implemented**). Folder mounts are removed ([ADR-0061](../Archive/adr/0061-remove-folder-mounts.md)). Still **no** operator semantic/hybrid and **no** listed `stargate_answer`. messIA is permanently deprecated ([ADR-0060](./0060-deprecate-messia-generic-llm-port.md)); the generic LLM port is a version-2 technical pending, not a NOW item. See [north-star](../../.agents/skills/north-star/SKILL.md).

| ADR | Status | Remaining |
|-----|--------|-----------|
| [0048](./0048-interactive-alora-product-setup-index-policies.md) | **Pending — unsigned** | Alora product-template contract — now `stargate-sdd init` (ADR-0057 moved it off `setup`; `bootstrap` removed). Phases 0–5 `[x]`. Interactive runtime is [0062](../Archive/adr/0062-ticket-init-localhost-page.md) (Implemented). Do **not** continue the TTY checklist. Do **not** archive until an operator records the write outcomes. |
| [0053](./0053-discovery-configuration-single-source-of-truth.md) | **Pending — blocked on 0048** | `discovery.json` is the unit set when present. Phases 1/2/4/5/6 `[x]`. Phase 3 = 0048 sign-off. Twin: template ADR-024. Table stays fallback. Do **not** archive. |
| [0049](./0049-environment-panel-indexing-management.md) | **Pending — VSIX smoke** | Environment panel indexing management (0.3.0) in-tree. Close after remote VSIX + panel smoke. |
| [0054](./0054-operator-mcp-contract.md) | **Accepted — implemented (Phases 1–3)** | Six-tool MCP: when-not-to-use, title + four hints, errors name next tool. No 7th tool. Phase 4 parked (not required). Started ahead of the 2026-11-15 accepted sequence by explicit operator override (2026-12-10/11, alora-method-tutorials backlog cleanup plan W5.1); does not touch 0048/0053. |
| [0055](./0055-retrieval-payload-fat-files-graph-paths.md) | **Accepted — implemented (Phases 1–3)** | Fat-file skeleton snippet + neighbors `pathString` on hops≥2. MarkItDown DEFER. Phase 4 parked (not required). Locked numbers (2026-12-11, operator): 32 KiB file / body ≥ 2 KiB, 8 children, 160-char `pathString` cap. Independent of 0048. |
| [0056](./0056-alora-crystal-report-graph.md) | **Rejected (permanent, 2026-12-09)** | **REJECTED permanently.** `CrExtractorMCP` (`crystal-inspect`) is permanently eliminated from the Alora suite (`alora-method` ADR-188, `STU-032`). Do not execute. |
| [0057](./0057-user-level-install-cwd-derived-roots.md) | **Accepted — implemented** | One install per machine (`npx github:LivTech-Alora/stargatesdd setup`, HTML page + copy-prompt fallback); user-level MCP without env; roots from location only (discovery.json walk → MCP roots → tool → git toplevel). Supersedes ADR-0041 (active context) and the 0053 epicRoot / env lookup. Archive after operator smoke on a second machine. |
| [0059](./0059-alora-method-installer-contract.md) | **Accepted — implemented** | Installer contract for alora-method: saved setup choices reused by `setup --yes`; `version --json`, `doctor --json`, `settings-schema`. Updates are driven by alora-method (its ADR-081/082). |
| [0060](./0060-deprecate-messia-generic-llm-port.md) | **Pending — v2 technical pending** | messIA permanently deprecated. Generic LLM port scaffold is dormant and fail-closed. Dormant URL env is `STARGATE_LLM_BASE_URL` (unused). Phase 3 (real client) is version 2. Not a NOW execute item. |
| [0063](./0063-index-location-and-seeded-index.md) | **Accepted - implemented (Phases 0-3)** | Index location per ticket and a seeded index from a release base. Phase 0: a seeded alora-plus index takes 32-75 s against 878 s cold (137 s to 27 s after [ADR-0065](../Archive/adr/0065-text-fts-delete-by-rowid.md)), same rows except the repo label. Phase 1: `STARGATE_INDEX_DIR` (default unchanged). Phase 2: `stargate-sdd base build|list|remove`, a release-SHA index cache that refuses a mismatched `INDEX_VERSION`, text decoder, or parser fingerprint. Phase 3: a fresh clone's first non-`--full` index seeds from a usable cached base (merge-base match) and rewrites the repo label. Open gap: base-cache size/cleanup policy. Requested by alora-method ADR-169. |
**Deferred (not Pending NOW):**

| ADR | Status | Summary |
|-----|--------|---------|
| [0047](./0047-database-specialist-alora-daily-readiness.md) | Deferred → improvements | `db` daily readiness (catalog export, recipe, goldens) — draft in [`../design/improvements-backlog.md`](../design/improvements-backlog.md) P1; menu may still offer Include db |

**Current portfolio (2026-11-17):** [0062](../Archive/adr/0062-ticket-init-localhost-page.md) is Implemented: interactive ticket `init` opens the setup one-shot localhost page. `--yes` stays CLI. Do not continue the ADR-0048 TTY checklist and do not mark it PASS. [0061](../Archive/adr/0061-remove-folder-mounts.md) is Implemented: folder mounts are gone; companion roots stay; a leftover `mounts.json` is unread. [0048](./0048-interactive-alora-product-setup-index-policies.md) stays the template contract and the closeout gate for 0053 Phase 3. The page exists. Closeout still waits for an operator record. The 0048 checklist no longer asks for Screen E. [0053](./0053-discovery-configuration-single-source-of-truth.md) code is in-tree (`discovery.json` when present, found from location with relative paths per ADR-0057; Alora table fallback when absent; `init` derives artifacts; twin template ADR-024). [0049](./0049-environment-panel-indexing-management.md) awaits VSIX smoke. [0054](./0054-operator-mcp-contract.md) and [0055](./0055-retrieval-payload-fat-files-graph-paths.md) are both Accepted — implemented (Phases 1–3), done 2026-12-10/11 (Phase 4 parked on both, not required). [0063](./0063-index-location-and-seeded-index.md) is Accepted — implemented (Phases 0–3), done 2026-12-11: release-base index cache + seeded ticket init. [0047](./0047-database-specialist-alora-daily-readiness.md) stays improvements. [0060](./0060-deprecate-messia-generic-llm-port.md) records the permanent messIA deprecation; the generic LLM port stays a version-2 technical pending (not in the NOW queue). LLM/answer/embeddings stay **DEFER**.

**Closed (recent archive):** [0066](../Archive/adr/0066-text-exclusion-setup-picker.md) (per-repo exclusion tree on the setup page, `.gitignore` import, one Apply for machine settings and each changed `text-exclude.json`; CLI flags `--text-exclude` / `--import-gitignore`). [0064](../Archive/adr/0064-shared-text-decoding-for-indexing.md) (one text decoder for UTF-16 and BOM files; one-time re-hash on upgrade). [0065](../Archive/adr/0065-text-fts-delete-by-rowid.md) (text FTS rows deleted by stored rowid; alora-plus cold index 878 s to 137 s). [0062](../Archive/adr/0062-ticket-init-localhost-page.md) (ticket init localhost page). [0061](../Archive/adr/0061-remove-folder-mounts.md) (folder mounts removed). [0052](../Archive/adr/0052-graph-assisted-lexical-ranking.md) through [0025](../Archive/adr/0025-lexical-only-product-cut.md). Beta exit items 1–5 **done**.

## Operator / execute order

| Order | ADR | Architect | Depends on | Notes |
|------:|-----|-----------|------------|-------|
| 1 | [0048](./0048-interactive-alora-product-setup-index-policies.md) | NOW | — | Phases 0–5 coded. Template contract stays here. **Do not continue the TTY checklist. Do not mark it PASS.** Interactive runtime is [0062](../Archive/adr/0062-ticket-init-localhost-page.md) (Implemented). |
| 2 | [0053](./0053-discovery-configuration-single-source-of-truth.md) | NOW | 0048 sign-off = Phase 3 | Phases 1/2/4/5/6 `[x]`. Archive only after Phase 3. Twin: template ADR-024. || — | [0049](./0049-environment-panel-indexing-management.md) | NOW (carve-out) | operator VSIX | Code in-tree. Smoke then archive. |
| — | [0054](./0054-operator-mcp-contract.md) | NOW | none | Done (Phases 1–3, 2026-12-10/11). Independent of 0048. |
| — | [0055](./0055-retrieval-payload-fat-files-graph-paths.md) | NOW | none | Done (Phases 1–3, 2026-12-11). Independent of 0048. |

**Out of queue:** ADR-0047 (improvements P1); [ADR-0060](./0060-deprecate-messia-generic-llm-port.md) (version-2 generic LLM port; messIA permanently deprecated); DEFER LLM bucket (Ollama, QueryNormalizer, unlisted answer, semantic/hybrid); REJECT dual-Claude ranking debate; O4–O8 Claude hook follow-ons and O9–O12 rejects; parked html/css / UI specialist / plus graph dogfood / text-noise. Further operator UX (Restart MCP, marketplace) stays **DEFER**. Embedding the ticket-init page inside the alora-method installer stays **DEFER** ([ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md)).

## Next-cut order (recommended)

1. **ADR-0048 operator record** — the ticket init page is Implemented ([0062](../Archive/adr/0062-ticket-init-localhost-page.md)). Do not continue the TTY checklist and do not mark it PASS. `--yes` stays CLI. Alora-method integration stays DEFER. An operator record of the write outcomes can CLOSEOUT [0048](./0048-interactive-alora-product-setup-index-policies.md).
2. **ADR-0053 Phase 3** — closes with 0048 sign-off; then archive 0053. Do not reopen schema/precedence.
3. **ADR-0049** — remote VSIX + Environment panel smoke, then archive.
4. **ADR-0054** Phases 1–3 done (operator override, 2026-12-10/11). **ADR-0055** Phases 1–3 done (2026-12-11, numbers locked by direct operator decision); independent of 0048. Phase 4 on both parked.
5. **ADR-0056** is **Rejected (permanent, 2026-12-09)** — `CrExtractorMCP` (`crystal-inspect`) has been permanently eliminated from the suite (`alora-method` ADR-188, `STU-032`). Do not execute.
6. **ADR-0068** is Implemented and archived ([0068](../Archive/adr/0068-headless-config-contract-and-cerebro-ui-delegation.md)). The guides and CLI help that still describe the removed pages are pending cleanup. **ADR-0067** is superseded by it and archived ([0067](../Archive/adr/0067-setup-page-ends-run-after-apply.md)).
7. Optional later: improvements P1 (db daily readiness + sqlproj hint).
8. **ADR-0061** is Implemented and archived. Folder mounts are gone. The ADR-0048 checklist no longer includes Screen E. **ADR-0062** is Implemented and archived. Interactive ticket `init` uses the localhost page.

## LLM / answer / embeddings — DEFER (product cut)

| Item | Architect | Reason |
|------|-----------|--------|
| Local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma) | **DEFER** | Product cut = lexical + graph |
| `stargate_answer` / generic LLM API port | **DEFER (v2)** | Unlisted (ADR-0025). Dormant fail-closed scaffold ([ADR-0060](./0060-deprecate-messia-generic-llm-port.md)). No provider client in this cut. |
| messIA (generation or embeddings) | **REJECT (permanent)** | ADR-0060. Not a future backend. |
| CrExtractorMCP / `crystal-inspect` (`ADR-0056`) | **REJECT (permanent)** | `alora-method` ADR-188 & `STU-032` (2026-12-09). Permanently eliminated from the Alora suite. |
| Embedding-queue / semantic/hybrid polish | **DEFER** | Not operator-facing |
| ADR-0021 Phase 3 LLM eval | **DEFER** | Post-cut only if worth it |
| Dual Claude / subagent ranking debate | **REJECT** | Token cost, non-deterministic; use ADR-0039 StarGate fusion |
| ALORA template Codegraph → StarGate swap | **DEFER** | Graph jobs measured; agent/template refactor later |
| Dogfood G3 (interface ranking bury) | **Done** | Exact-name base + type boost |
| Method overloads / signatures (UNIQUE collapse) | **DEFER** | Dogfood **G6** |
| Custom FTS tokenizer / camelCase split | **DEFER** | Search-quality backlog |
| Indexer latency follow-ons | **DEFER** unless metrics regress | ADR-0031 skipped |
| DLL / IL reflection for classic interop | **REJECT** | StarGate does not read DLL or IL (ADR-0061) |
| Live `Invoke-Sqlcmd` inside StarGate indexer | **REJECT v1** | Use SSDT files; optional offline JSON ingest (0035 Phase 6) |
| Weak-body `SP_` SQL names | **DEFER** | ADR-0037 — avoid `sp_*` noise; API-first covers execute sites |
| Tree-sitter VB WASM / full MVC·EF·Ninject VB | **DEFER** | ADR-0038 closed with custom regex + SQL pass only |
| Thin Claude fuse skill (docs only) | **DEFER** | ADR-0039 follow-on; non-blocking |
| ADR-0020 Phase 5 detached CLI worker | **DEFER** | Index-while-IDE-closed only if product asks |
| `stargate_status` watcher schema | **DEFER** | ADR-0040 — stderr sufficient for v1 |
| Setup wizard default `--global` | **DONE** | ADR-0057 — user-level only; project pins removed |
| Full `.gitignore` walk-time parser | **DEFER** | ADR-0043 covers setup seed only |
| Doctor hint for missing gitignore excludes | **DEFER** | ADR-0043 nice-to-have |
| Broader operator UX (Restart MCP, marketplace) | **DEFER** | ADR-0045 carved out Environment panel + dump only |
| Claude Code O4–O8 hook follow-ons | **DEFER** | Research archived; not required for product cut |
| Claude Code O9–O12 (auto-search / transcript / rerank / answer) | **REJECT** | Contaminates lexical cut / privacy / ADR-0025 |
| Watcher sleep after X days without mods | **REJECT** | ADR-0048 — prefer roots/MCP-lifetime bound idle |
| Dump-all Alora org products into every epic MCP | **REJECT** | ADR-0048 — product default template companions only (not empty wizard; not whole org catalog; no epic row in this UI) |
| html/css opt-in for plus-ui | **DEFER / parked** | Explicit user park; improvements P3 profile enable only |
| Day-calendar watcher / always-on OS index service | **REJECT** | Conflicts with durable-job + MCP lifetime model |
| ADR-0047 db daily readiness (catalog/goldens) | **DEFER → improvements P1** | Not blocking menu ADR-0048 |
| Handlebars custom parser / UI specialist | **P2 / parked** | Improvements backlog — not 0048 |

## Living ADR shape (pending)

Keep **one file** per workstream. Prefer short phases over companion docs.

On close: follow the phase-closure rule; run **doc-keeper** before commit if live docs or ADRs changed.
