# Index units and root resolution (ADR-0016 + ADR-0057)

**Status:** Contract in `src/domain/index-unit.ts`; MCP `roots/list` cache/refresh in `src/adapters/mcp/` (Phase 2); discovery prefers MCP/tool roots (Phase 3); default index always runs `text` plus applicable `code` (Phase 4); location-only tiers (ADR-0057).

## Index unit

One IDE workspace folder (or explicit root) maps to one SQLite index at `<unit>/.StarGate-SDD/index.sqlite`. Git is not required — a documentation folder without `.git` is a valid unit.

`RepoDescriptor` (discovery output) describes each resolved unit after filesystem scan and specialist inference. `hasIndex` / status remain per unit.

## Resolution order (ADR-0057)

Roots come from location only — no stored "active" state, no topology env. First non-empty tier wins:

| # | Tier | Source |
|---|------|--------|
| 1 | `discovery_config` | `<dir>/.StarGate-SDD/discovery.json` found by walking **up** from the anchor; stops at an epic root (`.claude/repos.json`) without a contract |
| 2 | `mcp_roots` | MCP `roots/list` (`file://` URIs), plus tool `extraRoots` |
| 3 | `tool` | Tool args `workspaceRoot`, `extraRoots`, explicit `repos` |
| 4 | `cwd_git` | `git rev-parse --show-toplevel` of the cwd |
| 5 | `cwd` | The cwd itself — CLI only; the MCP server throws `WorkspaceRootNotFoundError` (`no_workspace_root`) |

**Anchor:** first MCP root → tool `workspaceRoot` → cwd.

When `discovery.json` resolves (ADR-0053), the contract **is** the unit set in declared order (primary first); MCP roots / tool args do not add undeclared units. Unit and mount paths may be relative to the epic folder (parent of `.StarGate-SDD/`). See [`../guides/configuration-precedence.md`](../guides/configuration-precedence.md).

`resolveIndexUnitRoots()` implements the tiers; `resolveRootsFromLocation()` adds the `discovery.json` walk. MCP tool handlers call `resolveToolRoots()` after refreshing `McpRootsCache` (session start + `notifications/roots/list_changed`). `stargate_status`, `status --brief` (`roots=<tier>`) and `doctor` report the tier, the anchor and the units.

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

## Fallback when `roots/list` is unsupported

Many MCP clients (or sessions without the roots capability) do not expose workspace folders. Then:

1. `discovery.json` walked up from tool `workspaceRoot` or the server cwd (Claude Code starts MCP in the project folder).
2. Per-tool `workspaceRoot` / `extraRoots` / `repos` on `stargate_discover` and siblings.
3. Git toplevel of the MCP server cwd.

A user-level server launched from the home folder with no roots and no tool args fails with `no_workspace_root` — never a silent home-folder index.

Multi-root operators should either use a roots-capable client (VS Code first), write a `discovery.json` with `stargate-sdd init --workspace` / `--extra-roots`, or pass `extraRoots` per call.

## CLI workspace fallback (ADR-0019)

When MCP roots are unavailable (or for scripted maintenance), operators use path-explicit CLI:

- `workspace plan` — parse `.code-workspace` (JSONC); list units + effective auto-index policy
- `workspace sync [--yes]` — index missing lexical text per policy (`off` / `ask`+`--yes` / `missing-text`); concurrency 1 via ADR-0020
- `workspace enable` — write `.stargate-sdd.json` (or `--user` config)

The MCP adapter does **not** parse `.code-workspace` as primary discovery. Policy file: workspace `.stargate-sdd.json` next to the `.code-workspace` (or folder root); precedence workspace > user > `off`.

### Attach / activate policy (ADR-0048 Phase 3)

The Alora product template in `init` defaults attach policy to **`ask`** (Screen G). Never silently full-index unknown large trees on attach.

| Policy | Behavior |
|--------|----------|
| `off` | No auto-index on sync |
| `ask` | Require `--yes` (or TTY confirm path) before indexing missing units |
| `missing-text` | Index missing lexical text without confirm |

`missing-index` was considered as a new enum; **not added** — use `ask` (recommended) or `missing-text`. Index-now during `init` is a separate explicit confirm (default **No** on TTY; `--index-now` for `--yes`).

### Watcher roots hygiene (ADR-0048 Phase 4)

FS watcher (`STARGATE_WATCH`) watches **resolved index-unit roots** for the MCP process lifetime. `setRoots` drops watchers for units that leave the resolved roots. **REJECT** day-based idle sleep; disable with `STARGATE_WATCH=0`.

## Related

- [ADR-0016](../Archive/adr/0016-mcp-roots-multi-folder-index-units.md) — full decision and phases
- [ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md) — user-level install, cwd-derived roots
- [ADR-0019](../Archive/adr/0019-workspace-sync-auto-index-policy.md) — workspace plan/sync/enable + auto-index policy
- [ADR-0048](../adr/0048-interactive-alora-product-setup-index-policies.md) — Alora product template setup (Pending)
- `src/domain/discovery-config.ts` — `discovery.json` walk, relative paths
- `src/domain/code-profile.ts` — per-repo code profile
- `src/adapters/mcp/mcp-roots-cache.ts` — roots list cache + refresh
- `src/adapters/mcp/resolve-tool-roots.ts` — MCP/tool → discover args
- `src/infrastructure/discovery/repo-discovery.ts` — candidate roots, secondary nested-`.git`, `defaultIndexSpecialistIds`
- `src/application/workspace-plan.ts` / `workspace-sync.ts` / `workspace-enable.ts` — CLI workspace ops
- `src/plugins/alora/cli/alora-product-template.ts` — template remap / mounts / index-now
- `src/infrastructure/indexing/fs-index-watcher.ts` — setRoots hygiene
