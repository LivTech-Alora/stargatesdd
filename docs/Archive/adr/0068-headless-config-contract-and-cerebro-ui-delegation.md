# ADR-0068 - Headless configuration contract and Alora Cerebro UI delegation

**Status:** Implemented
**Date:** 2026-12-09
**Implemented:** 2026-12-09 in commit ee22654; phases checked against the code on 2026-12-10.
**Related:** [ADR-0057](../../adr/0057-user-level-install-cwd-derived-roots.md) (user-level install, setup page), [ADR-0059](../../adr/0059-alora-method-installer-contract.md) (installer contract), [ADR-0066](./0066-text-exclusion-setup-picker.md) (text-exclusion tree picker), [ADR-0067](./0067-setup-page-ends-run-after-apply.md) (`--exit-after-apply`, superseded by this record), `alora-method-tutorials` STU-032, `alora-flux-capacitor` ADR-190, `alora-method` ADR-189.
**Architect:** StarGate SDD acts as a headless indexing and search engine CLI/MCP managed by `Alora Cerebro` and `FluxCapacitor.Installer.exe`. Interactive setup, repository mapping, and exclusion picking belong in `Alora Cerebro` without overwriting `specialists` or `codeProfile`, and without competing MCP client registration.

---

## Context

1. `stargatesdd` currently exposes three separate localhost configuration pages (`src/adapters/cli/setup-page.ts`, `repos-page.ts`, and `renderInitPage`), an interactive terminal wizard (`setup --terminal`), and interactive management menus inside the VS Code extension (`extensions/vscode-stargate-status/src/environment-panel.ts` and `manage-actions.ts`).
2. `Alora Cerebro` (`alora-flux-capacitor/tools/cerebro-bridge`) now implements the ADR-0066 interactive folder exclusion tree, `.gitignore` importer, per-repo `specialists` (`code | text | db`), and `codeProfile` (`alora` vs standard) directly inside its single workstation dashboard.
3. Today, calling `stargate-sdd setup --config <file>` overwrites `~/.stargate-sdd/repos.json` with a `kind`-only payload (forcing Cerebro to re-apply custom `specialists` and `codeProfile` afterward), and `stargate-sdd setup` also directly mutates `~/.claude.json`, `%APPDATA%\Code\User\mcp.json`, and `~/.cursor/mcp.json`, competing with Cerebro's Single MCP Registrar.
4. `ADR-0056` referenced `CrExtractorMCP` (`crystal-inspect`) as a permanent companion for `.rpt` inspection; `crystal-inspect` has now been **permanently eliminated** from the suite (`alora-method` `ADR-188`, `STU-032`).

---

## Decision

1. **Preserve `specialists` and `codeProfile` in `settings-schema` and `setup --config`.**
   - Expand `setupSettingsSchema()` and `setup --config` input validation (`src/adapters/cli/setup-config.ts`, `src/adapters/cli/setup.ts`) to accept, validate, and preserve per-repo `specialists` (`code | text | db`), `codeProfile`, `textExcludes`, `plugins`, and workspace `autoIndex` inside `~/.stargate-sdd/repos.json` without stripping custom fields.
2. **Respect `--no-register-mcp` and `ALORA_MANAGED_BY_CEREBRO=1`.**
   - When invoked with `--no-register-mcp` or `ALORA_MANAGED_BY_CEREBRO=1`, `stargate-sdd setup` MUST skip writing `~/.claude.json`, `%APPDATA%\Code\User\mcp.json`, and `~/.cursor/mcp.json` (and skip uninstalling MCP entries directly), delegating client registration to `Alora Cerebro` / `FluxCapacitor.Installer.exe`.
3. **Deep-link delegation of interactive `setup`, `repos`, and `init` to `Alora Cerebro`.**
   - When `stargate-sdd setup`, `stargate-sdd repos`, or interactive `stargate-sdd init` runs without `--yes`, `--config`, or `--terminal`, it inspects `~/.alora-method/daemon.lock.json`: if `Alora Cerebro` is active (or launchable via `cerebro-bridge workstation`), the CLI opens `http://127.0.0.1:<port>/?token=<token>#/config/stargate-sdd` (or `#/projects/new` for `init`) and exits `0`.
   - During the Stage 3 migration window, `--standalone-ui` retains temporary access to the legacy localhost HTML page.
   - In Stage 4 (after Cerebro reaches full deep-link and `index-now` parity), `setup-page.ts`, `repos-page.ts`, `renderInitPage`, and `scripts/clear-stargate-install.ps1` are removed; `uninstall --yes` becomes the single headless cleanup command.
4. **VS Code Extension (`vscode-stargate-status`) becomes read-only.**
   - Convert `extensions/vscode-stargate-status/src/environment-panel.ts` into a read-only environment & index status inspector. Replace interactive exclusion/product setup controls with a **"Configure in Alora Cerebro"** action that opens `Alora Cerebro` (`#/config/stargate-sdd`).

---

## Phases

- [x] **Phase 0 — Decision:** Operator accepts `ADR-0068` alongside `STU-032`. Done: status Accepted on 2026-12-09.
- [x] **Phase 1 — Headless Config Contract (Wave 2):** Expand `settings-schema` and `setup --config` to accept/preserve `specialists`, `codeProfile`, `textExcludes`, `plugins`; implement `--no-register-mcp` and `ALORA_MANAGED_BY_CEREBRO=1`. Done: `setup-config.ts`, `setup.ts`; `test/unit/cli-setup.test.ts` covers preserved `specialists` and `codeProfile`, `plugins`, and `--no-register-mcp`.
- [x] **Phase 2 — Deep-Link Delegation & Read-Only VS Code Panel (Wave 5):** Add `daemon.lock.json` detection and Cerebro URL launch (`#/config/stargate-sdd`, `#/projects/new`) behind default interactive invocations while keeping `--standalone-ui`; switch `vscode-stargate-status` Environment Panel to read-only + Cerebro deep link. Done: `mrfusion-deeplink.ts` (renamed from `cerebro-deeplink.ts`) and `test/unit/mrfusion-deeplink.test.ts`; the Environment panel is read-only and links to MrFusion. `--standalone-ui` was not built: Phase 3 removed the pages it would have opened. The panel smoke is ADR-0049.
- [x] **Phase 3 — Physical HTML Removal (Wave 6):** Remove `setup-page.ts`, `repos-page.ts`, `renderInitPage`, and `scripts/clear-stargate-install.ps1`; keep `--terminal`, `--config`, `--yes`, `doctor --json`, and `uninstall --yes`. Done: the four files are gone from the tree. The README, two guides, and the CLI help still describe the removed pages; that cleanup is item W1.9 of the suite ADR backlog plan.

---

## Consequence

- Eliminates the schema mismatch where `stargate-sdd setup --config` stripped `specialists` / `codeProfile` from `repos.json`.
- Removes three duplicate localhost HTML servers (`setup`, `repos`, `init`) from long-term maintenance.
- Stops competing mutations to `~/.claude.json` and `%APPDATA%\Code\User\mcp.json`.
- Keeps `stargate-sdd` usable standalone via `--config`, `--yes`, or `--terminal` in CI and non-suite environments.
