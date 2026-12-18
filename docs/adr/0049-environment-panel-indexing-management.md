# ADR-0049 — Environment panel indexing management (CLI-backed)

**Status:** Pending (implementation shipped in-tree; close when dogfood + VSIX smoke pass)
**Amended by [ADR-0057](../Archive/adr/0057-user-level-install-cwd-derived-roots.md) (2026-11-03):** the panel shows per-folder roots from `status.roots` (no active context); add/remove companion and classic-sticky actions are removed — companions live in `discovery.json` (open it from the panel). Extension 0.4.0.
**Amended by [ADR-0061](../Archive/adr/0061-remove-folder-mounts.md) (2026-11-16):** the Environment panel no longer shows a mounts block or Manage mounts. Exclude dump is builtins + `text-exclude.json`.
**Date:** 2026-08-12
**Architect: NOW — exceptional PO carve-out extending ADR-0045: read-only exclude/mount dump + mutate via CLI spawn only; panel never second SoT; no new MCP tools; no HTML-in-MCP; the generic LLM port / answer / embeddings stay DEFER. messIA is permanently deprecated (ADR-0060).**

## Objective

Extend the VS Code **StarGate Environment** panel so operators can:

1. **See** built-in excludes and per-unit `text-exclude.json` (read-only dump).
2. **Mutate** companions / index / excludes only by spawning StarGate CLI (or opening known JSON files), never by silent index or hand-written JSON from the extension.
3. Keep a thin management UX (buttons + QuickPick) — **not** a duplicate Alora TTY HTML wizard.

## Decision

| Phase | Ship |
|-------|------|
| 1 | Per-unit exclude dump (builtins mirror + `text-exclude.json`) in HTML + Copy report; extension **0.3.0**. Mount dump removed by ADR-0061 |
| 2 | Add/remove companion via `stargate-sdd use`; index selected units with confirm + Output stream; refresh after |
| 3 | Prefill product `setup --yes`; honest mounts management (open file / setup `--mounts` / reindex); `stargate-sdd exclude list\|add\|remove`; classic mounts-first messaging |

**Guards:** never mount `aloradatabase/dbo` under plus; never silent dump-all index; Node ABI-safe CLI spawn (reuse `environment.ts`).

## Non-goals

New MCP tools; marketplace; Restart MCP; HTML setup runtime inside MCP; a mounts manager (removed by ADR-0061).

## Exit criteria

- [x] Phase 1–3 code in `extensions/vscode-stargate-status/` + CLI `exclude`
- [x] Unit tests for exclude CLI + exclude dump helpers
- [ ] Remote VSIX install + panel smoke (operator)
- [ ] Archive this ADR when smoke confirmed

## Related

- ADR-0044 / 0045 (status + Environment panel baseline)
- ADR-0048 (TTY product setup — panel prefers terminal prefill, not HTML wizard)

## Next-session prompt

1. **Starting state** — ADR-0049 Pending. Phases 1–3 code in `extensions/vscode-stargate-status/` + CLI `exclude`. Status stays Pending until operator VSIX smoke.
2. **Session objective** — Remote VSIX install + Environment panel smoke (exclude dump, CLI mutate, setup prefill). Independent of 0048 TTY sign-off.
3. **Core pending** / **Open questions** / **Nice-to-have** — smoke confirmation only; no new MCP tools.
4. **Exit criteria** — Operator smoke PASS → archive 0049; six MCP tools unchanged.
