# Zero-to-operator smoke (VS Code + Claude Code)

Human sign-off and smoke checklist **after** install. For install, per-repo `init` and indexing from scratch, use the canonical guide:

→ **[`install-from-scratch.md`](./install-from-scratch.md)**

**Product cut:** six MCP tools — lexical search/grep + neighbors. No Ollama or `stargate_answer`. messIA is permanently deprecated.

**Client priority:** VS Code + Claude Code (one user-level MCP entry from `stargate-sdd setup`). Cursor / Copilot secondary.

Satellite mounts smoke (ADR-0032–0034): [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md).

---

## Layout reminder

| Role | Example | Open in client? |
|------|---------|-----------------|
| Target under test | `<repos>\MyRepo` or a ticket `.code-workspace` | Yes — roots come from what is open |
| StarGate developer checkout (if any) | `<repos>\StarGate-SDD` | Prefer closed while validating a target |

---

## Pre-smoke

1. Complete [`install-from-scratch.md`](./install-from-scratch.md) (`setup`, optional `init`, reload).
2. From the target folder: `stargate-sdd doctor` (Node, app install, registrations, roots) and `stargate-sdd status --brief` (`roots=<tier>`).
3. Lexical only: `resumeEmbeddings: false` on index; do **not** call `stargate_answer`.

---

## 4.0b Human sign-off — Claude Code (VS Code plugin)

Paste once per session (preamble):

> Use StarGate MCP only. Lexical product cut: discover → index → search/grep/neighbors/status. Never invent `repo` paths — copy from discover. Do not call answer, semantic, or hybrid.

### Phase 1 — Tool list

- Six tools: `stargate_discover`, `stargate_index`, `stargate_search`, `stargate_grep`, `stargate_neighbors`, `stargate_status`
- `stargate_answer` must **not** appear
- `specialist` enum includes `code` | `text` | `db` (reload MCP after builds that added `db`)

### Phase 2 — Discover

- Call `stargate_discover`
- Expected units match `discovery.json` in an epic, or the open repo otherwise (`stargate_status` shows the roots tier)

### Phase 3 — Index (lexical)

- `stargate_index` with `resumeEmbeddings: false`
- Default specialists (omit `specialistIds`) unless testing `db` (`["code","text","db"]` on the SSDT unit)

### Phase 4 — Search

- `specialist: "text"` and `"code"` with a known query
- Multi-unit: pass exact `repo` from discover

### Phase 5 — Multi-repo policy

- Without `repo` on multi-unit → `repo_required` listing units
- Invented nested path → `repo_unknown`

### Phase 6 — Grep / status / neighbors

- `stargate_grep` hit
- `stargate_status` lexical readiness / index job / chosen roots
- `stargate_neighbors` on a search hit `id` (`direction: "in"` or `"out"`)

**Pass:** Phases 1–6 green without Ollama or an LLM.

### Optional — Location-derived roots (ADR-0057)

1. Open a second clone of the same repo → `stargate_status` / `discover` point at **that** clone's `.StarGate-SDD/`, not the first one.
2. In an epic, `stargate_status` reports tier `discovery_config` and the `discovery.json` path.
3. A client that launches MCP with no roots from the home folder gets `no_workspace_root` (not a silent home-folder index).

### Optional — FS watcher (ADR-0040)

With MCP Running and `STARGATE_WATCH` unset (default on): edit a file under an indexed unit → after ~1.5s debounce, stderr shows incremental reindex. Disable with `STARGATE_WATCH=0` in the environment the client starts MCP with.

---

## Post-install workspace CLI (ADR-0019)

Optional maintenance when MCP roots are unavailable:

```powershell
stargate-sdd workspace plan <repos>\MyWorkspace.code-workspace
stargate-sdd workspace sync --yes <repos>\MyWorkspace.code-workspace
stargate-sdd workspace enable missing-text <repos>\MyWorkspace
```

---

## Disk layout (what success writes)

```text
<repo>/.StarGate-SDD/index.sqlite
<repo>/.StarGate-SDD/index-job.json          # durable job (ADR-0020)
<repo>/.StarGate-SDD/mounts.json             # optional satellite mounts
<repo>/.StarGate-SDD/text-exclude.json       # optional path skips
<repo>/.StarGate-SDD/db-catalog.json         # optional offline FK catalog
```

Workspace telemetry (if used): `<workspace>/.StarGate-SDD/telemetry.sqlite`.

Full reset: close MCP clients, then `stargate-sdd uninstall --yes --indexes` from the target folder, or delete the target `.StarGate-SDD` folder.

---

## alora-plus quick validation

```powershell
cd <repos>\alora-plus        # code profile alora is implied by the folder name
stargate-sdd index <repos>\alora-plus
stargate-sdd discover
```

Then MCP: search a known interface → neighbors `direction: "in"`. Mounts: [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md).

**Never** put dbo / `aloradatabase` in plus `mounts.json`. Index `<repos>\aloradatabase` as its own unit with `--specialistIds code,text,db`.

---

## Troubleshooting

See [`install-from-scratch.md` §8](./install-from-scratch.md#8-troubleshooting). Common: unexpected roots tier (check `stargate-sdd status`), MCP not reloaded, missing mounts, stale `db` enum, Windows JSON paths.

---

## Related

- Install: [`install-from-scratch.md`](./install-from-scratch.md)
- Package README: [`../../README.md`](../../README.md)
- Install and roots: [ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md), client priority [ADR-0023](../Archive/adr/0023-operator-client-claude-code-docs-hygiene.md)
