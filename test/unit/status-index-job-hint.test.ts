import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { hintForIndexJobError } from '../../src/application/status.js';
import { indexJobPath } from '../../src/domain/config.js';
import { createTestContext, fixturePath, tempDir } from '../helpers.js';

describe('hintForIndexJobError', () => {
  it('returns hint for SQLite lock messages', () => {
    expect(hintForIndexJobError('SqliteError: database is locked')).toMatch(/second MCP host/);
    expect(hintForIndexJobError('SQLITE_BUSY: database is locked')).toBeTruthy();
    expect(hintForIndexJobError('database table is locked')).toBeTruthy();
    expect(hintForIndexJobError('code SQLITE_LOCKED')).toBeTruthy();
  });

  it('omits hint for unrelated errors', () => {
    expect(hintForIndexJobError(undefined)).toBeUndefined();
    expect(hintForIndexJobError('parse failed')).toBeUndefined();
    expect(hintForIndexJobError('Index job lock contended; retry later')).toBeUndefined();
  });
});

describe('StatusUseCase product-cut payload', () => {
  it('surfaces hint on failed job with SQLite lock error', async () => {
    const isolated = tempDir('status-hint-');
    fs.cpSync(fixturePath('sample-repo', 'src'), path.join(isolated, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(isolated, 'package.json'),
      fs.readFileSync(fixturePath('sample-repo', 'package.json')),
    );

    const ctx = createTestContext({ workspaceRoot: isolated, embeddingsEnabled: false });
    fs.mkdirSync(path.dirname(indexJobPath(isolated)), { recursive: true });
    fs.writeFileSync(
      indexJobPath(isolated),
      JSON.stringify({
        jobId: 'failed-lock-1',
        state: 'failed',
        startedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:01:00.000Z',
        finishedAt: '2026-01-01T00:01:00.000Z',
        pid: 1,
        specialistIds: ['text'],
        full: false,
        error: 'SqliteError: database is locked',
      }),
      'utf8',
    );

    const report = await ctx.status.execute(isolated);
    expect(report.repos[0]?.indexJob?.state).toBe('failed');
    expect(report.repos[0]?.indexJob?.error).toBe('SqliteError: database is locked');
    expect(report.repos[0]?.indexJob?.hint).toMatch(/second MCP host/);
  });

  it('omits DEFER provider and embedding fields', async () => {
    const isolated = tempDir('status-lean-');
    fs.cpSync(fixturePath('sample-repo', 'src'), path.join(isolated, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(isolated, 'package.json'),
      fs.readFileSync(fixturePath('sample-repo', 'package.json')),
    );
    fs.writeFileSync(
      path.join(isolated, 'README.md'),
      fs.readFileSync(fixturePath('sample-repo', 'README.md')),
    );

    const ctx = createTestContext({ workspaceRoot: isolated, embeddingsEnabled: false });
    await ctx.index.execute(isolated, { repos: [isolated], resumeEmbeddings: false });

    const report = await ctx.status.execute(isolated);
    expect(report.providers).toBeUndefined();
    expect(report.repos[0]?.embeddingQueue).toBeUndefined();
    expect(report.repos[0]?.semanticReady).toBeUndefined();
    expect(report.repos[0]?.lexicalReady).toBe(true);
    expect(JSON.stringify(report)).not.toMatch(/ollama|messia/i);
  });
});
