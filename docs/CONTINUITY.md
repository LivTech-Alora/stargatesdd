# Continuity — StarGate-SDD session handoff



Use this doc as the first read when starting a new agent/human session on this package.



## Project



| Item | Value |

|------|-------|

| Path | `<repos>\StarGate-SDD` |

| Source of truth | **Code** under `src/` (and built `dist/`). Docs explain intent; on conflict, trust code. |

| Archive | `docs/Archive/` is **historical only** — not SoT for runtime behavior. |

| Operator client priority | **VS Code host + Claude Code extension first** — user-level `~/.claude.json` `mcpServers` written by `setup` (ADR-0057); Cursor and Copilot secondary ([ADR-0023](./Archive/adr/0023-operator-client-claude-code-docs-hygiene.md); distribution [ADR-0017](./Archive/adr/0017-operator-distribution-npx-init.md), [ADR-0018](./Archive/adr/0018-interactive-setup-multi-client-mcp.md)). |

| **Beta scope (NOW)** | Lexical+graph **ADR-0025–0046 + 0051–0052 Implemented** (incl. identifier hop-1 ranking + class-seed inbound neighbors + `db` specialist + EF entity graph + Alora SQL confidence + VB.NET SQL pass + RRF text/code/db fusion + MCP FS watcher + packages/ignore harden + user-level install + cwd-derived roots (ADR-0057) + simple gitignore → text-exclude seed + VS Code status + Environment panel + Claude Code lifecycle hooks O1–O3 + **opt-in hooks in setup**). Folder mounts are removed ([ADR-0061](./Archive/adr/0061-remove-folder-mounts.md)). messIA is **permanently deprecated** ([ADR-0060](./adr/0060-deprecate-messia-generic-llm-port.md)); answer / embeddings / the generic LLM port stay **DEFER**. |





## Forbidden



- Do **not** read, cite, or depend on **skills-graph** docs (including `docs/Achived` / archive trees there).

- Do **not** introduce a **skills-graph runtime dependency**. StarGate-SDD is standalone.

- Do **not** read, list, or search `docs/Archive/` by default (exclude `docs/Archive/**` on repo-wide search). Exception: user explicitly asks to review historical / archived ideas.

- Do not treat `docs/Archive/` as live architecture truth.



## Closed ADRs (0001–0023)



Implemented decisions live in [`Archive/adr/`](./Archive/adr/). Summary:



| ADR | Decision |

|-----|----------|

| [0001](./Archive/adr/0001-one-db-per-repo.md) | One SQLite index per repo: `<repo>/.StarGate-SDD/index.sqlite` |

| [0002](./Archive/adr/0002-vertical-search.md) | Vertical search via `specialist.searchRankedResult`; no silent cross-repo |

| [0003](./Archive/adr/0003-grep-no-translate.md) | `stargate_grep` separate; no QueryNormalizer on grep |

| [0004](./Archive/adr/0004-query-normalizer-translategemma.md) | QueryNormalizer / TranslateGemma at **search** query time only |

| [0005](./Archive/adr/0005-provider-ports.md) | Ports: Embed (Ollama), Generate (messIA — generation port superseded by [ADR-0060](./adr/0060-deprecate-messia-generic-llm-port.md)), Retrieve (StarGate) |

| [0006](./Archive/adr/0006-telemetry-sqlite-sink.md) | Local SQLite telemetry + injectable sink |

| [0007](./Archive/adr/0007-answer-vertical-search.md) | `stargate_answer` same vertical `specialist`/`repo` contract as search |

| [0008](./Archive/adr/0008-deleted-file-cleanup.md) | Incremental index removes deleted-file artifacts |

| [0009](./Archive/adr/0009-persistent-translation-cache.md) | Persistent translate cache at workspace `.StarGate-SDD/` |

| [0010](./Archive/adr/0010-tree-sitter-code-parsers.md) | Tree-sitter tags parsers for `code` specialist (JS/TS/TSX; pinned WASM) |

| [0011](./Archive/adr/0011-languages-enrichers-profiles.md) | Languages + enrichers + profiles (`STARGATE_CODE_PROFILE=alora`) |

| [0012](./Archive/adr/0012-alora-db-grill-doc-split.md) | Split Alora DB grill into live DB + other pendings; archive monolith |

| [0013](./Archive/adr/0013-incremental-edges-alora-sql-search.md) | Dirty-path edge replace + artifact reconcile; Alora SQL call-sites; hybrid `semanticSkipped` / `embeddingsCoverage` + lean `rankChannel` |

| [0014](./Archive/adr/0014-enricher-passes-and-inrepo-registry.md) | Pass-oriented Alora enrichment, typed relations, and in-repository enricher registry |

| [0015](./Archive/adr/0015-alora-plus-code-manual-validation.md) | Alora-plus code index manual validation; lexical goldens 18/18; code lexical re-ranking |

| [0016](./Archive/adr/0016-mcp-roots-multi-folder-index-units.md) | MCP roots + multi-folder index units; default text index; Phase 6 manual smoke deferred/cancelled |

| [0017](./Archive/adr/0017-operator-distribution-npx-init.md) | npm/`npx`/`init` distribution; pack/source Beta path; VS Code-first docs; npm publish Phase 2 DEFER until auth |

| [0018](./Archive/adr/0018-interactive-setup-multi-client-mcp.md) | VS Code-first `stargate-sdd setup` wizard; multi-client MCP registration; global env omits `STARGATE_WORKSPACE_ROOT` |

| [0019](./Archive/adr/0019-workspace-sync-auto-index-policy.md) | Workspace `plan`/`sync`/`enable` + auto-index policy (`off`/`ask`/`missing-text`); CLI fallback vs MCP roots |

| [0020](./Archive/adr/0020-durable-index-jobs-resume-on-boot.md) | Durable index job + lexical resume-on-boot; Phase 4–5 (watcher / detach) deferred |

| [0021](./Archive/adr/0021-search-telemetry-reports.md) | Search telemetry enrich + CLI `report search` / `report compare`; disposable goldens kit; Phase 3 LLM eval deferred |

| [0022](./Archive/adr/0022-per-repo-text-exclude-paths.md) | Per-repo `text-exclude.json` under `.StarGate-SDD/` — text collect skip, re-index purge, ranking penalty via `isTextExcludedPath()` |

| [0023](./Archive/adr/0023-operator-client-claude-code-docs-hygiene.md) | VS Code host + Claude Code extension primary operator path; live docs hygiene / skills-graph bleed scrub |



[0061](./Archive/adr/0061-remove-folder-mounts.md) Implemented (folder mounts removed; companion units stay). Closed through [0051](./Archive/adr/0051-opt-in-claude-code-hooks-setup.md) (opt-in Claude Code hooks in setup + investigation fixes), [0046](./Archive/adr/0046-claude-code-lifecycle-adapter.md) (Claude Code lifecycle adapter O1–O3), [0045](./Archive/adr/0045-vscode-environment-panel.md) (VS Code Environment panel + Dump Environment; extends 0044), [0044](./Archive/adr/0044-vscode-status-extension.md) (thin VS Code status bar + Run Doctor; exceptional NOW carve-out), [0043](./Archive/adr/0043-gitignore-simple-dir-text-exclude-seed.md) (setup seeds simple root `.gitignore` dirs into `text-exclude.json`), [0042](./Archive/adr/0042-watcher-ignore-and-packages-exclude.md) (watcher ignore harden + NuGet `packages/` walk skip), [0041](./Archive/adr/0041-global-mcp-active-workspace-context.md) (global MCP + active-context pointer) and [0040](./Archive/adr/0040-fs-watcher-auto-reindex.md) (MCP FS watcher auto-reindex). Prior: [0039](./Archive/adr/0039-lexical-text-code-result-fusion.md) (lexical text+code(+db) RRF fusion on `stargate_search`). Prior: [0038](./Archive/adr/0038-vbnet-classic-mounts-lexical-graph.md) (VB classic mounts lexical + SQL). Prior: [0037](./Archive/adr/0037-alora-sql-call-site-confidence.md) (Alora SQL API-first + `RPT_`), [0036](./Archive/adr/0036-ef6-entity-graph-enricher.md) / [0035](./Archive/adr/0035-database-specialist-ssdt-lexical-graph.md) (`db` + EF entity graph). Prior: [0034](./Archive/adr/0034-lexical-ranking-refine-and-regression-goldens.md) (mounts + ranking), [0033](./Archive/adr/0033-cross-mount-graph-resolution.md), [0032](./Archive/adr/0032-satellite-mount-extra-walk-roots.md), [0031](./Archive/adr/0031-indexer-latency-follow-ons.md) (follow-ons skipped — 0030 sufficient). Indexer latency **[0030](./Archive/adr/0030-indexer-latency-cheap-change-detection.md)** Implemented. Product-cut **0025–0026**; graph **0027–0028**; exclude **0029**. Do **not** reopen 0025–0026.



## Live docs index



- [`README.md`](./README.md) — docs layout and archive policy

- [`guides/install-from-scratch.md`](./guides/install-from-scratch.md) — **canonical** operator install

- [`guides/configuration-precedence.md`](./guides/configuration-precedence.md) — `discovery.json` vs Alora-table fallback (ADR-0053)

- [`guides/zero-to-operator-test.md`](./guides/zero-to-operator-test.md) — human smoke after install

- [`guides/next-session-alora-manual-checks.md`](./guides/next-session-alora-manual-checks.md) — pasteable Alora A/B probe prompt

- [`guides/claude-code-hooks.md`](./guides/claude-code-hooks.md) — Claude Code hooks adapter dogfood (ADR-0046)

- [`guides/`](./guides/) — smoke, enrichers, search-quality, publish (DEFER). Folder mounts are not in this version.

- [`design/`](./design/) — living design notes (roots, durable jobs, job map, improvements backlog)

- [`llm-provider-port.md`](./llm-provider-port.md) — dormant generic LLM port (version 2, [ADR-0060](./adr/0060-deprecate-messia-generic-llm-port.md); not an install requirement). [`messia-api-contract.md`](./messia-api-contract.md) is a deprecation pointer only.

- Package overview: [`../README.md`](../README.md)

- Pending ADRs: [`adr/README.md`](./adr/README.md)



## How to run



```bash

# Tool checkout (keep separate from the MCP client workspace under test)

cd <tools>\StarGate-SDD

npm ci

npm run build

npm test

npm start                    # MCP stdio (same as bare stargate-sdd / stargate-sdd-mcp)

npm run cli -- discover      # ops CLI: discover | index | status | init | setup | uninstall | doctor

npm run pack:smoke           # npm pack (same files npx installs) + tools/list from tarball

```



Operator install: [`guides/install-from-scratch.md`](./guides/install-from-scratch.md). Smoke: [`guides/zero-to-operator-test.md`](./guides/zero-to-operator-test.md) (VS Code + Claude Code). Install is `npx github:LivTech-Alora/stargatesdd setup` ([ADR-0057](./adr/0057-user-level-install-cwd-derived-roots.md)). Distribution: [ADR-0017](./Archive/adr/0017-operator-distribution-npx-init.md). Setup wizard: [ADR-0018](./Archive/adr/0018-interactive-setup-multi-client-mcp.md). Client priority: [ADR-0023](./Archive/adr/0023-operator-client-claude-code-docs-hygiene.md).



**Beta:** lexical search validation needs neither Ollama nor an LLM. Optional later (DEFER): Ollama for embeddings / query translate. Unlisted `stargate_answer` is a dormant generic LLM port (version 2, ADR-0060). messIA is permanently deprecated. The dormant base URL env is `STARGATE_LLM_BASE_URL` (`llmBaseUrl`); the port does not call it. The live-tree hardcoded messIA product-wiring cleanup for this pass is done. Remaining live mentions are deprecation records (ADR-0060, `docs/messia-api-contract.md`, north-star, this handoff, and short code comments), plus the status test that forbids `messia` in the status payload.



## Beta exit checklist (NOW — search without LLM)



1. MCP install / config (**VS Code + Claude Code extension first**; Claude Code §4.0b human sign-off **PASS** 2026-07-28; Copilot §4.0 alternate)

2. Multi-repo workspace setup (explicit `repo`; no silent cross-repo)

3. Validate **text** specialist search — lexical / ranked hits; no LLM

4. Validate **code** specialist search — lexical / ranked hits; no LLM

5. CLI / MCP ops green (`init`, `doctor`, `index`, `discover`, `status`)



**DEFER (not beta exit):** local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma); unlisted `stargate_answer` and the generic LLM API port (version 2, [ADR-0060](./adr/0060-deprecate-messia-generic-llm-port.md)); embeddings hybrid / semantic polish; npm publish. messIA is permanently deprecated, not a deferred backend. Pending ADR notes: [`adr/README.md`](./adr/README.md). See [`.agents/skills/north-star/SKILL.md`](../.agents/skills/north-star/SKILL.md).



## MCP tools + search contract (product cut)



| Tool | Role |

|------|------|

| `stargate_discover` | Repos, indexes, inferred specialists |

| `stargate_index` | Incremental/full **lexical** index (embeddings queue may exist — **DEFER** investment; default `embeddings.enabled=false`) |

| `stargate_search` | Vertical specialist search; **lexical only** after ADR-0025; identifier queries get a secondary hop-1 graph boost (ADR-0052); optional `fuse` / `fuseSpecialists` RRF merge (ADR-0039); optional `detail: "lean"\|"full"` |

| `stargate_grep` | Raw FTS (no translation); same `detail` flag |

| `stargate_neighbors` | Code symbol graph neighbors (`direction: out\|in\|both`; `hops` 1–3 ADR-0028); same `detail` flag |

| `stargate_status` | Lexical readiness, durable index job (no provider health / embedding queue) |

| `stargate_answer` | **Unlisted** after ADR-0025 — dormant generic LLM port (version 2, ADR-0060). messIA permanently deprecated. Product cut rejects the call. |



**Search contract:** require `query`; `specialist` (`code` \| `text` \| `db`) for single-specialist, **or** opt-in `fuse: true` / `fuseSpecialists` (ADR-0039 RRF). MCP mode = **lexical only** (ADR-0025). `db` is opt-in at index (`specialistIds` includes `db`). Pass `repo` when multiple units present. ADR-0024: minified `content[].text`; default `detail: lean`. Six listed tools; `stargate_answer` unlisted.



## Backlog (next)



**Product cut 0025–0046 Implemented (Archived).** Satellite mounts + ranking/goldens (0032–0034); **`db` specialist** ([0035](./Archive/adr/0035-database-specialist-ssdt-lexical-graph.md)) + EF entity graph ([0036](./Archive/adr/0036-ef6-entity-graph-enricher.md)); Alora SQL confidence ([0037](./Archive/adr/0037-alora-sql-call-site-confidence.md)); VB classic mounts ([0038](./Archive/adr/0038-vbnet-classic-mounts-lexical-graph.md)); **lexical fusion** ([0039](./Archive/adr/0039-lexical-text-code-result-fusion.md)); **FS watcher** ([0040](./Archive/adr/0040-fs-watcher-auto-reindex.md)); **global MCP + active context** ([0041](./Archive/adr/0041-global-mcp-active-workspace-context.md)); **watcher ignore + NuGet `packages/` skip** ([0042](./Archive/adr/0042-watcher-ignore-and-packages-exclude.md)); **simple gitignore → text-exclude seed** ([0043](./Archive/adr/0043-gitignore-simple-dir-text-exclude-seed.md)); **VS Code status** ([0044](./Archive/adr/0044-vscode-status-extension.md)); **Environment panel** ([0045](./Archive/adr/0045-vscode-environment-panel.md)); **Claude Code lifecycle adapter O1–O3** ([0046](./Archive/adr/0046-claude-code-lifecycle-adapter.md)). Schema mounts: [`guides/satellite-mounts.md`](./guides/satellite-mounts.md). Catalog: [`tools/db-catalog/README.md`](../tools/db-catalog/README.md). Enrichers: [`guides/code-enrichers.md`](./guides/code-enrichers.md).

**Pending NOW ADRs:** [0048](./adr/0048-interactive-alora-product-setup-index-policies.md) — Alora product-template contract (Phases 0–5 coded; **unsigned; do not continue the TTY checklist**). [0053](./adr/0053-discovery-configuration-single-source-of-truth.md) — `discovery.json` is the unit set when present (Phases 1/2/4/5/6 coded; Phase 3 = 0048 sign-off; **do not archive**). [0049](./adr/0049-environment-panel-indexing-management.md) — Environment panel 0.4.0 (remote VSIX smoke, operator). [0054](./adr/0054-operator-mcp-contract.md) — Phases 1–3 done 2026-12-10/11 (operator override, ahead of the 0048 sign-off). [0055](./adr/0055-retrieval-payload-fat-files-graph-paths.md) — Phases 1–3 done 2026-12-11 (numbers locked by direct operator decision; Phase 4 parked). Twin of 0053: template ADR-024. Alora table remains fallback when no contract. Queue: [`adr/README.md`](./adr/README.md). Precedence: [`guides/configuration-precedence.md`](./guides/configuration-precedence.md).

**Deferred:** [0047](./adr/0047-database-specialist-alora-daily-readiness.md) (`db` daily readiness) → improvements backlog **P1** (not a competing NOW ADR). Menu may still offer Include db + index.

**Closed recently:** [0064](./Archive/adr/0064-shared-text-decoding-for-indexing.md) (one text decoder for UTF-16 and BOM files), [0065](./Archive/adr/0065-text-fts-delete-by-rowid.md) (text FTS rows deleted by stored rowid), [0062](./Archive/adr/0062-ticket-init-localhost-page.md) (ticket `init` localhost page), [0061](./Archive/adr/0061-remove-folder-mounts.md) (folder mounts removed), [0052](./Archive/adr/0052-graph-assisted-lexical-ranking.md) (graph-assisted lexical ranking + class-seed inbound), [0051](./Archive/adr/0051-opt-in-claude-code-hooks-setup.md), [0050](./Archive/adr/0050-operator-index-progress-cheap-first-concurrency.md) (operator index progress / cheap-first / `--concurrency`), 0046, 0045, 0044, 0043, 0042, 0041, 0040, 0039, 0038, 0037, 0036, 0035, 0034, 0033, 0032, 0031, 0030, 0029, 0028, 0027, 0026, 0025, 0024, 0023, 0021, 0022, 0019, 0020.

### Index operator UX (ADR-0050 — tip)

- CLI: `npm run cli -- index <path>` prints stderr progress (TTY braille spinner when `--concurrency` is 1). Specialists run **text → code → db**.
- Cross-root: `--concurrency N` (default 1, max 3). Setup Index-now defaults to 2 when ≥2 units and prints an OK/fail summary.

### Batch execute later (ordered)

| Order | ADR | Architect | Ready | Depends on |
|------:|-----|-----------|-------|------------|
| 1 | [0048](./adr/0048-interactive-alora-product-setup-index-policies.md) | NOW | Phases 0–5 coded — template contract; **TTY checklist unsigned, do not continue it** | interactive runtime is [0062](./Archive/adr/0062-ticket-init-localhost-page.md) (Implemented) |
| 2 | [0053](./adr/0053-discovery-configuration-single-source-of-truth.md) | NOW | Phases 1/2/4/5/6 coded; **Phase 3 = 0048 sign-off** | 0048 sign-off to archive |
| — | [0049](./adr/0049-environment-panel-indexing-management.md) | NOW (carve-out) | Code in-tree — **VSIX smoke** | operator |
| — | [0054](./adr/0054-operator-mcp-contract.md) | NOW | Phases 1–3 `[x]` done 2026-12-10/11; Phase 4 out | done ahead of 0048 sign-off by explicit operator override (alora-method-tutorials backlog cleanup plan W5.1); did not touch 0048/0053 |
| — | [0055](./adr/0055-retrieval-payload-fat-files-graph-paths.md) | NOW | Phases 1–3 `[x]` done 2026-12-11; numbers locked by direct operator decision | done, by explicit operator override (same as 0054) |

Live Pending: **0048** (operator checklist still unsigned — no PASS; do not continue the TTY checklist; interactive init is [0062](./Archive/adr/0062-ticket-init-localhost-page.md), Implemented), **0053** (Phase 3 = a later operator record of the write outcomes, not a TTY PASS), **0049** (remote VSIX smoke still blocked: no remote VS Code session, no `stargate-status-0.4.0.vsix`), **0054** (Phases 1–3 done 2026-12-10/11, ahead of the 0048 sign-off, by explicit operator override; did not touch 0048/0053), **0055** (Phases 1–3 done 2026-12-11, ahead of the 0048 sign-off, by the same explicit operator override; numbers locked by direct operator decision, not invented by an agent). ADR-0047 Deferred. ADR-0056 and ADR-0060 Phase 3 are not in this sequence. DEFER LLM/answer/embeddings rows are **not** scheduled.

**Accepted sequence (2026-11-15, user; init runtime amended 2026-11-17 by ADR-0062).** Do not reorder 0049 / 0054 / 0055. (1) ADR-0062 is Implemented: interactive ticket `init` opens the localhost page. Do not continue the ADR-0048 TTY checklist. The checklist is still unsigned, and a recorded PASS is not in this file. CLOSEOUT of 0048 and ADR-0053 Phase 3 waits for an operator record of the write outcomes after that page exists. (2) In parallel, operator remote VSIX smoke for ADR-0049 (extension **0.4.0**) stays blocked (no remote VS Code session, no `stargate-status-0.4.0.vsix`); it does not block 0048. (3) ADR-0055 Phases 1–3 originally stayed in this sequence: Phase 1 would not start until the user named the file threshold, the body threshold, the child cap, and the `pathString` grammar (L4 `defer-numbers`, 2026-11-15; numbers then unset). **Follow-up (2026-12-11):** the user named all four directly (32 KiB file / body ≥ 2 KiB, 8 children, written example + 160-char cap), resolving `defer-numbers`, and Phases 1–3 were implemented and done that day by the same explicit operator override as (4) below. (4) ADR-0054 Phases 1–3 were not blocked by those numbers, and were done 2026-12-10/11 by explicit operator override of this sequence (alora-method-tutorials backlog cleanup plan W5.1), ahead of the ADR-0048 checklist; the work did not touch 0048/0053. `openWorldHint` true for `stargate_index` is the ADR lock, now coded. Phase 4 of 0054 and 0055 stays out. (5) ADR-0056 stays proposed. (6) ADR-0060 Phase 3 stays version 2. Debate record: [`.alora-method/branches/develop/debates/001-adr-0055-phase1-locks.md`](../.alora-method/branches/develop/debates/001-adr-0055-phase1-locks.md). Decision log: [`.alora-method/branches/develop/decisions/decision-log.md`](../.alora-method/branches/develop/decisions/decision-log.md).

### Improvements (kept drafts — not NOW ADRs)

See [`design/improvements-backlog.md`](./design/improvements-backlog.md):

- **P1** — db daily readiness (former 0047); discover/doctor sqlproj hint
- **P2** — narrow hbs parser; sandbox-db-verify↔goldens; shared .NET API enricher (loginportal/CNS)
- **P3** — css profile enable; idle-N-minutes watcher; JSON path profile
- **Parked** — UI specialist; html/css specialist surface; plus graph dogfood; text-noise; setup/db post-hook (superseded by 0048)

### NOW — next session / operator

- **ADR-0058 implemented (2026-11-04):** alora is an optional plugin (`src/plugins/alora/`: enrichers, `alora` profile, `alora-plus` folder hint, product `init` template). Core = lexical + graph + parsers, runs with `plugins: []`. Switch per machine: `stargate-sdd plugins list|enable|disable <id>` (`~/.stargate/plugins.json`; `STARGATE_PLUGINS` overrides; default `["alora"]`). `init --template <id>` / `--no-template` replace `--alora-template`. The index stores a code parse fingerprint in `meta`; a changed enricher / language set makes the next index re-parse and prune that repo once. `npm run build` prunes orphaned `dist/` outputs. **Next:** operator smoke with the plugin off and on (VS Code + Claude Code), then archive 0058. Separate npm package (option 3) stays DEFER. Callers outside this repo that pass `--alora-template` must switch to `--template alora`.

- **ADR-0057 implemented (2026-11-03):** one install per machine — `npx github:LivTech-Alora/stargatesdd setup` (HTML page: Apply, or Copy prompt for Claude Code; `--yes` / `--config` / `--terminal`; dev `--link`). App in `~/.stargate/app/current`, shims in `~/.stargate/bin`, user-level MCP for Claude Code / VS Code / Cursor **without env**. Roots come from location only: `discovery.json` walked up from the first MCP root / cwd (relative paths) → MCP roots → tool args → git toplevel. Active context, `use`, `bootstrap`, project MCP writes and the `STARGATE_WORKSPACE_ROOT` / `EXTRA_ROOTS` / `CODE_PROFILE` / `DISCOVERY_*` / `SDD_HOME` env are **gone** (no compat). Per repo / epic: `stargate-sdd init`. Remove: `stargate-sdd uninstall --yes`. **Next:** operator smoke on a second machine (two clones of the same branch → two DBs), then archive 0057. Template repo (ADR-024 twin) must drop `verify-stargate` activate / `.mcp.json` writes and call `init`.

- **ADR-0052 Implemented (2026-08-13):** hop-1 `stargate_neighbors` `direction: in` on a concrete C# class expands via outbound `implements` and unions DI callers. Identifier-like `stargate_search` applies a secondary hop-1 graph boost (re-rank + capped expansion). Lean mapper keeps `neighbors: []` and `count: 0`. Roslyn still DEFER. Dogfood: [`design/adr-0052-dogfood-aloramvc-35629.md`](./design/adr-0052-dogfood-aloramvc-35629.md).
- **ADR-0065 Implemented (2026-11-26):** `text_files.fts_rowid` links each text file to its `text_fts` row; writes and removals delete by that rowid instead of scanning FTS5 by `path`. An older index migrates once on open (no re-parse, no `--full`). alora-plus cold index 878 s to 137 s; text write step about 740 s to about 6 s; search output unchanged.
- **ADR-0063 Implemented and Archived, Phases 0-3 (2026-12-11, archived 2026-12-13):** a seeded ticket index (copy of a release base index + incremental) matches a cold index except for the repo label in artifact bodies; after ADR-0065 it saves about 110 s per new alora-plus ticket clone (137 s to 27 s). `STARGATE_INDEX_DIR` moves a unit's index out of the repo folder (default unchanged). `stargate-sdd base build|list|remove` caches a release-SHA index under `~/.stargate/base-index/<repo>/<sha>/`, refusing a base from another `INDEX_VERSION`, ADR-0064 text decoder, or parser fingerprint. A fresh clone's first non-`--full` index seeds from a usable cached base automatically (merge-base match) and rewrites the repo-folder-name label. Open gap: cache size/cleanup policy is not built.
- **ADR-0066 Implemented and Archived (2026-12-02):** all phases done. Phase 1 (tree data) and Phase 2 (page + Apply) shipped in `fce0da0`. Phase 3 added `setup --text-exclude` / `--import-gitignore`. PR #21 lets one page session Apply several repos. The operator checked it on alora-plus, aloradatabase, and alora-plus-ui. Scope: text exclusions join the machine `setup` page: repo list + per-repo folder tree, `.gitignore` import, one Apply for machine settings and each changed `text-exclude.json` (same file, `pathPrefixes`). Built-in duplicates dropped by default; entries the tree cannot show are kept. Drafted as 0064 (number taken by the archived text-decoding ADR).
- **ADR-0064 Implemented (2026-11-26):** one `decodeText` (UTF-16 LE/BE, UTF-8 BOM, repeated BOM) shared by the walk and the code, text, and db specialists; the code specialist skips binary. `meta.text_decoder` makes an older index re-hash every file once and re-parse only the files whose decoded text changed (alora-plus: 54 s once). Bump `TEXT_DECODER_VERSION` when `decodeText` output changes.
- **ADR-0062 Implemented (2026-11-17):** interactive ticket `init` (TTY, no `--yes`) opens the machine `setup` one-shot localhost page. `--yes` stays CLI and does not open a browser. No alora-method dependency. Do not mark the ADR-0048 checklist PASS.
- **ADR-0048 implementation ready for a later operator record (2026-08-10; runtime amended 2026-11-17):** Phases 0–5 coded; ADR **not** closed. The template flow runs under `stargate-sdd init` (ADR-0057). Do not continue the TTY checklist below. Do not CLOSEOUT from this note.
- **EXECUTE re-verify (2026-08-10):** adr-orchestrator EXECUTE started at Phase 1 — code already present; Phase 1 exit criteria confirmed (template load + remap + `--yes`; no epic row; CORE required; optional enable / exclude). Focused suites green: `alora-product-template` (16), `alora-defaults` (10), `cli-setup` (30), `cli-bootstrap` (14), `fs-index-watcher` (11) = **81 passed**. No further Phase 1 coding. Do **not** archive until manual checklist PASS.
- Folder mounts are removed (ADR-0061). `aloraclassic` is an optional companion (sticky default N). Index `aloradatabase` as its own unit. A leftover `mounts.json` is not read and is not deleted.
- **No MCP home per ticket:** one user-level entry; the ticket's companions live in `<ticket>/.StarGate-SDD/discovery.json` (written by `init`). Claude **hooks** ≠ MCP registration.
- **Clean reinstall:** `stargate-sdd uninstall --yes [--indexes] [--user-config]` from the ticket folder, then `npx github:LivTech-Alora/stargatesdd setup` and `stargate-sdd init --workspace <ticket.code-workspace>`.
- **Do not reopen** `stargate_answer` or embeddings (ADR-0025). messIA is permanently deprecated (ADR-0060). Do not implement the generic LLM client.

### Manual testing checklist (ADR-0048 — unsigned; not the next step)

ADR-0062 is Implemented. Interactive ticket `init` is the one-shot localhost page. Do not continue this TTY checklist. Do not mark it PASS. `--yes` remains the non-interactive check. Closeout of 0048 still needs an operator record of the write outcomes. This file does not record that PASS.

1. **Page init (Alora):** inside a real ticket folder whose `.code-workspace` lists `alora-plus` + companions:
   `stargate-sdd init --workspace <ticket.code-workspace>`. The page opens. Confirm the template: no epic row; remap/exclude works; classic sticky default off; Include db; index-now default off; auto-index ask. Result: `<ticket>/.StarGate-SDD/discovery.json` with **relative** paths, `codeProfile: alora` on plus. No `mounts.json`. No MCP config.
2. **`--yes` non-interactive:**
   `stargate-sdd init --yes --workspace <ws> --include-db --no-index-now`
   Does not open a browser. Confirm units = default companions (classic is not a unit unless the operator opts in on the page); no `mounts.json`; no silent index without `--index-now`.
3. **Location check:** open the ticket in VS Code + Claude Code; `stargate_status` → `roots.tier = discovery_config`; open a second clone → its own units / DBs.
4. **Optional APIs / Connect another:** `--enable-optional webservice2 --connect-repo <path>` only a unit when the path exists.
5. **Escape hatch:** `--no-template`, or uncheck the Alora template on the page → generic init (companions from `--workspace` / `--extra-roots`).
6. **Negative:** Confirm `init` does not write `mounts.json` and does not accept `--mounts` / `--classic-sticky`; six MCP tools unchanged (`stargate-sdd tools`). Index `aloradatabase` as its own unit.

### Needs user OK (optional follow-ups)

- **ADR-0048 operator record** → then CLOSEOUT (archive ADR, CONTINUITY, doc-keeper). **Do not archive until the user confirms.** An agent must not mark this PASS. The ADR-0048 checklist is still unsigned. Do not continue the TTY checklist. Interactive init is the ADR-0062 page (Implemented). The ADR-0055 number lock is resolved: the user named all four numbers directly 2026-12-11, and Phases 1–3 are done.
- **ADR-0049** Environment panel (in-tree **0.4.0**, ADR-0057 amendment): remote VSIX install + panel smoke (exclude dump, CLI mutate, setup prefill). **Blocked** for an agent session here: not a remote VS Code session; `artifacts/` has no `stargate-status-0.4.0.vsix` (newest packaged file is 0.3.0); the operator result is not recorded. Do not invent a smoke PASS.
- Optional Environment panel / Dump smoke (ADR-0045 baseline still valid).
- Optional operator fuse smoke (VS Code + Claude Code) on a ticket workspace.
- Optional plus **on-box** reindex after enricher upgrades. G6 / LLM / template swap / weak-body `SP_` / tree-sitter VB WASM / Claude O4–O8 remain DEFER.


### Known gaps / DEFER (no ADR or not NOW)



- **Method overloads / signatures** — artifacts `UNIQUE(path, name, source)` collapses same-name overloads to one row. **Do not implement now.** First step later = conceptual proof / evaluate worth — not jump to ADR unless evidence justifies it. See dogfood gaps **G6**.

- **G4** — governance docs ≠ indexed symbols (stale vocabulary); not a core product bug.

- **G5** — Cursor without sticky `extraRoots` / env; secondary host friction, not core product.

- **Custom FTS tokenizer / camelCase split** — search-quality backlog only.

- **VACUUM / aggressive optimize** — low-priority ops note; not an ADR.

- **Indexer latency follow-ons** — single-read dirty, text_fts skip, job heartbeat, parse pool — **DEFER** unless 0030 metrics regress (ADR-0031 Phase 0 skipped all).

- **Same-mtime + same-size content replace** — rare missed dirty after 0030 cheap detection; accept for product cut.

- **LLM bucket:** generic LLM API port is a **version 2 technical pending** (ADR-0060, scaffold wired and dormant, no provider tests). Dormant URL env is `STARGATE_LLM_BASE_URL` (unused). Live-tree hardcoded messIA product-wiring cleanup is done. messIA is permanently deprecated. Still deferred: Ollama / QueryNormalizer; listing `stargate_answer`; semantic/hybrid polish; embedding workers.

- **Central docs → code graph edges (`alora-central-documentation`)** — no dedicated plugin, and StarGate never writes to that repo (writes belong to its own tools and alora-method `alora-method-operation-central-docs`). **Trigger:** once several feature cards (`F-<APP>-XXXXX`) carry `codePaths` (2026-11-26: 0 cards, 0 `codePaths`), open an ADR to extend the existing `alora` plugin with doc → code edges (feature id → files matching `codePaths`). Needs a contract change: today enrichers only see the code unit, so cross-unit edges are new. Do not duplicate the hub's own `_index/` catalog.

- **`setup` fails on a leftover app copy held by a running server (EPERM)** — seen 2026-11-26 during the alora-method ADR-172 live check. `~/.stargate/app/1.2.0-87af6bd5` was an incomplete copy (no `COMPLETE_MARKER`, no `dist/`) whose `node_modules/better-sqlite3/build/Release/better_sqlite3.node` a running `node` process held open. `setup --yes` from the checkout copied to staging, ran `npm install --omit=dev`, then `fs.rmSync(target)` in `installApp` (`src/adapters/cli/app-install.ts`) threw `EPERM` and setup aborted. `pruneOldCopies` is best effort, so the same leftover survives `setup --link`. Fix direction: when the target is incomplete and cannot be removed, install to a fresh id (or `<id>.<n>`) instead of aborting, and report the locked copy. Blocks a live run of the ADR-172 copy-mode background repair.

- **REJECT for product cut:** IndexCoordinator-style renames; SQL job-claim tables; dual Claude / subagent ranking debate (use ADR-0039 StarGate fusion).

- Parking: UI / Docs specialists; **html/css opt-in**; plus graph dogfood; text-noise tuning; ADR-0013 leftovers; enricher plugin loader; ADR-0016 Phase 6 / ADR-0020 Phase 5 detach — unless product asks. **ADR-0020 Phase 4 watcher** closed as **0040**. **Global MCP + active context** closed as **0041**. **DB specialist v1** closed as **0035/0036**; **daily readiness** = Deferred **0047** → improvements P1. Setup/db post-hook framing superseded by **0048**.



### Backlog (later)



- `search_global` (explicit multi-repo only)

- ALORA template Codegraph → StarGate swap (agent/template refactor)

- Extra dogfood probes (Ninject bindings, SP `calls-sql-strong`, ViewModelsHelpers)



### Done (recent product / dogfood)

- **ADR-0060 (2026-11-14, Pending — not archived):** messIA is permanently deprecated. The answer scaffold is a dormant generic LLM port for version 2 (`STARGATE_LLM_BASE_URL` / `llmBaseUrl`, not called). Live-tree hardcoded messIA product-wiring cleanup is done. No provider client and no provider tests. Older bullets below that say "messIA/answer/embeddings stay DEFER" record the product cut at the time those ADRs closed; they do not keep messIA as a future backend.
- **ADR-0052 Implemented and Archived** (2026-08-13) — Graph-assisted lexical ranking + class-seed inbound neighbors; no Roslyn; six MCP tools unchanged. Dogfood: [`design/adr-0052-dogfood-aloramvc-35629.md`](./design/adr-0052-dogfood-aloramvc-35629.md).
- **ADR-0051 Implemented and Archived** (2026-08-12) — Opt-in Claude Code hooks in `setup`/`bootstrap` (`--hooks` / `--no-hooks`; interactive default Y); idempotent `~/.claude/settings.json` merge; lib.mjs path hardcodes removed; PostToolUseFailure → `ok:false`; dual-writer doc; SessionStart single `status --brief --with-coach`; O4–O12 still deferred.
- **ADR-0046 dogfood PASS** (2026-08-08) — O1 SessionStart OK (after `11ad7a4` plain-JS fix), O2 cwd coach OK, O3 telemetry OK (`host:claude-code` in epic `telemetry.sqlite`). Guide refreshed: disable = remove hooks; opt-in merge; `report hook` writes to Claude cwd.
- **ADR-0046 Implemented and Archived** (2026-08-07) — Claude Code lifecycle adapter O1–O3: `adapters/claude-code/` hooks + `status --brief` / `use --coach` / `report hook`; research O4–O12 archived; no new MCP tools; messIA/answer/embeddings stay DEFER.
- **ADR-0045 Implemented and Archived** (2026-08-07) — exceptional NOW carve-out: Environment webview + Dump Environment; extension **0.2.0**; honest telemetry; no marketplace; no MCP surface expansion; messIA/answer/embeddings stay DEFER.
- **ADR-0044 Implemented and Archived** (2026-08-07) — exceptional NOW carve-out: `extensions/vscode-stargate-status/` status bar (OK/warn/err) + Run Doctor; local-only VSIX packaging (`npm run package`); no marketplace; no MCP surface expansion; messIA/answer/embeddings stay DEFER.
- **ADR-0043 Implemented and Archived** (2026-08-06) — setup/bootstrap seeds simple root `.gitignore` dirs into `text-exclude.json` (additive merge; `--no-gitignore-exclude`); full walk-time parser stays DEFER.
- **ADR-0042 Implemented and Archived** (2026-08-06) — NuGet `packages/` in default `ignoreDirs` + built-in exclude; watcher case-insensitive ignore + index artifact basename harden; hermetic doctor/init APPDATA isolation in unit tests.
- **ADR-0041 Implemented and Archived** (2026-08-06) — global MCP + active-context pointer; MCP `no_active_context`; template verify writer; merge active-context into non-empty MCP roots; install/smoke/template docs.
- **ADR-0040 Implemented and Archived** (2026-08-06) — MCP FS watcher debounced incremental reindex; `STARGATE_WATCH=0` disable; design + install/smoke env docs.
- **ADR-0039 Implemented and Archived** (2026-08-03) — opt-in RRF lexical fusion on `stargate_search` (`fuse` / `fuseSpecialists`); CLI `--fuse`; dogfood F1–F7 PASS; six MCP tools unchanged. Core: `src/domain/rrf-fusion.ts`. Harness: `goldens-fusion.json`, `dump-fusion-baseline.mjs`, `compare-fusion.mjs`.
- **Dogfood ALORAMVC-37165 Medical Record Lite CLOSED** (2026-08-02) — 2/2 slices PASS; product cut worked; no ADR. Slice 1: AllDocuments→SummaryRepository→`PRC_GET_ALLDOCSSUMMARY` (`calls-sql-strong`); neighbors C# good; SP→table empty + short-name `repo_unknown` + grep multi-word noise = known non-blocking. Slice 2: PatientChart Index deps + certPeriod JS→`AllDocuments.GetByAdmission` (`calls-action`) + AllDocumentsViewModel single producer. Note: [`../tools/search-quality/runs/dogfood-aloramvc-37165-medical-record-lite.md`](../tools/search-quality/runs/dogfood-aloramvc-37165-medical-record-lite.md)
- **Client smoke ALORAMVC-37165 PASS 5/5** (2026-08-02, VS Code + Claude Code) — discover mounts; `ReportRepository` #7852; `GenerateClaim_AloraPlus` #151151 `mount/AloraBP/…`; neighbors via C# #50703 (VB leaf `out` empty by design); db `RPT_VISIT_NOTE_STATUS` #533. Note: [`../tools/search-quality/runs/adr-0038-client-smoke-pass.md`](../tools/search-quality/runs/adr-0038-client-smoke-pass.md)
- Remote prep via `<remote-drive>\` (robocopy SoT → `<remote-drive>\stargatesdd`; mounts.json; MCP sticky extras; **no live index over SMB** — copy warm index / on-box script). Note: [`../tools/search-quality/runs/adr-0038-remote-r-prep.md`](../tools/search-quality/runs/adr-0038-remote-r-prep.md)
- ADR-0038 Implemented and Archived — VB classic mounts: `runSqlPass` for vbnet (SqlCommand API-first + PRC_/FN_/RPT_); Phase 2 parser skipped; mount goldens **4/4**; live GenECFile→PRC_GET_ANSI837; **~20** mount `calls-sql*` edges
- ADR-0037 Implemented and Archived — Alora SQL API-first strong + `RPT_` allowlist; weak-body skips `SP_`
- ADR-0032–0034 Implemented and Archived — mounts + cross-mount neighbors + goldens/regression
- Operator smoke guide — [`guides/smoke-vscode-claude-code-mounts.md`](./guides/smoke-vscode-claude-code-mounts.md) (VS Code + Claude Code; neighbors tip for VB leaf)
- GenerateClaimForDS neighbors demo — plus #50703 → VB `GenerateClaim_AloraPlus` #151151 (`mount/AloraBP/…`); reverse in OK
- ADR-0034 ranking — exact-name injection for long query tokens; plus goldens **18/18**; mount goldens **3/3** (now **4/4** with M4 GenECFile)
- Mounts — generic `mounts.json`; path identity `mount/<id>/…`; text specialist shares parent DB; discover shows mounts on parent
- DB specialist research scaffold — archived [`Archive/20260731-database-specialist-research.md`](./Archive/20260731-database-specialist-research.md) (superseded by ADR-0035/0036)

- G3 ranking — exact-name base (24) + type boost (1.75×) for interface/class/… when name equals query; `IOasisEService` **#1** (id 49274); `npm test` **291**

- Ops dogfood (2026-07-30) — warm after exclude walk-skip: wallMs ~1.2–1.8s, `dirtyFiles: 0` (was ~85), `templatesFs: 0`, `filesTotal` 15525 (excludes omitted from walk)

- Exclude dirty-loop fix — walk/hash/stamp skip `text-exclude` paths; alora-plus seed + `.min` variants; test `does not restamp excluded paths`

- G2 live repair — 2049 ctor-overwrite residuals reparsed to `class` (`TimePeriod`, Franchise `AccountController`, …); script `g2-repair-ctor-residuals.cjs`

- ADR-0030 — indexer latency pack (mtime/size short-circuit, conditional backfill, batch file_state, walk caps, PRAGMAs, phase telemetry)

- ADR-0031 — follow-ons skipped (0030 metrics sufficient for product cut)

- G2 — skip C# constructors as symbols so class rows are not overwritten

- ADR-0029 — code hard-skip for `text-exclude.json`; alora-plus Grunt seed local

- ADR-0028 neighbors `hops`; `stargate_status` lexical-only + lock hint; `repo_unknown`; ADR-0027 target backfill

- Product-cut ADR-0025–0026 closed (do not reopen)



## Constraints



- **KISS** — minimum code that solves the problem

- **Token-first** — lean retrieval payloads; prefer ranked hits over dumps

- **English-only** repo artifacts (code, docs, commits, messages)

- **No MCP tool proliferation** — no Codegraph aliases; unlist answer (0025) rather than add tools

- **VS Code host + Claude Code extension first** — primary operator path (`.mcp.json`); Cursor / Copilot secondary



## Session transition (after a milestone / ADR)



Before commit or handoff: use **doc-keeper** (`.cursor/skills/doc-keeper`) and the phase-closure rule. Refresh this file with a four-part next-session block:



1. **Starting state** — tests (`npm test`); ADRs just closed

2. **Session objective** — next pending ADR under `docs/adr/`

3. **Core pending** / **Open questions** / **Nice-to-have**

4. **Exit criteria** — measurable close conditions



## Next-session prompt

1. **Starting state** — Product cut **0025–0046** + **[0050](./Archive/adr/0050-operator-index-progress-cheap-first-concurrency.md)** + **[0051](./Archive/adr/0051-opt-in-claude-code-hooks-setup.md)** + **[0052](./Archive/adr/0052-graph-assisted-lexical-ranking.md)** Implemented/Archived. **[0061](./Archive/adr/0061-remove-folder-mounts.md)** is Implemented: folder mounts are gone; companion roots stay. **[0062](./Archive/adr/0062-ticket-init-localhost-page.md)** is Implemented: interactive ticket `init` opens the localhost page; `--yes` does not. ADR-0053 code is in-tree. The user accepted the sequence in the backlog note above. Twin: template ADR-024. **[0047](./adr/0047-database-specialist-alora-daily-readiness.md)** Deferred. Precedence: [`guides/configuration-precedence.md`](./guides/configuration-precedence.md).

2. **Session objective** — ADR-0062 is Implemented (ticket `init` localhost page; `--yes` stays CLI; alora-method integration DEFER). Do not continue the ADR-0048 TTY checklist. The checklist is still unsigned. Do not mark PASS, and do not archive 0048 or 0053, without an operator record of the write outcomes. ADR-0049 remote VSIX smoke stays blocked (no remote VS Code session, no `stargate-status-0.4.0.vsix`) and does not block 0048. ADR-0054 and ADR-0055 Phases 1–3 are both done (2026-12-10/11, operator override of the accepted sequence, ahead of the ADR-0048 checklist; neither touched 0048/0053). ADR-0055's number lock (file threshold, body threshold, child cap, `pathString` grammar) was resolved 2026-12-11 by direct operator decision. Do not start ADR-0056 or ADR-0060 Phase 3.

3. **Core pending** / **Open questions** / **Nice-to-have**
   - **0048 manual sign-off** (blocks 0048 archive and 0053 Phase 3). Owner: operator. Not signed. Do not continue the TTY checklist. Interactive init is the ADR-0062 page.
   - **0049 smoke** blocked: no remote VS Code session, and no `stargate-status-0.4.0.vsix`. Owner: operator.
   - **0055 Phase 1** — done. The user named the file threshold, the body threshold, the child cap, and the `pathString` grammar 2026-12-11 (resolving L4 `defer-numbers`); all four locked at the ADR's own proposed defaults. Debate: [`.alora-method/branches/develop/debates/001-adr-0055-phase1-locks.md`](../.alora-method/branches/develop/debates/001-adr-0055-phase1-locks.md).
   - Without `discovery.json`: git toplevel of the cwd (ADR-0057). With contract: it is the unit set; `stargate-sdd init` derives text-exclude seeds from it. It does not write `mounts.json` (ADR-0061).
   - **Ops:** never live-index SQLite over SMB/`<remote-drive>\`; absolute repo paths; MCP entries carry no env (ADR-0057).
   - **DEFER / REJECT:** generic LLM port and embeddings/answer (ADR-0060; messIA permanently deprecated — do not implement a provider; do not call `STARGATE_LLM_BASE_URL`); Cursor-first; new MCP tools; ADR-0047 catalog/goldens; ADR-0056 enricher; Phase 4 of 0054 and 0055 (both done; Phase 4 parked, not required).

4. **Exit criteria** — ADR-0062 is Implemented and archived. The ADR-0048 checklist is still unsigned. Do not mark it PASS. Archive 0048 and close 0053 Phase 3 only after a recorded operator result of the write outcomes. Six MCP tools unchanged. ADR-0054 and ADR-0055 Phases 1–3 are both done (2026-12-10/11, operator override); ADR-0055's four locked numbers came from a direct operator decision 2026-12-11. No smoke PASS for 0049 without the operator result. CONTINUITY updated. Do not archive 0053 before Phase 3.

### Regression recipe (plus)

```powershell
cd <repos>\StarGate-SDD
npm test
node tools/search-quality/run-goldens.mjs --goldens tools/search-quality/goldens-alora.json --repo <repos>/alora-plus
node tools/search-quality/runs/adr-0034-neighbors-regression.mjs
```

Folder mounts are not in this version ([ADR-0061](./Archive/adr/0061-remove-folder-mounts.md)). Companion units stay separate indexes. Operator smoke: [`guides/zero-to-operator-test.md`](./guides/zero-to-operator-test.md).



### Beta checklist status (items 1–5)



| # | Item | Status |

|---|------|--------|

| 1 | MCP install / config (VS Code + Claude Code extension first) | **Pass** — programmatic smoke + **Claude Code human sign-off PASS** (Phases 1–6, 2026-07-28; [§4.0b](./guides/zero-to-operator-test.md)) + **VS Code `setup` smoke PASS** (2026-07-28). Primary path: Claude Code extension + project `.mcp.json` (not Copilot). Evidence: repo-a single-repo (`discover`, `index`, text+code search); parent multi-repo (`repo_required`, isolated repo-a/b); `grep` + `status`. Copilot §4.0 / Cursor remain secondary. |

| 2 | Multi-repo workspace (`repo` explicit) | **Pass (MCP smoke)** — 3 repos; `repo_required` without explicit `repo`. |

| 3 | Text specialist lexical | **Pass (self-dogfood)** — 5/5 text goldens (T5 → `docs/adr/`). alora-plus has no text goldens (code-only profile). |

| 4 | Code specialist lexical | **Pass** — 5/5 self-dogfood C1–C5; alora-plus **18/18** (`goldens-alora.json`; triage [`alora-triage-after.md`](../tools/search-quality/runs/alora-triage-after.md)). |

| 5 | CLI / MCP ops green | **Pass** — `npm test` green; CLI ops; MCP six-tool smoke (ADR-0025); **`npm run pack:smoke`** expects six tools after 0025. |



**ADR-0025 smoke (2026-07-29):** agent `tools/list` against built `dist` — 6 tools; answer absent; search mode `["lexical"]`; lexical search PASS; answer call → product-cut error. No Ollama.



**ADR-0024 smoke (2026-07-29; recheck 2026-07-30):** lean vs full PASS on VS Code + Claude Code (StarGate-SDD only) — `originalQuery` absent in lean when equal to `query`; snippets capped ~240; code lean hits without snippets; `repo` isolation.



**ADR-0026 operator smoke (2026-07-29):** VS Code + Claude Code — discover 2 units (`mcp_roots`); search `IDocumentTypeService` → id **48159**; neighbors `in` → 5 (DocumentTypeService implements; four controllers depends-on). Sticky companion via `.mcp.json` `STARGATE_EXTRA_ROOTS`.



**`repo_unknown` smoke (2026-07-30):** VS Code + Claude Code — invented nested path → `error: repo_unknown` + unit list; `OasisExportResult` → **67397**; neighbors `in` → 3 callers.



**ADR-0027 smoke (2026-07-30):** live alora-plus backfill → **26920** `target_id`; `neighbors(OAExportE#67344, out)` → `IOasisExporter` **67246** with path. After ADR-0030, backfill runs only on code writes / `--full` / `--repair-targets`.



**ADR-0028 smoke (2026-07-30):** `neighbors(OAExportE#67344, out, hops=2)` → hop2≥1 with resolved ids; `neighbors(IOasisExporter#67246, in, hops=2)` → hop1=3 / hop2=15 with ids. Reload MCP after build for VS Code.



**ADR-0017 closed (2026-07-28):** pack/source distribution sufficient for Beta exit item 1; `npm run pack:smoke` pass. npm publish Phase 2 **DEFER** until registry auth. **`setup`/`init` auto-local:** when run from a built checkout, MCP config uses `node …/dist/adapters/mcp/server.js` (no npm 404); `--npx` forces published entry post-publish.



## First action for a new session



1. Open this repo alone via `StarGate-SDD.code-workspace` (or the folder).

2. Skim this file + [`README.md`](../README.md) + north-star (**product cut** = lexical + graph; 0025–0046 Implemented/Archived).

3. Confirm SoT = `src/`; do not pull skills-graph docs into context; skip `docs/Archive/` unless asked.

4. Prefer MCP `stargate_*` tools (or CLI) over re-deriving behavior from Archive. Operator path: VS Code + Claude Code with the user-level entry from `npx github:LivTech-Alora/stargatesdd setup` (no env). Roots come from location (ADR-0057): `<epic>/.StarGate-SDD/discovery.json` found walking up from the opened folder **is** the unit set (`stargate-sdd init` writes it with relative paths); without it, the git repo of the folder. Cursor secondary. Precedence: [`guides/configuration-precedence.md`](./guides/configuration-precedence.md). Folder mounts are not in this version (ADR-0061). Claude hooks: [`guides/claude-code-hooks.md`](./guides/claude-code-hooks.md).

5. Pending ADRs: check [`adr/README.md`](./adr/README.md) and the accepted sequence in the backlog note above. **0062** is Implemented (ticket init page). **0048** operator checklist is still unsigned (user signs, not an agent). Do not continue the TTY checklist and do not mark it PASS. **0053** Phase 3 is that later operator record. **0049** remote VSIX smoke stays blocked (no remote VS Code session, no `stargate-status-0.4.0.vsix`). **0054** and **0055** Phases 1–3 both done (2026-12-10/11, operator override, ahead of the 0048 checklist); 0055's numbers were locked 2026-12-11 by direct operator decision. Do not archive 0048/0053 until the operator records PASS. Do not start 0056 or 0060 Phase 3.



### Index alora-plus (graph / ADR-0026)



```powershell

cd <repos>\StarGate-SDD



npm run cli -- index <repos>\alora-plus --full

# Or repair dangling targets without full reparse:

# node tools/search-quality/runs/adr-0026-backfill-targets.cjs <repos>\alora-plus\.StarGate-SDD\index.sqlite

```



Incremental index is cheap after ADR-0030 (warm ~seconds). Edge repair without dirty code: `npm run cli -- index <repos>\alora-plus --repair-targets`. Job map: [`design/codegraph-jobs-to-stargate.md`](./design/codegraph-jobs-to-stargate.md).

