# Claude Code hooks adapter (ADR-0046)

Dogfood install for SessionStart briefing, cwd active-context coach, and PostToolUse telemetry. Requires a built StarGate checkout (`npm run build`).

## Prerequisites

1. StarGate-SDD built (`npm ci && npm run build` in the tool checkout).
2. Claude Code with StarGate MCP registered (`stargate-sdd` server key; six tools).
3. Optional: set `STARGATE_SDD_HOME` to the checkout root (helps CLI resolution inside scripts).

## Install hooks

1. Open [`adapters/claude-code/settings.hooks.example.json`](../../adapters/claude-code/settings.hooks.example.json).
2. Replace `C:/Repo/StarGate-SDD` with your checkout path if different.
3. Merge the `"hooks"` object into **user** `~/.claude/settings.json` or **project** `.claude/settings.json` (merge carefully — do not wipe unrelated hooks).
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

## What each hook does

| Event | Behavior |
|-------|----------|
| SessionStart | Injects ≤~500 chars: lexicalReady, primary/epic, doctor snippet, tip `discover→search→neighbors`. May append activate hint. |
| CwdChanged / DirectoryAdded | If cwd has `.claude/repos.json`, shows `systemMessage` with suggested `stargate-sdd use …`. |
| PostToolUse(+Failure) async | Matcher `mcp__stargate-sdd__.*` → `report hook` into workspace `telemetry.sqlite` (sanitized). |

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

# O3 telemetry record (sanitized)
'{"session_id":"s1","prompt_id":"p1","tool_name":"mcp__stargate-sdd__stargate_search","tool_input":{"query":"ReportRepository","specialist":"code"},"cwd":"C:/Repo/alora-plus"}' |
  node dist/adapters/cli/main.js report hook --stdin
```

## Claude dogfood checklist

1. New Claude Code session in a ticket/epic workspace → briefing appears as hook additional context (debug/transcript depending on host).
2. `cd` into an epic with `.claude/repos.json` → systemMessage suggests `stargate-sdd use …`.
3. Call `stargate_search` (or any StarGate MCP tool) → async hook exits 0; check `<workspace>/.StarGate-SDD/telemetry.sqlite` for a recent `mcp_tool` row with `payload_json` containing `"host":"claude-code"`.
4. Confirm no full prompt/transcript stored in that payload.

## Disable

Remove the StarGate entries from Claude `settings.json` hooks, or point commands at `/dev/null` equivalent (delete the hooks block).

## Out of scope

O4–O12 (failure hints, plugin package, PreToolUse deny, worktrees, Agent SDK harness, auto-search, transcript index, prompt rerank, answer reopen) — see archived research under `docs/Archive/20260807-claude-code-hooks-opportunity-research.md` (historical only).
