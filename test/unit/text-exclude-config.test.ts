import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clearTextExcludeCache,
  isTextExcludedPath,
  loadTextExcludePrefixes,
} from '../../src/domain/text-exclude-config.js';
import { indexDirForRepo } from '../../src/domain/config.js';
import { tempDir } from '../helpers.js';

describe('isTextExcludedPath', () => {
  const prefixes = ['docs/Archive'];

  it('matches excluded paths case-insensitively', () => {
    expect(isTextExcludedPath('docs/Archive/adr/0001-one-db-per-repo.md', prefixes)).toBe(true);
    expect(isTextExcludedPath('docs/archive/adr/0001-one-db-per-repo.md', prefixes)).toBe(true);
    expect(isTextExcludedPath('DOCS/ARCHIVE/plan.md', prefixes)).toBe(true);
  });

  it('matches Windows-style paths', () => {
    expect(isTextExcludedPath('docs\\Archive\\adr\\0001-one-db-per-repo.md', prefixes)).toBe(true);
    expect(isTextExcludedPath('.\\docs\\Archive\\plan.md', prefixes)).toBe(true);
  });

  it('matches exact prefix path', () => {
    expect(isTextExcludedPath('docs/Archive', prefixes)).toBe(true);
  });

  it('does not match live docs paths', () => {
    expect(isTextExcludedPath('docs/CONTINUITY.md', prefixes)).toBe(false);
    expect(isTextExcludedPath('docs/guides/search-quality-manual-tests.md', prefixes)).toBe(false);
    expect(isTextExcludedPath('README.md', prefixes)).toBe(false);
    expect(isTextExcludedPath('src/domain/config.ts', prefixes)).toBe(false);
  });

  it('does not false-positive on archive-like tokens in non-excluded paths', () => {
    expect(isTextExcludedPath('docs/archive-policy-notes.md', prefixes)).toBe(false);
    expect(isTextExcludedPath('docs/design/archive-retention.md', prefixes)).toBe(false);
    expect(isTextExcludedPath('docs/ArchiveExtra/plan.md', prefixes)).toBe(false);
  });

  it('does not match nested archive segments unless prefix covers them', () => {
    expect(isTextExcludedPath('packages/foo/docs/Archive/legacy.md', prefixes)).toBe(false);
    expect(
      isTextExcludedPath('packages/foo/docs/Archive/legacy.md', [
        'packages/foo/docs/Archive',
      ]),
    ).toBe(true);
  });

  it('returns false when prefixes are empty', () => {
    expect(isTextExcludedPath('docs/Archive/plan.md', [])).toBe(false);
  });
});

describe('loadTextExcludePrefixes', () => {
  beforeEach(() => {
    clearTextExcludeCache();
  });

  it('returns empty prefixes when file is missing', () => {
    const repo = tempDir('stargate-text-exclude-missing-');
    expect(loadTextExcludePrefixes(repo)).toEqual([]);
  });

  it('loads valid pathPrefixes from per-repo config', () => {
    const repo = tempDir('stargate-text-exclude-valid-');
    const configDir = indexDirForRepo(repo);
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'text-exclude.json'),
      JSON.stringify({ pathPrefixes: ['docs/Archive', 'legacy/'] }),
    );
    expect(loadTextExcludePrefixes(repo)).toEqual(['docs/Archive', 'legacy/']);
  });

  it('loads JSON files with a UTF-8 BOM', () => {
    const repo = tempDir('stargate-text-exclude-bom-');
    const configDir = indexDirForRepo(repo);
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'text-exclude.json'), '\uFEFF{"pathPrefixes":["docs/Archive"]}');
    expect(loadTextExcludePrefixes(repo)).toEqual(['docs/Archive']);
  });

  it('warns and returns empty prefixes for invalid JSON shape', () => {
    const repo = tempDir('stargate-text-exclude-invalid-');
    const configDir = indexDirForRepo(repo);
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'text-exclude.json'), '{"bad": true}');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadTextExcludePrefixes(repo)).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
