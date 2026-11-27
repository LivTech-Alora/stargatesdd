# Codegraph jobs → StarGate tools (lexical + graph)

Short mapping for future ALORA / template agents. **StarGate names only** — no Codegraph aliases on the MCP surface.

Primary validation target: **alora-plus** (code profile `alora`, implied by the folder name or the discovery unit `codeProfile`). Product cut: lexical search/grep + graph neighbors (ADR-0025 / ADR-0026).

## Job map

| Job (conceptual / Codegraph context) | StarGate tool | Notes |
|--------------------------------------|---------------|-------|
| where-is / symbol locate | `stargate_search` (`specialist: code` \| `text` \| `db`) | `db` opt-in at index (ADR-0035); optional `stargate_grep` for raw FTS |
| callees / outbound relations | `stargate_neighbors` `direction: "out"` (default) | Edges where the artifact is the source |
| callers / inbound relations | `stargate_neighbors` `direction: "in"` | Hop-1 inbound on a class unions inbound of interfaces it `implements` (DI `depends-on` targets `I*`). Interface seeds unchanged. Uses `target_id` plus dangling `target_name` fallback. |
| both directions | `stargate_neighbors` `direction: "both"` | Out then in; shared `limit` |
| how-does-X / explore multi-hop | `stargate_neighbors` + `hops` (1–3) | **[ADR-0028](../Archive/adr/0028-explore-lite-multi-hop-neighbors.md)** Implemented |
| impact / blast radius | `stargate_neighbors` multi-hop `in` | Same ADR-0028 (bounded; not whole-repo) |

## Operator recipe (alora-plus)

```powershell
cd <repos>\alora-plus   # roots and code profile come from location
stargate-sdd index <repos>\alora-plus
# After index: search for a known interface, then neighbors direction=in
```

1. `stargate_search` — `query` = e.g. `IDocumentTypeService`, `specialist` = `code`, `repo` = alora-plus path  
2. Take hit `id` → `stargate_neighbors` with `artifactId`, `direction: "in"` (callers) and/or `"out"` (callees)  
3. Filter with optional `relation` (`depends-on`, `implements`, `calls`, …)

## Constraints

- Six listed MCP tools; no Codegraph tool renames.  
- `stargate_answer`, the generic LLM port, and embeddings remain **DEFER** (unlisted). messIA is permanently deprecated (ADR-0060).  
- Graph quality KPI is **alora-plus**; StarGate-SDD self-dogfood is MCP regression only.
