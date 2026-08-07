# StarGate Status (VS Code extension)

Minimal **local-only** operator aid for **StarGate-SDD**: honest config / doctor / active-context traffic light plus **StarGate: Run Doctor**.

- **Not** published to the marketplace — install from a local `.vsix` only.
- Does **not** claim “MCP Running in Claude Code.”
- Does **not** restart MCP, show tool catalogs, or depend on skills-graph.

Owned under StarGate-SDD: `extensions/vscode-stargate-status/` (ADR-0044).

## Versioning (single SoT)

Bump **`package.json` → `version`** before packaging (patch for fixes, minor for small additions). That string is the only version source; `npm run package` names the VSIX from it (`artifacts/stargate-status-<version>.vsix`). VS Code accepts an update when the new VSIX has a **higher** version than the installed one.

## Status semantics

| Light | Status bar | Meaning |
|-------|------------|---------|
| Green | `SG · OK` | `stargate-sdd` MCP entry registered **and** doctor OK (active-context preferred when only global registration) |
| Yellow | `SG · warn` | Registered + doctor OK, but missing active-context (global-only) and/or no `.StarGate-SDD/index.sqlite` under workspace / primaryRoot |
| Red | `SG · err` | Not registered **or** doctor fails |

Hover shows registration paths, doctor first line, active-context `primaryRoot` age, and home path. Click runs Doctor.

## Commands

- `StarGate: Run Doctor` — spawns CLI; streams to Output channel **StarGate**
- `StarGate: Refresh Status` — re-run health probes

## CLI resolution

1. `STARGATE_SDD_HOME` (if set and contains `dist/adapters/cli/main.js`)
2. Probe `C:/Repo/StarGate-SDD`, `C:/Repo/stargatesdd`, then parent of this extension folder
3. Else `stargate-sdd doctor` on PATH

Preferred invoke: `node <home>/dist/adapters/cli/main.js doctor`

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
code --install-extension .\artifacts\stargate-status-0.1.0.vsix
# Cursor IDE (if using Cursor CLI instead of Code):
# cursor --install-extension .\artifacts\stargate-status-0.1.0.vsix
```

Replace `0.1.0` with the version you bumped to. `out/` and `artifacts/` are gitignored — generate the VSIX on demand.

**Reinstall / upgrade:** bump `package.json` version → `npm run compile` → `npm run package` → `code --install-extension …\stargate-status-x.y.z.vsix`. Installing a new VSIX overwrites the previous build; VS Code may require a window reload.

Publisher id is private placeholder `stargate-local` (vsce pack only — **no** marketplace publish).

## Non-goals

Marketplace publish, Restart MCP, tool catalog, Claude session detection, webviews, wizards, Codegraph aliases, messIA / answer / embeddings.
