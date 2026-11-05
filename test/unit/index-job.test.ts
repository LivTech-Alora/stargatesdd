import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { indexJobLockPath, indexJobPath } from '../../src/domain/config.js';
import {
  beginIndexJob,
  completeIndexJob,
  failIndexJob,
  IndexJobBusyError,
  isProcessAlive,
  needsIndexResume,
  readIndexJob,
  reconcileInterruptedJob,
} from '../../src/domain/index-job.js';
import { tempDir } from '../helpers.js';

describe('index-job (ADR-0020 Phase 1)', () => {
  let repo: string;

  beforeEach(() => {
    repo = tempDir('index-job-');
  });

  it('begin → complete transitions to completed and releases lock', () => {
    const job = beginIndexJob(repo, { specialistIds: ['text'], full: false });
    expect(job.state).toBe('running');
    expect(job.specialistIds).toEqual(['text']);
    expect(fs.existsSync(indexJobLockPath(repo))).toBe(true);

    const done = completeIndexJob(repo, job.jobId);
    expect(done?.state).toBe('completed');
    expect(done?.finishedAt).toBeTruthy();
    expect(fs.existsSync(indexJobLockPath(repo))).toBe(false);
    expect(readIndexJob(repo)?.state).toBe('completed');
  });

  it('begin → fail transitions to failed and releases lock', () => {
    const job = beginIndexJob(repo, { specialistIds: ['code'] });
    const failed = failIndexJob(repo, job.jobId, 'boom');
    expect(failed?.state).toBe('failed');
    expect(failed?.error).toBe('boom');
    expect(fs.existsSync(indexJobLockPath(repo))).toBe(false);
  });

  it('rejects concurrent start while lock holder PID is alive', () => {
    beginIndexJob(repo, { jobId: 'job-a', pid: process.pid });
    expect(() => beginIndexJob(repo, { jobId: 'job-b', pid: process.pid })).toThrow(
      IndexJobBusyError,
    );
    expect(readIndexJob(repo)?.jobId).toBe('job-a');
    expect(readIndexJob(repo)?.state).toBe('running');
  });

  it('withIndexJobExclusive serializes same-process callers', async () => {
    const { withIndexJobExclusive } = await import('../../src/domain/index-job.js');
    const order: string[] = [];
    await Promise.all([
      withIndexJobExclusive(repo, async () => {
        order.push('a-start');
        const job = beginIndexJob(repo, { jobId: 'exclusive-a' });
        await new Promise((r) => setTimeout(r, 30));
        completeIndexJob(repo, job.jobId);
        order.push('a-end');
      }),
      withIndexJobExclusive(repo, async () => {
        order.push('b-start');
        const job = beginIndexJob(repo, { jobId: 'exclusive-b' });
        completeIndexJob(repo, job.jobId);
        order.push('b-end');
      }),
    ]);
    expect(order).toEqual(['a-start', 'a-end', 'b-start', 'b-end']);
  });

  it('reconciles stale lock (dead PID) to interrupted and allows new begin', () => {
    // Use a PID that is almost certainly dead and not us.
    const deadPid = 2_147_483_646;
    expect(isProcessAlive(deadPid)).toBe(false);

    fs.mkdirSync(path.dirname(indexJobPath(repo)), { recursive: true });
    fs.writeFileSync(
      indexJobPath(repo),
      JSON.stringify({
        jobId: 'stale-job',
        state: 'running',
        startedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        pid: deadPid,
      }),
      'utf8',
    );
    fs.writeFileSync(
      indexJobLockPath(repo),
      JSON.stringify({
        jobId: 'stale-job',
        pid: deadPid,
        acquiredAt: '2026-01-01T00:00:00.000Z',
      }),
      'utf8',
    );

    const interrupted = reconcileInterruptedJob(repo);
    expect(interrupted?.state).toBe('interrupted');
    expect(interrupted?.jobId).toBe('stale-job');
    expect(fs.existsSync(indexJobLockPath(repo))).toBe(false);
    expect(needsIndexResume(repo)).toBe(true);

    const next = beginIndexJob(repo, { jobId: 'fresh-job' });
    expect(next.jobId).toBe('fresh-job');
    expect(next.state).toBe('running');
  });

  it('marks running-without-lock as interrupted on reconcile', () => {
    fs.mkdirSync(path.dirname(indexJobPath(repo)), { recursive: true });
    fs.writeFileSync(
      indexJobPath(repo),
      JSON.stringify({
        jobId: 'orphan',
        state: 'running',
        startedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        pid: 999_999,
      }),
      'utf8',
    );

    const interrupted = reconcileInterruptedJob(repo);
    expect(interrupted?.state).toBe('interrupted');
    expect(needsIndexResume(repo)).toBe(true);
  });

  it('reclaims orphan lock when completed job has different jobId and alive PID', () => {
    expect(isProcessAlive(process.pid)).toBe(true);

    fs.mkdirSync(path.dirname(indexJobPath(repo)), { recursive: true });
    fs.writeFileSync(
      indexJobPath(repo),
      JSON.stringify({
        jobId: 'completed-job',
        state: 'completed',
        startedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T01:00:00.000Z',
        finishedAt: '2026-01-01T01:00:00.000Z',
        pid: process.pid,
      }),
      'utf8',
    );
    fs.writeFileSync(
      indexJobLockPath(repo),
      JSON.stringify({
        jobId: 'orphan-lock-job',
        pid: process.pid,
        acquiredAt: '2026-01-01T02:00:00.000Z',
      }),
      'utf8',
    );

    const reconciled = reconcileInterruptedJob(repo);
    expect(reconciled).toBeNull();
    expect(fs.existsSync(indexJobLockPath(repo))).toBe(false);
    expect(readIndexJob(repo)?.state).toBe('completed');
    expect(readIndexJob(repo)?.jobId).toBe('completed-job');

    const next = beginIndexJob(repo, { jobId: 'fresh-after-orphan' });
    expect(next.jobId).toBe('fresh-after-orphan');
    expect(next.state).toBe('running');
  });

  it('reclaims leftover lock when completed job has same jobId and alive PID', () => {
    expect(isProcessAlive(process.pid)).toBe(true);

    fs.mkdirSync(path.dirname(indexJobPath(repo)), { recursive: true });
    fs.writeFileSync(
      indexJobPath(repo),
      JSON.stringify({
        jobId: 'same-finished',
        state: 'completed',
        startedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T01:00:00.000Z',
        finishedAt: '2026-01-01T01:00:00.000Z',
        pid: process.pid,
      }),
      'utf8',
    );
    fs.writeFileSync(
      indexJobLockPath(repo),
      JSON.stringify({
        jobId: 'same-finished',
        pid: process.pid,
        acquiredAt: '2026-01-01T00:00:00.000Z',
      }),
      'utf8',
    );

    const next = beginIndexJob(repo, { jobId: 'fresh-after-same' });
    expect(next.jobId).toBe('fresh-after-same');
    expect(next.state).toBe('running');
    expect(readIndexJob(repo)?.jobId).toBe('fresh-after-same');
  });

  it('releases lock if writeIndexJob fails after lock acquire', () => {
    const renameSpy = vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw new Error('simulated writeIndexJob failure');
    });
    try {
      expect(() => beginIndexJob(repo, { jobId: 'fail-write' })).toThrow(
        'simulated writeIndexJob failure',
      );
      expect(fs.existsSync(indexJobLockPath(repo))).toBe(false);
    } finally {
      renameSpy.mockRestore();
    }
  });
});
