# Pending ADRs

Implemented decisions live in [`../Archive/adr/`](../Archive/adr/).

**Lifecycle:** propose here (Status: Pending) → implement with phase checkmarks → on exit criteria met, move to Archive (Status: Implemented) and refresh [`../CONTINUITY.md`](../CONTINUITY.md).

| ADR | Status | Summary |
|-----|--------|---------|
| [0015](./0015-alora-plus-code-manual-validation.md) | Pending | Validate the `alora-plus` code index with lexical retrieval and no database specialist. |
| [0016](./0016-mcp-roots-multi-folder-index-units.md) | Pending | MCP `roots/list` + multi-folder index units (later phase; after 0015). |
| [0017](./0017-operator-distribution-npx-init.md) | Pending | npm publish + `npx` MCP entry + opt-in `stargate-sdd init` (no silent `postinstall` config). |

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
