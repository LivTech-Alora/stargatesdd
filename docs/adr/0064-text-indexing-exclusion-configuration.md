# ADR-0064 — Interactive text indexing exclusion configuration with tree preview

**Status:** Pending
**Date:** 2026-11-30
**Architect:** Add interactive UX to let operators configure which folders/files to exclude from text indexing via `.stargate-sdd-config.json` per-workspace, with live folder tree preview and optional `.gitignore` import.

## Objective

Provide operators an intuitive way to exclude folders and files from **text-only indexing** (not code indexing) by:

1. **Interactive tree picker** — Show folder structure with checkboxes; operator selects what to exclude
2. **Configuration persistence** — Write selections to `.stargate-sdd-config.json` in workspace root (versionable)
3. **Lazy `.gitignore` import** — Parse project's `.gitignore`; offer one-click import of those exclusions
4. **Setup integration** — New screen in `setup` flow after auto-index policy selection
5. **Blocklist approach** — Index all by default except what's explicitly excluded (simpler UX than allowlist)

...so operators don't manually edit JSON and reduce accidental indexing of `node_modules`, build artifacts, etc. during text retrieval.

## Context

- Text indexing (`missing-text` / `missing-code` auto-index policies) pulls all readable files unless excluded
- Today: per-repo `.StarGate-SDD/text-exclude.json` ([ADR-0022](../Archive/adr/0022-per-repo-text-exclude-paths.md)), seeded at setup from simple `.gitignore` folders ([ADR-0043](../Archive/adr/0043-gitignore-simple-dir-text-exclude-seed.md)); the watcher also skips ignored folders ([ADR-0042](../Archive/adr/0042-watcher-ignore-and-packages-exclude.md)). There is no interactive way to review or edit it. Phase 0 must decide whether the picker writes that file or a new one
- Operators must manually edit config or use `--specialistIds text` with hand-picked paths
- `.gitignore` often already defines what's "not project code" — reuse it as a suggestion
- Text indexing is lighter weight than code indexing; excluding trash improves relevance without hiding project structure

## Decision

### 1. Configuration file: `.stargate-sdd-config.json`

New file at workspace root (sibling to `discovery.json`, `workspace-config.json`):

```json
{
  "textIndexing": {
    "excludePatterns": [
      "node_modules",
      "dist",
      "build",
      ".git",
      ".next",
      ".venv",
      "coverage",
      "*.log"
    ],
    "importedFrom": "gitignore",
    "timestamp": "2026-11-30T12:00:00Z"
  }
}
```

**Rules:**
- Patterns are **simple globs**: `node_modules`, `*.log`, `dist/build/**`, etc. (no complex regex)
- Relative to workspace root
- Read by text indexer; skip matching paths
- Versionable in git (project decision, not personal)
- Optional: `importedFrom` metadata to show operator where it came from

### 2. Setup screen: Interactive tree picker with `.gitignore` import

**New Screen (between auto-index policy and index-now confirm):**

```
Text indexing — Configure exclusions

[import from .gitignore]  [clear all]  [done]

Folder tree:
  [x] src/
  [x] docs/
  [x] tests/
  [ ] node_modules/           ← unchecked = exclude
  [ ] dist/
  [ ] .git/
  [ ] .next/
  [ ] .venv/
  [ ] build/
  [ ] coverage/
  [x] public/
  ...

Checked folders = indexed. Unchecked = excluded.
```

**UX Flow:**
1. Display tree of all folders at workspace root (async expand on demand)
2. Load `.gitignore` patterns; pre-uncheck matching folders as suggestion
3. Operator can:
   - **[import from .gitignore]** — apply suggestions (pre-uncheck all patterns)
   - **[clear all]** — reset to index nothing (then manually check what to include)
   - **[done]** — save selections to `.stargate-sdd-config.json`
4. Nest folders shown with prefix indent; lazy-load on expand (keep it snappy)

### 3. Text indexer integration

In `workspace-sync.ts` / index execution:

```typescript
const config = loadStarGateConfig(workspaceRoot);
const excludePatterns = config?.textIndexing?.excludePatterns ?? [];
const shouldSkipPath = (filePath: string) => {
  return excludePatterns.some(pattern => minimatch(filePath, pattern));
};
// Apply during text specialist file walk
```

Skip files/folders matching any pattern when `specialistIds.includes('text')`.

### 4. `.gitignore` parsing

Simple strategy:
- Read `.gitignore` (if exists)
- Parse lines (skip comments, blank lines)
- Extract folder patterns (`node_modules/`, `dist/`, etc.)
- Build suggested unchecks
- Operator confirms (can tweak manually)

**Not:** full gitignore spec (negations, root anchors, etc.) — keep simple. Fallback gracefully if parse fails.

### 5. Command-line flag (advanced)

New optional flags (Phase 2):
- `--text-exclude "node_modules,dist,build"` — set patterns from CLI
- `--import-gitignore` — apply `.gitignore` patterns automatically (non-interactive)

### 6. Persistence and defaults

- **First run (new workspace):** Show tree picker; default to importing `.gitignore` suggestions
- **Later runs:** Read from `.stargate-sdd-config.json`; offer "Edit exclusions?" in setup re-runs
- **Migration:** Old workspaces without the file → prompt on next setup

## Non-goals

- Full gitignore spec (negations, root anchors, `**` globbing edge cases) — keep it simple
- Per-specialist exclusion patterns (only text exclusions for now)
- Exclude code indexing (code graph always indexes the whole repo)
- UI specialist / language-specific filtering
- Sync `.stargate-sdd-config.json` with `.gitignore` automatically (manual import only)
- Real-time watcher re-indexing on exclusion change (index remains; next workspace-sync picks up new config)

## Phases

- **Phase 0 — UX contract** — Tree picker wireframe + `.gitignore` import flow + config schema locked
- **Phase 1 — Tree picker UI** — Render folder tree in setup page (HTML or TTY); `[import from .gitignore]` button; save to `.stargate-sdd-config.json`
- **Phase 2 — Indexer integration** — Text specialist reads config; skip matching paths during file walk
- **Phase 3 — CLI flags** — `--text-exclude` / `--import-gitignore` for scripted / non-interactive use
- **Phase 4 — Migration** — Prompt on old workspaces; offer one-time import

## Exit criteria

1. Operator can exclude folders via interactive tree picker without editing JSON
2. `.gitignore` patterns imported (or skipped) in one click
3. Exclusions persisted to `.stargate-sdd-config.json` and respected by text indexer
4. Setup flow includes text-exclusion screen before index-now confirm
5. `npm test` green; no regressions in existing text indexing
6. CLI flags (if Phase 3 ships) tested with fixtures

## Open questions

- **Phase 1 start:** Render tree in HTML setup page (like setup-page.ts) or TTY simple list?
  - **Recommendation:** HTML tree (better UX, matches existing setup-page precedent)
  - Alternative: TTY comma-separated / arrow-select (simpler, less UI code)
- **Large repos:** Lazy-load nested folders on expand or load whole tree upfront?
  - **Recommendation:** Lazy expand + search box (future nice-to-have)
- **Symlinks / mount points:** Follow or treat as leaf nodes?
  - **Decision:** Skip (treat as leaf; warn operator)

## Next-session prompt

If context compacts before Phase 1 implementation:
1. **Config schema** locked in `.stargate-sdd-config.json` (see Section 1 decision)
2. **UX flow** locked: tree picker → `.gitignore` import suggestion → save to config
3. **Phase 1 scope:** Tree UI + `.gitignore` parsing; indexer integration = Phase 2
4. **CLI integration:** Phase 3; not blocking initial UX
5. All non-goals remain rejected (no full gitignore spec, no per-specialist exclusion, no auto-sync)
