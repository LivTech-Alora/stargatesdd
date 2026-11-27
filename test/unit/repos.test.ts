import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { renderReposPage, startReposPageServer } from '../../src/adapters/cli/repos-page.js';
import { runRepos } from '../../src/adapters/cli/repos.js';
import { indexDirForRepo } from '../../src/domain/config.js';
import {
  appendRepoRow,
  canonicalRepoPath,
  commitRepoPageRows,
  DEFAULT_REPO_PATHS,
  initialRepoPageRows,
  loadRepoRegistry,
  normalizeRepoDirKey,
  repoPageRows,
  rowsFromPage,
  selectionForKind,
  validateRepoPagePaths,
} from '../../src/domain/repo-registry.js';

const temps: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const DEFAULT_PATHS = [
  DEFAULT_REPO_PATHS['alora-plus'],
  DEFAULT_REPO_PATHS.aloradatabase,
  DEFAULT_REPO_PATHS['alora-plus-ui'],
];

describe('repo page rows', () => {
  it('starts from the three default paths and appends a chosen kind', () => {
    const initial = initialRepoPageRows([]);
    expect(initial.map((row) => row.kind)).toEqual(['alora-plus', 'aloradatabase', 'alora-plus-ui']);
    expect(initial.map((row) => row.path)).toEqual(DEFAULT_PATHS);
    expect(initial.every((row) => row.predefined)).toBe(true);

    const added = appendRepoRow(initial, 'alora-plus');
    expect(added).toHaveLength(4);
    expect(added[3]).toEqual({ kind: 'alora-plus', path: '', predefined: false });
    expect(added.filter((row) => row.kind === 'alora-plus')).toHaveLength(2);
  });

  it('keeps two alora-plus paths and drops empty rows', () => {
    const cwd = tmp('sg-repos-cwd-');
    const first = path.join(cwd, 'a', 'alora-plus');
    const second = path.join(cwd, 'b', 'alora-plus');
    const saved = rowsFromPage(
      [
        { kind: 'alora-plus', path: first },
        { kind: 'aloradatabase', path: '   ' },
        { kind: 'alora-plus-ui', path: '' },
        { kind: 'alora-plus', path: second },
      ],
      cwd,
    );
    expect(saved.map((row) => row.kind)).toEqual(['alora-plus', 'alora-plus']);
    expect(saved.map((row) => row.path)).toEqual([
      canonicalRepoPath(first, cwd),
      canonicalRepoPath(second, cwd),
    ]);
    expect(new Set(saved.map((row) => row.path.toLowerCase())).size).toBe(2);

    const shown = repoPageRows(saved);
    expect(shown.filter((row) => row.kind === 'alora-plus').map((row) => row.path)).toEqual(
      saved.map((row) => row.path),
    );
  });

  it('rejects a repeated directory with the same normalize key the page uses', () => {
    expect(normalizeRepoDirKey('C:\\Repo\\Alora-Plus\\', 'win32')).toBe(
      normalizeRepoDirKey('c:/repo/alora-plus', 'win32'),
    );
    expect(normalizeRepoDirKey('C:/Repo/Alora-Plus/', 'linux')).toBe('C:/Repo/Alora-Plus');
    expect(normalizeRepoDirKey('c:/repo/alora-plus', 'linux')).not.toBe(
      normalizeRepoDirKey('C:/Repo/Alora-Plus', 'linux'),
    );

    expect(
      validateRepoPagePaths(['C:\\Repo\\Alora-Plus\\', 'c:/repo/alora-plus'], 'win32'),
    ).toBe('That directory is already in the list.');
    expect(validateRepoPagePaths(['C:/Repo/a', 'C:/Repo/b', ''], 'win32')).toBeUndefined();
    expect(validateRepoPagePaths(['   ', ''], 'win32')).toBeUndefined();

    for (const sample of ['C:/Repo/a<b', 'C:/Repo/a>b', 'C:/Repo/"a"', 'C:/Repo/a|b', 'C:/Repo/a?b', 'C:/Repo/a*b', 'C:/Repo/a\nb', 'C:/Repo/a\rb']) {
      expect(validateRepoPagePaths([sample], 'win32')).toBe('Path contains a character that is not allowed.');
    }
  });

  it('remembers the last saved list and does not pad it back to the defaults', () => {
    const cwd = tmp('sg-repos-round-');
    const registryFile = path.join(cwd, 'repos.json');
    expect(initialRepoPageRows([])).toEqual([
      { kind: 'alora-plus', path: DEFAULT_REPO_PATHS['alora-plus'], predefined: true },
      { kind: 'aloradatabase', path: DEFAULT_REPO_PATHS.aloradatabase, predefined: true },
      { kind: 'alora-plus-ui', path: DEFAULT_REPO_PATHS['alora-plus-ui'], predefined: true },
    ]);

    const saved = commitRepoPageRows(
      [
        { kind: 'alora-plus', path: 'C:\\Repo\\a\\alora-plus' },
        { kind: 'aloradatabase', path: '   ' },
        { kind: 'alora-plus', path: 'C:\\Repo\\b\\alora-plus' },
      ],
      cwd,
      registryFile,
      'win32',
    );
    const shown = initialRepoPageRows(loadRepoRegistry(registryFile));
    expect(shown.map((row) => ({ kind: row.kind, path: row.path }))).toEqual(
      saved.map((row) => ({ kind: row.kind, path: row.path })),
    );
    expect(shown).toHaveLength(2);
    expect(shown.every((row) => row.predefined === false)).toBe(true);

    expect(() =>
      commitRepoPageRows(
        [
          { kind: 'alora-plus', path: 'C:\\Repo\\a\\' },
          { kind: 'plain-text', path: 'c:/repo/a' },
        ],
        cwd,
        registryFile,
        'win32',
      ),
    ).toThrow(/already in the list/);
    expect(loadRepoRegistry(registryFile)).toHaveLength(2);
  });
});

describe('repos page', () => {
  it('does not offer a folder dialog and interactive repos does not call a window', () => {
    const html = renderReposPage({
      token: 'tok',
      rows: initialRepoPageRows([]),
      registryLabel: 'C:/Users/x/.stargate-sdd/repos.json',
      caseInsensitive: true,
    });
    expect(html).toContain('Add project');
    expect(html).toContain('Remove');
    expect(html).toContain('Save');
    expect(html).toContain('C:\\\\Repo\\\\alora-plus');
    expect(html).toContain("split('\\\\')");
    expect(html).not.toContain('webkitdirectory');
    expect(html).not.toContain('showDirectoryPicker');
    expect(html).not.toContain('FolderBrowserDialog');
    expect(html).not.toContain('powershell');
    expect(html).not.toContain('>Browse<');

    const reposSource = fs.readFileSync(
      fileURLToPath(new URL('../../src/adapters/cli/repos.ts', import.meta.url)),
      'utf8',
    );
    expect(reposSource).not.toContain('repo-window');
    expect(reposSource).not.toContain('showRepoWindow');
    expect(reposSource).not.toContain('powershell');
    expect(reposSource).not.toContain('WinForms');
    expect(
      fs.existsSync(fileURLToPath(new URL('../../src/adapters/cli/repo-window.ts', import.meta.url))),
    ).toBe(false);
  });

  it('skips empty paths, keeps two alora-plus clones, and maps every kind', () => {
    const cwd = tmp('sg-repos-page-');
    const registryFile = path.join(cwd, 'repos.json');
    const paths = {
      plusA: path.join(cwd, 'a', 'alora-plus'),
      plusB: path.join(cwd, 'b', 'alora-plus'),
      db: path.join(cwd, 'aloradatabase'),
      ui: path.join(cwd, 'alora-plus-ui'),
      other: path.join(cwd, 'tools'),
      notes: path.join(cwd, 'notes'),
    };
    const saved = commitRepoPageRows(
      [
        { kind: 'alora-plus', path: paths.plusA },
        { kind: 'aloradatabase', path: '   ' },
        { kind: 'alora-plus-ui', path: '' },
        { kind: 'alora-plus', path: paths.plusB },
        { kind: 'other code', path: paths.other },
        { kind: 'plain text', path: paths.notes },
        { kind: 'aloradatabase', path: paths.db },
        { kind: 'alora-plus-ui', path: paths.ui },
      ],
      cwd,
      registryFile,
      'win32',
    );
    expect(saved.map((row) => row.kind)).toEqual([
      'alora-plus',
      'alora-plus',
      'other-code',
      'plain-text',
      'aloradatabase',
      'alora-plus-ui',
    ]);
    expect(new Set(saved.map((row) => row.path.toLowerCase())).size).toBe(6);
    for (const row of saved) {
      const selection = selectionForKind(row.kind);
      expect(row.specialists).toEqual(selection.specialists);
      expect(row.codeProfile).toBe(selection.codeProfile);
    }
    expect(JSON.stringify(loadRepoRegistry(registryFile))).not.toContain('mounts');
    expect(JSON.stringify(loadRepoRegistry(registryFile))).not.toContain('discovery');
  });

  it('writes the registry from the injected page and does not open a window', async () => {
    const home = tmp('sg-repos-ui-');
    const registryFile = path.join(home, 'repos.json');
    const userConfigFile = path.join(home, 'config.json');
    const first = path.join(home, 'clone-a');
    const second = path.join(home, 'clone-b');
    let opened = 0;
    const lines: string[] = [];
    await runRepos([], {
      registryFile,
      cwd: () => home,
      isTTY: () => true,
      platform: 'win32',
      log: (line) => lines.push(line),
      runPage: async (rows) => {
        opened += 1;
        expect(rows.map((row) => row.path)).toEqual(DEFAULT_PATHS);
        return {
          saved: true,
          rows: [
            { kind: 'alora-plus', path: first },
            { kind: 'alora-plus', path: second },
            { kind: 'plain-text', path: '   ' },
          ],
        };
      },
    });
    expect(opened).toBe(1);
    const stored = loadRepoRegistry(registryFile);
    expect(stored.map((row) => row.kind)).toEqual(['alora-plus', 'alora-plus']);
    expect(fs.existsSync(userConfigFile)).toBe(false);
    expect(lines.some((line) => line.includes('Did not write MCP config'))).toBe(true);
    expect(lines.some((line) => line.includes('discovery.json'))).toBe(true);

    opened = 0;
    lines.length = 0;
    await runRepos([], {
      registryFile,
      cwd: () => home,
      isTTY: () => true,
      platform: 'win32',
      log: (line) => lines.push(line),
      runPage: async (rows) => {
        opened += 1;
        expect(rows.map((row) => row.path)).toEqual(stored.map((row) => row.path));
        expect(rows).toHaveLength(2);
        return { saved: false, rows: [] };
      },
    });
    expect(opened).toBe(1);
    expect(loadRepoRegistry(registryFile)).toHaveLength(2);
    expect(lines.some((line) => line.includes('closed without Save'))).toBe(true);
  });

  it('opens the page runner on other platforms', async () => {
    let opened = 0;
    await runRepos([], {
      isTTY: () => true,
      platform: 'linux',
      registryFile: path.join(tmp('sg-repos-linux-'), 'repos.json'),
      log: () => undefined,
      runPage: async (rows) => {
        opened += 1;
        expect(rows.map((row) => row.path)).toEqual(DEFAULT_PATHS);
        return { saved: false, rows: [] };
      },
    });
    expect(opened).toBe(1);
  });

  it('refuses the page when there is no terminal', async () => {
    await expect(
      runRepos([], {
        isTTY: () => false,
        runPage: async () => {
          throw new Error('page opened');
        },
      }),
    ).rejects.toThrow(/No terminal for the repos page/);
  });

  it('serves one localhost page, rejects a duplicate path, and stores the saved list', async () => {
    const cwd = tmp('sg-repos-http-');
    const registryFile = path.join(cwd, 'repos.json');
    const page = await startReposPageServer(
      {
        rows: initialRepoPageRows([]),
        registryLabel: registryFile.replace(/\\/g, '/'),
        platform: 'win32',
        timeoutMs: 10_000,
      },
      async (rows) => {
        const entries = commitRepoPageRows(rows, cwd, registryFile, 'win32');
        return [`Wrote ${entries.length}`];
      },
    );
    try {
      const url = new URL(page.url);
      expect(url.hostname).toBe('127.0.0.1');
      const token = url.searchParams.get('t');
      const html = await (await fetch(page.url)).text();
      expect(html).toContain('Add project');
      expect(html).not.toContain('webkitdirectory');
      expect(html).not.toContain('showDirectoryPicker');
      expect(html).not.toContain('FolderBrowserDialog');

      const duplicate = await fetch(`${url.origin}/apply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token,
          config: [
            { kind: 'alora-plus', path: 'C:\\Repo\\Alora-Plus\\' },
            { kind: 'alora-plus', path: 'c:/repo/alora-plus' },
          ],
        }),
      });
      expect(duplicate.status).toBe(400);
      expect(await duplicate.json()).toEqual({
        ok: false,
        error: 'That directory is already in the list.',
      });
      expect(fs.existsSync(registryFile)).toBe(false);

      const ok = await fetch(`${url.origin}/apply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token,
          config: [
            { kind: 'alora-plus', path: 'C:\\Repo\\alora-plus' },
            { kind: 'plain text', path: 'C:\\Repo\\notes' },
            { kind: 'aloradatabase', path: '   ' },
          ],
        }),
      });
      expect(ok.status).toBe(200);
      await page.done;
      const shown = initialRepoPageRows(loadRepoRegistry(registryFile));
      expect(shown.map((row) => row.kind)).toEqual(['alora-plus', 'plain-text']);
      expect(shown.map((row) => row.path)).toEqual(['C:/Repo/alora-plus', 'C:/Repo/notes']);
    } finally {
      page.close();
      await page.done.catch(() => undefined);
    }
  });
});

describe('repos CLI', () => {
  it('adds two alora-plus clones and remove drops the registry row only', async () => {
    const home = tmp('sg-repos-home-');
    const registryFile = path.join(home, 'repos.json');
    const userConfigFile = path.join(home, 'config.json');
    const first = path.join(home, 'clone-a');
    const second = path.join(home, 'clone-b');
    fs.mkdirSync(first, { recursive: true });
    fs.mkdirSync(second, { recursive: true });
    const indexFile = path.join(indexDirForRepo(second), 'index.sqlite');
    fs.mkdirSync(path.dirname(indexFile), { recursive: true });
    fs.writeFileSync(indexFile, 'keep-me');

    const lines: string[] = [];
    await runRepos(
      ['add', '--kind', 'alora-plus', '--path', first, '--kind', 'alora-plus', '--path', second],
      { registryFile, cwd: () => home, isTTY: () => false, log: (line) => lines.push(line) },
    );
    const stored = loadRepoRegistry(registryFile);
    expect(stored.map((row) => row.kind)).toEqual(['alora-plus', 'alora-plus']);
    expect(stored.map((row) => path.basename(row.path)).sort()).toEqual(['clone-a', 'clone-b']);
    expect(JSON.stringify(stored)).not.toContain('mounts');
    expect(fs.existsSync(userConfigFile)).toBe(false);

    lines.length = 0;
    await runRepos(['remove', '--path', second], {
      registryFile,
      cwd: () => home,
      isTTY: () => false,
      log: (line) => lines.push(line),
    });
    expect(loadRepoRegistry(registryFile).map((row) => path.basename(row.path))).toEqual(['clone-a']);
    expect(fs.readFileSync(indexFile, 'utf8')).toBe('keep-me');
    expect(lines.some((line) => line.includes('Index databases were left on disk.'))).toBe(true);
  });
});
