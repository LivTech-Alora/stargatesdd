# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Product cut (NOW):** lexical search/grep + graph neighbors + **database specialist** + EF entity graph + Alora SQL confidence + VB classic mounts + **lexical text+code(+db) fusion** + **FS watcher auto-reindex** + **global MCP + active workspace context** + **watcher ignore harden / NuGet packages walk skip** + **simple gitignore → text-exclude seed** + **VS Code status + Environment panel** (**ADR-0025–0045 Implemented**). Still **no** operator semantic/hybrid, **no** messIA/`stargate_answer`. See [north-star](../../.agents/skills/north-star/SKILL.md).

| ADR | Status | Summary |
|-----|--------|---------|
| *(empty)* | — | No Pending ADRs |

**Portfolio note (2026-08-07):** Live Pending queue **empty**. Last closed: [0045](../Archive/adr/0045-vscode-environment-panel.md) (Environment webview + Dump Environment; extends [0044](../Archive/adr/0044-vscode-status-extension.md)). LLM/answer/embeddings rows below stay **DEFER**.

**Closed (recent archive):** [0045](../Archive/adr/0045-vscode-environment-panel.md), [0044](../Archive/adr/0044-vscode-status-extension.md), [0043](../Archive/adr/0043-gitignore-simple-dir-text-exclude-seed.md), [0042](../Archive/adr/0042-watcher-ignore-and-packages-exclude.md), [0041](../Archive/adr/0041-global-mcp-active-workspace-context.md), [0040](../Archive/adr/0040-fs-watcher-auto-reindex.md), [0039](../Archive/adr/0039-lexical-text-code-result-fusion.md) through [0025](../Archive/adr/0025-lexical-only-product-cut.md). Beta exit items 1–5 **done**.

## Batch execute later (ordered)

| Order | ADR | Architect | Depends on | Notes |
|------:|-----|-----------|------------|-------|
| — | *(none)* | — | — | Queue empty after 0045 closeout |

**Out of batch (do not schedule):** DEFER LLM bucket (Ollama, QueryNormalizer, answer/messIA, semantic/hybrid); REJECT dual-Claude ranking debate; optional ops (plus reindex, multi-SSDT) without ADR unless user opens one. Further operator UX (Restart MCP, marketplace) stays **DEFER**. Local VSIX install for ADR-0045 is documented in the extension README.

## Next-cut order (recommended)

1. Optional F5 / local `npm run package` + `code --install-extension` smoke of Environment panel + Dump (ADR-0045 / `0.2.0`).
2. Optional operator fuse smoke on VS Code + Claude Code (`fuse: true` / `fuseSpecialists`).
3. Optional VS Code global MCP + `/cmd-verify-stargate` activate smoke.
4. Optional alora-plus warm-reindex smoke after ADR-0042 (no `packages/` walk; no watcher cascade).
5. Optional setup smoke: repo with non-builtin `.gitignore` dirs → `text-exclude.json` (ADR-0043).
6. Optional plus reindex after StarGate upgrades that change enrichers.
7. Optional backlog: multi-SSDT units, catalog drift report, weak-body `SP_`, G6 overloads — only with explicit OK.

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

## Living ADR shape (pending)

Keep **one file** per workstream. Prefer short phases over companion docs.

On close: follow the phase-closure rule; run **doc-keeper** before commit if live docs or ADRs changed.
