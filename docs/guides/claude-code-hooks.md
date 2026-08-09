# Claude Code hooks adapter (ADR-0046)

Opt-in Claude Code **hooks** adapter for SessionStart briefing, cwd active-context coach, and PostToolUse telemetry. Requires a built StarGate checkout (`npm run build`). Dogfood **PASS** (2026-08-08) on test env for O1–O3.

Hooks are **Claude Code settings**, not MCP config. StarGate MCP may live in project `.mcp.json` and/or VS Code user `mcp.json` (global); lifecycle hooks live only under Claude `settings.json` (`~/.claude/settings.json` or project `.claude/settings.json`).

## Prerequisites

1. StarGate-SDD built (`npm ci && npm run build` in the tool checkout).
2. Claude Code with StarGate MCP registered (`stargate-sdd` server key; six tools).
3. Optional: set `STARGATE_SDD_HOME` to the checkout root (helps CLI resolution inside scripts).

## Install hooks (opt-in merge)

1. Open [`adapters/claude-code/settings.hooks.example.json`](../../adapters/claude-code/settings.hooks.example.json).
2. Replace every `<STARGATE_SDD_HOME>` with your absolute checkout path (forward slashes work on Windows). Claude does not expand env vars in hook `command` strings — substitute before merging.
3. **Merge** the `"hooks"` object into **user** `~/.claude/settings.json` or **project** `.claude/settings.json` — keep any existing non-StarGate hooks; do not replace the whole file.
4. Restart Claude Code / start a new session.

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
| SessionStart | Injects ≤~500 chars: lexicalReady, primary/epic, doctor snippet, tip `discover→search→neighbors`. May append activate hint. |
| CwdChanged / DirectoryAdded | If cwd has `.claude/repos.json`, shows `systemMessage` with suggested `stargate-sdd use …`. |
| PostToolUse(+Failure) async | Matcher `mcp__stargate-sdd__.*` → `report hook` **writes** a sanitized `mcp_tool` row (does not query/report search stats). |

### Telemetry location (O3)

`report hook` resolves the workspace from the hook payload `cwd` (Claude’s process cwd when the tool ran), then writes `<cwd>/.StarGate-SDD/telemetry.sqlite`. On an epic workspace that is typically the epic folder (e.g. `…/ALORAMVC-35629/.StarGate-SDD/telemetry.sqlite`), with `payload_json` containing `"host":"claude-code"`. It does **not** write into the StarGate tool checkout unless that is the cwd.

## Opt-in auto-write active-context

Default: **suggest only**. To auto-write when an epic is detected:

```powershell
$env:STARGATE_HOOKS_AUTO_USE = "1"
```

(Persist via user env or Claude settings env if your host supports it.)

## CLI smoke (without Claude)

```powershell
cd C:\Repo\StarGate-SDD
npm run build

# O1 briefing text
node dist/adapters/cli/main.js status --brief

# O2 coach (use an epic folder with .claude/repos.json)
node dist/adapters/cli/main.js use --coach --cwd C:\Repo\workspaces\ALORAMVC-35629

# O3 telemetry write (sanitized; not a search/report query)
'{"session_id":"s1","prompt_id":"p1","tool_name":"mcp__stargate-sdd__stargate_search","tool_input":{"query":"ReportRepository","specialist":"code"},"cwd":"C:/Repo/workspaces/ALORAMVC-35629"}' |
  node dist/adapters/cli/main.js report hook --stdin
```

## Claude dogfood checklist

1. New Claude Code session in a ticket/epic workspace → briefing appears as hook additional context (debug/transcript depending on host). No SessionStart command error.
2. `cd` into an epic with `.claude/repos.json` → systemMessage suggests `stargate-sdd use …`.
3. Call `stargate_search` (or any StarGate MCP tool) → async hook exits 0; check `<claude-cwd>/.StarGate-SDD/telemetry.sqlite` for a recent `mcp_tool` row with `"host":"claude-code"`.
4. Confirm no full prompt/transcript stored in that payload.

## Disable

Remove the StarGate hook entries from Claude `settings.json` (delete those SessionStart / CwdChanged / DirectoryAdded / PostToolUse(+Failure) blocks). No env flag is required; absent hooks = off.

## Out of scope

O4–O12 (failure hints, plugin package, PreToolUse deny, worktrees, Agent SDK harness, auto-search, transcript index, prompt rerank, answer reopen) — archived research only: `docs/Archive/20260807-claude-code-hooks-opportunity-research.md` (not NOW).