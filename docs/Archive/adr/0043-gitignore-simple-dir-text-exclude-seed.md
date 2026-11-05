# ADR-0043 — Seed simple `.gitignore` dirs into `text-exclude.json`

**Status:** Implemented  
**Date:** 2026-08-06  
**Architect:** NOW — cheap install-time lexical index hygiene; no LLM / messIA; not a full gitignore parser (still DEFER).  
**Related:** [ADR-0022](./0022-per-repo-text-exclude-paths.md), [ADR-0029](./0029-code-hard-skip-text-exclude.md), [ADR-0042](./0042-watcher-ignore-and-packages-exclude.md)

## Objective

At `setup` / `bootstrap` (install path), when a companion or target repo has a root `.gitignore`, extract **simple directory/path prefixes** and additively merge them into `<repo>/.StarGate-SDD/text-exclude.json` so operators get a bit less junk in the first index without hand-editing excludes.

## Context

- Built-ins + Alora seed already cover common noise; auto full-gitignore remain deferred (ADR-0042 non-goal).
- Operators still hit repo-specific ignore folders that are plain names in `.gitignore` (`coverage/`, `artifacts/`, etc.).
- Reading one file per root at setup is negligible vs walk/index cost.

### Assumptions

- Root `.gitignore` only (no nested).
- Only lines without glob metacharacters (`*`, `?`, `[`, `]`) and without negation (`!`).
- Additive merge never deletes operator/Alora prefixes.

### Decision drivers

- KISS: parse + seed helper; wire setup default-on with opt-out.
- Do not change walk `ignoreDirs` or index-time matching semantics beyond existing `text-exclude` / built-ins.

## Decision

1. **Parse:** `extractSimpleGitignoreDirPrefixes(content)` — skip comments/empty/`!`/glob lines; strip leading `/` and trailing `/`; normalize posix; dedupe case-insensitively; drop entries already covered by `BUILTIN_TEXT_EXCLUDE_SEGMENTS`.
2. **Seed:** for each setup root (target + companions), if `.gitignore` yields prefixes, merge into `text-exclude.json` (create or additive update). Never wholesale overwrite.
3. **CLI:** on by default during `setup`/`bootstrap`; `--no-gitignore-exclude` disables.
4. **Non-goals:** full gitignore semantics, nested ignores, walk-time ignore engine, doctor rewrite.

## Non-goals

- Full `.gitignore` / `ignore` package at index walk time
- Nested `.gitignore`
- Changing default `indexing.ignoreDirs` from gitignore
- New MCP tools

## Phases

- [x] Phase 1 — **ADR + parse helper:** this ADR; pure extract function + unit tests.
- [x] Phase 2 — **Seed + setup wire:** merge seed for roots; flags + help text; tests.
- [x] Phase 3 — **Docs closeout:** CONTINUITY + adr README; Status Implemented → Archive.

## Exit criteria

- [x] Extract helper skips globs/negations; seeds simple dirs only.
- [x] Setup merges into `text-exclude.json` without wiping Alora/custom prefixes.
- [x] `--no-gitignore-exclude` skips seed.
- [x] Focused unit tests green; `npm test` green (421).
- [x] CONTINUITY + adr README updated; ADR archived.

## Pending decisions and gaps

### Core pending

- (none)

### Open questions

- (none)

### Nice-to-have

- Doctor hint when `.gitignore` has simple dirs missing from `text-exclude.json`.

## Next-session prompt

1. **Starting state:** ADR-0043 Implemented/Archived — simple gitignore → text-exclude seed at setup.
2. **Session objective:** Optional operator smoke (setup on a repo with non-builtin gitignore dirs); otherwise backlog with explicit OK.
3. **Core pending:** none. **Open questions:** none. **Nice-to-have:** doctor hint.
4. **Exit criteria:** N/A until a new Pending ADR is approved.
