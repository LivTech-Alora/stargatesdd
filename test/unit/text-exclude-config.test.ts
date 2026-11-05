import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BUILTIN_TEXT_EXCLUDE_SEGMENTS,
  clearTextExcludeCache,
  isTextExcludedPath,
  loadTextExcludePrefixes,
  mergeTextExcludePrefixes,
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
    // Under a non-junk parent (not NuGet `packages/` segment).
    expect(isTextExcludedPath('vendor/foo/docs/Archive/legacy.md', prefixes)).toBe(false);
    expect(
      isTextExcludedPath('vendor/foo/docs/Archive/legacy.md', ['vendor/foo/docs/Archive']),
    ).toBe(true);
  });

  it('returns false for non-junk paths when prefixes are empty', () => {
    expect(isTextExcludedPath('docs/Archive/plan.md', [])).toBe(false);
  });
});

describe('built-in exclude segments', () => {
  it('excludes IDE / VCS / node_modules / packages junk as path segments', () => {
    expect(isTextExcludedPath('.vs/Alora.slnx/v18/file.json', [])).toBe(true);
    expect(isTextExcludedPath('.vscode/mcp.json', [])).toBe(true);
    expect(isTextExcludedPath('.cursor/rules/foo.mdc', [])).toBe(true);
    expect(isTextExcludedPath('.git/config', [])).toBe(true);
    expect(isTextExcludedPath('.idea/workspace.xml', [])).toBe(true);
    expect(isTextExcludedPath('node_modules/lodash/index.js', [])).toBe(true);
    expect(isTextExcludedPath('packages/Ninject.3.2.2.0/lib/net45/Ninject.xml', [])).toBe(true);
    expect(isTextExcludedPath('packages/foo/node_modules/bar/index.js', [])).toBe(true);
  });
  it('excludes nested bin/obj (not bare Debug/Release)', () => {
    expect(isTextExcludedPath('AloraWebApp/bin/Debug/AloraWebApp.dll', [])).toBe(true);
    expect(isTextExcludedPath('AloraWebApp\\bin\\Release\\AloraWebApp.dll', [])).toBe(true);
    expect(isTextExcludedPath('bin/Debug/foo.dll', [])).toBe(true);
    expect(isTextExcludedPath('SomeProject/obj/Debug/TemporaryGeneratedFile.cs', [])).toBe(true);
    expect(isTextExcludedPath('OBJ/x64/Release/foo.obj', [])).toBe(true);
    expect(isTextExcludedPath('Debug/foo.dll', [])).toBe(false);
    expect(isTextExcludedPath('Release/foo.dll', [])).toBe(false);
  });

  it('does not false-positive on bin/obj tokens inside other segment names', () => {
    expect(isTextExcludedPath('src/binary-tools/run.ts', [])).toBe(false);
    expect(isTextExcludedPath('src/objective/notes.md', [])).toBe(false);
    expect(isTextExcludedPath('docs/binding-notes.md', [])).toBe(false);
  });

  it('still applies repo prefixes alongside built-ins', () => {
    expect(isTextExcludedPath('docs/Archive/plan.md', ['docs/Archive'])).toBe(true);
    expect(isTextExcludedPath('Alora/WebForms/page.aspx', ['Alora'])).toBe(true);
    expect(isTextExcludedPath('src/app.ts', ['Alora'])).toBe(false);
  });
});

describe('mergeTextExcludePrefixes', () => {
  it('puts built-ins first and appends repo prefixes without duplicates', () => {
    const merged = mergeTextExcludePrefixes(['docs/Archive', 'BIN', 'Alora']);
    expect(merged.slice(0, BUILTIN_TEXT_EXCLUDE_SEGMENTS.length)).toEqual([
      ...BUILTIN_TEXT_EXCLUDE_SEGMENTS,
    ]);
    expect(merged).toContain('docs/Archive');
    expect(merged).toContain('Alora');
    expect(merged.filter((p) => p.toLowerCase() === 'bin')).toHaveLength(1);
  });
});

describe('loadTextExcludePrefixes', () => {
  beforeEach(() => {
    clearTextExcludeCache();
  });

  it('returns built-ins when file is missing', () => {
    const repo = tempDir('stargate-text-exclude-missing-');
    expect(loadTextExcludePrefixes(repo)).toEqual([...BUILTIN_TEXT_EXCLUDE_SEGMENTS]);
  });

  it('loads valid pathPrefixes merged with built-ins', () => {
    const repo = tempDir('stargate-text-exclude-valid-');
    const configDir = indexDirForRepo(repo);
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'text-exclude.json'),
      JSON.stringify({ pathPrefixes: ['docs/Archive', 'legacy/'] }),
    );
    const loaded = loadTextExcludePrefixes(repo);
    expect(loaded.slice(0, BUILTIN_TEXT_EXCLUDE_SEGMENTS.length)).toEqual([
      ...BUILTIN_TEXT_EXCLUDE_SEGMENTS,
    ]);
    expect(loaded).toContain('docs/Archive');
    expect(loaded).toContain('legacy/');
  });

  it('loads JSON files with a UTF-8 BOM', () => {
    const repo = tempDir('stargate-text-exclude-bom-');
    const configDir = indexDirForRepo(repo);
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'text-exclude.json'), '\uFEFF{"pathPrefixes":["docs/Archive"]}');
    expect(loadTextExcludePrefixes(repo)).toContain('docs/Archive');
  });

  it('warns and returns built-ins for invalid JSON shape', () => {
    const repo = tempDir('stargate-text-exclude-invalid-');
    const configDir = indexDirForRepo(repo);
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'text-exclude.json'), '{"bad": true}');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadTextExcludePrefixes(repo)).toEqual([...BUILTIN_TEXT_EXCLUDE_SEGMENTS]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
