# Index units and root resolution (ADR-0016 Phase 1)

**Status:** Contract defined in `src/domain/index-unit.ts`; MCP `roots/list` integration is Phase 2.

## Index unit

One IDE workspace folder (or explicit root) maps to one SQLite index at `<unit>/.StarGate-SDD/index.sqlite`. Git is not required — a documentation folder without `.git` is a valid unit.

`RepoDescriptor` (discovery output) describes each resolved unit after filesystem scan and specialist inference.

## Resolution order

| Priority | Source | When used |
|----------|--------|-----------|
| 1 | MCP `roots/list` (`file://` URIs) | Client advertises roots capability and returns a non-empty list (Phase 2+) |
| 2 | Tool args | `workspaceRoot`, `extraRoots`, explicit `repos` on MCP tools / CLI paths |
| 3 | Environment | `STARGATE_WORKSPACE_ROOT`, optional `STARGATE_EXTRA_ROOTS` (future) |
| 4 | `process.cwd()` | Last resort when nothing else is set |

`resolveIndexUnitRoots()` implements tiers 1–4. Discovery applies nested `.git` expansion only as a **secondary** heuristic under a single parent root (Phase 3).

## Fallback when `roots/list` is unsupported

Many MCP clients (or sessions without the roots capability) do not expose workspace folders. StarGate keeps the transitional path:

1. Per-tool `workspaceRoot` / `extraRoots` / `repos` on `stargate_discover` and siblings.
2. `STARGATE_WORKSPACE_ROOT` in MCP env (project or global registration via `init` / `setup`).
3. `process.cwd()` of the MCP server process.

Operators on multi-root workspaces should either use a roots-capable client (VS Code first — validate in Phase 6) or pass `extraRoots` until MCP roots land. Do not require `STARGATE_WORKSPACE_ROOT` once roots integration is complete.

## Related

- [ADR-0016](../adr/0016-mcp-roots-multi-folder-index-units.md) — full decision and phases
- `src/infrastructure/discovery/repo-discovery.ts` — current nested-`.git` heuristic (unchanged until Phase 3)
