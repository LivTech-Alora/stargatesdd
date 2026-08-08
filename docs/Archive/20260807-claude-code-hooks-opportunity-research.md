# Research — Claude Code hooks opportunity assessment (O1–O12)

**Date:** 2026-08-07  
**Status:** Archived research (not product SoT)  
**Product ADR (Implemented):** [ADR-0046](./adr/0046-claude-code-lifecycle-adapter.md) — O1–O3 only  
**Architect filter:** Product cut = lexical + graph (ADR-0025/0026). Host DX adapters that call CLI without LLM ranking contamination may be NOW when explicitly approved.

## Purpose

Capture the full opportunity matrix from a Claude Code hooks analysis so later sessions do not re-derive it. **Only O1–O3 are approved for implementation** under ADR-0046. Everything below is historical research.

## Boundary (always)

```
Claude Code adapter (hooks / plugin / settings scripts)
  → calls existing CLI (status, doctor, use, report/telemetry)
StarGate core (stdio MCP + SQLite) stays host-agnostic
```

- No Claude / Agent SDK runtime dependency in `src/` core
- No new MCP tools without a separate ADR
- Do not reopen `stargate_answer` / embeddings / messIA
- Do not feed session/transcript into lexical ranking

## Verified product facts (at analysis time)

| Fact | Value |
|------|-------|
| MCP server key | `stargate-sdd` |
| Listed tools | discover, index, search, grep, neighbors, status |
| Claude tool name pattern | `mcp__stargate-sdd__stargate_<name>` |
| Active context | `%USERPROFILE%\.stargate\active-context.json` (`stargate-sdd use`) |
| Telemetry | `<workspace>/.StarGate-SDD/telemetry.sqlite` |
| VS Code extension | Does **not** claim MCP running inside Claude Code |
| Hooks cost | Outside context window unless injecting output |

## Opportunity matrix

| ID | Idea | Verdict | Why |
|----|------|---------|-----|
| **O1** | SessionStart lean briefing | **NOW (ADR-0046)** | Tiny injected context; CLI status/doctor; no ranking change |
| **O2** | Cwd/Directory → active-context coach | **NOW (ADR-0046)** | Roots correctness; reuses ADR-0041 `use`; suggest-first |
| **O3** | PostToolUse MCP telemetry correlation | **NOW (ADR-0046)** | Observability; joins telemetry.sqlite; no transcripts |
| **O4** | Failure hints on PostToolUseFailure | **DEFER** | Useful UX; not required for lexical/graph quality; risk of noisy context |
| **O5** | Official Claude Code plugin package | **DEFER** | Distribution polish; settings+scripts enough for dogfood |
| **O6** | PreToolUse deny (dangerous paths / tools) | **DEFER / REJECT for core** | Policy belongs in operator/host governance, not StarGate ranking |
| **O7** | Worktree create/remove hooks | **DEFER** | Niche; active-context last-wins already documented |
| **O8** | Agent SDK QA harness for MCP | **DEFER** | Test infra; not operator product cut |
| **O9** | Auto-search on every prompt | **REJECT** | Silent retrieval; token cost; contaminates session with unsolicited hits |
| **O10** | Index Claude transcripts into StarGate | **REJECT** | Privacy; wrong corpus; not code/index SoT |
| **O11** | Prompt/agent-driven rerank of search hits | **REJECT** | Reopens LLM ranking path; conflicts with lexical product cut |
| **O12** | Reopen `stargate_answer` via hooks | **REJECT** | ADR-0025 DEFER; messIA boundary |

## Experiments / notes (non-binding)

- Prefer `hookSpecificOutput.hookEventName` + `additionalContext` for SessionStart injection; plain stdout without structure may be dropped depending on host version.
- Prefer `systemMessage` for O2 coach (user-visible suggestion) before opt-in auto-write (`STARGATE_HOOKS_AUTO_USE=1`).
- PostToolUse matcher must use regex form `mcp__stargate-sdd__.*` (exact prefix without `.*` does not match).
- Use `async: true` for O3 so telemetry never blocks the agent loop.
- Do not persist `transcript_path` or prompt text; keep `session_id` + `prompt_id` + tool + ok/fail + duration (+ hashed/truncated query if present in tool_input).

## What ADR-0046 implements

See living/archived ADR-0046 for phases, exit criteria, and dogfood steps. This research file must not be treated as runtime architecture truth.

## Explicitly not scheduled

O4, O5, O6, O7, O8 remain backlog/DEFER until a separate explicit user approval + ADR. O9–O12 stay REJECT for the product cut.
