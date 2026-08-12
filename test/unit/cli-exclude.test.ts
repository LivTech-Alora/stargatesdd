/**
 * Unit tests for `stargate-sdd exclude` list/add/remove.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ExcludeError,
  parseExcludeArgs,
  runExclude,
} from '../../src/adapters/cli/exclude.js';
import { BUILTIN_TEXT_EXCLUDE_SEGMENTS } from '../../src/domain/text-exclude-config.js';

const tmpDirs: string[] = [];

function makeRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-exclude-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const d of tmpDirs.splice(0)) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

describe('parseExcludeArgs', () => {
  it('parses list with default cwd', () => {
    const args = parseExcludeArgs(['list'], 'C:/Repo/alora-plus');
    expect(args).toEqual({ action: 'list', repo: path.resolve('C:/Repo/alora-plus') });
  });

  it('parses add with --repo', () => {
    const args = parseExcludeArgs(['add', 'Deploy', '--repo', 'C:/Repo/alora-plus']);
    expect(args.action).toBe('add');
    if (args.action === 'add') {
      expect(args.prefix).toBe('Deploy');
      expect(args.repo).toBe(path.resolve('C:/Repo/alora-plus'));
    }
  });

  it('rejects unknown action', () => {
    expect(() => parseExcludeArgs(['wipe'])).toThrow(ExcludeError);
  });
});

describe('runExclude', () => {
  it('lists empty prefixes and builtins', () => {
    const repo = makeRepo();
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const result = runExclude(['list', '--repo', repo]);
    expect(result.action).toBe('list');
    expect(result.pathPrefixes).toEqual([]);
    expect(result.builtins).toEqual(BUILTIN_TEXT_EXCLUDE_SEGMENTS);
    expect(log).toHaveBeenCalled();
  });

  it('adds and removes a prefix', () => {
    const repo = makeRepo();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const added = runExclude(['add', 'Deploy/Out', '--repo', repo]);
    expect(added.pathPrefixes).toEqual(['Deploy/Out']);
    expect(added.unchanged).toBeUndefined();

    const again = runExclude(['add', 'Deploy/Out', '--repo', repo]);
    expect(again.unchanged).toBe(true);

    const removed = runExclude(['remove', 'Deploy/Out', '--repo', repo]);
    expect(removed.pathPrefixes).toEqual([]);
    expect(removed.removed).toBe('Deploy/Out');
  });

  it('refuses to add or remove builtins', () => {
    const repo = makeRepo();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(() => runExclude(['add', 'node_modules', '--repo', repo])).toThrow(/built-in/i);
    expect(() => runExclude(['remove', 'bin', '--repo', repo])).toThrow(/built-in/i);
  });
});
