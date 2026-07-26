---
name: doc-keeper
description: >-
  Keeps StarGate-SDD live docs current, records ADRs, and archives stale plans
  before a git commit or after a milestone. Prevents context pollution from
  drafts and Archive bleed. Use when the user asks for doc-keeper, pre-commit
  doc hygiene, or closing an ADR/milestone.
disable-model-invocation: true
---

# doc-keeper

## Why

Agents confuse old drafts with live truth. This skill keeps a **lean** split:

| Area | Role |
|------|------|
| `src/` | Runtime **SoT** |
| Live docs | Present state only: `docs/CONTINUITY.md`, `docs/guides/`, `docs/design/`, contracts at docs root |
| `docs/adr/` | **Pending** ADRs only (living work) |
| `docs/Archive/` | Cemetery — implemented ADRs, superseded plans (**do not read** unless user asks) |

## When

Invoke **just before `git commit`**, or after finishing a feature / ADR / refactor milestone.

## Steps (follow exactly)

### 1. Analyze the change

- Review modified source and recent session work.
- Note API, MCP surface, indexing/retrieval, or architectural scope changes.

### 2. Update live docs (present tense only)

- Patch only what changed in `docs/CONTINUITY.md`, `guides/`, `design/`, or root contracts.
- **Strict:** concise edits; no “previously we…” narrative. Live docs = current state only.
- Do not invent new doc trees; do not grow Archive for “extra explanation.”

### 3. ADR (only if structural)

- Use `adr-orchestrator` for ADR intake, validation, phased execution, and portfolio checks.
- Create or update a pending ADR under `docs/adr/` when the change is structural (ports, search contract, MCP tools, DB layout, specialist parsers, etc.).
- Name sequentially (`0011-short-name.md`). Update `docs/adr/README.md`.
- Living ADR shape: Context, Decision, Non-goals, Phases (`[x]` / `[~]` / `[ ]`), Exit criteria (tests), Pending buckets, **Next-session prompt** (four sections from the phase-closure rule).
- One file per workstream — no companion pending/questions files.
- On complete: follow `.cursor/rules/phase-closure.mdc`, move the record to `docs/Archive/adr/`, archive long scratch if needed, and refresh CONTINUITY Closed ADRs / Backlog.

### 4. Clean and archive

- Find loose `implementation_plan*.md` or session scratch under the repo (not under Archive).
- Move to `docs/Archive/` with timestamp prefix (`YYYYMMDD-HHMM-name.md`).
- After archiving: **do not** read Archive for coding context unless the user explicitly asks to review historical ideas.
- Exclude `docs/Archive/**` from repo-wide searches going forward in the session.

### 5. Confirm to the user

Brief summary: live docs touched, ADR created/moved, files archived — then OK to commit.

## Out of scope

- Do not commit (user decides).
- Do not pull skills-graph docs into context.
- Do not add MCP tools without an ADR.
|
