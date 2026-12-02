# ADR-0066 - Text exclusions in the one-screen setup page

**Status:** Implemented
**Date:** 2026-11-30
**Implemented:** 2026-12-02. Archived after the operator configured alora-plus, aloradatabase, and alora-plus-ui on the setup page.
**Renumbered:** drafted as 0064; that number belongs to the archived [ADR-0064](./0064-shared-text-decoding-for-indexing.md) (shared text decoding).
**Architect:** Let the operator see and edit, per repo, which folders the index skips, on the same setup page that already holds MCP clients, hooks, the auto-index policy, and the repo list. One Apply writes everything.

## Objective

Today the exclusion list exists but nobody can see it without opening JSON:

- Per repo: `.StarGate-SDD/text-exclude.json` (`pathPrefixes`) - [ADR-0022](./0022-per-repo-text-exclude-paths.md).
- Seeded from simple root `.gitignore` folders - [ADR-0043](./0043-gitignore-simple-dir-text-exclude-seed.md).
- Built-in segments always skipped (`BUILTIN_TEXT_EXCLUDE_SEGMENTS` in `src/domain/text-exclude-config.ts`); the watcher skips them too - [ADR-0042](./0042-watcher-ignore-and-packages-exclude.md).
- The code index skips the same prefixes - [ADR-0029](./0029-code-path-exclude-hard-skip.md).

The file drifts. alora-plus holds 86 entries: 66 repeat built-ins (`obj`, `bin`, `node_modules` under each project) and 17 point at files, untracked folders, or folders deeper than the tree shows.

## Phase 0 decisions (operator, 2026-11-30, after an interactive mockup)

1. **One screen.** The picker lives in the machine `setup` page (`src/adapters/cli/setup-page.ts`). Section order: MCP clients, Claude Code hooks, auto-index policy, **repos and their exclusions** (the "Folders to index" section grows the picker), legacy entries, then an **Apply writes** summary. Ticket `init` does not change.
2. **Repo master-detail.** Left: the `repos.json` rows (add, remove, select). Right: the folder tree of the selected repo. Switching repos keeps unsaved edits; each row shows `unsaved changes` or `N excluded`.
3. **Same file, same format.** Apply writes the existing `.StarGate-SDD/text-exclude.json` of each changed repo. `pathPrefixes` only, no globs. No `.stargate-sdd-config.json`. The indexer, watcher, and code skip already read this file, so no indexer change is needed.
4. **Checked = indexed.** Unchecking a folder adds its repo-relative path to `pathPrefixes`. Children of an unchecked folder show as excluded "via parent" and are disabled. Built-in segments show locked and are never written to the file.
5. **Import from .gitignore** reuses the ADR-0043 simple-folder rule and reports what it added and what it skipped (built in, already excluded, not on disk).
6. **Duplicates of built-ins are dropped by default.** A checked option ("Drop N saved entries that the built-in list already covers") removes them on Apply.
7. **Entries the tree cannot show are kept.** Files, untracked folders, and deeper paths are listed under "N more saved entries" with Remove / Undo. Apply never deletes an entry the operator did not remove.
8. **Apply writes summary.** Before Apply the page lists every file it will write: MCP config, `~/.claude/settings.json`, the user auto-index policy, `repos.json`, and one `text-exclude.json` per changed repo with its diff (`+N excluded`, `N re-included`, `N entries removed`, `N duplicates dropped`). Unchanged repos are named as unchanged.
9. **Live counts and preview.** The pane shows "X of Y tracked files will be indexed" and a collapsible preview of the resulting `text-exclude.json`.
10. **HTML only.** No TTY picker. Scripted use goes through CLI flags (Phase 3).

## Phases

- [x] **Phase 0 - UX contract.** Decisions above; mockup reviewed with real folder counts from alora-plus, aloradatabase, and stargatesdd.
- [x] **Phase 1 - Tree data.** The setup server returns, per repo, the first two folder levels with file counts from the same walk the indexer uses (built-in ignore applied), plus the current `text-exclude.json` split into: in-tree prefixes, built-in duplicates, and entries the tree cannot show. Deeper levels load on expand. Done in `fce0da0`: `/api/exclusions` and `/api/tree` in `src/adapters/cli/text-exclude-setup.ts`.
- [x] **Phase 2 - Page and Apply.** Picker UI in the "Folders to index" section; `.gitignore` import; the Apply payload carries per-repo exclusion edits; the server writes each changed `text-exclude.json` (sorted, deduplicated, `sourceHash` kept) next to `repos.json`. The next index run purges newly excluded files (existing purge path). Done in `fce0da0` (`src/adapters/cli/exclude-picker-script.ts`, `src/domain/text-exclude-edit.ts`). Follow-up PR #21 (2026-12-02): the server stays up after Apply so other repos can be edited, Apply can run again, badges re-read the saved state after Apply, and the `.gitignore` import report is collapsible. The operator checked it on alora-plus, aloradatabase, and alora-plus-ui.
- [x] **Phase 3 - CLI flags.** `setup --yes` accepts per-repo `--text-exclude` and `--import-gitignore` for scripted use. Done: `src/adapters/cli/setup.ts` parses both flags, and `src/adapters/cli/text-exclude-setup.ts` applies them (additive, never removes an entry).

No migration phase: every repo already has the file or gets it on first Apply.

## Exit criteria

1. An operator excludes and re-includes folders for any listed repo without editing JSON.
2. One Apply writes the machine settings and every changed `text-exclude.json`; unchanged repos are not touched.
3. Entries the tree cannot show survive Apply unless removed on purpose; built-in duplicates are dropped only when the option is checked.
4. `npm test` green, with unit tests for the prefix split, the write diff, and the `.gitignore` import report.

## Non-goals

- Globs or full `.gitignore` semantics (negation, anchors, `**`).
- Per-specialist exclusion lists. The text and code index keep sharing one list.
- Automatic sync with `.gitignore` (import stays a button).
- Editing exclusions from ticket `init` or the VS Code Environment panel.

## Open questions (Phase 1 detail, not blocking)

- Very large first levels (thousands of folders): add a filter box if a real repo needs it.
- Symlinks and junctions: shown as leaves, not followed.
