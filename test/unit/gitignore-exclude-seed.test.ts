import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { seedGitignoreExcludesForRoots } from '../../src/adapters/cli/gitignore-exclude-seed.js';
import { extractSimpleGitignoreDirPrefixes } from '../../src/domain/gitignore-simple-dirs.js';
import { textExcludeConfigPath } from '../../src/domain/config.js';

const tempDirs: string[] = [];

function makeTempDir(name = 'stargate-gitignore-seed-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('extractSimpleGitignoreDirPrefixes', () => {
  it('keeps simple dirs and strips anchors', () => {
    const content = `
# comment
node_modules/
/coverage
artifacts/
dist
!keep-me/
*.log
foo/**/bar
.env.local
path/to/out/
`;
    expect(extractSimpleGitignoreDirPrefixes(content)).toEqual([
      'coverage',
      'artifacts',
      'dist',
      '.env.local',
      'path/to/out',
    ]);
  });

  it('dedupes case-insensitively and skips empty/negation/globs', () => {
    expect(
      extractSimpleGitignoreDirPrefixes('Coverage/\ncoverage\n!x/\n?\n'),
    ).toEqual(['Coverage']);
  });
});

describe('seedGitignoreExcludesForRoots', () => {
  it('seeds text-exclude from root .gitignore when missing', () => {
    const root = makeTempDir();
    fs.writeFileSync(
      path.join(root, '.gitignore'),
      'coverage/\n*.log\nartifacts/\n',
      'utf8',
    );

    const logs: string[] = [];
    const results = seedGitignoreExcludesForRoots([root], {
      log: (m) => logs.push(m),
    });

    expect(results[0]?.action).toBe('seeded');
    const body = JSON.parse(fs.readFileSync(textExcludeConfigPath(root), 'utf8')) as {
      pathPrefixes: string[];
    };
    expect(body.pathPrefixes).toEqual(['coverage', 'artifacts']);
    expect(logs.some((l) => l.includes('Seeded 2 gitignore exclude'))).toBe(true);
  });

  it('merges additively without wiping existing prefixes', () => {
    const root = makeTempDir();
    fs.mkdirSync(path.join(root, '.StarGate-SDD'), { recursive: true });
    const file = textExcludeConfigPath(root);
    fs.writeFileSync(file, JSON.stringify({ pathPrefixes: ['Custom'] }, null, 2), 'utf8');
    fs.writeFileSync(path.join(root, '.gitignore'), 'coverage/\nCustom/\n', 'utf8');

    const results = seedGitignoreExcludesForRoots([root], {});
    expect(results[0]?.action).toBe('merged');
    expect(results[0]?.added).toEqual(['coverage']);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).pathPrefixes).toEqual([
      'Custom',
      'coverage',
    ]);
  });

  it('skips when no .gitignore or only built-in/globs', () => {
    const a = makeTempDir();
    const b = makeTempDir();
    fs.writeFileSync(path.join(b, '.gitignore'), 'node_modules/\n*.log\n', 'utf8');

    expect(seedGitignoreExcludesForRoots([a])[0]?.action).toBe('skipped-no-gitignore');
    expect(seedGitignoreExcludesForRoots([b])[0]?.action).toBe('skipped-no-prefixes');
  });
});
