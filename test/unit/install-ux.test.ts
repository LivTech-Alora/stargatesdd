import { describe, expect, it } from 'vitest';
import {
  createIndexProgressUi,
  createThrottledProgressReporter,
  formatIndexProgressLine,
  nextSpinFrame,
} from '../../src/infrastructure/indexing/progress-log.js';
import {
  clampIndexConcurrency,
  defaultIndexNowConcurrency,
  INDEX_CONCURRENCY_MAX,
  mapPool,
} from '../../src/infrastructure/indexing/concurrency.js';
import { orderSpecialistsCheapFirst } from '../../src/infrastructure/discovery/repo-discovery.js';
import { parseCliSearchArgs, CliSearchError } from '../../src/adapters/cli/search.js';
import { printSetupNextSteps } from '../../src/adapters/cli/setup.js';

describe('formatIndexProgressLine', () => {
  it('includes percent when totals are known', () => {
    expect(
      formatIndexProgressLine({
        phase: 'walk',
        repoPath: '/r',
        filesDone: 50,
        filesTotal: 100,
        message: 'halfway',
      }),
    ).toBe('[StarGate index] 50% halfway');
  });

  it('includes specialist when present', () => {
    expect(
      formatIndexProgressLine({
        phase: 'parse',
        repoPath: '/r',
        specialistId: 'text',
        message: 'parsing',
      }),
    ).toBe('[StarGate index] [text] parsing');
  });
});

describe('nextSpinFrame', () => {
  it('cycles braille frames', () => {
    expect(nextSpinFrame(0)).toBe('⠋');
    expect(nextSpinFrame(1)).toBe('⠙');
    expect(nextSpinFrame(10)).toBe('⠋');
  });
});

describe('createIndexProgressUi', () => {
  it('writes overwrite spinner lines when overwrite=true', () => {
    const chunks: string[] = [];
    const ui = createIndexProgressUi({
      write: (c) => chunks.push(c),
      isTTY: true,
      overwrite: true,
      heartbeatMs: 0,
    });
    ui.onProgress({ phase: 'walk', repoPath: '/r', message: 'walking', filesDone: 1 });
    ui.stop();
    expect(chunks.some((c) => c.includes('walking'))).toBe(true);
    expect(chunks.some((c) => c.startsWith('\r'))).toBe(true);
  });
});

describe('createThrottledProgressReporter', () => {
  it('always emits phase boundaries and throttles walk', () => {
    const lines: string[] = [];
    const report = createThrottledProgressReporter((line) => lines.push(line), {
      everyFiles: 100,
      everyMs: 60_000,
    });
    report({ phase: 'start', repoPath: '/r', message: 'starting' });
    report({ phase: 'walk', repoPath: '/r', filesDone: 10, message: 'walk 10' });
    report({ phase: 'walk', repoPath: '/r', filesDone: 50, message: 'walk 50' });
    report({ phase: 'walk', repoPath: '/r', filesDone: 120, message: 'walk 120' });
    report({ phase: 'parse', repoPath: '/r', specialistId: 'code', message: 'parsing' });
    expect(lines[0]).toContain('starting');
    expect(lines.some((l) => l.includes('walk 120'))).toBe(true);
    expect(lines.some((l) => l.includes('parsing'))).toBe(true);
    expect(lines.filter((l) => l.includes('walk 10') || l.includes('walk 50')).length).toBe(0);
  });
});

describe('clampIndexConcurrency / mapPool (ADR-0050)', () => {
  it('clamps to 1..max', () => {
    expect(clampIndexConcurrency(undefined)).toBe(1);
    expect(clampIndexConcurrency(0)).toBe(1);
    expect(clampIndexConcurrency(-3)).toBe(1);
    expect(clampIndexConcurrency(2)).toBe(2);
    expect(clampIndexConcurrency(99)).toBe(INDEX_CONCURRENCY_MAX);
  });

  it('defaultIndexNowConcurrency is 2 when multi-unit', () => {
    expect(defaultIndexNowConcurrency(1)).toBe(1);
    expect(defaultIndexNowConcurrency(2)).toBe(2);
    expect(defaultIndexNowConcurrency(5)).toBe(2);
  });

  it('mapPool respects concurrency cap and preserves order', async () => {
    const active: number[] = [];
    let peak = 0;
    const started: number[] = [];
    const results = await mapPool([1, 2, 3, 4], 2, async (n) => {
      started.push(n);
      active.push(n);
      peak = Math.max(peak, active.length);
      await new Promise((r) => setTimeout(r, 20));
      active.pop();
      return n * 10;
    });
    expect(results).toEqual([10, 20, 30, 40]);
    expect(peak).toBeLessThanOrEqual(2);
    expect(started).toEqual([1, 2, 3, 4]);
  });

  it('mapPool with concurrency 99 still caps workers', async () => {
    let peak = 0;
    let active = 0;
    await mapPool([1, 2, 3, 4, 5], 99, async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
    });
    expect(peak).toBeLessThanOrEqual(INDEX_CONCURRENCY_MAX);
  });
});

describe('orderSpecialistsCheapFirst (ADR-0050)', () => {
  it('orders text before code before db', () => {
    expect(orderSpecialistsCheapFirst(['code', 'text', 'db'])).toEqual([
      'text',
      'code',
      'db',
    ]);
    expect(orderSpecialistsCheapFirst(['db', 'code'])).toEqual(['code', 'db']);
  });
});

describe('parseCliSearchArgs', () => {
  it('parses positional query and flags', () => {
    expect(parseCliSearchArgs(['Foo', '--specialist', 'text', '--repo', 'C:/r'])).toEqual({
      query: 'Foo',
      specialist: 'text',
      fuse: undefined,
      fuseSpecialists: undefined,
      repo: 'C:/r',
      limit: undefined,
      mode: 'lexical',
    });
  });

  it('parses --fuse and --fuse-specialists', () => {
    expect(parseCliSearchArgs(['q', '--fuse', '--repo', 'C:/r'])).toEqual({
      query: 'q',
      specialist: undefined,
      fuse: true,
      fuseSpecialists: undefined,
      repo: 'C:/r',
      limit: undefined,
      mode: 'lexical',
    });
    expect(parseCliSearchArgs(['q', '--fuse-specialists', 'code,db'])).toMatchObject({
      query: 'q',
      fuseSpecialists: ['code', 'db'],
    });
  });

  it('requires a query', () => {
    expect(() => parseCliSearchArgs([])).toThrow(CliSearchError);
  });
});

describe('printSetupNextSteps', () => {
  it('prints reload, env, index, and search hints', () => {
    const lines: string[] = [];
    printSetupNextSteps(
      {
        yes: true,
        force: false,
        quick: true,
        global: false,
        clients: ['vscode'],
        autoIndex: 'ask',
        target: 'C:\\Repo\\alora-plus',
        codeProfile: 'alora',
      },
      ['C:/Repo/aloradatabase'],
      (m) => lines.push(m),
    );
    const blob = lines.join('\n');
    expect(blob).toContain('Reload');
    expect(blob).toContain('STARGATE_WORKSPACE_ROOT');
    expect(blob).toContain('STARGATE_CODE_PROFILE');
    expect(blob).toContain('npm run cli -- index');
    expect(blob).toContain('npm run cli -- search');
  });
});
