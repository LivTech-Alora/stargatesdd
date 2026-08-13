# Claude Code hooks adapter (ADR-0046 / ADR-0051)

Opt-in Claude Code **hooks** adapter for SessionStart briefing, cwd active-context coach, and PostToolUse telemetry. Requires a built StarGate checkout (`npm run build`). Dogfood **PASS** (2026-08-08) on test env for O1–O3.

Hooks are **Claude Code settings**, not MCP config. StarGate MCP may live in project `.mcp.json` and/or VS Code user `mcp.json` (global); lifecycle hooks live only under Claude `settings.json` (`~/.claude/settings.json` preferred; project `.claude/settings.json` is advanced / manual).

## Prerequisites

1. StarGate-SDD built (`npm ci && npm run build` in the tool checkout).
2. Claude Code with StarGate MCP registered (`stargate-sdd` server key; six tools).
3. Optional: set `STARGATE_SDD_HOME` to the checkout root (helps CLI resolution inside scripts).

## Install hooks (setup — preferred)

When `stargate-sdd setup` clients include `claude-code`:

- **Interactive:** prompt `Install Claude Code lifecycle hooks? [Y/n]` (default **Y**).
- **Flags:** `--hooks` / `--no-hooks`.
- **`--yes` / bootstrap:** hooks **off** unless you pass `--hooks`.

Setup merges StarGate entries into **user** `~/.claude/settings.json` idempotently (never replaces the whole file; non-StarGate hooks are preserved). Commands use the resolved checkout absolute path (`--source` / `STARGATE_SDD_HOME` / local package root).

```powershell
# Interactive (prompts for hooks when claude-code is selected)
node dist/adapters/cli/main.js setup --clients vscode,claude-code --target C:\Repo\alora-plus

# Non-interactive opt-in
node dist/adapters/cli/main.js setup --yes --quick --clients vscode,claude-code --hooks --target C:\Repo\alora-plus

# Bootstrap (hooks still off unless --hooks)
node dist/adapters/cli/main.js bootstrap --workspace C:\Repo\workspaces\ALORAMVC-NNNN\….code-workspace --hooks
```

## Install hooks (manual merge)

1. Open [`adapters/claude-code/settings.hooks.example.json`](../../adapters/claude-code/settings.hooks.example.json).
2. Replace every `<STARGATE_SDD_HOME>` with your absolute checkout path (forward slashes work on Windows), **or** use a Claude-expanded placeholder when applicable (see below).
3. **Merge** the `"hooks"` object into **user** `~/.claude/settings.json` (preferred) or **project** `.claude/settings.json` (advanced) — keep any existing non-StarGate hooks; do not replace the whole file.
4. Restart Claude Code / start a new session.

### Env expansion in hook `command` strings

Claude Code expands these placeholders in hook commands:

- `${CLAUDE_PROJECT_DIR}`
- `${CLAUDE_PLUGIN_ROOT}`
- `${CLAUDE_PLUGIN_DATA}`

Generic `$VAR` / `%VAR%` are **not** expanded. Setup therefore writes **absolute** `node "…/adapters/claude-code/scripts/….mjs"` paths. If you ship the adapter as a Claude plugin later, `${CLAUDE_PLUGIN_ROOT}/adapters/…` can replace the absolute home.

Example merge shape:

```json
{
  "hooks": {
    "SessionStart": [ ... ],
    "CwdChanged": [ ... ],
    "DirectoryAdded": [ ... ],
    "PostToolUse": [ ... ],
    "PostToolUseFailure": [ ... ]
  }
}
```

Path example (after substituting `<STARGATE_SDD_HOME>`):

```text
node "<STARGATE_SDD_HOME>/adapters/claude-code/scripts/session-start.mjs"
node "<STARGATE_SDD_HOME>/adapters/claude-code/scripts/cwd-coach.mjs"
node "<STARGATE_SDD_HOME>/adapters/claude-code/scripts/post-tool-telemetry.mjs"
```

Scripts under `adapters/claude-code/scripts/` are **plain ESM `.mjs`** (JavaScript only). Do **not** add TypeScript annotations (`: string`, etc.) — Claude runs them with Node; a TS type in `.mjs` breaks SessionStart (fixed in `11ad7a4`).

## What each hook does

| Event | Behavior |
|-------|----------|
| SessionStart | Single CLI `status --brief --with-coach` (≤~500 chars; ≤5s timeout). Tip `discover→search→neighbors`. May append activate hint. |
| CwdChanged / DirectoryAdded | If cwd has `.claude/repos.json`, shows `systemMessage` with suggested `stargate-sdd use …`. |
| PostToolUse(+Failure) async | Matcher `mcp__stargate-sdd__.*` → `report hook` **writes** a sanitized `mcp_tool` row. `PostToolUseFailure` records `ok: false`. |

### Telemetry location (O3) and dual-writer note

`report hook` resolves the workspace from the hook payload `cwd` (Claude’s process cwd when the tool ran), then writes `<cwd>/.StarGate-SDD/telemetry.sqlite`. On an epic workspace that is typically the epic folder (e.g. `…/ALORAMVC-35629/.StarGate-SDD/telemetry.sqlite`), with `payload_json` containing `"host":"claude-code"`.

**Dual writer:** With hooks installed, the same MCP tool call can produce **two** `mcp_tool` rows in **different** DBs:

| Writer | Typical DB | `session_id` |
|--------|------------|--------------|
| MCP server | primary workspace root (`STARGATE_WORKSPACE_ROOT`, often `alora-plus`) | MCP session |
| Hook (`report hook`) | Claude cwd / epic | `claude:<id>` |

Do **not** sum both DBs — that double-counts. The VS Code Environment panel reads the **epic cwd** DB; hooks fix “0 retrieval events” when MCP wrote only under plus. Hooks and MCP are complementary, not redundant.

## Opt-in auto-write active-context

Default: **suggest only**. To auto-write when an epic is detected:

```powershell
$env:STARGATE_HOOKS_AUTO_USE = "1"
```

(Persist via user env or Claude settings env if your host supports it. Setup never enables this by default.)

## CLI smoke (without Claude)

```powershell
cd C:\Repo\StarGate-SDD
npm run build

# O1 briefing text (+ optional coach hint)
node dist/adapters/cli/main.js status --brief --with-coach

# O2 coach (use an epic folder with .claude/repos.json)
node dist/adapters/cli/main.js use --coach --cwd C:\Repo\workspaces\ALORAMVC-35629

# O3 telemetry write (sanitized; not a search/report query)
'{"session_id":"s1","prompt_id":"p1","tool_name":"mcp__stargate-sdd__stargate_search","tool_input":{"query":"ReportRepository","specialist":"code"},"cwd":"C:/Repo/workspaces/ALORAMVC-35629","hook_event_name":"PostToolUse"}' |
  node dist/adapters/cli/main.js report hook --stdin

# Failure must record ok:false
'{"session_id":"s1","tool_name":"mcp__stargate-sdd__stargate_search","cwd":"C:/Repo/workspaces/ALORAMVC-35629","hook_event_name":"PostToolUseFailure"}' |
  node dist/adapters/cli/main.js report hook --stdin
```

## Claude dogfood checklist

1. New Claude Code session in a ticket/epic workspace → briefing appears as hook additional context (debug/transcript depending on host). No SessionStart command error.
2. `cd` into an epic with `.claude/repos.json` → systemMessage suggests `stargate-sdd use …`.
3. Call `stargate_search` (or any StarGate MCP tool) → async hook exits 0; check `<claude-cwd>/.StarGate-SDD/telemetry.sqlite` for a recent `mcp_tool` row with `"host":"claude-code"`.
4. Confirm no full prompt/transcript stored in that payload.
5. Force a tool failure → `PostToolUseFailure` row has `"ok": false`.

## Disable

Remove the StarGate hook entries from Claude `settings.json` (delete those SessionStart / CwdChanged / DirectoryAdded / PostToolUse(+Failure) blocks), or re-run setup with `--no-hooks` (does not auto-remove; remove manually). No env flag is required; absent hooks = off.

## Out of scope

O4–O12 (failure hints, plugin package, PreToolUse deny, worktrees, Agent SDK harness, auto-search, transcript index, prompt rerank, answer reopen) — archived research only: `docs/Archive/20260807-claude-code-hooks-opportunity-research.md` (not NOW).
