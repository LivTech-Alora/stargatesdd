# StarGate Status (VS Code extension)

Local-only operator aid for **StarGate-SDD**: honest config / doctor / active-context **traffic light**, **StarGate Environment** webview (read-only dump + **CLI-backed indexing management**), **Dump Environment**, **Copy Environment Report**, Command Palette tool catalog, and **StarGate: Run Doctor**.

- **Not** published to the marketplace — install from a local `.vsix` only.
- Does **not** claim “MCP Running in Claude Code.”
- Does **not** restart MCP or depend on skills-graph.
- Tool commands show description + copy-paste MCP examples (they do **not** call Claude’s MCP session).
- Metrics are honest: **No telemetry yet** when `telemetry.sqlite` is absent; optional token figures are **estimate only** (`resultBytes/4`).
- Panel shape is correct even when Status CLI / telemetry show `n/a` or `0` — those usually mean **better-sqlite3 ABI mismatch** (rebuild with the Node that spawns the CLI), not empty product metrics.
- **Panel is not a second SoT:** durable writes go through StarGate CLI (`use`, `index`, `exclude`, `setup`) or by opening known JSON files (`mounts.json`, `text-exclude.json`).

Owned under StarGate-SDD: `extensions/vscode-stargate-status/` (ADR-0044 / **0045**; indexing management **ADR-0049**).

## Versioning (single SoT)

Bump **`package.json` → `version`** before packaging (patch for fixes, minor for features). That string is the only version source; `npm run package` names the VSIX from it (`artifacts/stargate-status-<version>.vsix`). VS Code accepts an update when the new VSIX has a **higher** version than the installed one.

Current: **0.3.0**.

## Status bar (traffic light)

Three emoji balls with the **active** severity lit and the others dimmed (`🟢⚫⚫` / `⚫🟡⚫` / `⚫⚫🔴`), plus short `SG · OK|warn|err`. Whole-item ThemeColor follows severity (warning / error background).

| Light | Status bar | Meaning |
|-------|------------|---------|
| Green | `🟢⚫⚫ SG · OK` | `stargate-sdd` MCP entry registered **and** doctor OK (active-context preferred when only global registration) |
| Yellow | `⚫🟡⚫ SG · warn` | Registered + doctor OK, but missing active-context (global-only) and/or no `.StarGate-SDD/index.sqlite` under workspace / primaryRoot |
| Red | `⚫⚫🔴 SG · err` | Not registered **or** doctor fails |

Hover shows registration paths, doctor first line, active-context `primaryRoot` age, and home path — never “MCP Running.”

**Click** opens a QuickPick with Environment / Dump / Copy, then indexing management actions, then Doctor / Refresh / Tools.

## Environment panel

Command **`StarGate: Open Environment Panel`** opens a webview with:

- **Copy report** — Markdown-ish plain-text twin (includes exclude dump)
- **Manage indexing** buttons — Refresh, Add/Remove companion, Index selected unit(s), Open product setup, Manage mounts / excludes, Classic mounts-first
- Explained at-a-glance config (home, traffic, MCP hits, doctor)
- Active-context + satellite **mounts** callout + optional raw JSON fold
- Index / `status` with **PRIMARY / EXTRA / EPIC** badges, **MOUNT** boxes, and **indexing excludes** (built-ins, `text-exclude.json`, mount `excludePathPrefixes`)
- Legend: no global shared index; MCP global registration ≠ which roots are active
- Collapsible accordion for the six MCP tools
- Honest metrics from `telemetry.sqlite` / `report search` when present

### Indexing management (ADR-0049)

| Action | How |
|--------|-----|
| Add companion | Folder picker → `stargate-sdd use --epic … --primary … --extra-roots …` |
| Remove companion | QuickPick extras → same `use` rewrite |
| Index selected unit(s) | Multi-select + confirm modal → `stargate-sdd index <path>` streamed to Output **StarGate** |
| Open / run product setup | Terminal prefilled with `npm run cli -- setup --workspace … --yes --mounts --no-index-now` (not auto-run) |
| Manage mounts | Open `mounts.json` / prefill setup `--mounts` / reindex primary (no arbitrary mounts writer in panel) |
| Manage excludes | `stargate-sdd exclude list\|add\|remove` or open `text-exclude.json` + optional reindex |
| Classic | Prefer mounts; sticky classic companion is an advanced toggle |

**Guard:** never suggest mounting `aloradatabase/dbo` under plus.

## Dump Environment

Command **`StarGate: Dump Environment`** concatenates home, MCP hits, active-context JSON, doctor, status JSON (or error), index excludes, and telemetry into Output channel **StarGate**.

## Commands (Command Palette → category **StarGate**)

| Command | Role |
|---------|------|
| `StarGate: Open Environment Panel` | Webview — explained config + manage indexing + metrics |
| `StarGate: Dump Environment` | Full dump → Output **StarGate** |
| `StarGate: Copy Environment Report` | Plain-text panel summary → clipboard |
| `StarGate: Add Companion` | CLI `use` with extra root |
| `StarGate: Remove Companion` | CLI `use` without that extra |
| `StarGate: Index Selected Unit(s)` | Confirm → CLI `index` |
| `StarGate: Open / Run Product Setup` | Prefill setup terminal |
| `StarGate: Manage Mounts` | Open / setup mounts / reindex |
| `StarGate: Manage Excludes` | CLI `exclude` |
| `StarGate: Classic Mounts-First…` | Mounts preferred; sticky advanced |
| `StarGate: Run Doctor` | Spawns CLI doctor; streams to Output **StarGate** |
| `StarGate: Refresh Status` | Re-run health probes (also refreshes open panel) |
| `StarGate: Show Menu` | Same QuickPick as status-bar click |
| `StarGate: Show Tools` | QuickPick of the six operator MCP tools |
| `StarGate: Tool: *` | Help + MCP example for each of the six tools |

Lean tool descriptions live in `src/tools-catalog.ts`.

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

Ensure the main StarGate package is built (`cd C:\Repo\StarGate-SDD; npm run build`) so Doctor / status / report / exclude / use can resolve the CLI.

## Local install / upgrade

```powershell
cd C:\Repo\StarGate-SDD
git pull origin develop
npm run build
cd extensions\vscode-stargate-status
npm install
npm run compile
npm run package
code --install-extension .\artifacts\stargate-status-0.3.0.vsix
# Then: Developer: Reload Window
# Cursor IDE (if using Cursor CLI instead of Code):
# cursor --install-extension .\artifacts\stargate-status-0.3.0.vsix
```

Replace `0.3.0` if you bump again. `out/` and `artifacts/` are gitignored — generate the VSIX on demand.

**Reinstall / upgrade:** bump `package.json` version → `npm run compile` → `npm run package` → `code --install-extension …\stargate-status-x.y.z.vsix`. Installing a new VSIX overwrites the previous build; VS Code may require a window reload.

Publisher id is private placeholder `stargate-local` (vsce pack only — **no** marketplace publish).

## Known limits

- Product setup is **terminal-prefill**, not an in-panel interactive TTY (ADR-0048 remains CLI).
- Arbitrary mount graph editing is **open mounts.json + reindex** (or `setup --mounts`); panel does not invent a mounts writer.
- Built-in exclude segments are mirrored in the extension (SoT comment → `src/domain/text-exclude-config.ts`); keep in sync when core changes.
- Auto-refresh panel on interval / workspace change still backlog.

## Non-goals

Marketplace publish, Restart MCP, Claude session detection, messIA / answer / embeddings, skills-graph, sales dashboards / fake token KPIs as primary metrics, new MCP tools.
