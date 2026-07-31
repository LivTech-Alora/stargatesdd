# Zero-to-operator test guide



Register StarGate-SDD once in the MCP client, then open and index a **separate target repository**. Runtime code under `src/` is the source of truth.



Examples use PowerShell on Windows. Use forward slashes inside JSON.



**Distribution:** [ADR-0017](../Archive/adr/0017-operator-distribution-npx-init.md). Preferred path: **`npx -y stargate-sdd`** + optional `stargate-sdd init`. Source checkout remains the developer/contributor fallback (`--source`). Registry publish checklist: [`publish-npm.md`](./publish-npm.md) (live `npm publish` DEFER until credentials).



**Client priority:** **VS Code host + Claude Code extension first** — project `.mcp.json` (`mcpServers`). Cursor and Copilot are secondary ([ADR-0023](../Archive/adr/0023-operator-client-claude-code-docs-hygiene.md); [ADR-0017](../Archive/adr/0017-operator-distribution-npx-init.md)). Interactive **`stargate-sdd setup`** is the preferred onboarding path ([ADR-0018](../Archive/adr/0018-interactive-setup-multi-client-mcp.md)); use `init` for explicit low-level writes. Human sign-off for the primary path: [§4.0b](#40b-human-sign-off--claude-code-vs-code-plugin).

**Satellite mounts smoke (ADR-0032–0034):** after base install, follow [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md) (parent `mounts.json`, search + cross-mount neighbors on alora-plus). Schema: [`satellite-mounts.md`](./satellite-mounts.md).



## Recommended layout (KISS)



| Role | Example path | Open in MCP client? |

|------|----------------|---------------------|

| Target repo under test | `C:\Repos\MyRepo` or `C:\Repo\alora-plus` | Yes |

| StarGate tool checkout (contributors only) | `C:\Tools\StarGate-SDD` | No (keep it closed) |



Do not open the tool and the target in the same workspace. That mixes discovery paths and makes it unclear what you are validating.



## 1. Prerequisites



- Git (only if using the source fallback)

- Node.js 20+ (same `node` for install, CLI/`npx`, and your MCP client — `better-sqlite3` is native)

- npm

- An MCP client that can launch a local stdio process (**VS Code + Claude Code extension** recommended; Cursor or Copilot also supported)



Optional later (**DEFER**): Ollama (embeddings / translate), messIA (`stargate_answer` — unlisted from MCP). Lexical smoke needs neither.



```powershell

node --version

npm --version

(Get-Command node).Source

(Get-Command npx).Source

```



## 2. Register the MCP server (operators)



Clients do not auto-discover local stdio servers. Prefer **one** registration path below.



### 2.1 VS Code (primary)



#### Interactive setup (recommended)



From the **target** repo (or pass `--target`):



```powershell

# Published package (after npm publish):

npx -y stargate-sdd setup --yes --quick

npx -y stargate-sdd doctor

```

**Unpublished / source checkout (dogfooding):** run `setup` from a built checkout — it auto-writes a **local** `node …/dist/adapters/mcp/server.js` entry when `dist/` exists (no npm 404). Equivalent explicit flags: `--local`, or `--source <StarGate-SDD root>`. Use `--npx` to force the published entry when testing post-publish.



`setup --quick` detects MCP clients and defaults to **VS Code only** when both VS Code and Cursor are present. It writes project `.vscode/mcp.json` with the **`servers`** key, a local `node …/server.js` entry when running from a built checkout (otherwise `npx -y stargate-sdd` after publish), and `STARGATE_WORKSPACE_ROOT` set to the target. When the target directory has a multi-folder `.code-workspace` (or you pass `--extra-roots` / `--workspace`), it also writes sticky `STARGATE_EXTRA_ROOTS` (CSV) so companion units stay visible without hand-editing mcp.json.



Non-interactive flags:



```powershell

# Project scope (default)

npx -y stargate-sdd setup --yes --quick --clients vscode --target C:\Repos\MyRepo



# Global user profile (omits STARGATE_WORKSPACE_ROOT; prefers code --add-mcp when CLI is on PATH)

npx -y stargate-sdd setup --yes --global --clients vscode



# Multiple clients (explicit opt-in)

npx -y stargate-sdd setup --yes --clients vscode,cursor,claude-code

```



Global VS Code registration uses `code --add-mcp` when the VS Code CLI is on PATH; otherwise it merges `%APPDATA%\Code\User\mcp.json` (Windows) or the platform-equivalent user-profile path.



#### Opt-in init (advanced)



From the **target** repo (or pass `--target`):



```powershell

# After the package is on npm (or installed from a local tarball):

npx -y stargate-sdd init --yes --client vscode

npx -y stargate-sdd doctor

```



`init --client vscode` writes project `.vscode/mcp.json` with the **`servers`** key, `npx -y stargate-sdd`, and `STARGATE_WORKSPACE_ROOT` set to the target. There is no `postinstall` and no automatic registration.



Until publish lands, either:



- install a packed tarball from a built checkout (`npm pack` then `npm install -g ./stargate-sdd-*.tgz`), or

- use the [source fallback](#3-source-fallback-developers--contributors) with `init --source --client vscode`.



#### Hand-edit `.vscode/mcp.json`



Project-only on the *target* repo: `<target>\.vscode\mcp.json`



```json

{

  "servers": {

    "stargate-sdd": {

      "command": "npx",

      "args": ["-y", "stargate-sdd"],

      "env": {

        "STARGATE_WORKSPACE_ROOT": "C:/Repos/MyRepo"

      }

    }

  }

}

```



Rules:



1. `STARGATE_WORKSPACE_ROOT` points at the **target** you will open and index.

2. If VS Code cannot find `npx`, set `"command"` to the absolute path from `(Get-Command npx).Source`.

3. Do not set Ollama/messIA env vars for the first lexical smoke.

4. Use the same Node major for `npx`/install and VS Code (`stargate-sdd doctor` reports ABI).



**Reload:** Command Palette → **Developer: Reload Window**, or restart the MCP server from the MCP / Chat tools panel.



**UI check:** MCP panel shows `stargate-sdd` connected with **six** tools (answer unlisted). On failure: **Output** → select the MCP / extension log channel.



#### VS Code MCP autostart + Agent tools (required for smoke)



MCP servers **stop** when you reload or quit VS Code. That is normal. Autostart is a **user/workspace setting**, not something `init` writes into `mcp.json`.



In VS Code **Settings (JSON)** (user or the target workspace `.vscode/settings.json`):



```json

{

  "chat.agent.enabled": true,

  "chat.mcp.access": "all",

  "chat.mcp.autostart": "newAndOutdated"

}

```



Notes (VS Code 1.103+):



1. Setting id is `chat.mcp.autostart` (all lowercase) — use Settings search for **MCP auto** if unsure.

2. `chat.mcp.access` is a string enum: `"none"` | `"registry"` | `"all"` (not a boolean). Use `"all"` for workspace MCP servers such as `stargate-sdd`.

3. Default autostart is `newAndOutdated`. If set to `never`, you must **Start** manually after every reload (`MCP: List Servers` → `stargate-sdd` → **Start Server**).

3. Autostart typically runs when you **submit a Copilot Chat request** (and when MCP config is new/updated), not as a silent always-on background process at window open.

4. Workspace servers need a **Trust** confirm the first time (and after config changes). If you denied trust: **MCP: Reset Trust**, then Start again. Code-lens Start on `mcp.json` skips the trust dialog.

5. Tools are used from **Copilot Chat → Agent mode**, not Ask/Edit. Open Chat → pick **Agent** → **Configure Tools** → enable the `stargate-sdd` group (`stargate_discover`, `stargate_index`, `stargate_search`, `stargate_grep`, `stargate_status`, …).

6. **Cursor Agent ≠ VS Code Copilot Agent.** Cursor reads `.cursor/mcp.json` (`mcpServers`). VS Code reads `.vscode/mcp.json` (`servers`). Paste smoke prompts only in the client that owns that config.



### 2.2 Cursor / Claude Code (secondary)



#### Opt-in init



```powershell

npx -y stargate-sdd init --yes

# User-profile Cursor config (backs up existing mcp.json; refuses overwrite without --force):

# npx -y stargate-sdd init --yes --global

npx -y stargate-sdd doctor

```



Default `init` (no `--client`) writes project `.cursor/mcp.json` with the **`mcpServers`** key. **Claude Code** (VS Code plugin) uses project **`<target>/.mcp.json`** with the same **`mcpServers`** shape — or use `stargate-sdd setup --clients claude-code`. Human sign-off prompts: [§4.0b](#40b-human-sign-off--claude-code-vs-code-plugin).



#### Hand-edit mcp.json



**Global (Cursor):** `%USERPROFILE%\.cursor\mcp.json`  

**Project (Cursor):** `<target>\.cursor\mcp.json`  

**Project (Claude Code):** `<target>\.mcp.json` → `mcpServers` (see [§4.0b](#40b-human-sign-off--claude-code-vs-code-plugin) for JSON examples)



```json

{

  "mcpServers": {

    "stargate-sdd": {

      "command": "npx",

      "args": ["-y", "stargate-sdd"],

      "env": {

        "STARGATE_WORKSPACE_ROOT": "C:/Repos/MyRepo"

      }

    }

  }

}

```



**Reload:** restart MCP from **Customize → MCPs** or reload the Cursor window.



**UI check:** **Customize → MCPs** → `stargate-sdd` connected. On failure: **Output → MCP Logs**.



### Shared rules



`npx -y stargate-sdd` with no extra args starts the MCP server. Explicit aliases: `stargate-sdd mcp` or the `stargate-sdd-mcp` bin.



### Discovery is not installation



`stargate_discover` lists repository candidates under the workspace root. It does not edit client config or create an index. Indexes appear only after `stargate_index`.



## 3. Source fallback (developers / contributors)



Use this when iterating on the package itself, or when npm publish is not yet available.



```powershell

New-Item -ItemType Directory -Force -Path C:\Tools | Out-Null

Set-Location C:\Tools

git clone --branch develop https://github.com/LivTech-Alora/stargatesdd.git StarGate-SDD

Set-Location C:\Tools\StarGate-SDD

git branch --show-current

npm ci

npm run build

npm test

npm run pack:smoke

```



Expected: branch `develop`, `dist\adapters\mcp\server.js` exists, tests and pack smoke pass.



Write project MCP config pointing at the built checkout:



```powershell

# Auto-local when run from built checkout (preferred):

node dist/adapters/cli/main.js setup --yes --quick --target C:\Repos\MyRepo



# Explicit source path:

node dist/adapters/cli/main.js init --yes --client vscode --source C:\Tools\StarGate-SDD --target C:\Repos\MyRepo

```



Or hand-edit (VS Code — use `servers`; Cursor uses `mcpServers`):



```json

{

  "servers": {

    "stargate-sdd": {

      "command": "node",

      "args": [

        "C:/Tools/StarGate-SDD/dist/adapters/mcp/server.js"

      ],

      "env": {

        "STARGATE_WORKSPACE_ROOT": "C:/Repos/MyRepo"

      }

    }

  }

}

```



Publish maintainers: [`publish-npm.md`](./publish-npm.md).



## 4. Open the target and smoke-test



1. Open `C:\Repos\MyRepo` alone in **VS Code** (or your secondary client — not the StarGate tool folder).

2. Confirm MCP `stargate-sdd` is connected (**six** tools visible). In VS Code: **MCP: List Servers** → Running; Chat → **Agent** → **Configure Tools** shows `stargate_*` enabled. See [VS Code MCP autostart + Agent tools](#vs-code-mcp-autostart--agent-tools-required-for-smoke).

3. Call tools in order (arguments are JSON objects).

### 4.0 Human sign-off checklist (VS Code Agent UI — not automatable)

Programmatic MCP smoke (`init`, `doctor`, discover/index/search/grep/status) can pass without exercising the Copilot Agent UI. For Beta item 1 sign-off on a clean target such as `C:\Temp\stargate-operator-test\repo-a`:

1. **Reload** — Command Palette → **Developer: Reload Window** (or **MCP: List Servers** → `stargate-sdd` → **Start Server** after config change).
2. **Configure Tools** — Copilot Chat → **Agent** mode → **Configure Tools** → enable the `stargate-sdd` tool group (`stargate_discover`, `stargate_index`, `stargate_search`, `stargate_grep`, `stargate_status`, `stargate_neighbors`).
3. **One Agent turn** — submit a prompt that calls `stargate_discover` with `{}` and confirm the response lists the target repo (e.g. `repo-a`) with expected specialists.

Record pass/fail in session notes or [`CONTINUITY.md`](../CONTINUITY.md) Beta checklist item 1.

### 4.0b Human sign-off — Claude Code (VS Code plugin)

Programmatic MCP smoke can pass without exercising the **Claude Code** agent UI in VS Code. Use this phased checklist for Beta item 1 sign-off when your enterprise standard is the **Claude Code** extension (not GitHub Copilot Agent). Copilot-specific steps remain in [§4.0](#40-human-sign-off-checklist-vs-code-agent-ui--not-automatable).

**Why phased prompts (not one monolithic prompt):** Claude Agent works best with one goal per turn. A single long prompt mixes MCP wiring, indexing, search, and multi-repo policy — failures become hard to localize, and Phase 5 needs a **folder/workspace change** you must do manually between turns. Paste the **Phase 0 preamble once**, then run **Phases 1–6** as separate messages; stop on first fail.

#### Prerequisites

1. **Test target:** `C:\Temp\stargate-operator-test\repo-a` (single-repo phases) — create or reuse a minimal git repo with a few `.ts`/`.md` files if missing.
2. **MCP config at project root:** `<target>/.mcp.json` with top-level **`mcpServers`** (Claude Code schema — not `.vscode/mcp.json` / `servers`).
3. **Trust:** On first connect or after config edits, approve **Trust project MCP** when Claude Code prompts.
4. **New session:** Start a **new Claude Code chat** after any `.mcp.json` change (or reload the VS Code window).
5. **Open the right folder:** Phases 1–4 and 6 — open **`C:\Temp\stargate-operator-test\repo-a`** alone. Phase 5 — open the **parent** `C:\Temp\stargate-operator-test` (must contain `repo-a` and `repo-b`).

#### `.mcp.json` examples (Claude Code project)

**Published / npx** (after npm publish, or local tarball install):

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "npx",
      "args": ["-y", "stargate-sdd"],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Temp/stargate-operator-test/repo-a"
      }
    }
  }
}
```

**Source checkout** (contributors — server entry must point at built `dist/adapters/mcp/server.js`):

```json
{
  "mcpServers": {
    "stargate-sdd": {
      "command": "node",
      "args": [
        "C:/Repo/StarGate-SDD/dist/adapters/mcp/server.js"
      ],
      "env": {
        "STARGATE_WORKSPACE_ROOT": "C:/Temp/stargate-operator-test/repo-a"
      }
    }
  }
}
```

Rules: forward slashes in JSON; `STARGATE_WORKSPACE_ROOT` matches the folder you have open; omit Ollama/messIA env vars for lexical-only smoke; same Node major for terminal build and VS Code.

#### Phase 0 — Preamble (paste once per session)

```text
You are validating StarGate-SDD MCP for operator Beta sign-off.

Constraints:
- Lexical search only: always pass "mode": "lexical" on stargate_search; pass "resumeEmbeddings": false on every stargate_index.
- Do not call stargate_answer or enable embeddings/Ollama.
- When more than one repo is discovered, stargate_search must include an explicit "repo" path; never assume cross-repo search.
- Use stargate_* MCP tools only (no terminal index/search unless a tool fails).

Report format for each phase: PASS or FAIL, tool(s) called, and one-line evidence (e.g. tool count, ok flag, hit count, error code).
```

#### Phase 1 — MCP connectivity and tool list

**Prompt:**

```text
Phase 1 — MCP connectivity.

Confirm the stargate-sdd MCP server is connected. List every StarGate MCP tool available to you by name.

Pass criteria:
- Server stargate-sdd is connected (not errored).
- Exactly six tools: stargate_discover, stargate_index, stargate_status, stargate_search, stargate_grep, stargate_neighbors.
- stargate_answer must NOT appear in the list (ADR-0025 product cut).
```

**Expected:** PASS with six tool names. If count ≠ 6, answer is listed, or connection errors, fix `.mcp.json`, trust, and start a new session before Phase 2.

#### Phase 2 — Discover on repo-a

**Prompt:**

```text
Phase 2 — Discover.

Call stargate_discover with {}.

Pass criteria:
- Response ok: true.
- Lists C:/Temp/stargate-operator-test/repo-a (or repo-a) with inferred specialists (expect code and text).
```

**Expected:** `ok: true` and `repo-a` in the repo list.

#### Phase 3 — Index (lexical only)

**Prompt:**

```text
Phase 3 — Index lexical.

Call stargate_index with:
{
  "repos": ["C:/Temp/stargate-operator-test/repo-a"],
  "resumeEmbeddings": false
}

(Omit specialistIds — default indexes text plus applicable code.)

Pass criteria:
- Index completes without error.
- C:\Temp\stargate-operator-test\repo-a\.StarGate-SDD\index.sqlite exists (mention if you can infer from tool output).
```

**Expected:** successful index; `index.sqlite` on disk.

#### Phase 4 — Search (text + code)

**Prompt:**

```text
Phase 4 — Lexical search.

On repo C:/Temp/stargate-operator-test/repo-a, run two stargate_search calls:

1) specialist "text", mode "lexical", query something likely in a .md file (e.g. "readme" or "guide"), limit 5, explicit repo.
2) specialist "code", mode "lexical", query something likely in source (e.g. "function" or "export"), limit 5, explicit repo.

Pass criteria:
- Both return ok: true with at least one hit each (or explain empty if the fixture repo is truly bare).
```

**Expected:** ranked hits for text and code specialists with explicit `repo`.

#### Phase 5 — Multi-repo policy (manual folder change)

**Operator step (before prompting):** In VS Code, **File → Open Folder** → `C:\Temp\stargate-operator-test` (parent containing `repo-a` and `repo-b`). Ensure `.mcp.json` at the parent sets `STARGATE_WORKSPACE_ROOT` to `C:/Temp/stargate-operator-test` (or rely on cwd). Trust MCP and start a **new Claude Code session**.

**Prompt:**

```text
Phase 5 — Multi-repo explicit repo.

1) Call stargate_discover with {} — expect multiple repos (repo-a, repo-b).
2) Call stargate_search with specialist "text", mode "lexical", a short query, limit 5, and NO "repo" field.

Pass criteria:
- Step 2 returns repo_required (or equivalent error) — no silent cross-repo search.
3) Call stargate_search again with the same query but "repo": "C:/Temp/stargate-operator-test/repo-a".

Pass criteria:
- Step 3 returns ok: true with hits scoped to repo-a.
```

**Expected:** `repo_required` without `repo`; successful scoped search with explicit `repo`.

#### Phase 6 — Grep and status (optional)

**Prompt:**

```text
Phase 6 (optional) — Grep and status.

1) stargate_grep with repos ["C:/Temp/stargate-operator-test/repo-a"], a short literal token from the repo, limit 10.
2) stargate_status with {}.

Pass criteria:
- Grep returns matches or a clear empty result (not a schema error).
- Status shows lexicalReady true for the indexed repo; red Ollama/messIA health is OK.
```

**Expected:** grep + status succeed; lexical readiness confirmed.

Record pass/fail per phase in session notes or [`CONTINUITY.md`](../CONTINUITY.md) Beta checklist item 1 (Claude Code path).


### 4.1 Discover



```json

{}

```



Expected: `ok: true` and the target path with `hasIndex` / specialists.



### 4.2 Index (lexical only)



```json

{

  "repos": ["C:/Repos/MyRepo"],

  "resumeEmbeddings": false

}

```



Expected: completed index at `C:\Repos\MyRepo\.StarGate-SDD\index.sqlite`.



### 4.3 Status



```json

{}

```



Expected: `lexicalReady: true`. Red Ollama/messIA health is OK for lexical-only.



### 4.4 Search / grep / neighbors



```json

{

  "query": "your search terms",

  "specialist": "code",

  "repo": "C:/Repos/MyRepo",

  "mode": "lexical",

  "limit": 10

}

```



```json

{

  "repos": ["C:/Repos/MyRepo"],

  "query": "exact token",

  "limit": 10

}

```



```json

{

  "repoPath": "C:/Repos/MyRepo",

  "artifactId": "<id from stargate_search>",

  "limit": 20

}

```



Pass `repo` whenever discovery returns more than one repository. StarGate never silently searches across repos.



For **manual lexical A/B** (golden queries, sqlite3 telemetry cheat sheet, before/after notes), see [ADR-0021](../Archive/adr/0021-search-telemetry-reports.md) → [`search-quality-manual-tests.md`](./search-quality-manual-tests.md). Use `mode: lexical` only.



### 4.5 Optional answer (**DEFER** — not a Beta exit item)



Skip for Beta lexical validation. Only if `MESSIA_BASE_URL` is configured **and** you explicitly want post-Beta answer smoke:



```json

{

  "query": "How does X work?",

  "specialist": "code",

  "repo": "C:/Repos/MyRepo",

  "mode": "lexical",

  "limit": 5,

  "task": "synthesize"

}

```



## 5. Executable surfaces (reference)



| Surface | How | Purpose |

|---------|-----|---------|

| MCP server | Client launches `npx -y stargate-sdd` (or `node …/server.js` for source) | Seven tools (search, grep, …) |

| CLI | `stargate-sdd init \| doctor \| discover \| index \| status` | Config + ops; no search/grep/answer |



Workspace root / index-unit resolution order (ADR-0016):

1. MCP client `roots/list` (`file://` workspace folders) when the client advertises roots
2. Tool arguments: `workspaceRoot`, `extraRoots`, explicit `repos`
3. `STARGATE_WORKSPACE_ROOT` and sticky `STARGATE_EXTRA_ROOTS` (CSV or JSON array of absolute paths)
4. MCP server process cwd

**Single-root smoke:** Open one folder; `stargate_discover` lists that unit; omit `specialistIds` on index (always runs `text`, plus `code` when applicable); search with `specialist` + `mode: "lexical"` (pass `repo` only if multiple units appear).

**Multi-root (Alora-shaped) smoke:** Prefer a roots-capable client (VS Code first) with sibling folders, for example:

| Folder | SCM | Role |
|--------|-----|------|
| `docs/` | none | documentation / text |
| `alora-plus/` | git | application code (`STARGATE_CODE_PROFILE=alora`) |
| `aloradatabase/` | git | out of scope for `code`/`text` Beta (no `db` specialist) |
| `alora-plus-ui/` | git | UI code |

Each folder is its own index unit (`<folder>/.StarGate-SDD/index.sqlite`). Docs without `.git` are first-class. Nested-`.git` expansion runs only under a single parent root when MCP/tool roots are not listing siblings.

**Roots vs env:** With roots, you do not need `STARGATE_WORKSPACE_ROOT`. Keep env (or per-tool `workspaceRoot` / `extraRoots`) as fallback for clients without roots. Sticky companions: `setup` / `init` write `STARGATE_EXTRA_ROOTS` from a multi-folder `.code-workspace` or `--extra-roots` CSV (preferred in MCP `env`, e.g. `"C:/Repo/alora-plus"`) so discover/status/search see them without per-call `extraRoots`. CLI has no MCP roots — pass paths explicitly or set the same env.

### Post-install workspace CLI (ADR-0019)

MCP install (`setup` / `init`) is separate from ongoing multi-root maintenance. After install:

| Command | Role |
|---------|------|
| `stargate-sdd workspace plan <file\|dir>` | Read `.code-workspace` (JSONC); list units, `hasIndex` / missing text, effective auto-index policy. No writes. |
| `stargate-sdd workspace sync [--yes] <file\|dir>` | Apply policy: `off` no-op; `missing-text` indexes missing **lexical text** only; `ask` requires `--yes`. Sequential (concurrency 1 / ADR-0020 job lock). |
| `stargate-sdd workspace enable <off\|ask\|missing-text> [--user] [path]` | Persist policy to workspace `.stargate-sdd.json` (default) or user `~/.stargate-sdd/config.json` (`--user`). |

**Policy precedence:** workspace `.stargate-sdd.json` > user `~/.stargate-sdd/config.json` > `off`. Setup default is `--auto-index ask` (writes workspace policy on project setup; user policy when `--global`).

**Roots-first vs CLI:** At MCP runtime, index units come from client `roots/list` (ADR-0016) — the server does **not** parse `.code-workspace`. The `workspace` CLI commands are the path-explicit fallback for scripted ops and clients without roots.

**VS Code multi-root smoke (CLI):** Open a multi-folder `.code-workspace`, run `workspace plan` on that file, set `workspace enable missing-text`, then `workspace sync`. Confirm each folder has `<folder>/.StarGate-SDD/index.sqlite` and `stargate_status` / CLI `status` shows units. Prefer MCP roots for day-to-day IDE use once installed.

**Non-goals (do not expect):**

- `search_global` / silent ranked multi-repo fan-out (vertical search still requires `repo` when multiple units exist)
- A `db` specialist beyond existing `code` + `text`
- Merging products into one graph/index
- Silent full-workspace index on every folder open (policy defaults to `ask`, not `missing-text`)



## 6. The six MCP tools (product cut)



| Tool | Operator purpose |

|------|------------------|

| `stargate_discover` | List repository candidates, indexes, inferred specialists |

| `stargate_index` | Incremental or full per-repo index (omit `specialistIds` → always `text` + applicable `code`) |

| `stargate_status` | Lexical readiness, counts, durable index job |

| `stargate_search` | Vertical specialist **lexical** search (mode = lexical only after ADR-0025) |

| `stargate_grep` | Raw FTS; never translates the query |

| `stargate_neighbors` | Graph edges for one code artifact ID (`hops` 1–3 optional; ADR-0028) |

`stargate_answer` is **unlisted** from MCP after ADR-0025 (messIA synthesis **DEFER**).

`stargate_search` requires `specialist` (`code` or `text`). Multi-repo discovery also requires `repo`.



## 7. Embeddings-off behavior



Production MCP/CLI entrypoints do not map `STARGATE_EMBEDDINGS_ENABLED`. For lexical-only tests:



1. pass `"resumeEmbeddings": false` on every `stargate_index`

2. pass `"mode": "lexical"` on search (and answer, if used)



Pending embedding queue rows after an index are expected; they do not mean embeddings ran. Omitting `resumeEmbeddings: false` will try Ollama and record failures.



## 8. Validate `alora-plus` from general to particular



Index `C:\Repo\alora-plus` only. Do not open or index `aloradatabase`.



### 8.1 Confirm the target is clean



```powershell

Set-Location C:\Repo\alora-plus

git status --short

```



### 8.2 Select the Alora profile



Update MCP env and reload the server (VS Code `servers` shape shown; Cursor uses `mcpServers`):



```json

{

  "servers": {

    "stargate-sdd": {

      "command": "npx",

      "args": ["-y", "stargate-sdd"],

      "env": {

        "STARGATE_WORKSPACE_ROOT": "C:/Repo/alora-plus",

        "STARGATE_CODE_PROFILE": "alora"

      }

    }

  }

}

```



Open **only** `C:\Repo\alora-plus` in your MCP client. The `alora` profile stays on the `code` specialist (JS/TS/TSX, C#, VB.NET, Razor, XML + Alora enricher). There is no `db` specialist in the MCP schema.



### 8.3 Discover → index → status



`stargate_discover` with `{}`.



Incremental index:



```json

{

  "repos": ["C:/Repo/alora-plus"],

  "resumeEmbeddings": false

}

```

Omit `specialistIds` unless you intentionally override (default = `text` + applicable `code`).



Full rebuild only when intentionally resetting enrichment:



```json

{

  "repos": ["C:/Repo/alora-plus"],

  "full": true,

  "resumeEmbeddings": false

}

```



`stargate_status` with `{}` → `lexicalReady: true` for `alora-plus`.



### 8.4 Lexical search and grep



Use representative terms from the product (controllers, services, Ninject bindings, SQL call-sites, Razor/JS actions). Always `"mode": "lexical"` and explicit `"repo": "C:/Repo/alora-plus"`.



Grep for exact tokens (never translated):



```json

{

  "repos": ["C:/Repo/alora-plus"],

  "query": "exact identifier",

  "limit": 20

}

```



### 8.5 Neighbors



Pick an artifact `id` from search. Optionally filter `relation` (for example MVC5 / SQL / Ninject / JS-action relations owned by that artifact). Empty neighbors are valid when no edges exist.



### 8.6 Incremental re-index



Run the same non-full `stargate_index` again with `resumeEmbeddings: false`. Expect a quick pass when nothing is dirty; dirty paths should replace edges and reconcile artifacts for those files only.



## 9. What gets written on disk



Per repository:



```text

<repo>/.StarGate-SDD/index.sqlite

<repo>/.StarGate-SDD/manifest.json

<repo>/.StarGate-SDD/text-exclude.json   (optional — per-repo text path exclusions)

<repo>/.StarGate-SDD/index-job.json      (durable index job — ADR-0020)

<repo>/.StarGate-SDD/index-job.lock      (single-writer lock while indexing)

```



### Per-repo text exclusions (ADR-0022)

Optional operator file: `<repo>/.StarGate-SDD/text-exclude.json`

```json
{
  "pathPrefixes": ["docs/Archive"]
}
```

| Repo | Typical `pathPrefixes` |
|------|------------------------|
| StarGate-SDD | `["docs/Archive"]` — skip historical docs cemetery at text + code index; ranking penalty as defense |
| alora-plus | Grunt bundle outputs (operator-local), e.g. `Scripts/site.js`, `Scripts/site-basic.js`, `Content/site.css`, `Scripts/templates/js` — see ADR-0029 |

Semantics: repo-relative posix prefixes (case-insensitive). Missing or invalid file → no exclusions. **Text and code** specialists hard-skip matching paths at collect (ADR-0022 + ADR-0029). Incremental walk also omits excluded paths (no hash/stamp), so generated churn does not inflate warm `dirtyFiles`. Re-index purges stale excluded paths from `index.sqlite`. Ranking penalty multiplier stays in code (`text-lexical-ranking.ts` / `code-lexical-ranking.ts`), not in this file.

**alora-plus Grunt seed example** (`C:\Repo\alora-plus\.StarGate-SDD\text-exclude.json`):

```json
{
  "pathPrefixes": [
    "AloraWebApp.WebUI/Scripts/site.js",
    "AloraWebApp.WebUI/Scripts/site.min.js",
    "AloraWebApp.WebUI/Scripts/site-basic.js",
    "AloraWebApp.WebUI/Scripts/site-basic.min.js",
    "AloraWebApp.WebUI/Content/site.css",
    "AloraWebApp.WebUI/Content/site.min.css",
    "AloraWebApp.WebUI/Scripts/templates/js"
  ]
}
```

Add more prefixes locally as needed; re-index after edits.

SQLite may also create `-wal` / `-shm` while the process is open.



At workspace level:



```text

<workspace>/.StarGate-SDD/telemetry.sqlite

<workspace>/.StarGate-SDD/translate-cache.sqlite

```



Full reset (stop MCP first):



```powershell

$target = "C:\Repo\alora-plus\.StarGate-SDD"

Resolve-Path $target

Remove-Item -LiteralPath $target -Recurse -Force

```



## 10. Troubleshooting

For a full local reset before re-testing from scratch, run [`uninstall-clean-slate.ps1`](./uninstall-clean-slate.ps1) against the target repo (add `-RemoveGlobal` / `-RemoveNpxCache` as needed).

### Index interrupted when MCP / IDE stops

**v1 contract (ADR-0020):** closing the IDE or stopping the MCP stdio process does **not** keep indexing alive in the background. Durable progress is kept in `<repo>/.StarGate-SDD/` (`file_state` + `index-job.json`). On the **next** MCP boot (or `stargate-sdd index --resume`), StarGate resumes unfinished **lexical** work incrementally — it does not reparse clean files.

- `stargate_status` exposes `repos[].indexJob` (`state`, timestamps, optional progress).
- States: `running` | `interrupted` | `completed` | `failed`. A dead process leaves `interrupted` (lock reclaim).
- Embedding drain / `resumeEmbeddings` on boot remains **DEFER** (search without LLM). Resume path uses lexical indexing only.
- CLI: `stargate-sdd index --resume` (optional `[path]`) shares the same resume path as MCP boot.



### `node` / `npx` is not found



Fix `PATH` or put the absolute Node/`npx` path in MCP `"command"`. Reload the MCP client after changing the environment (VS Code: **Developer: Reload Window**; Cursor: restart MCP or reload window).



### `better-sqlite3` ABI / `NODE_MODULE_VERSION` mismatch



Same Node major for terminal and MCP client, then:



```powershell

npx -y stargate-sdd doctor

# source checkout:

Set-Location C:\Tools\StarGate-SDD

Remove-Item -LiteralPath node_modules -Recurse -Force

npm ci

npm run build

npm test

```



### Runtime SQL asset missing



For source: run `npm run build` (not `tsc` alone). For published: reinstall the package.



### MCP server exits immediately



Run the configured command once in PowerShell (`npx -y stargate-sdd` or `node …\server.js`) to see startup errors, then stop it. Confirm JSON paths use forward slashes.



### VS Code: wrong schema key



VS Code project config must use **`servers`**, not `mcpServers`. Re-run `init --client vscode` or fix the key manually.



### Search returns `repo_required`

Multiple index units and no `repo` argument → structured error listing units. Pass an absolute `repo` from `stargate_discover`. Zero discovered units: pass explicit `repo` / open a workspace root, or set `STARGATE_WORKSPACE_ROOT`.

### Search returns `repo_unknown`

`repo` was set but does not match any discovered unit (e.g. invented `…/StarGate-SDD/alora-plus`). Response lists valid units — copy an exact path; do not nest companions under another repo.

### Indexing attempts Ollama



Missing `"resumeEmbeddings": false`. Retry with that flag and lexical search mode.



### Lexical search empty



Check `lexicalReady`, explicit `repo`, and that indexing ran with default specialists (omit `specialistIds`, or pass `["code","text"]` when you need both lexical code search and grep corpus). For Alora code units, ensure `STARGATE_CODE_PROFILE=alora` was set before the MCP process started.



### Neighbors empty



Use the exact search `id`, same `repoPath`, and a relation that artifact owns — or omit `relation` once.



### Provider health red



Expected without Ollama/messIA on the lexical path.



## Related



- Package overview: [`../../README.md`](../../README.md)

- npm publish checklist: [`publish-npm.md`](./publish-npm.md)

- Distribution DX: [ADR-0017](../Archive/adr/0017-operator-distribution-npx-init.md)

- Interactive setup: [ADR-0018](../Archive/adr/0018-interactive-setup-multi-client-mcp.md) (`stargate-sdd setup`)

- Multi-root index units / MCP roots: [ADR-0016](../Archive/adr/0016-mcp-roots-multi-folder-index-units.md) · design [index-unit-roots.md](../design/index-unit-roots.md)

