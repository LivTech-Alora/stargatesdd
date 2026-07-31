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

function artifactPaths(repo: string): string[] {
  const db = new Database(indexDbPath(repo), { readonly: true });
  try {
    return (
      db.prepare('SELECT DISTINCT path FROM artifacts ORDER BY path').all() as Array<{ path: string }>
    ).map((r) => r.path);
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

describe('text-exclude code collect hard-skip (ADR-0029)', () => {
  it('skips excluded paths during code collect', async () => {
    const repo = tempDir('stargate-code-exclude-collect-');
    fs.mkdirSync(path.join(repo, 'Scripts', 'generated'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'Scripts', 'views'), { recursive: true });
    fs.writeFileSync(
      path.join(repo, 'Scripts', 'site.js'),
      'function bundledNoise() { return 1; }\n',
    );
    fs.writeFileSync(
      path.join(repo, 'Scripts', 'generated', 'ModalSteps.js'),
      'function generatedTemplate() { return 2; }\n',
    );
    fs.writeFileSync(
      path.join(repo, 'Scripts', 'views', 'login.js'),
      'function loginView() { return 3; }\n',
    );
    writeTextExclude(repo, ['Scripts/site.js', 'Scripts/generated']);

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await ctx.index.execute(repo, {
      repos: [repo],
      specialistIds: ['code'],
      resumeEmbeddings: false,
    });

    const paths = artifactPaths(repo);
    expect(paths).toContain('Scripts/views/login.js');
    expect(paths).not.toContain('Scripts/site.js');
    expect(paths).not.toContain('Scripts/generated/ModalSteps.js');
  });

  it('purges stale excluded code paths on re-index', async () => {
    const repo = tempDir('stargate-code-exclude-purge-');
    fs.mkdirSync(path.join(repo, 'Scripts'), { recursive: true });
    fs.writeFileSync(
      path.join(repo, 'Scripts', 'site.js'),
      'function bundledNoise() { return 1; }\n',
    );
    fs.writeFileSync(
      path.join(repo, 'Scripts', 'login.js'),
      'function loginView() { return 3; }\n',
    );

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await ctx.index.execute(repo, {
      repos: [repo],
      specialistIds: ['code'],
      resumeEmbeddings: false,
    });
    expect(artifactPaths(repo)).toContain('Scripts/site.js');

    writeTextExclude(repo, ['Scripts/site.js']);
    await ctx.index.execute(repo, {
      repos: [repo],
      specialistIds: ['code'],
      resumeEmbeddings: false,
    });

    const paths = artifactPaths(repo);
    expect(paths).toContain('Scripts/login.js');
    expect(paths).not.toContain('Scripts/site.js');
  });

  it('does not restamp excluded paths into file_state (warm dirty loop)', async () => {
    const repo = tempDir('stargate-code-exclude-nostamp-');
    fs.mkdirSync(path.join(repo, 'Scripts', 'generated'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'Scripts', 'views'), { recursive: true });
    fs.writeFileSync(
      path.join(repo, 'Scripts', 'generated', 'ModalSteps.js'),
      'function generatedTemplate() { return 2; }\n',
    );
    fs.writeFileSync(
      path.join(repo, 'Scripts', 'views', 'login.js'),
      'function loginView() { return 3; }\n',
    );
    writeTextExclude(repo, ['Scripts/generated']);

    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await ctx.index.execute(repo, {
      repos: [repo],
      specialistIds: ['code'],
      resumeEmbeddings: false,
    });
    // Churn generated content — must not re-enter file_state or force dirty parse.
    fs.writeFileSync(
      path.join(repo, 'Scripts', 'generated', 'ModalSteps.js'),
      'function generatedTemplate() { return 99; }\n',
    );
    await ctx.index.execute(repo, {
      repos: [repo],
      specialistIds: ['code'],
      resumeEmbeddings: false,
    });

    const db = new Database(indexDbPath(repo), { readonly: true });
    try {
      const fsPaths = (
        db.prepare('SELECT path FROM file_state ORDER BY path').all() as Array<{ path: string }>
      ).map((r) => r.path);
      expect(fsPaths).toContain('Scripts/views/login.js');
      expect(fsPaths.some((p) => p.startsWith('Scripts/generated'))).toBe(false);
      expect(artifactPaths(repo)).not.toContain('Scripts/generated/ModalSteps.js');
    } finally {
      db.close();
    }
  });
});
