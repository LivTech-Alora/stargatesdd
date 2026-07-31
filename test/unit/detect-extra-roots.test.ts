import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  resolveCodeProfileForTarget,
  resolveCompanionExtraRoots,
  tryFindCodeWorkspaceFile,
} from '../../src/adapters/cli/detect-extra-roots.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-detect-roots-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('tryFindCodeWorkspaceFile', () => {
  it('returns undefined when no workspace file exists', () => {
    expect(tryFindCodeWorkspaceFile(makeTempDir())).toBeUndefined();
  });

  it('finds a single .code-workspace in the target directory', () => {
    const target = makeTempDir();
    const ws = path.join(target, 'app.code-workspace');
    fs.writeFileSync(ws, '{"folders":[{"path":"."}]}', 'utf8');
    expect(tryFindCodeWorkspaceFile(target)).toBe(ws);
  });
});

describe('resolveCompanionExtraRoots', () => {
  it('prefers explicit --extra-roots over workspace folders', () => {
    const target = makeTempDir();
    const companion = path.resolve(makeTempDir());
    fs.writeFileSync(
      path.join(target, 'app.code-workspace'),
      JSON.stringify({ folders: [{ path: '.' }, { path: 'C:/Repo/ignored' }] }),
      'utf8',
    );
    expect(
      resolveCompanionExtraRoots({
        target,
        explicitExtraRoots: [companion],
      }),
    ).toEqual([companion.replace(/\\/g, '/')]);
  });

  it('extracts companions from .code-workspace excluding primary target', () => {
    const target = makeTempDir();
    const companion = makeTempDir();
    fs.writeFileSync(
      path.join(target, 'app.code-workspace'),
      JSON.stringify({
        folders: [{ path: '.' }, { path: companion.replace(/\\/g, '/') }],
      }),
      'utf8',
    );
    expect(resolveCompanionExtraRoots({ target })).toEqual([
      path.resolve(companion).replace(/\\/g, '/'),
    ]);
  });

  it('excludes .code-workspace parent dir (ticket ".") by default', () => {
    const ticket = makeTempDir();
    const companion = makeTempDir();
    const target = makeTempDir();
    const ws = path.join(ticket, 'ticket.code-workspace');
    fs.writeFileSync(
      ws,
      JSON.stringify({
        folders: [
          { path: '.' },
          { path: companion.replace(/\\/g, '/') },
          { path: target.replace(/\\/g, '/') },
        ],
      }),
      'utf8',
    );
    expect(
      resolveCompanionExtraRoots({
        target,
        workspaceFile: ws,
      }),
    ).toEqual([path.resolve(companion).replace(/\\/g, '/')]);
  });

  it('keeps workspace parent dir when includeWorkspaceDir is set', () => {
    const ticket = makeTempDir();
    const companion = makeTempDir();
    const target = makeTempDir();
    const ws = path.join(ticket, 'ticket.code-workspace');
    fs.writeFileSync(
      ws,
      JSON.stringify({
        folders: [
          { path: '.' },
          { path: companion.replace(/\\/g, '/') },
          { path: target.replace(/\\/g, '/') },
        ],
      }),
      'utf8',
    );
    const roots = resolveCompanionExtraRoots({
      target,
      workspaceFile: ws,
      includeWorkspaceDir: true,
    });
    expect(roots).toEqual(
      expect.arrayContaining([
        path.resolve(ticket).replace(/\\/g, '/'),
        path.resolve(companion).replace(/\\/g, '/'),
      ]),
    );
    expect(roots).toHaveLength(2);
  });
});

describe('resolveCodeProfileForTarget', () => {
  it('auto-selects alora for alora-plus target basename', () => {
    expect(resolveCodeProfileForTarget('C:/Repo/alora-plus')).toBe('alora');
    expect(resolveCodeProfileForTarget('C:/Repo/other')).toBeUndefined();
  });

  it('prefers explicit --code-profile', () => {
    expect(resolveCodeProfileForTarget('C:/Repo/alora-plus', 'custom')).toBe('custom');
    expect(resolveCodeProfileForTarget('C:/Repo/other', 'alora')).toBe('alora');
  });
});
