# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Product cut (NOW):** lexical search/grep + graph neighbors + **identifier hop-1 ranking (ADR-0052)** + **database specialist** + EF entity graph + Alora SQL confidence + VB classic mounts + **lexical text+code(+db) fusion** + **FS watcher auto-reindex** + **global MCP + active workspace context** + **watcher ignore harden / NuGet packages walk skip** + **simple gitignore → text-exclude seed** + **VS Code status + Environment panel** + **Claude Code lifecycle adapter O1–O3** + **opt-in hooks in setup** (**ADR-0025–0046, 0051–0052 Implemented**). Still **no** operator semantic/hybrid, **no** messIA/`stargate_answer`. See [north-star](../../.agents/skills/north-star/SKILL.md).

| ADR | Status | Summary |
|-----|--------|---------|
| [0048](./0048-interactive-alora-product-setup-index-policies.md) | **Pending (setup NOW)** | Interactive Alora **product default template** CLI TTY menu: CORE + companions + optional connect (no epic row) → remap → db prompt → mounts → index-now / attach; extend bootstrap/setup; VS Code + Claude Code first; mockup design-only |
| [0049](./0049-environment-panel-indexing-management.md) | **Pending (panel carve-out)** | Environment panel indexing management: exclude dump + CLI-backed mutate (use/index/exclude/setup); extends 0045; no new MCP tools |
| [0053](./0053-discovery-configuration-single-source-of-truth.md) | **Pending (config SoT)** | `discovery.json` contract as single source of truth: StarGate consumes declared units instead of inferring product topology; one writer per derived artifact (`.mcp.json` / `mounts.json` / policy / active context); global MCP carries no topology; precedence documented + test-enforced. Reshapes 0048 |

**Deferred (not Pending NOW):**

| ADR | Status | Summary |
|-----|--------|---------|
| [0047](./0047-database-specialist-alora-daily-readiness.md) | Deferred → improvements | `db` daily readiness (catalog export, recipe, goldens) — draft in [`../design/improvements-backlog.md`](../design/improvements-backlog.md) P1; menu may still offer Include db |

**Portfolio note (2026-08-13):** Closed [0052](../Archive/adr/0052-graph-assisted-lexical-ranking.md) — graph-assisted lexical ranking + class-seed inbound (existing SQLite edges; Roslyn DEFER). Setup menu [0048](./0048-interactive-alora-product-setup-index-policies.md) remains Pending (manual test). [0047](./0047-database-specialist-alora-daily-readiness.md) stays improvements. LLM/answer/embeddings rows below stay **DEFER**.

**Portfolio note (2026-08-15):** Opened [0053](./0053-discovery-configuration-single-source-of-truth.md) — configuration SoT. Evidence: the epic index-unit map is restated in six places with no declared precedence; `.mcp.json` and `mounts.json` each have two writers (StarGate CLI + template PowerShell); Alora product topology is compiled into `src/adapters/cli/alora-product-template.ts`; global VS Code MCP pins one epic's `STARGATE_EXTRA_ROOTS` for every workspace. **Sequencing:** 0053 reshapes [0048](./0048-interactive-alora-product-setup-index-policies.md), which is code-complete (all phases `[x]`) and Pending only on operator manual sign-off. 0053 Phase 3 is therefore a **refactor of landed code** — sign off and archive 0048 against current behavior first, then swap its hardcoded table for the contract with the TTY screens unchanged. Phase 6 is a cross-repo handoff to the ALORAPLUS MVC5 template repo (generator), not work in this repo.

**Closed (recent archive):** [0052](../Archive/adr/0052-graph-assisted-lexical-ranking.md) (graph-assisted lexical ranking + class-seed inbound neighbors), [0051](../Archive/adr/0051-opt-in-claude-code-hooks-setup.md) (opt-in Claude Code hooks in setup), [0050](../Archive/adr/0050-operator-index-progress-cheap-first-concurrency.md) (index progress / cheap-first / concurrency), [0046](../Archive/adr/0046-claude-code-lifecycle-adapter.md), [0045](../Archive/adr/0045-vscode-environment-panel.md), [0044](../Archive/adr/0044-vscode-status-extension.md), [0043](../Archive/adr/0043-gitignore-simple-dir-text-exclude-seed.md), [0042](../Archive/adr/0042-watcher-ignore-and-packages-exclude.md), [0041](../Archive/adr/0041-global-mcp-active-workspace-context.md), [0040](../Archive/adr/0040-fs-watcher-auto-reindex.md), [0039](../Archive/adr/0039-lexical-text-code-result-fusion.md) through [0025](../Archive/adr/0025-lexical-only-product-cut.md). Beta exit items 1–5 **done**.

## Batch execute later (ordered)

| Order | ADR | Architect | Depends on | Notes |
|------:|-----|-----------|------------|-------|
| 1 | [0048](./0048-interactive-alora-product-setup-index-policies.md) | NOW | — | Phase 0 UX locked → Phase 1+ CLI TTY (product template; no epic row) → remap → specialists → index-now → attach → watcher → mounts. REJECT day-watcher-sleep + dump-all + HTML runtime. **Sequencing vs 0053 unresolved** |
| 2 | [0053](./0053-discovery-configuration-single-source-of-truth.md) | NOW | 0048 sign-off (Phase 3 only) | Phase 1–2 contract + consumer (no behavior change without a contract) → Phase 3 single writer (`setup --from-discovery-config`; removes hardcoded Alora table) → Phase 4–5 global-MCP hygiene + staleness hash → Phase 6 cross-repo generator handoff |

**Out of batch (do not schedule as NOW ADR):** ADR-0047 (improvements P1); DEFER LLM bucket (Ollama, QueryNormalizer, answer/messIA, semantic/hybrid); REJECT dual-Claude ranking debate; O4–O8 Claude hook follow-ons and O9–O12 rejects; parked html/css / UI specialist / plus graph dogfood / text-noise; optional ops without ADR unless user opens one. Further operator UX (Restart MCP, marketplace) stays **DEFER**.

## Next-cut order (recommended)

1. **ADR-0048** Phase 1+ via **adr-orchestrator** — Phase 0 UX locked; implement CLI TTY template flow ([`alora-epic-default-template.md`](../design/alora-epic-default-template.md), mockup design-only). Handoff: [`../design/handoff-implement-adr-0048.md`](../design/handoff-implement-adr-0048.md).
2. **ADR-0048** Phase 1–2 — template load / path remap + specialist/index-now.
3. **ADR-0048** Phase 3–5 — attach policy, watcher roots, mounts.
4. **Improvements P1** (optional after/beside; not blocking) — db daily readiness + discover/doctor sqlproj hint — see [`../design/improvements-backlog.md`](../design/improvements-backlog.md).
5. Optional: Environment panel / fuse / activate smokes (0044–0046 follow-ons).

## LLM / answer / embeddings — DEFER (product cut)

| Item | Architect | Reason |
|------|-----------|--------|
| Local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma) | **DEFER** | Product cut = lexical + graph |
| `stargate_answer` / messIA generation | **DEFER** | Unlisted from MCP (ADR-0025); code may remain |
| messIA remote embeddings port | **DEFER** | Contract only |
| Embedding-queue / semantic/hybrid polish | **DEFER** | Not operator-facing |
| ADR-0021 Phase 3 LLM eval | **DEFER** | Post-cut only if worth it |
| Dual Claude / subagent ranking debate | **REJECT** | Token cost, non-deterministic; use ADR-0039 StarGate fusion |
| ALORA template Codegraph → StarGate swap | **DEFER** | Graph jobs measured; agent/template refactor later |
| Dogfood G3 (interface ranking bury) | **Done** | Exact-name base + type boost |
| Method overloads / signatures (UNIQUE collapse) | **DEFER** | Dogfood **G6** |
| Custom FTS tokenizer / camelCase split | **DEFER** | Search-quality backlog |
| Indexer latency follow-ons | **DEFER** unless metrics regress | ADR-0031 skipped |
| DLL / IL reflection for classic interop | **REJECT** | Mounts index source only (ADR-0032/0033) |
| Live `Invoke-Sqlcmd` inside StarGate indexer | **REJECT v1** | Use SSDT files; optional offline JSON ingest (0035 Phase 6) |
| Weak-body `SP_` SQL names | **DEFER** | ADR-0037 — avoid `sp_*` noise; API-first covers execute sites |
| Tree-sitter VB WASM / full MVC·EF·Ninject VB | **DEFER** | ADR-0038 closed with custom regex + SQL pass only |
| Thin Claude fuse skill (docs only) | **DEFER** | ADR-0039 follow-on; non-blocking |
| ADR-0020 Phase 5 detached CLI worker | **DEFER** | Index-while-IDE-closed only if product asks |
| `stargate_status` watcher schema | **DEFER** | ADR-0040 — stderr sufficient for v1 |
| Setup wizard default `--global` | **DEFER** | ADR-0041 — project pin remains valid; docs prefer-global |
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
