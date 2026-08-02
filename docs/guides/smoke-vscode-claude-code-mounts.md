# Smoke test — VS Code + Claude Code (satellite mounts)

Manual operator smoke for **ADR-0032–0034**: parent `mounts.json` → one sqlite → lexical search + cross-mount neighbors.

**Primary path:** VS Code host + Claude Code extension + project `.mcp.json` (`mcpServers`). Cursor / Copilot are secondary.

Related guides (do not duplicate full install):

- Install / MCP registration: [`install-from-scratch.md`](./install-from-scratch.md) · smoke sign-off [`zero-to-operator-test.md`](./zero-to-operator-test.md)
- Mounts schema / ownership: [`satellite-mounts.md`](./satellite-mounts.md)
- Regression recipe / evidence notes: [`CONTINUITY.md`](../CONTINUITY.md) (Next-session → Regression recipe)

Lexical smoke needs **neither** Ollama nor messIA. Do not call `stargate_answer`.

---

## 0. Prerequisites

| Item | Notes |
|------|--------|
| Node 20+ | Same `node` for build, CLI, and VS Code / Claude Code |
| Built StarGate | `cd C:\Repo\StarGate-SDD` → `npm ci` → `npm run build` |
| Profile | `STARGATE_CODE_PROFILE=alora` (MCP env and/or shell before CLI index) |
| Workspace root | Open **alora-plus alone** (or set `STARGATE_WORKSPACE_ROOT` to it). Do not open StarGate tool + target in one unclear mix for this smoke |
| Claude Code | Project `<target>/.mcp.json` with `mcpServers.stargate-sdd` pointing at built `dist/adapters/mcp/server.js` (source dogfood) or `npx -y stargate-sdd` (post-publish) |

### Example `.mcp.json` (Claude Code on alora-plus)

Place at `C:\Repo\alora-plus\.mcp.json` (forward slashes in JSON):

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "node",
      "args": ["C:/Repo/StarGate-SDD/dist/adapters/mcp/server.js"],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Repo/alora-plus",
        "STARGATE_CODE_PROFILE": "alora"
      }
    }
  }
}
```

After any `.mcp.json` or `dist/` rebuild: **new Claude Code chat** or reload the VS Code window so MCP picks up the server.

### Mounts config (local dogfood — not a product default)

Optional local file only: `C:\Repo\alora-plus\.StarGate-SDD\mounts.json`. Prefer **docs-only** copy-paste (no setup seed required).

Example (prefer `C:/Repo/aloraclassic/…`; adjust if your classic root differs):

```json
{
  "walkRoots": [
    {
      "id": "AloraBP",
      "path": "C:/Repo/aloraclassic/AloraBP",
      "excludePathPrefixes": ["Deploy", "Alora"]
    },
    {
      "id": "AloraDL",
      "path": "C:/Repo/aloraclassic/AloraDL",
      "excludePathPrefixes": ["Deploy", "Alora"]
    }
  ]
}
```

- AloraBP / AloraDL are **example satellites**, not StarGate core defaults.
- Classic trees **Deploy** and **Alora** stay unmounted via `excludePathPrefixes` (and/or by not listing them as walk roots).
- Indexed satellite paths use `mount/<id>/…` identity inside the **parent** sqlite (`C:\Repo\alora-plus\.StarGate-SDD\index.sqlite`).
- Profile **`alora`** indexes mounted `.vb` (lexical + SQL `calls-sql*` edges). Reindex the parent after changing mounts or upgrading StarGate for VB SQL (ADR-0038).

See [`satellite-mounts.md`](./satellite-mounts.md) for mounts vs companion `STARGATE_EXTRA_ROOTS`.

---

## 1. Index the parent (incremental preferred)

From StarGate checkout:

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
npm run cli -- index C:\Repo\alora-plus
```

Or via MCP: `stargate_index` with `repo: "C:/Repo/alora-plus"` and `resumeEmbeddings: false`.

| Signal | Meaning |
|--------|---------|
| Incremental / warm | Preferred after ADR-0030 — often seconds when dirty=0 |
| `--full` / full reindex | **Slow** on alora-plus + mounts — use only when first-time, schema repair, or mounts just added and paths missing |
| Edge repair without full reparse | `npm run cli -- index C:\Repo\alora-plus --repair-targets` |

**Do not** index the satellite path alone while it is listed as a mount — expect skip warn: *mounted as '…' by \<parent\>. Index the parent instead.*

---

## 2. Claude Code smoke sequence

Open **VS Code** on `C:\Repo\alora-plus`, trust project MCP, start a **new Claude Code** session. Paste the preamble once, then run steps.

### Preamble (optional)

```text
You are running a StarGate mounts smoke (ADR-0032–0034).
Use stargate_* MCP tools only. Lexical only — mode "lexical" on search.
resumeEmbeddings: false on index. Do not call stargate_answer.
When repo is required, use C:/Repo/alora-plus.
Report PASS/FAIL per step with one-line evidence.
```

### Step A — Discover

```text
Call stargate_discover with {}.
Expect ok and alora-plus as a unit. Mounts (AloraBP / AloraDL) appear as metadata on the parent — not sibling repos.
```

**PASS:** Parent listed; mounts metadata present when `mounts.json` is loaded.  
**FAIL:** No mounts metadata → check file path, JSON, missing walk roots on disk, wrong `STARGATE_WORKSPACE_ROOT`.

### Step B — Status

```text
Call stargate_status for repo C:/Repo/alora-plus (or {}).
Expect lexical readiness for the parent index (not a separate satellite DB).
```

**PASS:** Parent index present / ready.  
**FAIL:** Missing index → run Step 1; wrong workspace root → fix env and reload MCP.

### Step C — Search (code)

```text
1) stargate_search: query "GenerateClaim_AloraPlus", specialist "code", mode "lexical", repo "C:/Repo/alora-plus".
   Expect a hit whose path contains mount/AloraBP/…ClaimGeneration_AloraPlus.vb (or similar).

2) stargate_search: query "GenerateClaimForDS", specialist "code", mode "lexical", repo "C:/Repo/alora-plus".
   Expect a plus hit (e.g. AloraClassicService.cs). Note the artifact id for neighbors.
```

**PASS:** VB mount path for `GenerateClaim_AloraPlus`; plus method for `GenerateClaimForDS`.  
**FAIL:** No `mount/AloraBP/…` → mounts not indexed (reindex parent; confirm walk root exists). Wrong ranking alone is soft — still note top hit.

### Step D — Neighbors (cross-mount)

```text
Call stargate_neighbors on the GenerateClaimForDS plus (C#) artifact id from Step C
(direction "out" or "both"; hops 1 is enough).
Expect a neighbor toward VB GenerateClaim_AloraPlus with path under mount/AloraBP/.
Optional reverse: neighbors on the VB artifact with direction "in" (or "both").
```

**PASS:** Cross-mount edge with `mount/AloraBP/…` path (demo ids from evidence were plus ~50703 ↔ VB ~151151 — **ids drift after reindex**; trust names/paths).  
**FAIL:** Empty / only same-tree neighbors → need index with mounts + target repair (`--repair-targets` or reindex after mounts). Do not expect DLL / IL reflection.

**Neighbors tip (C#→VB mount edge):** The cross-mount `calls` edge is stored on the **C# caller** (`GenerateClaimForDS`), not as an outbound edge from the VB class. Neighbors `out` on the VB class/leaf may be **empty by design**. To see cross-mount wiring: query neighbors on `GenerateClaimForDS` (or another C# caller) with `out`/`both`, or on the VB artifact with direction `in`/`both`.

### Step D2 — VB SQL edge (optional after ADR-0038)

```text
stargate_search: query "GenECFile" or "PRC_GET_ANSI837", specialist "code", repo "C:/Repo/alora-plus".
Prefer a hit under mount/AloraBP/ANSI837.vb. Then neighbors out on the GenECFile (or enclosing) artifact —
expect calls-sql-strong toward PRC_GET_ANSI837 (dangling target_name OK unless aloradatabase companion joined).
```

**PASS:** VB method ↔ `PRC_*` / `RPT_*` SQL edge after parent reindex with profile `alora`.  
**FAIL:** No SQL edge → confirm ADR-0038 build + reindex mounts; weak-body skips `SP_*` unless `SqlCommand("SP_…")` API-first.

### Step E — Text specialist (optional one check)

```text
stargate_search: specialist "text", mode "lexical", repo "C:/Repo/alora-plus",
query a distinctive string from a mounted VB or DL file you know is on disk.
Expect hits from the same parent index (paths may show mount/<id>/…).
```

**PASS:** Text hits from parent DB (no separate satellite text sqlite).  
**FAIL:** Zero hits may be exclude/collect noise — not a hard mounts fail if code Steps C–D passed.

---

## 3. Optional CLI goldens

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
node tools/search-quality/run-goldens.mjs --goldens tools/search-quality/goldens-alora.json --repo C:/Repo/alora-plus
node tools/search-quality/run-goldens.mjs --goldens tools/search-quality/goldens-alora-mounts.json --repo C:/Repo/alora-plus
```

**PASS:** Plus **18/18**; mounts **4/4** (requires local `mounts.json` + indexed satellites; M4 = VB GenECFile).

Neighbors regression script lives under `tools/search-quality/runs/` (gitignored disposable runs folder) — regenerate/run locally when dogfooding; see CONTINUITY regression recipe.

---

## 4. Expected pass / fail cheatsheet

| Check | PASS | FAIL / investigate |
|-------|------|---------------------|
| Six MCP tools | discover, index, search, grep, neighbors, status | `stargate_answer` listed → wrong build / old server |
| Discover mounts | Metadata on parent | Sibling “repos” for BP/DL → confused with `extraRoots` |
| Search VB name | `mount/AloraBP/…` path | Empty → not indexed; wrong profile |
| Neighbors cross-mount | Edge to mount path from **C# caller** `out` / VB `in` | No edge → repair-targets / full index once; empty VB `out` alone is OK (leaf) |
| Index satellite alone | Skipped with ownership warn | Separate sqlite created → dual-index risk |
| Full reindex | Completes eventually | Operator surprise latency — prefer incremental |
| VB `neighbors out` empty | Expected for leaf class — use C# caller or VB `in` | Do not treat as mounts FAIL if Step C hit `mount/…` and C#→VB edge exists |

---

## 5. Troubleshooting

| Symptom | Fix |
|---------|-----|
| Stale tools / old behavior after `npm run build` | Reload VS Code window or **new Claude Code chat** |
| No alora enrichers / thin C# graph | Set `STARGATE_CODE_PROFILE=alora` in `.mcp.json` env **and** shell before CLI index |
| Mounts missing on discover | Confirm `C:\Repo\alora-plus\.StarGate-SDD\mounts.json`; walk `path` exists; invalid JSON → empty mounts warn in server log |
| Search finds only plus, never `mount/…` | Index **parent** after mounts.json exists; avoid indexing classic alone |
| Dual-index / ownership warn | Satellite was indexed as its own unit while claimed by parent — delete stray satellite `.StarGate-SDD` if created by mistake; always index parent |
| `repo_required` / wrong unit | Pass `repo: "C:/Repo/alora-plus"`; open one folder or set `STARGATE_WORKSPACE_ROOT` |
| Confusing mounts with companions | Mounts = `mounts.json` / same sqlite. Companions = `STARGATE_EXTRA_ROOTS` / separate units — see [`satellite-mounts.md`](./satellite-mounts.md) |
| Artifact ids ≠ evidence doc | Expected after reindex — match by symbol name + `mount/…` path |

---

## 6. Out of scope for this smoke

- Ollama embeddings, QueryNormalizer, `stargate_answer` / messIA
- Mounting classic `Deploy` / `Alora` product trees
- Committing machine-local `mounts.json` into alora-plus or StarGate (keep as dogfood)
- DLL / IL reflection (REJECT — source mounts only)
