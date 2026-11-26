# ADR-0064 - Shared text decoding for indexing (UTF-16 and UTF-8 BOM)

**Status:** Pending
**Date:** 2026-11-26

## Objective

Read every indexed file through one decoder, so the walk and the text, db, and code specialists agree on whether a file is text and on its content. A file must give the same index rows on a full pass and on an incremental pass.

## Context

### Evidence

- Text detection is a NUL-byte check on the first 8000 bytes: `isProbablyText` in `src/infrastructure/utils.ts:32`. A UTF-16 file has a NUL byte in almost every ASCII character, so it is classed as binary.
- The walk stamps such a file with `BINARY_FILE_SENTINEL` and leaves it out of the dirty list (`src/infrastructure/indexing/index-orchestrator.ts:455`). The text and db specialists skip it the same way (`text-specialist.ts:82`, `db-specialist.ts:101`).
- The code specialist does not check. It reads every file with `fs.readFileSync(abs, 'utf8')` (`code-specialist.ts:231`). A UTF-16 file becomes garbage text with replacement characters.
- Result: an incremental pass never parses the file (it is not dirty). A pass that hands the code specialist `{ full: true }` (`--full`, or a changed parse fingerprint, ADR-0058) parses it and stores a garbage artifact.
- Seen on 2026-11-26 during ADR-0063 phase 0 on alora-plus `9af30925ee`. A seeded index (code re-parsed in full) and a cold index (incremental first pass) differed by one artifact: `AloraWebApp.PhysicianPortal/Scripts/_references.js` (UTF-16 LE), body starting `��/`.
- alora-plus at `9af30925ee`: 4 UTF-16 LE files (2 `.js`, 1 `.sql`, 1 `.orig`), 0 UTF-16 BE, 8769 UTF-8 files with a BOM. The BOM-prefixed files are read as text. The code specialist keeps `﻿` at the start of the content it parses and hashes.
- Indexing is local Node code. Decoding costs no model tokens.

### Decision drivers

- One answer per file, whatever kind of pass runs. ADR-0063 needs this to prove that a seeded index equals a full one.
- Small change, no new dependency. Node decodes `utf16le` natively.

## Decision

1. **One decoder.** Add `decodeText(buf: Buffer): { text: string; encoding: 'utf8' | 'utf8-bom' | 'utf16le' | 'utf16be' } | null` in `src/infrastructure/utils.ts`. It returns `null` for binary.
   - `FF FE` at the start: UTF-16 LE. Drop the BOM and decode with `utf16le`.
   - `FE FF` at the start: UTF-16 BE. Swap the byte pairs, then decode as `utf16le`.
   - `EF BB BF` at the start: UTF-8. Drop the BOM.
   - No BOM: today's rule. A NUL byte in the first 8000 bytes means binary. Otherwise UTF-8.
2. **Every reader uses it.** The walk (hash), the text specialist, the db specialist, and the code specialist call `decodeText`. The code specialist skips files it returns `null` for, as the others already do. `isProbablyText` stays only as a thin wrapper, or it goes away.
3. **Content hash is on the decoded text.** The walk hashes `decodeText(buf).text`. The specialists hash the same string.
4. **Upgrade by content, not by a forced full run.** UTF-16 files are stamped binary today, so their new hash differs and the next normal pass parses only them. UTF-8 BOM files get a new hash once (BOM removed) and are parsed again once. No `INDEX_VERSION` bump.
5. **No encoding sniffing beyond the BOM.** Files without a BOM that are not valid UTF-8 (for example Windows-1252) keep today's behavior. That is out of scope.

## Non-goals

- No change to the six MCP tools or their contracts.
- No charset detection library and no code-page guessing for BOM-less files.
- No change to `maxFileSize` or to text-exclude rules.
- No change to how artifacts and FTS rows are built beyond the decoded content.

## Phases

- [ ] Phase 1 - `decodeText` in `utils.ts` with unit tests: UTF-16 LE, UTF-16 BE, UTF-8 with BOM, plain UTF-8, a real binary (NUL, no BOM), an empty file, and an odd-length UTF-16 buffer.
- [ ] Phase 2 - Use it in the walk, text, db, and code specialists. The code specialist skips binary. Proof: a fixture repo with one file of each encoding, where `index --full` and a first incremental `index` give identical artifacts, edges, `file_state`, and `text_files`, and the UTF-16 `.js` file gives a readable artifact.
- [ ] Phase 3 - Upgrade check on an existing index: after the change, a normal `index` parses only the UTF-16 and BOM files and needs no `--full`. Record the dirty count on alora-plus here.

## Exit criteria

- A UTF-16 LE or BE source file is indexed with readable content and is found by search.
- A full pass and an incremental pass of the same tree give the same index rows for every encoding in the fixture.
- No artifact body or content hash starts with `﻿`.
- A real binary file is still skipped by every specialist.
- `npm test` passes.

## Pending decisions and gaps

- Whether `isProbablyText` is removed or kept as a wrapper.
- The one-time re-parse of 8769 BOM files on alora-plus: time it in phase 3. If it is too slow, keep the walk hash on the raw bytes and strip the BOM only for parsing.
- BOM-less non-UTF-8 files (Windows-1252) stay as today. Count them if a later ADR needs them.

## Next-session prompt

```text
Work on StarGate-SDD ADR-0064 (shared text decoding for indexing). Follow the north star and the ADR orchestrator. Run validate-adr.js 0064 first. Implement phase 1 (decodeText in src/infrastructure/utils.ts with unit tests for UTF-16 LE/BE, UTF-8 BOM, plain UTF-8, binary, empty, odd-length). Then phase 2: use it in index-orchestrator walk, text, db, and code specialists, and prove with a fixture that index --full and a first incremental index give identical rows. Mark a phase [x] only after its proof passes. Stop before phase 3 if the BOM re-parse cost needs a decision.
```
