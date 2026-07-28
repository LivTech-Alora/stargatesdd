# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

**Beta scope (NOW):** MCP install + multi-repo + **lexical** text/code search — **no LLM**. See [north-star](../../.agents/skills/north-star/SKILL.md) and [`../CONTINUITY.md`](../CONTINUITY.md).

| ADR | Status | Summary |
|-----|--------|---------|
| [0015](./0015-alora-plus-code-manual-validation.md) | Pending | Validate the `alora-plus` code index with lexical retrieval and no database specialist. |
| [0016](./0016-mcp-roots-multi-folder-index-units.md) | Pending | MCP `roots/list` + multi-folder index units (**after** 0017 publish + 0018 setup). |
| [0017](./0017-operator-distribution-npx-init.md) | Pending | npm/`npx`/`init` — Phases 1/3/4/5 + 2b done; **Phase 2 publish blocked** (DEFER until auth/user asks); NOW for MCP install / lexical smoke. |
| [0018](./0018-interactive-setup-multi-client-mcp.md) | Pending | VS Code-first `stargate-sdd setup` wizard + multi-client MCP registration (`init` = low-level writer). |
| [0019](./0019-workspace-sync-auto-index-policy.md) | Pending | Post-install `workspace plan|sync|enable` + auto-index policy (depends on ADR-0016 roots; background jobs via ADR-0020). |
| [0020](./0020-durable-index-jobs-resume-on-boot.md) | Pending | Durable index job + **lexical** resume-on-boot (DEFER vs beta; embedding drain DEFER further / non-blocking). |
| [0021](./0021-search-telemetry-reports.md) | Pending | Search telemetry enrich + CLI `report search` — **NOW Phase 0–1** for lexical Beta A/B; Phase 2+ / LLM eval DEFER. |

**Recommended execution order:** **Beta NOW** — operator MCP validation (exit items 1–2), [0021](./0021-search-telemetry-reports.md) Phase 0–1 evidence, ADR-0017 CLOSEOUT. After Beta (or when they unblock MCP install): 0018 (setup) → 0016 (roots) → **0020** (index job / resume, **lexical-first**) → 0019 (workspace/auto-index). ADR-0015 closeout remains independent. **Closed:** [0022](../Archive/adr/0022-per-repo-text-exclude-paths.md) (per-repo `text-exclude.json`).

## LLM / answer / embeddings — DEFER (post Beta)

No separate pending ADR for LLM integration. Existing code paths and archived ADRs (e.g. QueryNormalizer, answer vertical search, provider ports) may remain; **do not schedule** these as Beta NOW work:

| Item | Architect | Reason |
|------|-----------|--------|
| Local LLM (Ollama embeddings, QueryNormalizer / TranslateGemma) | **DEFER** | Beta = search without LLM; eval later only if worth it |
| `stargate_answer` / messIA generation | **DEFER** | Not a Beta exit item |
| messIA remote embeddings port | **DEFER** | Contract only; not Beta |
| Embedding-queue suppress-when-disabled / boot embedding drain | **DEFER** | LLM-path debt; lexical Beta must not depend on it |

When a pending ADR mentions answer/embeddings, treat those bullets as post-Beta unless they block pure lexical validation.

## Living ADR shape (pending)

Keep **one file** per workstream. Prefer short phases over companion docs.

| Section | Content |
|---------|---------|
| Status / Date | Pending until moved to Archive |
| Context | Why now |
| Decision | What we chose |
| Non-goals | Explicit outs |
| Phases | `[ ]` / `[~]` / `[x]` checklist |
| Exit criteria | Tests (`npm test`) + observable outcomes |
| Pending | Core / open questions / nice-to-have |
| Next-session prompt | Starting state · objective · pending buckets · exit criteria |

On close: follow the phase-closure rule; run **doc-keeper** before commit if live docs or ADRs changed.
