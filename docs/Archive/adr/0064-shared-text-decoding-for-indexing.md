# ADR-0064 - Shared text decoding for indexing (UTF-16 and UTF-8 BOM)

**Status:** Implemented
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
4. **Upgrade by content, after one forced re-hash.** The walk does not read a file whose `mtime` and size match `file_state`, so a new decoder alone changes nothing on an existing index (measured: 0 dirty files). `TEXT_DECODER_VERSION` is stored in `meta.text_decoder`. When it differs, the next index re-hashes every file once. Only files whose decoded text hashes differently (UTF-16 files, which were stamped binary, and BOM files) become dirty and are parsed again. No `INDEX_VERSION` bump and no `--full`. Bump `TEXT_DECODER_VERSION` whenever `decodeText` output changes for existing files.
6. **Repeated BOMs.** Every leading U+FEFF is dropped, not only the encoded BOM. Some files carry the BOM twice (`EF BB BF EF BB BF`). A U+FEFF inside the text is kept.
5. **No encoding sniffing beyond the BOM.** Files without a BOM that are not valid UTF-8 (for example Windows-1252) keep today's behavior. That is out of scope.

## Non-goals

- No change to the six MCP tools or their contracts.
- No charset detection library and no code-page guessing for BOM-less files.
- No change to `maxFileSize` or to text-exclude rules.
- No change to how artifacts and FTS rows are built beyond the decoded content.

## Phases

- [x] Phase 1 - `decodeText` in `utils.ts` with unit tests: UTF-16 LE, UTF-16 BE, UTF-8 with BOM, plain UTF-8, a real binary (NUL, no BOM), an empty file, and an odd-length UTF-16 buffer. Verified 2026-11-26: `test/unit/decode-text.test.ts` (8 unit cases, plus a UTF-32 LE BOM returning null).
- [x] Phase 2 - Use it in the walk, text, db, and code specialists. The code specialist skips binary. Proof: a fixture repo with one file of each encoding, where `index --full` and a first incremental `index` give identical artifacts, edges, `file_state`, and `text_files`, and the UTF-16 `.js` file gives a readable artifact. Verified 2026-11-26: the parity case in `test/unit/decode-text.test.ts` (artifacts, edges, `file_state`, `text_fts` identical; UTF-16 LE/BE and BOM probes found; the NUL `.js` file skipped by code and text; no `﻿` in bodies or text). `isProbablyText` removed; `tsc --noEmit` and the full suite (66 files, 487 tests) pass.
- [x] Phase 3 - Upgrade check on an existing index: after the change, a normal `index` parses only the UTF-16 and BOM files and needs no `--full`. Record the dirty count on alora-plus here. Verified 2026-11-26 on an alora-plus clone at `9af30925ee`. The first attempt (decoder only) found 0 dirty files and left the old rows, which led to decision 4. With `meta.text_decoder`, upgrading an index built by the previous release took 54 s once (8,764 dirty files, 7,426 artifacts rewritten); the next run took 2 s with 0 dirty. The upgraded index equals a cold index built with this code (same artifacts, edges, `file_state`, and `text_fts`; 11,151 text files instead of 11,149, because UTF-16 files are now included). No text row starts with U+FEFF. 4 rows keep a U+FEFF inside the text, as in the source files. The upgrade case is covered by `test/unit/decode-text.test.ts`; the full suite (66 files, 489 tests) passes.

## Exit criteria

- A UTF-16 LE or BE source file is indexed with readable content and is found by search.
- A full pass and an incremental pass of the same tree give the same index rows for every encoding in the fixture.
- No artifact body or content hash starts with `﻿`.
- A real binary file is still skipped by every specialist.
- `npm test` passes.

## Pending decisions and gaps

- Resolved 2026-11-26: `isProbablyText` is removed. It had no callers outside the three readers. A `FF FE 00 00` prefix (UTF-32 LE BOM) is treated as binary, not as UTF-16.
- Resolved 2026-11-26: the one-time re-parse on alora-plus takes 54 s, so the walk hash stays on the decoded text.
- BOM-less non-UTF-8 files (Windows-1252) stay as today. Count them if a later ADR needs them.

## Result

Shipped 2026-11-26. `decodeText` and `TEXT_DECODER_VERSION` in `src/infrastructure/utils.ts`. The walk and the code, text, and db specialists all read through it, and the code specialist now skips binary files. `isProbablyText` is removed.

Divergence from the plan: decision 4 changed. A new decoder alone left existing indexes stale, so `meta.text_decoder` forces one full re-hash. Decision 6 was added for files with a repeated BOM. A UTF-32 LE BOM is treated as binary.

Evidence: phases 1 to 3 above. On alora-plus the upgrade takes 54 s once, and the upgraded index equals a cold index.
