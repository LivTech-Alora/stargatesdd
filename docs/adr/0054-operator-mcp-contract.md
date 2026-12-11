# ADR-0054 — Operator MCP contract (six tools)

**Status:** Accepted — implemented (Phases 1–3); Phase 4 parked (not required)
**Date:** 2026-08-17
**Architect: NOW — product cut is the six-tool lexical MCP; agents waste turns because descriptions, annotations, and errors do not name the next existing tool. No 7th tool. `stargate_answer` stays unlisted. messIA is permanently deprecated (ADR-0060).**

## Objective

Make the operator MCP surface self-navigating: each of the six tools states **when not to use it**, carries a **title + four hints**, and on failure **names the next existing tool** (`discover` → `search`/`index` → `neighbors`). Default payload stays **lean**; descriptions tell agents when to ask for `detail: full`.

## Context

### Evidence

Code, 2026-08-17 (`src/`):

- `src/adapters/mcp/tool-definitions.ts`: one-line descriptions; annotations are a single boolean (`readOnlyHint` or `destructiveHint`). No `title`, `idempotentHint`, or `openWorldHint`. Type is `Record<string, boolean>` (cannot hold `title`).
- `stargate_index` description still mentions “resumable embedding jobs” (embeddings are DEFER; must not imply embeddings are required).
- `detail: lean|full` exists on search/grep/neighbors schemas; tool **descriptions** do not say start lean.
- `index_not_found` (`src/application/search.ts`) says `Run: npm run cli -- index "…"` — not `stargate_index`.
- `repo_required` / empty discover (`src/application/resolve-repo.ts`) do not say “call `stargate_discover` then retry”.
- Unknown-tool CallTool (`src/adapters/mcp/server.ts`) is `Unknown tool: ${name}` — does not name the existing six.
- `stargate_answer` CallTool already names search/grep/neighbors (keep; do not list the tool).
- Server instructions (`src/adapters/mcp/instructions.ts`) already have a short playbook; hosts show **per-tool** `tools/list` text, not only initialize instructions.

### Assumptions

- VS Code + Claude Code honor MCP annotations; hosts that ignore them still benefit from description text and error `message`.
- No 7th tool. `stargate_answer` stays unlisted (ADR-0025 product cut). messIA is permanently deprecated (ADR-0060).
- ADR-0053 owns `doctor` hash / `discovery-stale`; this ADR must not add doctor checks that belong there.

### Decision drivers

- Agents already have six tools; they lose turns when the next existing tool is unnamed.
- Smallest change: edit `OPERATOR_MCP_TOOLS` + CallTool error strings. Do not grow the surface.

## Decision

1. **Six tools only.** Edit `OPERATOR_MCP_TOOLS` + CallTool error strings. Do not add tools. Do not list `stargate_answer`.
2. **Sibling “when NOT to use”** (one paragraph each, English):
   - `discover` — not for symbol lookup (use `search`); not for edges (use `neighbors`).
   - `index` — not a search; if `lexicalReady` then prefer `search`. Never imply embeddings are required.
   - `search` — not raw line dump (use `grep`); not callers (use `neighbors` with `direction: in`). Pass `repo` from `discover`. Start `detail: lean`.
   - `grep` — not ranked specialist search (use `search`); no query translation.
   - `neighbors` — needs `artifactId` from a search hit; hop-1 default; inbound = callers.
   - `status` — not a path registry; never invent health JSON. If tools missing → `stargate-sdd doctor` (CLI), not a 7th tool.
3. **Annotations:** `title` (short) + `readOnlyHint` + `destructiveHint` + `idempotentHint` + `openWorldHint`. `index` is the only non-readOnly (`destructiveHint: false`, `idempotentHint: false`). Widen the TS type beyond `Record<string, boolean>`.
4. **Errors name the next tool** (MCP name, not only CLI):
   - no/unknown units → `stargate_discover`
   - `index_not_found` / `lexicalReady=no` → `stargate_index`
   - hit without graph follow-up in copy → `stargate_neighbors` (description only; do not auto-call)
   - unknown/unlisted tool → existing six; never `stargate_answer`
5. **Lean-then-full** in each retrieval description: default lean; `detail: full` only when the lean hit is insufficient.
6. **Optional `/mcp` → doctor fail-tree is PARKED (not NOW).** Guide copy that `/mcp` failed → `stargate-sdd doctor` → `discover` → `index` → `search` stays in Phase 4. Do **not** reimplement 0053 `discovery-stale` / hash checks.

## Non-goals

- 7th MCP tool; Codegraph aliases; re-listing `stargate_answer`
- Changing ranking, fusion, or graph jobs (0052 / 0039 stay)
- Rewriting 0048 TTY setup or 0053 contract schema
- HTML UI in MCP
- New doctor checks that belong to 0053

## Phases

- [x] Phase 1 — Annotations + type: `title` + four hints on all six tools; unit test that `tools/list` JSON includes them
- [x] Phase 2 — Descriptions: when-not-to-use + lean-then-full; strip embedding-required wording from `stargate_index`
- [x] Phase 3 — Error messages: `repo_required` / `repo_unknown` / `index_not_found` / unknown tool name the next **MCP** tool; tests for message substrings
- [ ] Phase 4 — **Parked (not NOW)** — Guide `/mcp` fail-tree → `doctor` → `discover` → `index` → `search`; no new doctor checks that belong to 0053

## Exit criteria

Phases 1–3 only. Phase 4 is parked and is **not** required to close this ADR.

- [x] `npm run cli -- tools` (operator list) still exactly six names
- [x] Each tool description contains a “do not use for / use X instead” cue
- [x] Each tool has `title` + four hint keys
- [x] `index_not_found.message` contains `stargate_index`; ambiguous/unknown repo contains `stargate_discover`
- [x] Unknown-tool error names the existing six and does not name `stargate_answer`
- [x] Focused unit tests green; no new MCP tool

## Pending decisions and gaps

### Core pending

None until EXECUTE.

### Open questions

- Hosts that drop unknown annotation keys: still ship them (harmless JSON).
- Whether `stargate_index` `openWorldHint` is true (indexes the workspace) — lock **true** in Phase 1.

### Nice-to-have

- Phase 4 `/mcp` → doctor fail-tree in `docs/guides/` — **Parked (not NOW)**; not required to close
- CLI `--help` one-liners mirroring MCP “when not”

## Next-session prompt

1. **Starting state** — File written at `docs/adr/0054-operator-mcp-contract.md`. Status Pending. Phases 1–3 `[ ]` NOW; Phase 4 **Parked (not NOW)**. Index row in `docs/adr/README.md`. No code yet.
2. **Session objective** — After the user asks: EXECUTE Phase 1 (annotations + type; unit test `tools/list` JSON includes them). Do not unpark Phase 4.
3. **Core pending** / **Open questions** / **Nice-to-have** — lock `openWorldHint` true for `stargate_index` in Phase 1; Phase 4 stays parked.
4. **Exit criteria** — Phases 1–3 only; six tools; annotations + next-tool errors; tests; no `stargate_answer` listed.
