# Claude Code lifecycle adapter (ADR-0046)

Thin host adapter: Claude Code **hooks** call existing StarGate CLI. Core MCP + lexical/graph ranking stay host-agnostic. Dogfood **PASS** (O1–O3). Disable by removing the merged hooks from Claude `settings.json`.

| Opportunity | Hook | CLI |
|-------------|------|-----|
| **O1** SessionStart briefing | `SessionStart` | `stargate-sdd status --brief` (+ optional `use --coach`) |
| **O2** Active-context coach | `CwdChanged` / `DirectoryAdded` | `stargate-sdd use --coach` [`--auto`] |
| **O3** MCP tool telemetry | async `PostToolUse` / `PostToolUseFailure` matcher `mcp__stargate-sdd__.*` | `stargate-sdd report hook --stdin` (**writes** telemetry; does not query reports) |

## Layout

```
adapters/claude-code/
  settings.hooks.example.json
  scripts/                 # plain ESM .mjs only — no TypeScript in these files
    session-start.mjs
    cwd-coach.mjs
    post-tool-telemetry.mjs
    lib.mjs
  README.md          (this file)
```

Install / dogfood: [`docs/guides/claude-code-hooks.md`](../../docs/guides/claude-code-hooks.md). O3 writes `<claude-cwd>/.StarGate-SDD/telemetry.sqlite` (`host:claude-code`).

## Opt-in auto-activate

Set `STARGATE_HOOKS_AUTO_USE=1` in the environment so `cwd-coach.mjs` passes `--auto` and writes `%USERPROFILE%\.stargate\active-context.json` when an epic `.claude/repos.json` is detected. Default is **suggest only** (`systemMessage`).

## Privacy

O3 records `session_id`, `prompt_id`, tool name, ok/fail, duration, and truncated/hashed query-like fields only. No transcripts or full prompts.
