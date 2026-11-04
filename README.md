# StarGate-SDD v1

Standalone per-repository indexing and token-first **lexical** retrieval (+ code graph neighbors) for AI coding agents.

StarGate-SDD stores indexes at `<repo>/.StarGate-SDD/index.sqlite` (one DB per repo, no global collections) and exposes a lean MCP stdio surface with **six** tools. It does **not** depend on skills-graph at runtime.

## Clean workspace

Open this package alone (no skills-graph / multi-root clutter):

- Open [`StarGate-SDD.code-workspace`](./StarGate-SDD.code-workspace), or open the package folder by itself.
- Session handoff: [`docs/CONTINUITY.md`](./docs/CONTINUITY.md)

## Requirements

- Node.js 20+ (same `node` for install, `npx`, and your MCP client — `better-sqlite3` is native)
- **Beta:** lexical text/code search needs neither Ollama nor messIA
- Optional later (**DEFER**): [Ollama](https://ollama.com/) for embeddings (`nomic-embed-text` by default) and optional TranslateGemma query normalize
- Optional later (**DEFER**): messIA for `stargate_answer` generation (`MESSIA_BASE_URL`) — **unlisted** from MCP after ADR-0025

## Install (once per machine)

```powershell
npx github:LivTech-Alora/stargatesdd setup
```

The repo is internal to the organisation: your git credentials are enough (no npm publish; `prepare` builds `dist/` on install). Setup:

- copies the app to `~/.stargate/app/<version>-<hash>` and points the junction `~/.stargate/app/current` at it;
- writes `stargate-sdd` CLI shims in `~/.stargate/bin` (add that folder to `PATH`);
- opens a local page on `127.0.0.1` to choose clients, Claude Code hooks, auto-index policy and cleanup. **Apply** applies the choices in the waiting terminal; **Copy prompt** is the fallback (a prompt for Claude Code with the exact `stargate-sdd setup --config '<json>'` command, plus a `claude-cli://` link);
- registers **one user-level** `stargate-sdd` MCP entry per client, with no `env`: Claude Code (`~/.claude.json`), VS Code (user `mcp.json`), Cursor (`~/.cursor/mcp.json`). The command is the absolute `node` that ran setup plus `~/.stargate/app/current/dist/adapters/mcp/server.js`;
- merges the Claude Code hooks (SessionStart + PostToolUse telemetry) into `~/.claude/settings.json` and writes the user auto-index policy.

Older per-project `stargate-sdd` entries are removed by setup (a `.bak` is kept per file).

Flags: `--yes` (defaults, no page), `--config <json|file>`, `--terminal` (ask in the terminal), `--no-open` (print the page URL), `--link` (developer: `current` points at this checkout). Update by re-running the npx command (optionally `github:LivTech-Alora/stargatesdd#<tag>`).

Then restart the MCP clients (VS Code: **Developer: Reload Window**) and check:

```powershell
stargate-sdd doctor
```

## Where the index comes from

Nothing is stored about an "active" workspace. Roots are derived from location ([ADR-0057](./docs/adr/0057-user-level-install-cwd-derived-roots.md)), first non-empty wins:

1. `<epic>/.StarGate-SDD/discovery.json`, walked up from the anchor (first MCP root, else tool `workspaceRoot`, else cwd)
2. MCP client roots
3. Tool args (`workspaceRoot` / `extraRoots` / `repos`)
4. Git toplevel of the cwd
5. The cwd (CLI only; the MCP server refuses with `no_workspace_root`)

Two clones of the same branch get two databases. `status` / `doctor` print the chosen tier. Details: [`docs/guides/configuration-precedence.md`](./docs/guides/configuration-precedence.md).

### Per repo / epic (optional)

Run inside the repo or epic folder:

```powershell
stargate-sdd init --yes                                   # mounts, excludes, auto-index policy
stargate-sdd init --yes --workspace .\MyEpic.code-workspace # discovery.json from a multi-root workspace
stargate-sdd init --yes --extra-roots ..\alora-plus       # discovery.json with companions
```

`init` writes `discovery.json` (with paths relative to the epic folder) only when there are companions, plus mounts, text-exclude seeds, the workspace auto-index policy, and optionally `--index-now`. It never writes MCP config and never rewrites an existing `discovery.json`.

Code profile per repo: the discovery unit `codeProfile`, else `alora` for a folder named `alora-plus`, else defaults. `STARGATE_CODE_LANGUAGES` / `STARGATE_CODE_ENRICHERS` override globally.

Full walkthrough: [`docs/guides/install-from-scratch.md`](./docs/guides/install-from-scratch.md). Smoke / sign-off: [`docs/guides/zero-to-operator-test.md`](./docs/guides/zero-to-operator-test.md).

## Developers / contributors

```powershell
npm ci
npm run build
npm test
node dist/adapters/cli/main.js setup --link   # MCP clients run this checkout
```

Without `--link`, setup copies the checkout into `~/.stargate/app` like the npx install. `npm run pack:smoke` checks the packed tarball.

## MCP tools

| Tool | Purpose |
|------|---------|
| `stargate_discover` | Find repos, indexes, inferred specialists |
| `stargate_index` | Incremental/full **lexical** index (+ optional embeddings queue — **DEFER** investment); deletes stale paths |
| `stargate_search` | Vertical specialist **lexical** search (`query` + `specialist` required; pass `repo` when multiple repos; optional `detail: "lean"\|"full"`, default **lean**; mode = lexical only after ADR-0025) |
| `stargate_grep` | Raw FTS file/line search (no query translation); optional `detail: "lean"\|"full"`, default **lean** |
| `stargate_neighbors` | Code symbol graph neighbors; optional `detail: "lean"\|"full"`, default **lean** |
| `stargate_status` | Lexical readiness, durable index job (product cut — no provider/embedding health probes) |

`stargate_answer` is **unlisted** from MCP `tools/list` (ADR-0025) — messIA synthesis **DEFER**. Application code may remain for a later re-enable.

## CLI

```bash
stargate-sdd                 # MCP stdio (default; same as `mcp`)
stargate-sdd setup           # one install per machine (page; --yes / --config / --terminal)
stargate-sdd init --yes      # per repo / epic artifacts (no MCP config)
stargate-sdd doctor          # node, app install, registrations, how roots resolve here
stargate-sdd discover | index | index --resume | status [--brief]
stargate-sdd workspace plan <file|dir>              # list units + policy (no writes)
stargate-sdd workspace sync [--yes] <file|dir>      # index missing lexical text per policy
stargate-sdd workspace enable <off|ask|missing-text> [--user] [path]
stargate-sdd uninstall --yes [--user-config] [--indexes]
```

Run `stargate-sdd` with an unknown command for the full flag list. Post-install workspace ops: [`docs/guides/zero-to-operator-test.md`](docs/guides/zero-to-operator-test.md#post-install-workspace-cli-adr-0019).

### Uninstall

```powershell
stargate-sdd uninstall --yes                          # client entries, hooks, project entries under the cwd, ~/.stargate
stargate-sdd uninstall --yes --user-config --indexes  # also ~/.stargate-sdd and .StarGate-SDD/ under the cwd roots
```

Other MCP servers are preserved. Close MCP clients first so the server releases its files.

## Architecture

- **Domain ports**: specialists/`RetrievalEngine` (StarGate); optional (**DEFER**) `EmbeddingProvider` (Ollama), `GenerationProvider` (messIA), `QueryNormalizer`; `TelemetrySink`
- **Specialists**: Code (structural parsing, optional in-repo enrichers, ranked search), Text (FTS snippets + ranked search)
- **Storage**: per-repo SQLite; workspace telemetry and translate cache under `<workspace>/.StarGate-SDD/`
- **Retrieval (product cut):** BM25/FTS **lexical** only on the MCP path; optional semantic + RRF fusion **DEFER**; no silent cross-repo fan-out

Documentation index: [`docs/README.md`](docs/README.md). **Install from scratch:** [`docs/guides/install-from-scratch.md`](docs/guides/install-from-scratch.md). Smoke: [`docs/guides/zero-to-operator-test.md`](docs/guides/zero-to-operator-test.md). Code enricher guide: [`docs/guides/code-enrichers.md`](docs/guides/code-enrichers.md). Deferred messIA stub: [`docs/messia-api-contract.md`](docs/messia-api-contract.md). Implemented ADRs: [`docs/Archive/adr/`](docs/Archive/adr/).

## Historical note

Early remake research lived outside this package. A non-normative research copy is archived at [`docs/Archive/architecture-start-point-research.md`](docs/Archive/architecture-start-point-research.md). StarGate-SDD is independent; there are no runtime imports from that research tree.
