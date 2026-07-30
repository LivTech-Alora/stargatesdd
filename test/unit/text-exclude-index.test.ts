import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, it, expect } from 'vitest';
import { indexDbPath, indexDirForRepo } from '../../src/domain/config.js';
import { createTestContext, tempDir } from '../helpers.js';

function writeTextExclude(repo: string, prefixes: string[]): void {
  const configDir = indexDirForRepo(repo);
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(
    path.join(configDir, 'text-exclude.json'),
    JSON.stringify({ pathPrefixes: prefixes }),
  );
}

function textFtsPaths(repo: string): string[] {
  const db = new Database(indexDbPath(repo), { readonly: true });
  try {
    return (db.prepare('SELECT path FROM text_fts ORDER BY path').all() as Array<{ path: string }>).map(
      (r) => r.path,
    );
  } finally {
    db.close();
  }
}

describe('text-exclude index policy (ADR-0022)', () => {
  it('skips excluded paths during text collect', async () => {
    const repo = tempDir('stargate-text-exclude-collect-');
    fs.mkdirSync(path.join(repo, 'docs', 'Archive'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'docs', 'live.md'), 'live marker alpha');
    fs.writeFileSync(path.join(repo, 'docs', 'Archive', 'legacy.md'), 'archive marker beta');
    writeTextExclude(repo, ['docs/Archive']);

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: false });

    const paths = textFtsPaths(repo);
    expect(paths).toContain('docs/live.md');
    expect(paths).not.toContain('docs/Archive/legacy.md');
  });

  it('purges stale excluded paths on re-index', async () => {
    const repo = tempDir('stargate-text-exclude-purge-');
    fs.mkdirSync(path.join(repo, 'docs', 'Archive'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'docs', 'live.md'), 'live marker alpha');
    fs.writeFileSync(path.join(repo, 'docs', 'Archive', 'legacy.md'), 'archive marker beta');

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: false });
    expect(textFtsPaths(repo)).toContain('docs/Archive/legacy.md');

    writeTextExclude(repo, ['docs/Archive']);
    await ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: false });

    const paths = textFtsPaths(repo);
    expect(paths).toContain('docs/live.md');
    expect(paths).not.toContain('docs/Archive/legacy.md');
  });
});
