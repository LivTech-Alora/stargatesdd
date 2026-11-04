# Claude Code lifecycle adapter (ADR-0046 / ADR-0057)

Thin host adapter: Claude Code **hooks** call the existing StarGate CLI. Core MCP + lexical/graph ranking stay host-agnostic. `stargate-sdd setup` merges these hooks into `~/.claude/settings.json` when you keep "Claude Code hooks" on, and removes them when you turn it off.

| Opportunity | Hook | CLI |
|-------------|------|-----|
| **O1** SessionStart briefing | `SessionStart` | `stargate-sdd status --brief`, run in the session cwd (roots come from location) |
| **O3** MCP tool telemetry | async `PostToolUse` / `PostToolUseFailure` matcher `mcp__stargate-sdd__.*` | `stargate-sdd report hook --stdin` (**writes** telemetry; does not query reports) |

## Layout

```
adapters/claude-code/
  settings.hooks.example.json
  scripts/                 # plain ESM .mjs only — no TypeScript in these files
    session-start.mjs
    post-tool-telemetry.mjs
    lib.mjs
  README.md          (this file)
```

The scripts resolve the CLI from their own location (`~/.stargate/app/current/…` after `setup`, or a linked checkout), then `stargate-sdd` on PATH.

Install / dogfood: [`docs/guides/claude-code-hooks.md`](../../docs/guides/claude-code-hooks.md). O3 writes telemetry under the session folder's location home (epic of its `discovery.json`, else its git repo) in `.StarGate-SDD/telemetry.sqlite` (`host:claude-code`).

## Privacy

O3 records `session_id`, `prompt_id`, tool name, ok/fail, duration, and truncated/hashed query-like fields only. No transcripts or full prompts.
