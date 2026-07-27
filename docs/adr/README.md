# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

| ADR | Status | Summary |
|-----|--------|---------|
| [0015](./0015-alora-plus-code-manual-validation.md) | Pending | Validate the `alora-plus` code index with lexical retrieval and no database specialist. |
| [0016](./0016-mcp-roots-multi-folder-index-units.md) | Pending | MCP `roots/list` + multi-folder index units (**after** 0017 publish + 0018 setup). |
| [0017](./0017-operator-distribution-npx-init.md) | Pending | npm/`npx`/`init` — Phases 1/3/4/5 done; **Phase 2 publish blocked**; **Phase 2b VS Code-first pivot** before CLOSEOUT. |
| [0018](./0018-interactive-setup-multi-client-mcp.md) | Pending | VS Code-first `stargate-sdd setup` wizard + multi-client MCP registration (`init` = low-level writer). |
| [0019](./0019-workspace-sync-auto-index-policy.md) | Pending | Post-install `workspace plan|sync|enable` + auto-index policy (depends on ADR-0016 roots). |

**Recommended execution order:** 0017 (2b + publish) → 0018 (setup) → 0016 (roots) → 0019 (workspace/auto-index). ADR-0015 closeout remains independent.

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
