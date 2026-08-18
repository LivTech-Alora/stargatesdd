# Index units and root resolution (ADR-0016 + ADR-0041)

**Status:** Contract in `src/domain/index-unit.ts`; MCP `roots/list` cache/refresh in `src/adapters/mcp/` (Phase 2); discovery prefers MCP/tool roots (Phase 3); default index always runs `text` plus applicable `code` (Phase 4); active-context tier + merge (ADR-0041).

## Index unit

One IDE workspace folder (or explicit root) maps to one SQLite index at `<unit>/.StarGate-SDD/index.sqlite`. Git is not required — a documentation folder without `.git` is a valid unit.

`RepoDescriptor` (discovery output) describes each resolved unit after filesystem scan and specialist inference. `hasIndex` / status remain per unit.

## Resolution order

**When `discovery.json` resolves (ADR-0053):** that contract **is** the unit set. MCP roots / tool args do not add undeclared winners. Env is an ops escape hatch. See [`../guides/configuration-precedence.md`](../guides/configuration-precedence.md).

**When no contract:** the table below is unchanged (`resolveIndexUnitRoots` + sticky env/active merge).

| Priority | Source | When used |
|----------|--------|-----------|
| 1 | MCP `roots/list` (`file://` URIs) | Client advertises roots capability and returns a non-empty list |
| 2 | Tool args | `workspaceRoot`, `extraRoots`, explicit `repos` on MCP tools / CLI paths |
| 3 | Environment | `STARGATE_WORKSPACE_ROOT`, sticky `STARGATE_EXTRA_ROOTS` (CSV or JSON array of absolute paths) |
| 4 | Active context | `%USERPROFILE%\.stargate\active-context.json` (`primaryRoot` + `extraRoots`; override `STARGATE_ACTIVE_CONTEXT`) |
| 5 | `process.cwd()` | CLI last resort; MCP tools refuse silent cwd (`no_active_context`) |

`resolveIndexUnitRoots()` implements the tiers. Sticky `STARGATE_EXTRA_ROOTS` **and** active-context primary+extras **merge** into the MCP and tool tiers so companions (and Alora primary) stay visible when the IDE only advertises the ticket folder. Active-context-only resolution stays primary-first (not alphabetically re-sorted). MCP tool handlers call `resolveToolRoots()` after refreshing `McpRootsCache` (session start + `notifications/roots/list_changed`).

## Discovery (Phase 3)

`FilesystemRepoDiscovery.discover(workspaceRoot, extraRoots)`:

1. Candidate set = `workspaceRoot` + `extraRoots` (MCP/tool-supplied units).
2. Nested-`.git` walk runs **only** when `extraRoots` is empty (single parent directory with nested clones).
3. Nested clones already present in the candidate set are not duplicated (case-insensitive path keys).
4. Multi-root MCP / tool siblings skip nested-`.git` expansion entirely.

## Default index specialists (Phase 4)

When `stargate_index` / CLI `index` omits `specialistIds`:

1. Discover the unit and score specialists.
2. Always include `text` (grep / `text_fts` corpus).
3. Include `code` when its discovery score meets the active threshold (`defaultIndexSpecialistIds`).

Explicit `specialistIds` remains an operator override (e.g. `["code"]` only skips the text corpus). Prefer omitting the field for normal operator use.

## MCP roots integration (Phase 2)

- Client advertises `capabilities.roots` (optional `listChanged`).
- Server calls `roots/list` after initialize and on list-changed notifications.
- Only `file://` URIs are cached; other schemes are dropped.
- Cached URIs feed `resolveIndexUnitRoots` → `workspaceRoot` + `extraRoots` for discover/search/index/grep/neighbors/status (answer path unlisted / DEFER).
- When the MCP tier yields multiple units and `stargate_index` omits `repos`, those unit paths are indexed directly.

## Active context (ADR-0041)

Machine-local pointer written by Alora `verify-stargate.ps1` / `/cmd-verify-stargate` or CLI `stargate-sdd use` / `activate`:

| Field | Role |
|-------|------|
| `epicRoot` | Ticket / epic folder |
| `primaryRoot` | Default index unit (alora-plus) |
| `extraRoots` | Companions (db, ui, classic, …) |
| `codeProfile` | Optional hint (`alora`) |
| `activatedAt` / `source` / `hash` | Observability |

Single pointer per machine — **last activate wins**. Concurrent IDEs on different epics are unsupported in v1.

Global MCP (user-profile `stargate-sdd` without sticky `STARGATE_WORKSPACE_ROOT`) relies on this file. When MCP has no roots/tool/env/active context, tools fail with `no_active_context` (never silent wrong-cwd search). `stargate_status` may include a lean `activeContext` summary.

## Fallback when `roots/list` is unsupported

Many MCP clients (or sessions without the roots capability) do not expose workspace folders. StarGate keeps the transitional path:

1. Per-tool `workspaceRoot` / `extraRoots` / `repos` on `stargate_discover` and siblings.
2. `STARGATE_WORKSPACE_ROOT` and sticky `STARGATE_EXTRA_ROOTS` in MCP env (project or global registration via `init` / `setup`).
3. Active context pointer (global MCP + verify/activate).
4. `process.cwd()` of the MCP server process (CLI only).

`setup` / `init` auto-write sticky companions when known: folders from a `.code-workspace` next to `--target` (excluding the primary root), or explicit `--extra-roots <csv>` / `--workspace <file.code-workspace>`. Unrelated env keys on an existing `stargate-sdd` entry are preserved on `--force` replace.

`STARGATE_EXTRA_ROOTS` accepts a CSV of absolute paths (`c:/Repo/alora-plus,c:/Repo/other`) or a JSON array string (`["c:/Repo/alora-plus"]`). Prefer CSV in `.mcp.json` `env` blocks. Paths merge with MCP `roots/list` and optional per-call `extraRoots` (deduped).

Operators on multi-root workspaces should either use a roots-capable client (VS Code first), let `setup`/`init` write `STARGATE_EXTRA_ROOTS`, or pass `extraRoots` per call. Do not require `STARGATE_WORKSPACE_ROOT` once roots integration is complete and validated.

## CLI workspace fallback (ADR-0019)

When MCP roots are unavailable (or for scripted maintenance), operators use path-explicit CLI:

- `workspace plan` — parse `.code-workspace` (JSONC); list units + effective auto-index policy
- `workspace sync [--yes]` — index missing lexical text per policy (`off` / `ask`+`--yes` / `missing-text`); concurrency 1 via ADR-0020
- `workspace enable` — write `.stargate-sdd.json` (or `--user` config)

The MCP adapter does **not** parse `.code-workspace` as primary discovery. Policy file: workspace `.stargate-sdd.json` next to the `.code-workspace` (or folder root); precedence workspace > user > `off`.

### Attach / activate policy (ADR-0048 Phase 3)

Alora product template setup defaults attach policy to **`ask`** (Screen G). Never silently full-index unknown large trees on attach.

| Policy | Behavior |
|--------|----------|
| `off` | No auto-index on sync |
| `ask` | Require `--yes` (or TTY confirm path) before indexing missing units |
| `missing-text` | Index missing lexical text without confirm |

`missing-index` was considered as a new enum; **not added** — use `ask` (recommended) or `missing-text`. Index-now during setup is a separate explicit confirm (default **No** on TTY; `--index-now` for `--yes`).

### Watcher roots hygiene (ADR-0048 Phase 4)

FS watcher (`STARGATE_WATCH`) watches **resolved index-unit roots** for the MCP process lifetime. `setRoots` drops watchers for units that leave roots/active-context. **REJECT** day-based idle sleep; disable with `STARGATE_WATCH=0`.

## Related

- [ADR-0016](../Archive/adr/0016-mcp-roots-multi-folder-index-units.md) — full decision and phases
- [ADR-0041](../Archive/adr/0041-global-mcp-active-workspace-context.md) — global MCP + active-context pointer
- [ADR-0019](../Archive/adr/0019-workspace-sync-auto-index-policy.md) — workspace plan/sync/enable + auto-index policy
- [ADR-0048](../adr/0048-interactive-alora-product-setup-index-policies.md) — Alora product template setup (Pending)
- `src/domain/active-context.ts` — pointer path/read/write
- `src/adapters/mcp/mcp-roots-cache.ts` — roots list cache + refresh
- `src/adapters/mcp/resolve-tool-roots.ts` — MCP/tool → discover args
- `src/infrastructure/discovery/repo-discovery.ts` — candidate roots, secondary nested-`.git`, `defaultIndexSpecialistIds`
- `src/application/workspace-plan.ts` / `workspace-sync.ts` / `workspace-enable.ts` — CLI workspace ops
- `src/adapters/cli/alora-product-template.ts` — template remap / mounts / index-now
- `src/infrastructure/indexing/fs-index-watcher.ts` — setRoots hygiene
