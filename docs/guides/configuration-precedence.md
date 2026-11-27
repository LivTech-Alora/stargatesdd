# Configuration precedence

How StarGate decides **which units to index**. Roots come from location only: nothing is stored about an "active" workspace and the MCP registration carries no `env` ([ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md)).

**SoT:** `src/domain/index-unit.ts` (`resolveIndexUnitRoots`) and `src/domain/discovery-config.ts`. This guide matches code.

## Root tiers (first non-empty wins)

| # | Tier | Source |
|---|------|--------|
| 1 | `discovery_config` | `<dir>/.StarGate-SDD/discovery.json`, found by walking **up** from the anchor |
| 2 | `mcp_roots` | MCP client `roots/list` (plus tool `extraRoots`) |
| 3 | `tool` | Tool args `workspaceRoot` / `extraRoots` / `repos` |
| 4 | `cwd_git` | `git rev-parse --show-toplevel` of the cwd |
| 5 | `repo_registry` | `~/.stargate-sdd/repos.json`, only when 1–4 are empty. Existing directories only. Does not override `discovery.json` or client roots. |
| 6 | `cwd` | The cwd itself (**CLI only**) |

**Anchor:** first MCP root, else tool `workspaceRoot`, else cwd.

The MCP server refuses the `cwd` tier with `no_workspace_root`: a user-level server started from the home folder never indexes the home folder. Designer commands and the stalls around these tiers: [`repo-config-commands.md`](./repo-config-commands.md).

Consequence: two clones of the same branch resolve to two different repos, so two databases.

## `discovery.json` lookup

- Walk the anchor and its parents for `.StarGate-SDD/discovery.json`.
- Stop at an epic root (a folder with `.claude/repos.json`) that has no contract; never walk into a sibling or parent epic.
- Missing → tier 1 is skipped. Malformed → loud fail (`DiscoveryConfigError`, `discovery_config_invalid`); no silent infer.

When it resolves, the contract **is** the unit set: no Alora basename matching, no nested-`.git` expansion, no product table. MCP roots and tool args do not add undeclared units.

Unit `path` values may be **relative**; they resolve against the epic folder (the parent of `.StarGate-SDD/`). Absolute paths stay valid. `init` writes relative paths, so a copied or cloned epic points at its own siblings. A leftover `units[].mounts` key is ignored and does not create a walk ([ADR-0061](../Archive/adr/0061-remove-folder-mounts.md)).

## Who writes what

| Artifact | Scope | Writer |
|----------|-------|--------|
| User-level MCP entry `stargate-sdd` (no `env`) | Machine | `stargate-sdd setup` |
| Claude Code hooks (`~/.claude/settings.json`) | Machine | `stargate-sdd setup` |
| User auto-index policy | Machine | `setup`, or `workspace enable --user` |
| `<epic>/.StarGate-SDD/discovery.json` | Epic | `stargate-sdd init` when there are companions (Alora template, `--workspace`, `--extra-roots`); an existing file is never rewritten. Not committed. |
| text-exclude seeds | Repo / epic | `init` (unit `excludePathPrefixes` and `.gitignore` when seeding) |
| Workspace auto-index policy | Repo / epic | `init --auto-index`, or `workspace enable` |

Auto-index policy (ADR-0019) is not part of `discovery.json`.

`inputHash` in `discovery.json` is `sha256:` + 64 hex of the generator inputs (sorted keys, canonical `/` paths, no mtimes). The loader checks its format; it does not recompute it.

## Code profile

Per indexed repo: explicit `STARGATE_CODE_LANGUAGES` / `STARGATE_CODE_ENRICHERS` win; otherwise the discovery unit `codeProfile`; otherwise `alora` when the repo folder is named `alora-plus`; otherwise defaults.

## Checking it

```powershell
stargate-sdd status --brief   # roots=<tier>
stargate-sdd status           # JSON: roots { tier, anchor, discoveryPath?, reason }
stargate-sdd doctor           # includes how roots resolve in the cwd
```

## Related

- Install: [`install-from-scratch.md`](./install-from-scratch.md)
- Unit roots design: [`../design/index-unit-roots.md`](../design/index-unit-roots.md)
- Contract: [ADR-0053](../adr/0053-discovery-configuration-single-source-of-truth.md)
