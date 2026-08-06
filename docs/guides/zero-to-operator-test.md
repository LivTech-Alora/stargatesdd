# Zero-to-operator smoke (VS Code + Claude Code)

Human sign-off and smoke checklist **after** install. For clone/build/MCP wiring/indexing from scratch, use the canonical guide:

→ **[`install-from-scratch.md`](./install-from-scratch.md)**

**Product cut:** six MCP tools — lexical search/grep + neighbors. No Ollama, messIA, or `stargate_answer`.

**Client priority:** VS Code + Claude Code (project `.mcp.json` / `mcpServers`). Cursor / Copilot secondary.

Satellite mounts smoke (ADR-0032–0034): [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md).

---

## Layout reminder

| Role | Example | Open in client? |
|------|---------|-----------------|
| Target under test | `C:\Repos\MyRepo` / `C:\Repo\alora-plus` | Yes |
| StarGate tool checkout | `C:\Repo\StarGate-SDD` | Prefer closed while validating a target |

---

## Pre-smoke

1. Complete [`install-from-scratch.md`](./install-from-scratch.md) (build + `.mcp.json` + reload).
2. Confirm Node 20+ matches the IDE (`npm run cli -- doctor` from the tool checkout).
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
- Expected units match open workspace / `STARGATE_WORKSPACE_ROOT` (+ `STARGATE_EXTRA_ROOTS`)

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
- `stargate_status` lexical readiness / index job (optional `activeContext` summary when pointer present)
- `stargate_neighbors` on a search hit `id` (`direction: "in"` or `"out"`)

**Pass:** Phases 1–6 green without Ollama/messIA.

### Optional — Global MCP + activate (ADR-0041)

1. Register user-profile `stargate-sdd` **without** sticky `STARGATE_WORKSPACE_ROOT` (`setup --global` / Claude Code user MCP). Avoid a second Running `stargate-sdd` in the ticket project `.mcp.json`.
2. Activate: Alora `/cmd-verify-stargate` (writes `%USERPROFILE%\.stargate\active-context.json`) or `stargate-sdd use`.
3. `stargate_discover` → units match primary + companions (even if IDE `roots/list` is ticket-only).
4. Without activate and without roots/env → structured `no_active_context` (not silent cwd).

### Optional — FS watcher (ADR-0040)

With MCP Running and `STARGATE_WATCH` unset (default on): edit a file under an indexed unit → after ~1.5s debounce, stderr shows incremental reindex. Disable with `STARGATE_WATCH=0` on the MCP env.

---

## Post-install workspace CLI (ADR-0019)

Optional maintenance when MCP roots are unavailable:

```powershell
npm run cli -- workspace plan C:\Repos\MyWorkspace.code-workspace
npm run cli -- workspace sync --yes C:\Repos\MyWorkspace.code-workspace
npm run cli -- workspace enable missing-text C:\Repos\MyWorkspace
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

Full reset: stop MCP, then [`uninstall-clean-slate.ps1`](./uninstall-clean-slate.ps1) or delete the target `.StarGate-SDD` folder.

---

## alora-plus quick validation

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
npm run cli -- index C:\Repo\alora-plus
npm run cli -- discover
```

Then MCP: search a known interface → neighbors `direction: "in"`. Mounts: [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md).

**Never** put dbo / `aloradatabase` in plus `mounts.json`. Index `C:\Repo\aloradatabase` as its own unit with `--specialistIds code,text,db`.

---

## Troubleshooting

See [`install-from-scratch.md` §8](./install-from-scratch.md#8-troubleshooting). Common: wrong workspace root, MCP not reloaded, missing mounts, stale `db` enum, Windows JSON paths.

---

## Related

- Install: [`install-from-scratch.md`](./install-from-scratch.md)
- Package README: [`../../README.md`](../../README.md)
- Distribution: [ADR-0017](../Archive/adr/0017-operator-distribution-npx-init.md), setup [ADR-0018](../Archive/adr/0018-interactive-setup-multi-client-mcp.md), client priority [ADR-0023](../Archive/adr/0023-operator-client-claude-code-docs-hygiene.md)
