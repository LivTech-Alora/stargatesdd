# StarGate-SDD v1

Standalone per-repository indexing and token-first **lexical** retrieval (+ code graph neighbors) for AI coding agents.

StarGate-SDD stores indexes at `<repo>/.StarGate-SDD/index.sqlite` (one DB per repo, no global collections) and exposes a lean MCP stdio surface with **six** tools. It does **not** depend on skills-graph at runtime.

## Clean workspace

Open this package alone (no skills-graph / multi-root clutter):

- Open [`StarGate-SDD.code-workspace`](./StarGate-SDD.code-workspace), or open the package folder by itself.
- Session handoff: [`docs/CONTINUITY.md`](./docs/CONTINUITY.md)

## Requirements

- Node.js 20+ (same `node` for install, `npx`, and your MCP client — `better-sqlite3` is native)
- **Beta:** lexical text/code search needs neither Ollama nor an LLM
- Optional later (**DEFER**): [Ollama](https://ollama.com/) for embeddings (`nomic-embed-text` by default) and optional TranslateGemma query normalize
- Optional later (**DEFER**, version 2): a generic LLM API port for unlisted `stargate_answer` ([ADR-0060](./docs/adr/0060-deprecate-messia-generic-llm-port.md)). messIA is permanently deprecated. No provider is called in this cut.

## Install (once per machine)

Pick one: run the installer yourself, or paste a prompt and let your coding agent do it.

### Option A: run the installer

```powershell
# Interactive: opens a local page to choose clients, hooks and auto-index policy
npx github:LivTech-Alora/stargatesdd setup

# Defaults, no page (every detected client, Claude Code hooks if Claude Code is detected, auto-index "missing-text")
npx github:LivTech-Alora/stargatesdd setup --yes

# Ask the questions in the terminal instead of the page
npx github:LivTech-Alora/stargatesdd setup --terminal

# Exact choices, no prompts (inline JSON or a path to a JSON file)
npx github:LivTech-Alora/stargatesdd setup --config '{"clients":["claude-code","vscode"],"hooks":true,"autoIndex":"ask","removeProjectEntries":true}'

# Pin a release tag or branch
npx github:LivTech-Alora/stargatesdd#<tag> setup --yes
```

macOS / Linux use the same commands in any shell. `--config` keys: `clients` (`claude-code`, `vscode`, `cursor`; at least one), `hooks` (Claude Code session briefing + telemetry), `autoIndex` (`off`, `ask`, `missing-text`), `removeProjectEntries` (strip old per-project entries). If your shell mangles the inline JSON quotes (Windows PowerShell 5.1 often does through `npx`), save the JSON to a file and pass its path: `--config .\stargate-setup.json`.

After setup:

```powershell
stargate-sdd doctor        # every check should be [ok]
```

Restart your MCP clients (VS Code: **Developer: Reload Window**). If `stargate-sdd` is not found, add `~/.stargate/bin` to `PATH`, or run `node ~/.stargate/app/current/dist/adapters/cli/main.js doctor`.

Ticket workspace, after the `stargate-sdd` shim is on `PATH`:

```powershell
stargate-sdd init --workspace <ticket>.code-workspace
```

`stargate-sdd init` without `--yes` opens the localhost page. `--yes` stays on the CLI and does not open a browser. Full steps: [`docs/guides/install-from-scratch.md`](./docs/guides/install-from-scratch.md).

### Option B: let your agent install it

Paste this into Claude Code (or another coding agent with a terminal):

```text
Install StarGate-SDD on this machine for me.

1. Check that `node --version` is 20 or newer. If it is not, stop and tell me.
2. Work out which MCP clients are installed here: Claude Code (`~/.claude.json` or the
   `claude` command), VS Code (the `code` command or its user settings folder), Cursor
   (`~/.cursor`). Valid ids: claude-code, vscode, cursor.
3. Run setup without prompts, keeping only the installed clients in "clients":
   npx github:LivTech-Alora/stargatesdd setup --config '{"clients":["claude-code","vscode"],"hooks":true,"autoIndex":"ask","removeProjectEntries":true}'
   Set "hooks" to false if Claude Code is not one of the clients. If the shell mangles the
   inline JSON, write it to a temporary .json file and pass that path to --config instead.
4. Run `stargate-sdd doctor` (or `node ~/.stargate/app/current/dist/adapters/cli/main.js doctor`
   if `stargate-sdd` is not on PATH) and show me the output. Every check must be [ok];
   if one fails, explain the failure and the fix it prints.
5. If `~/.stargate/bin` is not on my PATH, tell me the exact command to add it for my shell.
   Do not change my PATH yourself.
6. Tell me to restart my MCP clients (VS Code: Developer: Reload Window).

Do not edit any repository files and do not commit anything.
```

### What setup does

The repo is internal to the organisation: your git credentials are enough (no npm publish; `prepare` builds `dist/` on install). Setup:

- copies the app to `~/.stargate/app/<version>-<hash>` and points the junction `~/.stargate/app/current` at it;
- writes `stargate-sdd` CLI shims in `~/.stargate/bin` (add that folder to `PATH`);
- opens a local page on `127.0.0.1` to choose clients, Claude Code hooks, auto-index policy and cleanup. **Apply** applies the choices in the waiting terminal; **Copy prompt** is the fallback (a prompt for Claude Code with the exact `stargate-sdd setup --config '<json>'` command, plus a `claude-cli://` link);
- registers **one user-level** `stargate-sdd` MCP entry per client, with no `env`: Claude Code (`~/.claude.json`), VS Code (user `mcp.json`), Cursor (`~/.cursor/mcp.json`). The command is the absolute `node` that ran setup plus `~/.stargate/app/current/dist/adapters/mcp/server.js`;
- merges the Claude Code hooks (SessionStart + PostToolUse telemetry) into `~/.claude/settings.json` and writes the user auto-index policy.

Older per-project `stargate-sdd` entries are removed by setup (a `.bak` is kept per file). Update by re-running the same `npx` command. `--link` (developers) points `current` at the checkout you run it from.

## Where the index comes from

Nothing is stored about an "active" workspace. Roots are derived from location ([ADR-0057](./docs/adr/0057-user-level-install-cwd-derived-roots.md)), first non-empty wins:

1. `<epic>/.StarGate-SDD/discovery.json`, walked up from the anchor (first MCP root, else tool `workspaceRoot`, else cwd)
2. MCP client roots
3. Tool args (`workspaceRoot` / `extraRoots` / `repos`)
4. Git toplevel of the cwd
5. `~/.stargate-sdd/repos.json`, only when 1–4 found nothing (does not override `discovery.json`)
6. The cwd (CLI only; the MCP server refuses with `no_workspace_root`)

Two clones of the same branch get two databases. `status` / `doctor` print the chosen tier. Details: [`docs/guides/configuration-precedence.md`](./docs/guides/configuration-precedence.md).

### Per repo / epic (optional)

Run inside the repo or epic folder:

```powershell
stargate-sdd init --workspace <ticket>.code-workspace
stargate-sdd init --yes --workspace <ticket>.code-workspace
stargate-sdd init --yes --extra-roots ..\alora-plus
```

`stargate-sdd init` without `--yes` opens the machine repo dashboard (same screen as `stargate-sdd repos`). `--yes` stays on the CLI and does not open a browser. `init --yes` writes `discovery.json` (paths relative to the epic folder) when there are companions, plus text-exclude seeds and the workspace auto-index policy. It does not write MCP config or `mounts.json`, and it does not rewrite an existing `discovery.json`. Ticket `init`, root tiers, `repos`, and the stalls alora-method hits: [`docs/guides/repo-config-commands.md`](./docs/guides/repo-config-commands.md). Full install: [`docs/guides/install-from-scratch.md`](./docs/guides/install-from-scratch.md).

Code profile per repo: the discovery unit `codeProfile`, else the folder hint of an enabled plugin (`alora` for a folder named `alora-plus`), else defaults. `STARGATE_CODE_LANGUAGES` / `STARGATE_CODE_ENRICHERS` override globally.

When a plugin ships a product template, `init` offers it for matching folders (`--template <id>` forces one, `--no-template` skips it).

### Plugins (optional domain knowledge)

The core is generic: lexical search (code, text, db), graph neighbors and language parsers. Domain knowledge ships as plugins ([ADR-0058](./docs/adr/0058-optional-alora-plugin.md)). Built in today: **`alora`** (alora-plus MVC5 / SQL / Ninject / EF graph edges, the `alora` code profile, the product `init` template). It is on by default.

```powershell
stargate-sdd plugins list             # what is on, and where the choice comes from
stargate-sdd plugins disable alora    # writes ~/.stargate/plugins.json
stargate-sdd plugins enable alora
```

Restart the MCP clients after a change. The next index of each repo notices that its code enrichers changed and re-parses every file once (a warning is printed), so no stale alora edges stay behind. `STARGATE_PLUGINS=alora` or `STARGATE_PLUGINS=none` overrides the file for one shell. A plugin that fails to load is reported by `doctor` and skipped; the MCP server still starts.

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

`stargate_answer` is **unlisted** from MCP `tools/list` (ADR-0025). The answer scaffold is a dormant generic LLM port (version 2, [ADR-0060](./docs/adr/0060-deprecate-messia-generic-llm-port.md)). messIA is permanently deprecated. The product cut does not call a provider.

## CLI

```bash
stargate-sdd                 # MCP stdio (default; same as `mcp`)
stargate-sdd setup           # one install per machine (page; --yes / --config / --terminal)
stargate-sdd init --yes      # per repo / epic artifacts (no MCP config)
stargate-sdd doctor          # node, app install, registrations, plugins, how roots resolve here
stargate-sdd plugins list | enable <id> | disable <id>   # optional domain plugins (ADR-0058)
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

- **Domain ports**: specialists/`RetrievalEngine` (StarGate); optional (**DEFER**) `EmbeddingProvider` (Ollama), `GenerationProvider` (dormant generic LLM port, version 2; messIA permanently deprecated), `QueryNormalizer`; `TelemetrySink`
- **Specialists**: Code (structural parsing, core + plugin enrichers, ranked search), Text (FTS snippets + ranked search)
- **Plugins** (`src/plugins/`): domain enrichers, code profiles, folder hints and `init` templates behind one contract; `src/plugins/builtin.ts` is the only core file that names a plugin
- **Storage**: per-repo SQLite; workspace telemetry and translate cache under `<workspace>/.StarGate-SDD/`
- **Retrieval (product cut):** BM25/FTS **lexical** only on the MCP path; optional semantic + RRF fusion **DEFER**; no silent cross-repo fan-out

Documentation index: [`docs/README.md`](docs/README.md). **Install from scratch:** [`docs/guides/install-from-scratch.md`](docs/guides/install-from-scratch.md). Smoke: [`docs/guides/zero-to-operator-test.md`](docs/guides/zero-to-operator-test.md). Code enricher guide: [`docs/guides/code-enrichers.md`](docs/guides/code-enrichers.md). Dormant generic LLM port: [`docs/llm-provider-port.md`](docs/llm-provider-port.md). messIA deprecation pointer: [`docs/messia-api-contract.md`](docs/messia-api-contract.md). Implemented ADRs: [`docs/Archive/adr/`](docs/Archive/adr/).

## Historical note

Early remake research lived outside this package. A non-normative research copy is archived at [`docs/Archive/architecture-start-point-research.md`](docs/Archive/architecture-start-point-research.md). StarGate-SDD is independent; there are no runtime imports from that research tree.
