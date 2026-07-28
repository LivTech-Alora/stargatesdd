import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { indexJobLockPath, indexJobPath } from '../../src/domain/config.js';
import { readIndexJob } from '../../src/domain/index-job.js';
import { createTestContext, fixturePath, tempDir } from '../helpers.js';

describe('ADR-0020 resume + status', () => {
  it('resumes interrupted lexical index and exposes job on status', async () => {
    const isolated = tempDir('resume-index-');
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

    // Simulate process death mid-index: running job + stale lock (dead PID).
    const deadPid = 2_147_483_646;
    fs.mkdirSync(path.dirname(indexJobPath(isolated)), { recursive: true });
    fs.writeFileSync(
      indexJobPath(isolated),
      JSON.stringify({
        jobId: 'interrupted-1',
        state: 'running',
        startedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        pid: deadPid,
        specialistIds: ['text', 'code'],
        full: false,
      }),
      'utf8',
    );
    fs.writeFileSync(
      indexJobLockPath(isolated),
      JSON.stringify({
        jobId: 'interrupted-1',
        pid: deadPid,
        acquiredAt: '2026-01-01T00:00:00.000Z',
      }),
      'utf8',
    );

    const before = await ctx.status.execute(isolated);
    expect(before.repos[0]?.indexJob?.state).toBe('interrupted');

    const resumed = await ctx.index.resumeInterrupted(isolated);
    expect(resumed).toHaveLength(1);
    expect(resumed[0]?.status).toBe('completed');
    expect(readIndexJob(isolated)?.state).toBe('completed');

    const after = await ctx.status.execute(isolated);
    expect(after.repos[0]?.indexJob?.state).toBe('completed');
    expect(after.repos[0]?.lexicalReady).toBe(true);

    // Second resume is a no-op (no interrupted jobs).
    const again = await ctx.index.resumeInterrupted(isolated);
    expect(again).toHaveLength(0);
  });
});
