# Ticket roots and repo commands

Handoff for alora-method designers. StarGate does not depend on alora-method. alora-method shells out to the `stargate-sdd` CLI and reads this text. These commands have no JSON API.

Machine install, clients, and hooks: [`install-from-scratch.md`](./install-from-scratch.md). How a `discovery.json` walk stops: [`configuration-precedence.md`](./configuration-precedence.md). Root order below matches `resolveIndexUnitRoots` in `src/domain/index-unit.ts` and `resolveToolRoots` in `src/adapters/mcp/resolve-tool-roots.ts`.

## Not in this build

Nothing here installs a prompt command, a `stargate-init-comando.md` file, or a Claude SessionStart hook that detects repos. There is also no notice-instead-of-init path. The ticket contract is still the `init` command in the next sections, run by hand.

## Machine setup

`#develop` is required until this work is on the default branch.

```powershell
npx github:LivTech-Alora/stargatesdd#develop setup
```

If `~/.npmrc` sets `allow-scripts`, the nested install exits before the CLI starts. The console stays quiet; the error is in the npm log. This form got past that:

```powershell
npx --yes --allow-scripts= github:LivTech-Alora/stargatesdd#develop setup
```

npm `EPERM` cache warnings can show up even when setup never started. Setup started when the log contains `StarGate-SDD setup` and `Setup page: http://127.0.0.1`.

This checkout, without publishing:

```powershell
node <checkout>\dist\adapters\cli\main.js setup --link
```

`--link` points `%USERPROFILE%\.stargate\app\current` at the checkout that is running. Without `--link`, setup copies the app under `%USERPROFILE%\.stargate`. The install is never the working directory you launched from.

## Ticket contract

Run this for a ticket workspace. `--yes` does not open a browser. `--no-index-now` does not index (omitting the flag also skips indexing; `--index-now` is what starts it).

```powershell
stargate-sdd init --yes --workspace <ticket>.code-workspace --no-index-now
```

`<ticket>` is the folder that contains the `.code-workspace` file. When no contract is found by walking up from that folder, init writes `<ticket>/.StarGate-SDD/discovery.json`. Paths inside the file are relative to `<ticket>`. A clone on another drive stays absolute.

With the default `alora` plugin, a workspace that contains a folder named `alora-plus` uses the product template. The units are existing workspace folders by name: `alora-plus` (required), and `aloradatabase`, `alora-plus-ui`, and `alora-central-documentation` when those folders exist. The ticket folder itself is not a unit. A companion can appear here even when nobody typed it on the repos page. Optional product folders are included only with `--enable-optional`. If `alora-plus` is missing on disk, `--yes` fails with `Alora template --yes requires an existing alora-plus path`.

`--yes` does not rewrite an existing `discovery.json`. The walk starts at the workspace file's folder. A resolved file is kept, and the log says `discovery.json: <path> (existing contract)`. The same run still writes the auto-index policy. A second `init --yes` will not refresh the unit list. Edit or remove that `discovery.json`, then run the same command again. The walk stops at a folder that has `.claude/repos.json` and no `discovery.json`, so a ticket epic does not inherit a parent contract.

`init` without `--yes`, in a terminal, opens the repos page and writes no ticket contract.

## Repos dashboard

`repos` with no subcommand opens a localhost page on `127.0.0.1`. Paths are typed. The process must stay up; stopping it closes the page. Save writes the file and then the process exits. There is no MCP tool that opens this page. From a prompt, run the CLI and leave it running.

The machine `setup` page has the same list under **Folders to index**. Its Apply writes `repos.json` together with the other setup choices. `setup --yes`, `--terminal`, and a `--config` without `repos` leave the file as is.

```powershell
stargate-sdd repos
stargate-sdd repos list
stargate-sdd repos add --kind alora-plus --path C:\Repo\alora-plus --kind alora-plus --path C:\Repo\work\alora-plus
stargate-sdd repos remove --path C:\Repo\work\alora-plus
```

| | |
|---|---|
| File | `%USERPROFILE%\.stargate-sdd\repos.json` |
| `--kind` / `--path` | Repeat the pair. A path already in the file updates that row's kind. |
| `remove --path` | Repeatable. Every path must already be in the file, or the command exits 1 and writes nothing. The clone and its index stay on disk. |
| Page kinds | alora-plus, aloradatabase, alora-plus-ui, other code, plain text |
| Flag tokens | `alora-plus`, `aloradatabase`, `alora-plus-ui`, `other-code`, `plain-text` |

`repos list` prints one tab-separated line per repo: kind, absolute path, specialists, and the code profile when the kind has one. An empty file prints `No repos in <file>`.

An empty page starts with three filled rows (`C:\Repo\alora-plus`, `C:\Repo\aloradatabase`, `C:\Repo\alora-plus-ui`). Save writes only `repos.json`. It does not write MCP config, `mounts.json`, or a ticket `discovery.json`. This file does not override a `discovery.json` or folders the client sent.

| `--kind` | Indexes as | Code profile |
|---|---|---|
| `alora-plus` | code, text | `alora` |
| `aloradatabase` | code, text, db | |
| `alora-plus-ui` | code, text | |
| `other-code` | code, text | |
| `plain-text` | text only | |

## Which roots are used

First match wins. `repos.json` is consulted only when the earlier tiers are empty, and only for directories that exist.

| Order | `roots.tier` | Source |
|---|---|---|
| 1 | `discovery_config` | `discovery.json` walked up from the anchor |
| 2 | `mcp_roots` | Folders the MCP client sent (tool `extraRoots` are added) |
| 3 | `tool` | Tool args `workspaceRoot`, `extraRoots`, `repos` |
| 4 | `cwd_git` | `git rev-parse --show-toplevel` of the current directory |
| 5 | `repo_registry` | `repos.json`, only if nothing above matched |
| 6 | `cwd` | The current directory. CLI only. MCP refuses with `no_workspace_root` |

The anchor is the first MCP root, else the tool `workspaceRoot`, else the current directory. A parent git repo is tier 4 when the ticket folder is not a git repo and the walk finds no `discovery.json`. Observed: `ALORAMVC-37165` resolved to `C:\Repo\workspaces`.

| Tier | What it means | What to do |
|---|---|---|
| `discovery_config` | The ticket contract is in use. Paths come from the `.code-workspace`, including companions never typed on the repos page (observed: `alora-central-documentation`). | Use these paths. `repos.json` is ignored for this call. |
| `mcp_roots` | No `discovery.json` on the walk from the client's first root. Those folders can be unrelated skill paths, not the workspace clones (observed: `ALORAMVC-36532`). | Do not search them as the ticket. Write the ticket contract, then call `stargate_status` again. A skill-folder root still will not see a `discovery.json` that lives in another tree. |
| `cwd_git` | This directory, or a parent, is a git repo. | If the path is a parent such as `C:\Repo\workspaces`, the ticket has no contract. Run the ticket `init` above. |
| `tool` | The tool call passed paths. | Those paths are the units for that call. |
| `repo_registry` | Fallback list. | The absolute paths that exist on disk. A missing path is reported and is not a root. Editing this list does not change a call that already has a contract or client roots. |
| `cwd` | CLI found nothing else. | MCP will not index that folder. Open the ticket or pass `workspaceRoot`. |

## When the CLI is not on PATH

The current window often does not see `stargate-sdd`. The install lives under `%USERPROFILE%\.stargate`, not in the repo you have open. Call either binary:

```powershell
node <checkout>\dist\adapters\cli\main.js status
node %USERPROFILE%\.stargate\app\current\dist\adapters\cli\main.js status
```

The same prefix works for `init`, `repos`, and `setup`. Shims, when setup finished, are in `%USERPROFILE%\.stargate\bin`.

## MCP client has no tools

`CONNECTION_CLOSED`, a `uv_spawn` failure, or a missing tool list means the server entry is not running. The file is `%USERPROFILE%\.stargate\app\current\dist\adapters\mcp\server.js`. Reload the client after it exists.

The check is the MCP tool `stargate_status`. A docs search for the word `discovery_config` is not that call. The client lists six tools: `stargate_discover`, `stargate_index`, `stargate_search`, `stargate_grep`, `stargate_neighbors`, `stargate_status`. No MCP tool opens the repos page.

## Do not delete indexes to change roots

A per-repo `.StarGate-SDD` index is the search database. Deleting it does not change which folders were chosen.

A clean machine install is a dry run until `-Yes`:

```powershell
powershell -File <checkout>\scripts\clear-stargate-install.ps1
powershell -File <checkout>\scripts\clear-stargate-install.ps1 -Yes
```

`-Yes` removes the user install under `%USERPROFILE%\.stargate`, the `stargate-sdd` MCP keys, the installer hooks, and `%USERPROFILE%\.stargate-sdd`. It does not walk repos. `-Indexes` removes `.StarGate-SDD` only under `-IndexPath`, or under `C:\Repo\workspaces` when `-IndexPath` is omitted.

## Check

In the ticket folder, after the ticket `init`:

```powershell
stargate-sdd status
stargate-sdd status --brief
```

`status` prints JSON. `roots.tier` must be `discovery_config`, `roots.discoveryPath` must be the ticket `discovery.json`, and `repos[].path` must be the workspace clone paths. `--brief` puts the same tier in `roots=<tier>` on one line.

`lexicalReady` is whether that index already has files or artifacts. It does not say the folders are the right ones. `lexicalReady=yes` with the wrong `roots.tier` is still the wrong ticket.
