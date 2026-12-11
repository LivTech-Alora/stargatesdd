import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  buildSkeletonSnippet,
  FAT_BODY_SIZE_BYTES,
  FAT_FILE_SIZE_BYTES,
  isFatArtifactBody,
  parseLineRange,
  SKELETON_CHILD_CAP,
  signatureLine,
} from '../../src/domain/code-skeleton.js';
import { buildPathString, PATH_STRING_MAX_CHARS } from '../../src/domain/neighbor-path-string.js';
import { createTestContext, indexFixture, tempDir } from '../helpers.js';

// ADR-0055 Phase 1: numbers locked 2026-12-11 (debate 001, follow-up) — the
// ADR's own proposal: 32 KiB file / body >= 2 KiB, 8 children, written
// pathString example + 160-char cap as the whole grammar.
describe('ADR-0055 Phase 1: locked numbers', () => {
  it('locks the file and body thresholds and the child cap', () => {
    expect(FAT_FILE_SIZE_BYTES).toBe(32 * 1024);
    expect(FAT_BODY_SIZE_BYTES).toBe(2 * 1024);
    expect(SKELETON_CHILD_CAP).toBe(8);
  });

  it('locks the pathString cap at 160 chars, matching the written example grammar', () => {
    expect(PATH_STRING_MAX_CHARS).toBe(160);
    expect(buildPathString('A.M', 'calls', 'B.N', 'out')).toBe('A.M -calls-> B.N');
  });

  it('buildPathString truncates to the 160-char cap with an ellipsis', () => {
    const longName = 'x'.repeat(200);
    const path = buildPathString(longName, 'calls', 'B.N', 'out');
    expect(path.length).toBe(PATH_STRING_MAX_CHARS);
    expect(path.endsWith('…')).toBe(true);
  });

  it('isFatArtifactBody is a pure byte-length gate', () => {
    expect(isFatArtifactBody('x'.repeat(FAT_BODY_SIZE_BYTES - 1))).toBe(false);
    expect(isFatArtifactBody('x'.repeat(FAT_BODY_SIZE_BYTES))).toBe(true);
  });

  it('parseLineRange reads startLine/endLine and rejects malformed metadata', () => {
    expect(parseLineRange(JSON.stringify({ startLine: 1, endLine: 10 }))).toEqual({
      startLine: 1,
      endLine: 10,
    });
    expect(parseLineRange(null)).toBeNull();
    expect(parseLineRange('not json')).toBeNull();
    expect(parseLineRange(JSON.stringify({ startLine: 'x' }))).toBeNull();
  });

  it('signatureLine takes the third line of the stored embedding-text body (header, description, source)', () => {
    const stored = ['repo | path | class | Foo', 'class at line 1', 'class Foo {', '  bar() {}', '}'].join(
      '\n',
    );
    expect(signatureLine(stored)).toBe('class Foo {');
  });

  it('buildSkeletonSnippet caps children at 8 and keeps only nested ones, sorted by line', () => {
    const stored = ['repo | path | class | Big', 'class at line 1', 'class Big {'].join('\n');
    const range = { startLine: 1, endLine: 100 };
    const siblings = Array.from({ length: 10 }, (_, i) => ({
      name: `m${i}`,
      startLine: i + 2,
      endLine: i + 3,
    }));
    // An out-of-range sibling (e.g. a top-level function elsewhere in the file) is excluded.
    siblings.push({ name: 'outside', startLine: 200, endLine: 201 });
    const snippet = buildSkeletonSnippet(stored, range, siblings);
    expect(snippet).toBe('class Big { m0, m1, m2, m3, m4, m5, m6, m7 }');
  });

  it('buildSkeletonSnippet falls back to the signature line alone with no range or no children', () => {
    const stored = ['repo | path | function | f', 'function at line 1', 'function f() {'].join('\n');
    expect(buildSkeletonSnippet(stored, null, [])).toBe('function f() {');
    expect(buildSkeletonSnippet(stored, { startLine: 1, endLine: 3 }, [])).toBe('function f() {');
  });
});

describe('ADR-0055 Phase 2: fat-file code hit snippet', () => {
  function bigClassSource(methodCount: number): string {
    const methods = Array.from(
      { length: methodCount },
      (_, i) => `  method${i}(): number {\n    return ${i};\n  }\n`,
    ).join('\n');
    return `export class BigAloraService {\n${methods}}\n`;
  }

  it('golden: a fat class gets a skeleton snippet (signature + child names), within the lean cap', async () => {
    const dir = tempDir('stargate-skeleton-fat-');
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'big.ts'), bigClassSource(60), 'utf-8');
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"skeleton-fixture"}', 'utf-8');

    const ctx = createTestContext({ workspaceRoot: dir, embeddingsEnabled: false });
    await indexFixture(ctx, dir);
    const res = await ctx.search.execute({
      workspaceRoot: dir,
      query: 'BigAloraService',
      specialist: 'code',
      mode: 'lexical',
      limit: 5,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const hit = res.results.find((r) => r.name === 'BigAloraService');
    expect(hit).toBeDefined();
    expect(hit!.snippet).toBeDefined();
    // Symbol parsing's body starts at the `class` keyword, not the `export` modifier.
    expect(hit!.snippet!.startsWith('class BigAloraService')).toBe(true);
    expect(hit!.snippet).toMatch(/method0, method1, method2/);
    // Exactly 8 children (SKELETON_CHILD_CAP), not all 40 methods.
    expect(hit!.snippet!.match(/method\d+/g)?.length).toBe(8);
    expect(hit!.snippet!.length).toBeLessThanOrEqual(240);
  });

  it('golden: a small class is unchanged — no skeleton, same as today', async () => {
    const dir = tempDir('stargate-skeleton-small-');
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'src', 'small.ts'),
      'export class TinySaveVisit {\n  save(): void {}\n}\n',
      'utf-8',
    );
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"skeleton-fixture-small"}', 'utf-8');

    const ctx = createTestContext({ workspaceRoot: dir, embeddingsEnabled: false });
    await indexFixture(ctx, dir);
    const res = await ctx.search.execute({
      workspaceRoot: dir,
      query: 'TinySaveVisit',
      specialist: 'code',
      mode: 'lexical',
      limit: 5,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const hit = res.results.find((r) => r.name === 'TinySaveVisit');
    expect(hit).toBeDefined();
    expect(hit!.snippet).toBeUndefined();
  });
});
