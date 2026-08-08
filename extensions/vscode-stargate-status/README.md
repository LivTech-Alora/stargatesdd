# StarGate Status (VS Code extension)

Local-only operator aid for **StarGate-SDD**: honest config / doctor / active-context **traffic light**, **StarGate Environment** webview, **Dump Environment**, **Copy Environment Report**, Command Palette tool catalog, and **StarGate: Run Doctor**.

- **Not** published to the marketplace — install from a local `.vsix` only.
- Does **not** claim “MCP Running in Claude Code.”
- Does **not** restart MCP or depend on skills-graph.
- Tool commands show description + copy-paste MCP examples (they do **not** call Claude’s MCP session).
- Metrics are honest: **No telemetry yet** when `telemetry.sqlite` is absent; optional token figures are **estimate only** (`resultBytes/4`).
- Panel shape is correct even when Status CLI / telemetry show `n/a` or `0` — those usually mean **better-sqlite3 ABI mismatch** (rebuild with the Node that spawns the CLI), not empty product metrics.

Owned under StarGate-SDD: `extensions/vscode-stargate-status/` (ADR-0044 baseline; **ADR-0045** Environment panel).

## Versioning (single SoT)

Bump **`package.json` → `version`** before packaging (patch for fixes, minor for features). That string is the only version source; `npm run package` names the VSIX from it (`artifacts/stargate-status-<version>.vsix`). VS Code accepts an update when the new VSIX has a **higher** version than the installed one.

Current: **0.2.2**.

## Status bar (traffic light)

Three emoji balls with the **active** severity lit and the others dimmed (`🟢⚫⚫` / `⚫🟡⚫` / `⚫⚫🔴`), plus short `SG · OK|warn|err`. Whole-item ThemeColor follows severity (warning / error background).

| Light | Status bar | Meaning |
|-------|------------|---------|
| Green | `🟢⚫⚫ SG · OK` | `stargate-sdd` MCP entry registered **and** doctor OK (active-context preferred when only global registration) |
| Yellow | `⚫🟡⚫ SG · warn` | Registered + doctor OK, but missing active-context (global-only) and/or no `.StarGate-SDD/index.sqlite` under workspace / primaryRoot |
| Red | `⚫⚫🔴 SG · err` | Not registered **or** doctor fails |

Hover shows registration paths, doctor first line, active-context `primaryRoot` age, and home path — never “MCP Running.”

**Click** opens a QuickPick with **Open Environment Panel**, **Dump Environment**, and **Copy Environment Report** near the top, then Doctor, Refresh, Show Tools, and the six MCP tools.

## Environment panel

Command **`StarGate: Open Environment Panel`** opens a webview with:

- **Copy report** button (top) — copies a Markdown-ish plain-text twin of the panel (at-a-glance / MCP / active-context / doctor / index / metrics / tools) via `vscode.env.clipboard`
- Explained at-a-glance config (home, traffic, MCP hits, doctor)
- Active-context (epic, primary, extras, activatedAt, source) + optional raw JSON fold
- Index / `status` fields when CLI is cheap (`fileCount`, `artifactCount`, `lexicalReady`)
- Collapsible accordion for the six MCP tools (from `tools-catalog.ts`)
- Honest metrics from `telemetry.sqlite` / `report search` when present

Palette **`StarGate: Copy Environment Report`** does the same copy without opening the panel.

## Dump Environment

Command **`StarGate: Dump Environment`** concatenates home, MCP hits, active-context JSON, doctor, status JSON (or error), and telemetry path/aggregates into Output channel **StarGate**.

## Commands (Command Palette → category **StarGate**)

| Command | Role |
|---------|------|
| `StarGate: Open Environment Panel` | Webview — explained config + tools + honest metrics (+ Copy report) |
| `StarGate: Dump Environment` | Full dump → Output **StarGate** |
| `StarGate: Copy Environment Report` | Plain-text panel summary → clipboard |
| `StarGate: Run Doctor` | Spawns CLI doctor; streams to Output **StarGate** |
| `StarGate: Refresh Status` | Re-run health probes (also refreshes open panel) |
| `StarGate: Show Menu` | Same QuickPick as status-bar click |
| `StarGate: Show Tools` | QuickPick of the six operator MCP tools |
| `StarGate: Tool: Discover` | Help + MCP example (`stargate_discover`); optional Run via CLI |
| `StarGate: Tool: Index` | Help + MCP example (`stargate_index`) |
| `StarGate: Tool: Search` | Help + MCP example (`stargate_search`) |
| `StarGate: Tool: Grep` | Help + MCP example (`stargate_grep`) |
| `StarGate: Tool: Neighbors` | Help + MCP example (`stargate_neighbors`) |
| `StarGate: Tool: Status` | Help + MCP example (`stargate_status`); optional Run via CLI |

Lean descriptions live in `src/tools-catalog.ts` (static copy of operator tools from StarGate MCP definitions).

## CLI resolution

1. `STARGATE_SDD_HOME` (if set and contains `dist/adapters/cli/main.js`)
2. Probe `C:/Repo/StarGate-SDD`, `C:/Repo/stargatesdd`, then parent of this extension folder
3. Else `stargate-sdd …` on PATH

**Node binary** (for `node <home>/dist/adapters/cli/main.js …` — never Electron / `Code.exe` / `Cursor.exe`):

1. `STARGATE_NODE` or `NODE_BINARY` if set
2. `node` on PATH (`where` / `which`)
3. Common install paths (`Program Files\nodejs`, etc.)

Dump / Output / Environment panel print **CLI Node** + `NODE_MODULE_VERSION` so ABI mismatches are diagnosable. If Status CLI still reports compiled-against N vs required M after this fix, rebuild with that same Node:

```powershell
cd C:\Repo\StarGate-SDD   # or stargatesdd
node -p process.versions.modules
npm rebuild better-sqlite3
```

MCP registration probes: workspace `.mcp.json`, `.vscode/mcp.json`, `.cursor/mcp.json`, and user `%APPDATA%\Code\User\mcp.json` (plus `~/.cursor/mcp.json`).

## Dev (F5)

```powershell
cd C:\Repo\StarGate-SDD\extensions\vscode-stargate-status
npm install
npm run compile   # or: npm run watch
code .
# F5 → Run Extension
```

Ensure the main StarGate package is built (`cd C:\Repo\StarGate-SDD; npm run build`) so Doctor / status / report can resolve the CLI.

## Local install / upgrade

```powershell
cd C:\Repo\StarGate-SDD
git pull origin develop
cd extensions\vscode-stargate-status
npm install
npm run compile
npm run package
code --install-extension .\artifacts\stargate-status-0.2.2.vsix
# Then: Developer: Reload Window
# Cursor IDE (if using Cursor CLI instead of Code):
# cursor --install-extension .\artifacts\stargate-status-0.2.2.vsix
```

Replace `0.2.2` if you bump again. `out/` and `artifacts/` are gitignored — generate the VSIX on demand.

**Reinstall / upgrade:** bump `package.json` version → `npm run compile` → `npm run package` → `code --install-extension …\stargate-status-x.y.z.vsix`. Installing a new VSIX overwrites the previous build; VS Code may require a window reload.

Publisher id is private placeholder `stargate-local` (vsce pack only — **no** marketplace publish).

## Known improvements (backlog — not in 0.2.x)

Recorded so they are not forgotten; do **not** implement as a drive-by:

- Auto-refresh Environment panel on interval / workspace change
- Faster telemetry SQL path (avoid slow `report search` when ABI-ok)
- Richer aggregates in honest metrics
- Claude Code deep-link / open-related helpers (still no “MCP Running” claim)
- Webview polish: in-panel Refresh + Dump buttons next to Copy report
- Doctor / status TTL cache to cut CLI spawn cost
- Multi-root picker when several workspace folders / active-context extras exist

## Non-goals

Marketplace publish, Restart MCP, Claude session detection, messIA / answer / embeddings, skills-graph, sales dashboards / fake token KPIs as primary metrics.
