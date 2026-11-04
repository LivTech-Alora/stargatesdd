# Claude Code hooks adapter (ADR-0046 / ADR-0051)

Claude Code **hooks** for a SessionStart briefing and PostToolUse telemetry. Installed by machine `setup` ([ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md)).

Hooks are **Claude Code settings**, not MCP config. The StarGate MCP entry is user-level (`~/.claude.json`); lifecycle hooks live under `~/.claude/settings.json`.

## Install (setup)

`stargate-sdd setup` installs the hooks when the configuration has `"hooks": true` and Claude Code among the clients:

- **Setup page / `--terminal`:** "Claude Code hooks (session briefing + telemetry)?" — default on when Claude Code is detected.
- **`--yes`:** same default (on when Claude Code is detected).
- **`--config`:** `{"clients":["claude-code"],"hooks":true,"autoIndex":"ask","removeProjectEntries":true}`.

Setup merges StarGate entries into `~/.claude/settings.json` idempotently (never replaces the whole file; non-StarGate hooks are preserved). Commands run the absolute `node` that ran setup on scripts under `~/.stargate/app/current/adapters/claude-code/scripts/`, so they follow updates and `--link`.

Re-running setup with `"hooks": false` (or without Claude Code) **removes** the StarGate hook entries. `stargate-sdd uninstall --yes` removes them too.

## Manual merge

1. Open [`adapters/claude-code/settings.hooks.example.json`](../../adapters/claude-code/settings.hooks.example.json).
2. Replace `~/.stargate/app/current` with the absolute path (Claude Code does not expand `~`, `$VAR` or `%VAR%` in hook commands; only `${CLAUDE_PROJECT_DIR}`, `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`).
3. **Merge** the `"hooks"` object into `~/.claude/settings.json` — keep existing non-StarGate hooks.
4. Restart Claude Code / start a new session.

Shape:

```json
{
  "hooks": {
    "SessionStart": [ ... ],
    "PostToolUse": [ ... ],
    "PostToolUseFailure": [ ... ]
  }
}
```

Scripts under `adapters/claude-code/scripts/` are **plain ESM `.mjs`** (JavaScript only). Do **not** add TypeScript annotations — Claude runs them with Node; a TS type in `.mjs` breaks SessionStart.

## What each hook does

| Event | Behavior |
|-------|----------|
| SessionStart | Single CLI `status --brief` from the session cwd (≤~500 chars; ≤5s timeout), including `roots=<tier>`. Tip `discover→search→neighbors`. |
| PostToolUse(+Failure) async | Matcher `mcp__stargate-sdd__.*` → `report hook` **writes** a sanitized `mcp_tool` row. `PostToolUseFailure` records `ok: false`. |

### Telemetry location (O3) and dual-writer note

`report hook` resolves the workspace from the hook payload `cwd` (Claude's process cwd when the tool ran), then writes `<cwd>/.StarGate-SDD/telemetry.sqlite`. On an epic workspace that is typically the epic folder (e.g. `…/ALORAMVC-35629/.StarGate-SDD/telemetry.sqlite`), with `payload_json` containing `"host":"claude-code"`.

**Dual writer:** with hooks installed, the same MCP tool call can produce **two** `mcp_tool` rows in **different** DBs:

| Writer | Typical DB | `session_id` |
|--------|------------|--------------|
| MCP server | primary resolved root (often `alora-plus`) | MCP session |
| Hook (`report hook`) | Claude cwd / epic | `claude:<id>` |

Do **not** sum both DBs — that double-counts. The VS Code Environment panel reads the **epic cwd** DB; hooks fix "0 retrieval events" when MCP wrote only under plus.

## CLI smoke (without Claude)

```powershell
cd C:\Repo\workspaces\ALORAMVC-35629

# O1 briefing text
stargate-sdd status --brief

# O3 telemetry write (sanitized; not a search/report query)
'{"session_id":"s1","prompt_id":"p1","tool_name":"mcp__stargate-sdd__stargate_search","tool_input":{"query":"ReportRepository","specialist":"code"},"cwd":"C:/Repo/workspaces/ALORAMVC-35629","hook_event_name":"PostToolUse"}' |
  stargate-sdd report hook --stdin

# Failure must record ok:false
'{"session_id":"s1","tool_name":"mcp__stargate-sdd__stargate_search","cwd":"C:/Repo/workspaces/ALORAMVC-35629","hook_event_name":"PostToolUseFailure"}' |
  stargate-sdd report hook --stdin
```

## Claude dogfood checklist

1. New Claude Code session in a ticket/epic workspace → briefing appears as hook additional context, with the expected `roots=` tier. No SessionStart command error.
2. Call `stargate_search` (or any StarGate MCP tool) → async hook exits 0; check `<claude-cwd>/.StarGate-SDD/telemetry.sqlite` for a recent `mcp_tool` row with `"host":"claude-code"`.
3. Confirm no full prompt/transcript stored in that payload.
4. Force a tool failure → `PostToolUseFailure` row has `"ok": false`.

## Disable

Re-run `stargate-sdd setup` with hooks off (page, `--terminal`, or `--config '{"clients":["claude-code"],"hooks":false,"autoIndex":"ask","removeProjectEntries":true}'`), or delete the StarGate SessionStart / PostToolUse(+Failure) blocks from `~/.claude/settings.json`. Absent hooks = off.

## Out of scope

O4–O12 (failure hints, plugin package, PreToolUse deny, worktrees, Agent SDK harness, auto-search, transcript index, prompt rerank, answer reopen) — archived research, not NOW.
