import { describe, expect, it } from 'vitest';
import {
  createThrottledProgressReporter,
  formatIndexProgressLine,
} from '../../src/infrastructure/indexing/progress-log.js';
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
