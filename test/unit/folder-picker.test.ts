import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  folderPickerResponseBody,
  parseFolderPickerStdout,
  quotePowerShellSingleQuoted,
  sanitizeFolderPickerInitialPath,
  windowsFolderBrowserArgs,
  windowsFolderBrowserCommand,
  windowsFolderBrowserSpawnOptions,
} from '../../src/adapters/cli/folder-picker.js';
import {
  absoluteDirectoryFromPickedFile,
  defaultPickedFolderRoots,
  parsePickedFolderRequest,
  pickedFolderHint,
  resolvePickedFolder,
} from '../../src/adapters/cli/picked-folder.js';

describe('folder picker command', () => {
  it('single-quotes a path so a quote cannot break out of the command', () => {
    const nasty = "C:\\Repo\\a'; Remove-Item -Recurse C:\\";
    expect(quotePowerShellSingleQuoted(nasty)).toBe("'C:\\Repo\\a''; Remove-Item -Recurse C:\\'");
    const command = windowsFolderBrowserCommand(nasty);
    expect(command).toContain("'C:\\Repo\\a''; Remove-Item -Recurse C:\\'");
    expect(command).toContain('System.Windows.Forms.FolderBrowserDialog');
    expect(command).not.toContain("a'; Remove-Item");
  });

  it('drops control characters instead of embedding them', () => {
    expect(sanitizeFolderPickerInitialPath('C:\\Repo\\a\nRemove-Item')).toBeUndefined();
    expect(sanitizeFolderPickerInitialPath('  C:\\Repo\\ok  ')).toBe('C:\\Repo\\ok');
    expect(windowsFolderBrowserCommand('C:\\Repo\\a\nRemove-Item')).not.toContain('Remove-Item');
  });

  it('passes the script as one STA powershell argument and keeps the dialog visible', () => {
    const args = windowsFolderBrowserArgs("C:\\Repo\\O'Brien");
    expect(args.slice(0, 3)).toEqual(['-NoProfile', '-STA', '-Command']);
    expect(args).toHaveLength(4);
    expect(args[3]).toContain("'C:\\Repo\\O''Brien'");
    expect(args[3]).toContain('ShowDialog');
    expect(args[3]).not.toContain('ShowWindow');
    expect(args[3]).not.toContain('GetConsoleWindow');
  });

  it('spawn args do not set windowsHide and do not hide the window', () => {
    const options = windowsFolderBrowserSpawnOptions();
    expect(options).toEqual({ windowsHide: false, shell: false });
    expect(options.windowsHide).toBe(false);
    const args = windowsFolderBrowserArgs();
    expect(args.slice(0, 3)).toEqual(['-NoProfile', '-STA', '-Command']);
    expect(args).not.toContain('-WindowStyle');
    expect(args).not.toContain('Hidden');
    const script = String(args[3]);
    expect(script).not.toContain('windowsHide');
    expect(script).not.toContain('ShowWindow');
    expect(script).not.toMatch(/WindowStyle\s+Hidden/i);
  });

  it('maps dialog stdout and the HTTP body without opening a dialog', () => {
    expect(parseFolderPickerStdout('')).toEqual({ cancelled: true });
    expect(parseFolderPickerStdout(' \r\n')).toEqual({ cancelled: true });
    expect(parseFolderPickerStdout('\uFEFFC:\\Repo\\picked\r\n')).toEqual({
      cancelled: false,
      path: 'C:\\Repo\\picked',
    });
    expect(folderPickerResponseBody({ cancelled: true })).toEqual({ ok: true, cancelled: true });
    expect(folderPickerResponseBody({ cancelled: false, path: '  ' })).toEqual({ ok: true, cancelled: true });
    expect(folderPickerResponseBody({ cancelled: false, path: 'C:\\Repo\\picked' })).toEqual({
      ok: true,
      path: 'C:\\Repo\\picked',
    });
  });
});

const temps: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
function touch(file: string, body = ''): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('picked folder resolver', () => {
  const samples = ['package.json', 'src/main.ts'] as const;

  it('returns the one directory whose name and sample files match', async () => {
    const root = tmp('sg-pick-one-');
    const hit = path.join(root, 'team', 'alora-plus');
    touch(path.join(hit, 'package.json'), 'secret-body');
    touch(path.join(hit, 'src', 'main.ts'), 'secret-body');
    touch(path.join(root, 'team', 'alora-plus-ui', 'package.json'), 'secret-body');
    touch(path.join(root, 'team', 'alora-plus-ui', 'src', 'main.ts'), 'secret-body');

    const matches = await resolvePickedFolder(
      { folderName: 'alora-plus', samples: [...samples] },
      { roots: [root] },
    );
    expect(matches).toEqual([path.resolve(hit)]);
    expect(JSON.stringify(matches)).not.toContain('secret-body');
  });

  it('returns every clone when several directories share the name and the sample files', async () => {
    const root = tmp('sg-pick-many-');
    const first = path.join(root, 'a', 'alora-plus');
    const second = path.join(root, 'b', 'alora-plus');
    const partial = path.join(root, 'c', 'alora-plus');
    for (const dir of [first, second]) {
      touch(path.join(dir, 'package.json'));
      touch(path.join(dir, 'src', 'main.ts'));
    }
    touch(path.join(partial, 'package.json'));

    const matches = await resolvePickedFolder(
      { folderName: 'alora-plus', samples: [...samples] },
      { roots: [root] },
    );
    expect(matches).toEqual([path.resolve(first), path.resolve(second)].sort((a, b) => a.localeCompare(b, 'en')));
  });

  it('returns no match when the name, the sample files, or the search depth do not fit', async () => {
    const root = tmp('sg-pick-none-');
    touch(path.join(root, 'alora-plus', 'readme.md'));
    touch(path.join(root, 'notes', 'package.json'));
    touch(path.join(root, 'notes', 'src', 'main.ts'));
    touch(path.join(root, 'node_modules', 'alora-plus', 'package.json'));
    touch(path.join(root, 'node_modules', 'alora-plus', 'src', 'main.ts'));
    touch(path.join(root, 'deep', 'a', 'b', 'alora-plus', 'package.json'));
    touch(path.join(root, 'deep', 'a', 'b', 'alora-plus', 'src', 'main.ts'));

    const matches = await resolvePickedFolder(
      { folderName: 'alora-plus', samples: [...samples] },
      { roots: [root], maxDepth: 2 },
    );
    expect(matches).toEqual([]);
  });

  it('reads the picked directory from File.path when the host provides it', () => {
    expect(
      absoluteDirectoryFromPickedFile(
        'C:\\Repo\\alora-plus\\src\\index.ts',
        'alora-plus/src/index.ts',
      ),
    ).toBe('C:\\Repo\\alora-plus');
    expect(absoluteDirectoryFromPickedFile('C:\\Repo\\alora-plus\\README.md', 'alora-plus/README.md')).toBe(
      'C:\\Repo\\alora-plus',
    );
    expect(absoluteDirectoryFromPickedFile('  ', 'alora-plus/README.md')).toBe('');
  });

  it('keeps the folder name and at most five relative paths, with no file bodies', () => {
    const embedded = new Function(`return (${pickedFolderHint.toString()})`)() as typeof pickedFolderHint;
    const hint = embedded([
      'alora-plus/src/deep/a.ts',
      'alora-plus/src/b.ts',
      'alora-plus/package.json',
      'alora-plus/src/c.ts',
      'alora-plus/src/d.ts',
      'alora-plus/src/e.ts',
      'other/package.json',
      'alora-plus/../secret.txt',
    ]);
    expect(hint).toEqual({
      folderName: 'alora-plus',
      samples: ['package.json', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/e.ts'],
    });
    expect(JSON.stringify(hint)).not.toContain('secret');
  });

  it('searches only C:\\Repo and the user profile', () => {
    const allowed = new Set(
      [path.resolve('C:\\Repo'), path.resolve(os.homedir())].map((root) => root.toLowerCase()),
    );
    const roots = defaultPickedFolderRoots();
    expect(roots.length).toBeGreaterThan(0);
    expect(roots.every((root) => allowed.has(root.toLowerCase()))).toBe(true);
  });

  it('rejects a folder name or sample that leaves the picked directory', () => {
    expect(() => parsePickedFolderRequest({ folderName: '..', samples: ['package.json'] })).toThrow(
      /Invalid folder name/,
    );
    expect(() => parsePickedFolderRequest({ folderName: 'alora-plus', samples: ['../secret.txt'] })).toThrow(
      /no files to identify/,
    );
    expect(
      parsePickedFolderRequest({
        folderName: ' alora-plus ',
        samples: ['src/main.ts', 'src\\main.ts', 'package.json'],
      }),
    ).toEqual({ folderName: 'alora-plus', samples: ['src/main.ts', 'package.json'] });
  });
});
