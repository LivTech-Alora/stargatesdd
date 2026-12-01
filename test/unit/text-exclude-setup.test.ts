import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildSetupPrompt,
  defaultSetupConfig,
  parseSetupConfig,
  readSavedSetupConfig,
  savedSetupConfigPath,
  writeSavedSetupConfig,
} from '../../src/adapters/cli/setup-config.js';
import { renderSetupPage, startSetupPageServer } from '../../src/adapters/cli/setup-page.js';
import {
  applyCliExclusions,
  applyTextExcludeEdits,
  exclusionsApi,
  loadSavedExclusions,
  parseTextExcludeFlag,
  probeRepoPath,
  RepoTree,
  TextExcludeSetupError,
} from '../../src/adapters/cli/text-exclude-setup.js';

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const IGNORE = ['node_modules', 'packages', '.git', 'dist', 'build', 'bin', 'obj', '.worktrees', '.StarGate-SDD'];

function write(root: string, rel: string, body = 'x'): void {
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

/** A small repo: src (3 files, 2 levels), docs (2), dist (ignored), obj under src (built in). */
function repo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-exclude-'));
  temps.push(root);
  write(root, 'README.md');
  write(root, 'src/a.cs');
  write(root, 'src/app/b.cs');
  write(root, 'src/app/deep/c.cs');
  write(root, 'src/obj/gen.cs');
  write(root, 'docs/x.md');
  write(root, 'docs/y.md');
  write(root, 'dist/out.js');
  write(root, '.git/HEAD');
  return root;
}

function saveExcludes(root: string, body: unknown): string {
  const file = path.join(root, '.StarGate-SDD', 'text-exclude.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(body));
  return file;
}

function readExcludes(root: string): { pathPrefixes: string[]; sourceHash?: string } {
  return JSON.parse(fs.readFileSync(path.join(root, '.StarGate-SDD', 'text-exclude.json'), 'utf8'));
}

describe('RepoTree (ADR-0066 Phase 1)', () => {
  it('counts files like the index walk and lists locked folders without counting them', () => {
    const root = repo();
    const tree = new RepoTree(root, IGNORE);
    expect(tree.total).toBe(6);
    expect(tree.count('src')).toBe(3);
    expect(tree.count('src/app')).toBe(2);
    expect(tree.count('README.md')).toBe(1);
    expect(tree.count('dist')).toBe(0);
    const top = tree.children('');
    expect(top.map((c) => [c.name, c.files, c.hasChildren, c.locked])).toEqual([
      ['.git', 0, false, true],
      ['dist', 0, false, true],
      ['docs', 2, false, false],
      ['src', 3, true, false],
    ]);
    expect(tree.children('src').map((c) => [c.name, c.locked])).toEqual([
      ['app', false],
      ['obj', true],
    ]);
  });

  it('probeRepoPath tells folder, file, ignored, and missing apart', () => {
    const root = repo();
    expect(probeRepoPath(root, 'src/app', IGNORE)).toBe('dir');
    expect(probeRepoPath(root, 'README.md', IGNORE)).toBe('file');
    expect(probeRepoPath(root, 'dist', IGNORE)).toBe('ignored');
    expect(probeRepoPath(root, 'src/obj/gen.cs', IGNORE)).toBe('ignored');
    expect(probeRepoPath(root, 'nope', IGNORE)).toBe('missing');
  });

  it('loadSavedExclusions splits the saved file', () => {
    const root = repo();
    saveExcludes(root, { pathPrefixes: ['docs', 'src/app/deep', 'src/obj', 'README.md', 'gone'] });
    const saved = loadSavedExclusions(root, IGNORE);
    expect(saved.fileExists).toBe(true);
    expect(saved.inTree).toEqual(['docs']);
    expect(saved.builtinDuplicates).toEqual(['src/obj']);
    expect(saved.hidden.map((h) => h.reason)).toEqual(['deep', 'file', 'missing']);
  });
});

describe('applyTextExcludeEdits (ADR-0066 Phase 2)', () => {
  it('writes sorted, deduplicated entries, keeps sourceHash, and reports the diff', () => {
    const root = repo();
    saveExcludes(root, { pathPrefixes: ['src/obj', 'docs', 'gone'], sourceHash: 'h1' });
    const lines = applyTextExcludeEdits([{ repo: root, pathPrefixes: ['src/app', 'docs', 'Docs', 'gone'] }], [root], IGNORE);
    expect(readExcludes(root)).toEqual({ pathPrefixes: ['docs', 'gone', 'src/app'], sourceHash: 'h1' });
    expect(lines[0]).toMatch(/^Text exclusions \(\+1 excluded, 1 duplicates dropped\):/);
  });

  it('does not touch an unchanged file and creates a missing one', () => {
    const root = repo();
    const file = saveExcludes(root, { pathPrefixes: ['docs', 'src/app'] });
    const before = fs.readFileSync(file, 'utf8');
    expect(applyTextExcludeEdits([{ repo: root, pathPrefixes: ['src/app', 'docs'] }], [root], IGNORE)[0]).toMatch(/unchanged/);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);

    const fresh = repo();
    applyTextExcludeEdits([{ repo: fresh, pathPrefixes: ['docs'] }], [fresh], IGNORE);
    expect(readExcludes(fresh)).toEqual({ pathPrefixes: ['docs'] });
    expect(fs.readFileSync(path.join(fresh, '.StarGate-SDD', '.gitignore'), 'utf8')).toBe('*\n');
  });

  it('refuses a folder that is not in the folders to index', () => {
    const root = repo();
    const other = repo();
    expect(() => applyTextExcludeEdits([{ repo: other, pathPrefixes: ['docs'] }], [root], IGNORE)).toThrow(TextExcludeSetupError);
    expect(fs.existsSync(path.join(other, '.StarGate-SDD', 'text-exclude.json'))).toBe(false);
  });
});

describe('setup flags (ADR-0066 Phase 3)', () => {
  it('parses --text-exclude values', () => {
    expect(parseTextExcludeFlag('C:\\Repo\\x=docs, src\\legacy/')).toEqual({ repo: 'C:\\Repo\\x', prefixes: ['docs', 'src/legacy'] });
    expect(() => parseTextExcludeFlag('docs')).toThrow(/<repo>=/);
    expect(() => parseTextExcludeFlag('C:/x=')).toThrow(/<repo>=/);
  });

  it('adds folders and the .gitignore import without removing saved entries', () => {
    const root = repo();
    saveExcludes(root, { pathPrefixes: ['gone', 'src/obj'] });
    write(root, '.gitignore', 'node_modules/\ndocs/\nmissing/\n');
    const lines = applyCliExclusions(
      { textExclude: [{ repo: root, prefixes: ['src/app', 'a/bin'] }], importGitignore: [root] },
      { cwd: root, allowedRepos: [root] },
      IGNORE,
    );
    expect(readExcludes(root).pathPrefixes).toEqual(['docs', 'gone', 'src/app', 'src/obj']);
    expect(lines[0]).toMatch(/\.gitignore import .*added docs; skipped 1 built in, 1 not on disk/);
    expect(lines[1]).toMatch(/\+2 excluded/);
  });
});

describe('exclusions page API', () => {
  it('answers exclusions, tree, and gitignore routes', () => {
    const root = repo();
    saveExcludes(root, { pathPrefixes: ['docs'] });
    write(root, '.gitignore', 'src/app\n');
    const api = exclusionsApi(IGNORE);
    expect((api('exclusions', { repo: root }) as { inTree: string[] }).inTree).toEqual(['docs']);
    const tree = api('tree', { repo: root, dir: 'src' }) as { total: number; children: { name: string }[]; counts: Record<string, number> };
    expect(tree.total).toBe(7); // the .gitignore above is a file too
    expect(tree.children.map((c) => c.name)).toEqual(['app', 'obj']);
    expect(tree.counts).toEqual({ docs: 2 });
    const gi = api('gitignore', { repo: root, excluded: ['docs'] }) as { added: string[]; counts: Record<string, number> };
    expect(gi.added).toEqual(['src/app']);
    expect(gi.counts).toEqual({ 'src/app': 2 });
    expect(() => api('tree', { repo: 'relative/path' })).toThrow(/absolute/);
    expect(() => api('nope', { repo: root })).toThrow(/Unknown route/);
  });

  it('the setup server serves /api only with the token', async () => {
    const root = repo();
    const page = await startSetupPageServer(
      {
        defaults: defaultSetupConfig(['claude-code']),
        detected: [],
        projectEntries: [],
        appTarget: 'x',
        nodePath: 'node',
        cliMain: 'main.js',
        version: 'v',
        repoRows: [{ kind: 'other-code', path: root }],
        repoRegistryLabel: 'repos.json',
        caseInsensitive: false,
      },
      async () => [],
      { timeoutMs: 10_000, api: exclusionsApi(IGNORE) },
    );
    const url = new URL(page.url);
    const token = url.searchParams.get('t')!;
    const post = (route: string, body: unknown) =>
      fetch(`${url.origin}/api/${route}`, { method: 'POST', body: JSON.stringify(body) });
    expect((await post('tree', { token: 'bad', repo: root })).status).toBe(403);
    const ok = await post('tree', { token, repo: root, dir: '' });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { data: { total: number } }).data.total).toBe(6);
    expect((await post('tree', { token, repo: path.join(root, 'nope') })).status).toBe(400);
    page.close();
    await page.done.catch(() => undefined);
  });
});

describe('setup config textExcludes', () => {
  const base = { clients: ['cursor'], hooks: false, autoIndex: 'off', removeProjectEntries: false };

  it('parses, goes into the prompt, and is never saved for --yes', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-exclude-home-'));
    temps.push(home);
    const config = parseSetupConfig({ ...base, textExcludes: [{ repo: 'C:/Repo/a', pathPrefixes: ['docs'] }] });
    expect(config.textExcludes).toEqual([{ repo: 'C:/Repo/a', pathPrefixes: ['docs'] }]);
    const prompt = buildSetupPrompt(config, { nodePath: 'node', cliMain: 'main.js' });
    expect(prompt).toContain('"textExcludes":[{"repo":"C:/Repo/a","pathPrefixes":["docs"]}]');
    expect(prompt).toContain('Rewrites .StarGate-SDD/text-exclude.json');
    writeSavedSetupConfig(home, config);
    expect(fs.readFileSync(savedSetupConfigPath(home), 'utf8')).not.toContain('textExcludes');
    expect(readSavedSetupConfig(home)?.textExcludes).toBeUndefined();
    expect(() => parseSetupConfig({ ...base, textExcludes: [{ repo: '', pathPrefixes: [] }] })).toThrow(/textExcludes/);
  });

  it('renders the picker, the Apply writes summary, and sends textExcludes', () => {
    const html = renderSetupPage({
      token: 't',
      defaults: defaultSetupConfig(['claude-code']),
      detected: [],
      projectEntries: [],
      appTarget: 'x',
      nodePath: 'node',
      cliMain: 'main.js',
      version: 'v',
      repoRows: [],
      repoRegistryLabel: 'repos.json',
      caseInsensitive: true,
    });
    expect(html).toContain('id="exPane"');
    expect(html).toContain('<h2>Apply writes</h2>');
    expect(html).toContain('config.textExcludes = edits');
    expect(html).toContain('Import from .gitignore');
    expect(html).toContain('saved entries that the built-in list already covers');
    expect(html).toContain('tracked files will be indexed');
    expect(html).not.toMatch(/<\/script>[\s\S]*<\/script>/);
  });
});
