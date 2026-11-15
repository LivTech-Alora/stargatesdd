# Smoke test — VS Code + Claude Code (satellite mounts)

Manual operator smoke for **ADR-0032–0034**: parent `mounts.json` → one sqlite → lexical search + cross-mount neighbors.

**Primary path:** VS Code host + Claude Code extension with the user-level `stargate-sdd` entry from `stargate-sdd setup`. Cursor / Copilot are secondary.

Related guides (do not duplicate full install):

- Install: [`install-from-scratch.md`](./install-from-scratch.md) · smoke sign-off [`zero-to-operator-test.md`](./zero-to-operator-test.md)
- Mounts schema / ownership: [`satellite-mounts.md`](./satellite-mounts.md)
- Regression recipe / evidence notes: [`CONTINUITY.md`](../CONTINUITY.md) (Next-session → Regression recipe)

Lexical smoke needs **neither** Ollama nor an LLM. Do not call `stargate_answer`. messIA is permanently deprecated.

---

## 0. Prerequisites

| Item | Notes |
|------|--------|
| Node 20+ | The `node` that ran `stargate-sdd setup` is the one MCP uses |
| Install | `stargate-sdd setup` done; `stargate-sdd doctor` OK |
| Profile | `alora` is implied by the folder name `alora-plus` (or the discovery unit `codeProfile`) — no env |
| Workspace root | Open **alora-plus alone**: `stargate-sdd status --brief` from it shows `roots=cwd_git`. Do not open a StarGate checkout + target in one unclear mix for this smoke |

After a setup re-run or a `--link` rebuild: **new Claude Code chat** or reload the VS Code window so MCP picks up the server.

### Mounts config (local dogfood — not a product default)

Optional local file only: `<repos>\alora-plus\.StarGate-SDD\mounts.json`. Prefer **docs-only** copy-paste, or let `stargate-sdd init` write it from the Alora template.

Example (prefer `<repos>/aloraclassic/…`; adjust if your classic root differs):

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

- AloraBP / AloraDL are **example satellites**, not StarGate core defaults.
- Classic trees **Deploy** and **Alora** stay unmounted via `excludePathPrefixes` (and/or by not listing them as walk roots).
- Indexed satellite paths use `mount/<id>/…` identity inside the **parent** sqlite (`<repos>\alora-plus\.StarGate-SDD\index.sqlite`).
- Profile **`alora`** indexes mounted `.vb` (lexical + SQL `calls-sql*` edges). Reindex the parent after changing mounts or upgrading StarGate for VB SQL (ADR-0038).

See [`satellite-mounts.md`](./satellite-mounts.md) for mounts vs companion units.

---

## 1. Index the parent (incremental preferred)

```powershell
cd <repos>\alora-plus
stargate-sdd index <repos>\alora-plus
```

Or via MCP: `stargate_index` with `repo: "<repos>/alora-plus"` and `resumeEmbeddings: false`.

| Signal | Meaning |
|--------|---------|
| Incremental / warm | Preferred after ADR-0030 — often seconds when dirty=0 |
| `--full` / full reindex | **Slow** on alora-plus + mounts — use only when first-time, schema repair, or mounts just added and paths missing |
| Edge repair without full reparse | `stargate-sdd index <repos>\alora-plus --repair-targets` |

**Do not** index the satellite path alone while it is listed as a mount — expect skip warn: *mounted as '…' by \<parent\>. Index the parent instead.*

---

## 2. Claude Code smoke sequence

Open **VS Code** on `<repos>\alora-plus`, trust project MCP, start a **new Claude Code** session. Paste the preamble once, then run steps.

### Preamble (optional)

```text
You are running a StarGate mounts smoke (ADR-0032–0034).
Use stargate_* MCP tools only. Lexical only — mode "lexical" on search.
resumeEmbeddings: false on index. Do not call stargate_answer.
When repo is required, use <repos>/alora-plus.
Report PASS/FAIL per step with one-line evidence.
```

### Step A — Discover

```text
Call stargate_discover with {}.
Expect ok and alora-plus as a unit. Mounts (AloraBP / AloraDL) appear as metadata on the parent — not sibling repos.
```

**PASS:** Parent listed; mounts metadata present when `mounts.json` is loaded.  
**FAIL:** No mounts metadata → check file path, JSON, missing walk roots on disk, unexpected roots tier (`stargate-sdd status`).

### Step B — Status

```text
Call stargate_status for repo <repos>/alora-plus (or {}).
Expect lexical readiness for the parent index (not a separate satellite DB).
```

**PASS:** Parent index present / ready.  
**FAIL:** Missing index → run Step 1; wrong workspace root → fix env and reload MCP.

### Step C — Search (code)

```text
1) stargate_search: query "GenerateClaim_AloraPlus", specialist "code", mode "lexical", repo "<repos>/alora-plus".
   Expect a hit whose path contains mount/AloraBP/…ClaimGeneration_AloraPlus.vb (or similar).

2) stargate_search: query "GenerateClaimForDS", specialist "code", mode "lexical", repo "<repos>/alora-plus".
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
stargate_search: query "GenECFile" or "PRC_GET_ANSI837", specialist "code", repo "<repos>/alora-plus".
Prefer a hit under mount/AloraBP/ANSI837.vb. Then neighbors out on the GenECFile (or enclosing) artifact —
expect calls-sql-strong toward PRC_GET_ANSI837 (dangling target_name OK unless aloradatabase companion joined).
```

**PASS:** VB method ↔ `PRC_*` / `RPT_*` SQL edge after parent reindex with profile `alora`.  
**FAIL:** No SQL edge → confirm ADR-0038 build + reindex mounts; weak-body skips `SP_*` unless `SqlCommand("SP_…")` API-first.

### Step E — Text specialist (optional one check)

```text
stargate_search: specialist "text", mode "lexical", repo "<repos>/alora-plus",
query a distinctive string from a mounted VB or DL file you know is on disk.
Expect hits from the same parent index (paths may show mount/<id>/…).
```

**PASS:** Text hits from parent DB (no separate satellite text sqlite).  
**FAIL:** Zero hits may be exclude/collect noise — not a hard mounts fail if code Steps C–D passed.

---

## 3. Optional CLI goldens

```powershell
cd <repos>\StarGate-SDD   # developer checkout (tools/ is not in the app install)
node tools/search-quality/run-goldens.mjs --goldens tools/search-quality/goldens-alora.json --repo <repos>/alora-plus
node tools/search-quality/run-goldens.mjs --goldens tools/search-quality/goldens-alora-mounts.json --repo <repos>/alora-plus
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
| No alora enrichers / thin C# graph | Repo folder not named `alora-plus` and no discovery `codeProfile: "alora"` — add it in `discovery.json`, then reindex |
| Mounts missing on discover | Confirm `<repos>\alora-plus\.StarGate-SDD\mounts.json`; walk `path` exists; invalid JSON → empty mounts warn in server log |
| Search finds only plus, never `mount/…` | Index **parent** after mounts.json exists; avoid indexing classic alone |
| Dual-index / ownership warn | Satellite was indexed as its own unit while claimed by parent — delete stray satellite `.StarGate-SDD` if created by mistake; always index parent |
| `repo_required` / wrong unit | Pass `repo: "<repos>/alora-plus"`; open one folder; check `stargate-sdd status` roots |
| Confusing mounts with companions | Mounts = `mounts.json` / same sqlite. Companions = `discovery.json` units / separate sqlite — see [`satellite-mounts.md`](./satellite-mounts.md) |
| Artifact ids ≠ evidence doc | Expected after reindex — match by symbol name + `mount/…` path |

---

## 6. Out of scope for this smoke

- Ollama embeddings, QueryNormalizer, `stargate_answer`, the generic LLM port (version 2). messIA is permanently deprecated.
- Mounting classic `Deploy` / `Alora` product trees
- Committing machine-local `mounts.json` into alora-plus or StarGate (keep as dogfood)
- DLL / IL reflection (REJECT — source mounts only)
