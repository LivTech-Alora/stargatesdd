# Satellite mounts (`extraWalkRoots`)

Parent-owned walk roots declared in `<parent>/.StarGate-SDD/mounts.json` (ADR-0032).

## Mounts vs companion `extraRoots`

| Concept | Config | Index | Search `repo` |
|---------|--------|-------|---------------|
| **Mounts** (`extraWalkRoots`) | `mounts.json` on the **parent** | Written into **parent** `<parent>/.StarGate-SDD/index.sqlite` | Parent path only |
| **Companion units** (`extraRoots`) | `discovery.json` units (from `init --workspace` / `--extra-roots`) / MCP roots / tool `extraRoots` | Each unit may own its own sqlite | Explicit `repo` per unit |

Do not confuse the two. Mounts share one DB and one name-resolved graph with the parent.

**Excludes:** mount walk skips use `excludePathPrefixes` in `mounts.json` (relative to each mount root). Companion-unit skips (e.g. classic `Alora` / `Deploy` when classic is its own unit) use `<unit>/.StarGate-SDD/text-exclude.json` — see [`install-from-scratch.md` §5.2](./install-from-scratch.md#52-path-excludes).

## Schema (generic — no hardcoded product paths)

```json
{
  "walkRoots": [
    { "id": "satellite-a", "path": "<path>/satellite-a" },
    { "id": "satellite-b", "path": "<path>/satellite-b" }
  ],
  "excludePathPrefixes": ["Deploy", "Alora"]
}
```

- `id` — stable label; indexed paths use `mount/<id>/<rel-within-mount>`.
- `path` — absolute filesystem root to walk into the parent DB.
- `excludePathPrefixes` — applied to each mount’s relative path (and/or per-root overrides).

Satellite examples such as AloraBP / AloraDL under a classic tree are **operator/dogfood config only** — never StarGate core defaults. The Alora product template in `stargate-sdd init` (ADR-0048 Screen E) may **offer** writing this recipe under `alora-plus/.StarGate-SDD/mounts.json` when classic paths resolve; it never suggests mounting `aloradatabase` / `dbo` under plus. Prefer mounts over sticky-indexing whole `aloraclassic`.

## Text specialist under mounts

Mounted roots participate in the **same parent walk and same sqlite**. `specialist=text` searches that parent index (parent + mount text artifacts). Existing `text-exclude.json` path prefixes apply to mount-encoded paths (`mount/<id>/…`) as well. There is no separate text DB and no silent cross-repo text fan-out.

## Ownership

While a path is listed as a mount of a parent:

- Discover shows mounts as metadata on the parent — not sibling repos.
- Indexing the satellite path alone warns and skips (index the parent instead).

## Dogfood example (alora-plus)

Optional local file (not shipped as a product default):

`<repos>\alora-plus\.StarGate-SDD\mounts.json` → AloraBP + AloraDL under the classic tree. Prefer mounts for BP/DL VB source (not text-only companions). Example classic root `<repos>/aloraclassic` (machine-local; some hosts use `D:/…` or `<remote-drive>/…`):

```json
{
  "walkRoots": [
    {
      "id": "AloraBP",
      "path": "<repos>/aloraclassic/AloraBP",
      "excludePathPrefixes": ["Deploy", "Alora"]
    },
    {
      "id": "AloraDL",
      "path": "<repos>/aloraclassic/AloraDL",
      "excludePathPrefixes": ["Deploy", "Alora"]
    }
  ]
}
```

Exclude classic `Deploy` / `Alora` product trees. Never list `aloradatabase`/dbo here.

```powershell
cd <repos>\alora-plus   # code profile alora is implied by the folder name
# Prefer incremental; use --full only when first-time or mounts just added (slow)
stargate-sdd index <repos>\alora-plus
stargate-sdd discover
```

**VS Code + Claude Code operator smoke** (discover → search → neighbors → optional goldens): [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md).
