import { describe, expect, it } from 'vitest';
import { extractSimpleGitignoreDirPrefixes, parseSimpleGitignorePrefixes } from '../../src/domain/gitignore-simple-dirs.js';
import {
  describeExclusionDiff,
  isBuiltinCovered,
  isCoveredByPrefixes,
  planExclusionWrite,
  planGitignoreImport,
  sortExcludePrefixes,
  splitSavedPrefixes,
  type PathProbe,
} from '../../src/domain/text-exclude-edit.js';

/** Disk as a map: folder and file paths (lower case keys), everything else missing. */
function disk(entries: Record<string, PathProbe>): (prefix: string) => PathProbe {
  return (prefix) => entries[prefix.toLowerCase()] ?? 'missing';
}

describe('ADR-0066 saved prefix split', () => {
  const probe = disk({
    docs: 'dir',
    'src/legacy': 'dir',
    'src/web/scripts/vendor': 'dir',
    'readme.md': 'file',
    'dist/out': 'ignored',
  });

  it('puts first-level folders in the tree, built-in duplicates apart, and keeps the rest hidden', () => {
    const split = splitSavedPrefixes(
      [
        'docs',
        'src\\legacy\\',
        'src/Web.Api/obj',
        'node_modules',
        'Packages/foo',
        'src/web/scripts/vendor',
        'README.md',
        'dist/out',
        'gone',
        'DOCS',
        '',
      ],
      probe,
    );
    expect(split.inTree).toEqual(['docs', 'src/legacy']);
    expect(split.builtinDuplicates).toEqual(['src/Web.Api/obj', 'node_modules', 'Packages/foo']);
    expect(split.hidden).toEqual([
      { path: 'src/web/scripts/vendor', reason: 'deep' },
      { path: 'README.md', reason: 'file' },
      { path: 'dist/out', reason: 'ignored' },
      { path: 'gone', reason: 'missing' },
    ]);
  });

  it('isBuiltinCovered matches a built-in segment anywhere in the path', () => {
    expect(isBuiltinCovered('a/b/bin')).toBe(true);
    expect(isBuiltinCovered('a/.vs/x')).toBe(true);
    expect(isBuiltinCovered('binaries')).toBe(false);
    expect(isBuiltinCovered('')).toBe(false);
  });
});

describe('ADR-0066 write plan', () => {
  const probe = disk({ docs: 'dir', tools: 'dir', 'src/deep/x': 'dir', 'notes.txt': 'file' });

  it('sorts, dedupes case-insensitively, and counts every kind of change', () => {
    const saved = ['tools', 'docs', 'src/deep/x', 'notes.txt', 'gone', 'a/obj', 'b/bin'];
    const wanted = ['b/bin', 'Docs', 'docs', 'zeta', 'alpha\\beta'];
    const plan = planExclusionWrite(saved, wanted, probe);
    expect(plan.pathPrefixes).toEqual(['alpha/beta', 'b/bin', 'Docs', 'zeta']);
    expect(plan.changed).toBe(true);
    expect(plan.diff).toEqual({ excluded: 2, reIncluded: 2, removed: 2, duplicatesDropped: 1 });
    expect(describeExclusionDiff(plan.diff)).toBe('+2 excluded, 2 re-included, 2 entries removed, 1 duplicates dropped');
  });

  it('is unchanged when only order, case of a duplicate, or slashes differ', () => {
    const plan = planExclusionWrite(['docs', 'tools/'], ['tools', 'docs'], probe);
    expect(plan.changed).toBe(false);
    expect(describeExclusionDiff(plan.diff)).toBe('unchanged');
  });

  it('sortExcludePrefixes keeps the first spelling', () => {
    expect(sortExcludePrefixes(['B', 'a', 'b', './c/', '/a'])).toEqual(['a', 'B', 'c']);
  });
});

describe('ADR-0066 .gitignore import report', () => {
  const gitignore = ['# build', 'node_modules/', '/coverage/', 'logs', '*.log', '!keep', 'docs/site', 'bin/Debug', 'missing-dir', 'logs'].join('\n');

  it('adds simple folders on disk and reports built in, already excluded, and not on disk', () => {
    const exists = (p: string) => ['coverage', 'logs', 'docs/site'].includes(p.toLowerCase());
    const report = planGitignoreImport(gitignore, ['docs'], exists);
    expect(report.added).toEqual(['coverage', 'logs']);
    expect(report.skipped).toEqual({
      builtIn: ['node_modules', 'bin/Debug'],
      alreadyExcluded: ['docs/site'],
      notOnDisk: ['missing-dir'],
    });
  });

  it('keeps the ADR-0043 extraction unchanged for init', () => {
    expect(extractSimpleGitignoreDirPrefixes(gitignore)).toEqual(['coverage', 'logs', 'docs/site', 'missing-dir']);
    expect(parseSimpleGitignorePrefixes('node_modules\nnode_modules/')).toEqual([{ path: 'node_modules', builtIn: true }]);
  });

  it('isCoveredByPrefixes matches the prefix or a parent folder only', () => {
    expect(isCoveredByPrefixes('docs/site', ['docs'])).toBe(true);
    expect(isCoveredByPrefixes('Docs', ['docs'])).toBe(true);
    expect(isCoveredByPrefixes('docsite', ['docs'])).toBe(false);
  });
});
