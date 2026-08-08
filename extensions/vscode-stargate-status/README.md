# StarGate Status (VS Code extension)

Minimal **local-only** operator aid for **StarGate-SDD**: honest config / doctor / active-context **traffic light** (three balls), Command Palette tool catalog, and **StarGate: Run Doctor**.

- **Not** published to the marketplace — install from a local `.vsix` only.
- Does **not** claim “MCP Running in Claude Code.”
- Does **not** restart MCP or depend on skills-graph.
- Tool commands show description + copy-paste MCP examples (they do **not** call Claude’s MCP session).

Owned under StarGate-SDD: `extensions/vscode-stargate-status/` (ADR-0044).

## Versioning (single SoT)

Bump **`package.json` → `version`** before packaging (patch for fixes, minor for small additions). That string is the only version source; `npm run package` names the VSIX from it (`artifacts/stargate-status-<version>.vsix`). VS Code accepts an update when the new VSIX has a **higher** version than the installed one.

## Status bar (traffic light)

Three emoji balls with the **active** severity lit and the others dimmed (`🟢⚫⚫` / `⚫🟡⚫` / `⚫⚫🔴`), plus short `SG · OK|warn|err`. Whole-item ThemeColor follows severity (warning / error background).

| Light | Status bar | Meaning |
|-------|------------|---------|
| Green | `🟢⚫⚫ SG · OK` | `stargate-sdd` MCP entry registered **and** doctor OK (active-context preferred when only global registration) |
| Yellow | `⚫🟡⚫ SG · warn` | Registered + doctor OK, but missing active-context (global-only) and/or no `.StarGate-SDD/index.sqlite` under workspace / primaryRoot |
| Red | `⚫⚫🔴 SG · err` | Not registered **or** doctor fails |

Hover shows registration paths, doctor first line, active-context `primaryRoot` age, and home path — never “MCP Running.”

**Click** opens a QuickPick (Doctor first, Refresh, Show Tools, then the six MCP tools) so status-bar and palette share the same discoverability path.

## Commands (Command Palette → category **StarGate**)

| Command | Role |
|---------|------|
| `StarGate: Run Doctor` | Spawns CLI doctor; streams to Output **StarGate** |
| `StarGate: Refresh Status` | Re-run health probes |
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

Preferred invoke: `node <home>/dist/adapters/cli/main.js <subcommand>`

MCP registration probes: workspace `.mcp.json`, `.vscode/mcp.json`, `.cursor/mcp.json`, and user `%APPDATA%\Code\User\mcp.json` (plus `~/.cursor/mcp.json`).

## Dev (F5)

```powershell
cd C:\Repo\StarGate-SDD\extensions\vscode-stargate-status
npm install
npm run compile   # or: npm run watch
code .
# F5 → Run Extension
```

Ensure the main StarGate package is built (`cd C:\Repo\StarGate-SDD; npm run build`) so Doctor can resolve the CLI.

## Local install / upgrade (one-liner path)

```powershell
cd C:\Repo\StarGate-SDD\extensions\vscode-stargate-status
npm install
# 1) Bump "version" in package.json (required for upgrades)
# 2) Compile
npm run compile
# 3) Pack → artifacts\stargate-status-<version>.vsix  (also re-runs compile)
npm run package
# 4) Install (overwrites previous install of same publisher.name when version is higher)
code --install-extension .\artifacts\stargate-status-0.1.1.vsix
# Cursor IDE (if using Cursor CLI instead of Code):
# cursor --install-extension .\artifacts\stargate-status-0.1.1.vsix
```

Replace `0.1.1` with the version you bumped to. `out/` and `artifacts/` are gitignored — generate the VSIX on demand.

**Reinstall / upgrade:** bump `package.json` version → `npm run compile` → `npm run package` → `code --install-extension …\stargate-status-x.y.z.vsix`. Installing a new VSIX overwrites the previous build; VS Code may require a window reload.

Publisher id is private placeholder `stargate-local` (vsce pack only — **no** marketplace publish).

## Non-goals

Marketplace publish, Restart MCP, Claude session detection, webviews, wizards, Codegraph aliases, messIA / answer / embeddings, skills-graph.
