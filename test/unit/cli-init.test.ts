import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDiscoveryDocument,
  discoveryRelativePath,
} from '../../src/adapters/cli/discovery-setup.js';
import {
  InitError,
  parseInitArgs,
  runInit,
  shouldSeedDefaults,
  unitsFromCompanions,
} from '../../src/adapters/cli/init.js';
import {
  defaultInitPageConfig,
  parseInitPageConfig,
  renderInitPage,
  startInitPageServer,
} from '../../src/adapters/cli/setup-page.js';
import { resolveRepoCodeProfile } from '../../src/domain/code-profile.js';
import { createPluginRegistry } from '../../src/plugins/registry.js';
import { discoveryConfigPath, loadDiscoveryConfig } from '../../src/domain/discovery-config.js';
import { indexDirForRepo } from '../../src/domain/config.js';

const temps: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const quiet = () => undefined;
const noPolicy = () => 'policy.json';
const HASH = 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('parseInitArgs (ADR-0057 repo scope)', () => {
  it('defaults the target to the git toplevel of the cwd', () => {
    const args = parseInitArgs([], {
      cwd: () => 'C:/Repo/alora-plus/src',
      gitToplevel: () => path.resolve('C:/Repo/alora-plus'),
    });
    expect(args.target).toBe(path.resolve('C:/Repo/alora-plus'));
    expect(args.autoIndex).toBe('ask');
  });

  it('rejects MCP-registration flags with a pointer to setup', () => {
    expect(() => parseInitArgs(['--global'], { cwd: () => 'C:/x', gitToplevel: () => undefined })).toThrow(
      /setup/,
    );
    expect(() => parseInitArgs(['--client', 'vscode'], { cwd: () => 'C:/x', gitToplevel: () => undefined })).toThrow(
      InitError,
    );
  });
});

describe('shouldSeedDefaults', () => {
  it('defaults ON when workspace or extra-roots present', () => {
    expect(shouldSeedDefaults({ workspaceFile: 'a.code-workspace' })).toBe(true);
    expect(shouldSeedDefaults({ extraRoots: ['C:/Repo/aloradatabase'] })).toBe(true);
    expect(shouldSeedDefaults({})).toBe(false);
  });

  it('honors explicit --seed-defaults / --no-seed-defaults', () => {
    expect(shouldSeedDefaults({ seedDefaults: true })).toBe(true);
    expect(
      shouldSeedDefaults({
        seedDefaults: false,
        workspaceFile: 'a.code-workspace',
      }),
    ).toBe(false);
  });
});

describe('discovery.json generation', () => {
  it('writes paths relative to the epic, absolute only across drives', () => {
    expect(discoveryRelativePath('C:/epic', 'C:/epic/alora-plus')).toBe('alora-plus');
    expect(discoveryRelativePath('C:/epic/alora-plus', 'C:/epic/aloradatabase')).toBe('../aloradatabase');
    expect(discoveryRelativePath('C:/epic', 'C:/epic')).toBe('.');
    if (process.platform === 'win32') {
      expect(discoveryRelativePath('C:/epic', 'D:/other/repo')).toBe('D:/other/repo');
    }
    const folderProfile = (p: string) => (p.endsWith('app') ? 'demo' : undefined);
    const doc = buildDiscoveryDocument('C:/epic', unitsFromCompanions('C:/epic/app', ['C:/epic/db'], folderProfile));
    expect(doc.units).toEqual([
      { id: 'app', path: 'app', specialists: ['code', 'text'], codeProfile: 'demo' },
      { id: 'db', path: 'db', specialists: ['code', 'text'] },
    ]);
    expect(String(doc.inputHash)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

describe('runInit', () => {
  it('single repo: no discovery.json, writes policy and gitignore excludes only', async () => {
    const repo = tmp('sg-init-single-');
    fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules/\nbin/\n');
    const written = await runInit(['--yes', '--target', repo, '--no-template'], {
      isTTY: () => false,
      log: quiet,
      persistAutoIndex: noPolicy,
    });
    expect(fs.existsSync(discoveryConfigPath(repo))).toBe(false);
    expect(written).toContain('policy.json');
  });

  it('--extra-roots writes a relative contract the cwd walk resolves from a clone', async () => {
    const epic = tmp('sg-init-epic-');
    const primary = path.join(epic, 'app');
    const companion = path.join(epic, 'db');
    fs.mkdirSync(primary);
    fs.mkdirSync(companion);
    await runInit(['--yes', '--target', primary, '--extra-roots', companion, '--no-template'], {
      isTTY: () => false,
      log: quiet,
      persistAutoIndex: noPolicy,
    });
    const file = discoveryConfigPath(primary);
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(raw.units.map((u: { path: string }) => u.path)).toEqual(['.', '../db']);

    // Clone the whole epic folder: the copy resolves its own siblings.
    const clone = tmp('sg-init-clone-');
    fs.cpSync(epic, clone, { recursive: true });
    const loaded = loadDiscoveryConfig({ cwd: path.join(clone, 'app') });
    expect(loaded.status).toBe('resolved');
    if (loaded.status !== 'resolved') return;
    expect(loaded.config.units.map((u) => path.resolve(u.path))).toEqual([
      path.join(clone, 'app'),
      path.join(clone, 'db'),
    ]);
  });

  it('existing contract: ignores leftover units[].mounts and never rewrites discovery.json', async () => {
    const epic = tmp('sg-init-existing-');
    const plus = path.join(epic, 'alora-plus');
    const bp = path.join(epic, 'classic', 'AloraBP');
    fs.mkdirSync(plus, { recursive: true });
    fs.mkdirSync(bp, { recursive: true });
    const file = discoveryConfigPath(epic);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = JSON.stringify({
      schemaVersion: 1,
      inputHash: HASH,
      units: [
        {
          id: 'alora-plus',
          path: 'alora-plus',
          specialists: ['code', 'text'],
          codeProfile: 'alora',
          mounts: [{ id: 'AloraBP', path: 'classic/AloraBP' }],
        },
      ],
    });
    fs.writeFileSync(file, body);
    await runInit(['--yes', '--target', plus], { isTTY: () => false, log: quiet, persistAutoIndex: noPolicy });
    expect(fs.readFileSync(file, 'utf8')).toBe(body);
    expect(fs.existsSync(path.join(indexDirForRepo(plus), 'mounts.json'))).toBe(false);
  });

  it('rejects removed mount flags', () => {
    expect(() => parseInitArgs(['--mounts'], { cwd: () => process.cwd(), gitToplevel: () => undefined })).toThrow(
      /Unknown init flag: --mounts/,
    );
    expect(() => parseInitArgs(['--no-mounts'], { cwd: () => process.cwd(), gitToplevel: () => undefined })).toThrow(
      /Unknown init flag: --no-mounts/,
    );
    expect(() =>
      parseInitArgs(['--classic-sticky'], { cwd: () => process.cwd(), gitToplevel: () => undefined }),
    ).toThrow(/Unknown init flag: --classic-sticky/);
  });
});

describe('runInit templates (ADR-0058)', () => {
  it('rejects --template for a template no enabled plugin provides', async () => {
    const repo = tmp('sg-init-tpl-');
    await expect(
      runInit(['--yes', '--target', repo, '--template', 'alora'], {
        isTTY: () => false,
        log: quiet,
        persistAutoIndex: noPolicy,
        plugins: createPluginRegistry([]),
      }),
    ).rejects.toThrow(/template 'alora' is not available.*plugins enable alora/);
  });
});

describe('init page (ADR-0062)', () => {
  const ticketModel = {
    templateOffered: true,
    rows: [
      {
        key: 'alora-plus',
        path: 'C:/Repo/alora-plus',
        placeholder: 'C:\\Repo\\alora-plus',
        group: 'core' as const,
        enabled: true,
        required: true,
      },
      {
        key: 'aloraclassic',
        path: '',
        placeholder: 'C:\\Repo\\aloraclassic',
        group: 'companion' as const,
        enabled: false,
        required: false,
        stickyControl: true,
      },
      {
        key: 'webservice2',
        path: '',
        placeholder: '<map local path>',
        group: 'optional' as const,
        enabled: false,
        required: false,
        roleLabel: '.NET Web Services API',
      },
    ],
    includeDb: true,
    includeDbDetected: true,
    indexNow: false,
    autoIndex: 'ask' as const,
    connectEnabled: false,
    connectPath: '',
    connectLabel: '',
    classicSticky: false,
  };

  it('renders the ticket contract and serves one Apply', async () => {
    const html = renderInitPage({ ...ticketModel, token: 'tok-init' });
    expect(html).toContain('Alora product template');
    expect(html).toContain('aloraclassic');
    expect(html).toContain('Include db');
    expect(html).toContain('Index now');
    expect(html).toContain('Connect another repo');
    expect(html).toContain('missing-text');
    expect(html).toContain('tok-init');
    expect(html).toContain('does not write MCP config or mounts.json');
    expect(html).toContain('Extra directories');
    expect(html).toContain('id="add-extra">Add</button>');
    expect(html).toContain('/pick-folder');
    expect(html).toContain('Remove');
    expect(html.match(/>Browse<\/button>/g)?.length).toBe(4);
    expect(html).not.toContain('Copy prompt');
    expect(html).not.toContain('MCP clients');
    expect(defaultInitPageConfig(ticketModel).extraPaths).toEqual([]);

    const applied: unknown[] = [];
    const page = await startInitPageServer(
      ticketModel,
      async (config) => {
        applied.push(config);
        return ['Wrote discovery.json'];
      },
      { timeoutMs: 10_000 },
    );
    const url = new URL(page.url);
    const token = url.searchParams.get('t')!;
    expect((await fetch(`${url.origin}/?t=wrong`)).status).toBe(403);
    expect((await fetch(page.url)).status).toBe(200);
    const bad = await fetch(`${url.origin}/apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, config: { useTemplate: true } }),
    });
    expect(bad.status).toBe(400);
    const ok = await fetch(`${url.origin}/apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, config: defaultInitPageConfig(ticketModel) }),
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, log: ['Wrote discovery.json'] });
    await page.done;
    expect(applied).toEqual([defaultInitPageConfig(ticketModel)]);
  });

  it('omits directory buttons when no template is offered', () => {
    const html = renderInitPage({ ...ticketModel, templateOffered: false, token: 'tok' });
    expect(html).not.toContain('>Browse</button>');
    expect(html).not.toContain('id="add-extra"');
    expect(html).toContain('Auto-index policy');
  });

  it('keeps extraPaths optional on the posted config and preserves blank entries for Apply to ignore', () => {
    const { extraPaths: _ignored, ...withoutExtras } = defaultInitPageConfig(ticketModel);
    expect(parseInitPageConfig(withoutExtras).extraPaths).toEqual([]);
    expect(parseInitPageConfig({ ...withoutExtras, extraPaths: ['', 'C:/Repo/notes'] }).extraPaths).toEqual([
      '',
      'C:/Repo/notes',
    ]);
  });

  it('pick-folder requires the page token and maps the injected picker', async () => {
    let calls = 0;
    const page = await startInitPageServer(
      ticketModel,
      async () => ['not-used'],
      {
        timeoutMs: 10_000,
        pickFolder: async (request) => {
          calls += 1;
          if (request.initialPath === 'C:/Repo/start') return { cancelled: false, path: 'C:\\Repo\\picked' };
          return { cancelled: true };
        },
      },
    );
    try {
      const url = new URL(page.url);
      expect(url.hostname).toBe('127.0.0.1');
      const token = url.searchParams.get('t')!;
      const denied = await fetch(`${url.origin}/pick-folder`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'nope', initialPath: 'C:/Repo/start' }),
      });
      expect(denied.status).toBe(403);
      expect(await denied.json()).toEqual({ ok: false, error: 'Invalid token' });
      expect(calls).toBe(0);

      const bad = await fetch(`${url.origin}/pick-folder`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{',
      });
      expect(bad.status).toBe(400);
      expect(calls).toBe(0);

      const picked = await fetch(`${url.origin}/pick-folder`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, initialPath: 'C:/Repo/start' }),
      });
      expect(picked.status).toBe(200);
      expect(await picked.json()).toEqual({ ok: true, path: 'C:\\Repo\\picked' });

      const cancelled = await fetch(`${url.origin}/pick-folder`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, initialPath: 'C:/Repo/a\ncalc.exe' }),
      });
      expect(cancelled.status).toBe(200);
      expect(await cancelled.json()).toEqual({ ok: true, cancelled: true });
      expect(calls).toBe(2);
    } finally {
      page.close();
      await page.done.catch(() => undefined);
    }
  });

  it('queues a second folder pick instead of answering 409', async () => {
    let release: (result: { cancelled: false; path: string }) => void = () => undefined;
    const gate = new Promise<{ cancelled: false; path: string }>((resolve) => {
      release = resolve;
    });
    let started: () => void = () => undefined;
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve;
    });
    let calls = 0;
    const page = await startInitPageServer(
      ticketModel,
      async () => ['not-used'],
      {
        timeoutMs: 10_000,
        pickFolder: () => {
          calls += 1;
          if (calls === 1) {
            started();
            return gate;
          }
          return Promise.resolve({ cancelled: false, path: 'C:\\Repo\\second' });
        },
      },
    );
    try {
      const url = new URL(page.url);
      const token = url.searchParams.get('t')!;
      const first = fetch(`${url.origin}/pick-folder`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, initialPath: 'C:/Repo/start' }),
      });
      await startedPromise;
      let secondStatus: number | undefined;
      const second = fetch(`${url.origin}/pick-folder`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      }).then(async (res) => {
        secondStatus = res.status;
        return res.json();
      });
      const early = await Promise.race([
        second.then(() => 'settled'),
        new Promise<string>((resolve) => setTimeout(() => resolve('pending'), 40)),
      ]);
      expect(early).toBe('pending');
      expect(secondStatus).toBeUndefined();
      release({ cancelled: false, path: 'C:\\Repo\\picked' });
      expect(await (await first).json()).toEqual({ ok: true, path: 'C:\\Repo\\picked' });
      expect(await second).toEqual({ ok: true, path: 'C:\\Repo\\second' });
      expect(secondStatus).toBe(200);
      expect(calls).toBe(2);
    } finally {
      page.close();
      await page.done.catch(() => undefined);
    }
  });

  it('serves repeated folder picks before Apply and does not use 409 for a picker failure', async () => {
    let calls = 0;
    const applied: unknown[] = [];
    const page = await startInitPageServer(
      ticketModel,
      async (config) => {
        applied.push(config);
        return ['Wrote discovery.json'];
      },
      {
        timeoutMs: 10_000,
        pickFolder: async () => {
          calls += 1;
          if (calls === 3) throw new Error('dialog unavailable');
          return { cancelled: false, path: `C:\\Repo\\pick-${calls}` };
        },
      },
    );
    try {
      const url = new URL(page.url);
      const token = url.searchParams.get('t')!;
      const postPick = (initialPath: string) =>
        fetch(`${url.origin}/pick-folder`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token, initialPath }),
        });

      const first = await postPick('C:/Repo/a');
      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({ ok: true, path: 'C:\\Repo\\pick-1' });

      const second = await postPick('C:/Repo/b');
      expect(second.status).toBe(200);
      expect(await second.json()).toEqual({ ok: true, path: 'C:\\Repo\\pick-2' });

      const failed = await postPick('C:/Repo/c');
      expect(failed.status).not.toBe(409);
      expect(failed.status).toBe(500);
      expect(await failed.json()).toEqual({ ok: false, error: 'dialog unavailable' });

      const ok = await fetch(`${url.origin}/apply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, config: defaultInitPageConfig(ticketModel) }),
      });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ ok: true, log: ['Wrote discovery.json'] });
      await page.done;
      expect(applied).toHaveLength(1);
      expect(calls).toBe(3);
    } finally {
      page.close();
      await page.done.catch(() => undefined);
    }
  });

  it('writes an added extra directory into discovery.json and ignores an empty row', async () => {
    const ticket = tmp('sg-init-extra-');
    const plus = path.join(ticket, 'alora-plus');
    const extra = path.join(ticket, 'notes-repo');
    fs.mkdirSync(plus, { recursive: true });
    fs.mkdirSync(extra, { recursive: true });
    const ws = path.join(ticket, 't.code-workspace');
    fs.writeFileSync(ws, JSON.stringify({ folders: [{ path: '.' }, { path: 'alora-plus' }] }));

    await runInit(['--target', plus, '--workspace', ws], {
      isTTY: () => true,
      log: quiet,
      persistAutoIndex: () => 'policy.json',
      runInitPage: async (ctx) => {
        const config = defaultInitPageConfig(ctx.model);
        await ctx.apply({ ...config, extraPaths: ['', extra] });
      },
    });

    const file = path.join(ticket, '.StarGate-SDD', 'discovery.json');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      units: Array<{ id: string; path: string; mounts?: unknown }>;
    };
    expect(raw.units.map((unit) => unit.id).sort()).toEqual(['alora-plus', 'notes-repo']);
    expect(raw.units.find((unit) => unit.id === 'notes-repo')?.path).toBe('notes-repo');
    expect(raw.units.every((unit) => !('mounts' in unit))).toBe(true);
    expect(fs.existsSync(path.join(ticket, '.mcp.json'))).toBe(false);
    expect(fs.existsSync(path.join(indexDirForRepo(extra), 'mounts.json'))).toBe(false);
  });

  it('interactive init applies the page and --yes does not open it', async () => {
    const ticket = tmp('sg-init-page-');
    const plus = path.join(ticket, 'alora-plus');
    const db = path.join(ticket, 'aloradatabase');
    fs.mkdirSync(plus, { recursive: true });
    fs.mkdirSync(db, { recursive: true });
    fs.writeFileSync(path.join(db, 'db.sqlproj'), '<Project />');
    const ws = path.join(ticket, 't.code-workspace');
    fs.writeFileSync(
      ws,
      JSON.stringify({ folders: [{ path: '.' }, { path: 'alora-plus' }, { path: 'aloradatabase' }] }),
    );

    let opened = 0;
    await runInit(['--target', plus, '--workspace', ws], {
      isTTY: () => true,
      log: quiet,
      persistAutoIndex: () => 'policy.json',
      runInitPage: async (ctx) => {
        opened += 1;
        expect(ctx.model.templateOffered).toBe(true);
        expect(ctx.model.classicSticky).toBe(false);
        expect(ctx.model.rows.some((row) => row.key === 'alora-plus' && row.path.length > 0)).toBe(true);
        expect(ctx.model.rows.some((row) => row.key === 'aloraclassic')).toBe(true);
        expect(ctx.model.includeDb).toBe(true);
        const lines = await ctx.apply(defaultInitPageConfig(ctx.model));
        expect(lines.some((line) => line.includes('discovery.json'))).toBe(true);
      },
    });
    expect(opened).toBe(1);

    const file = path.join(ticket, '.StarGate-SDD', 'discovery.json');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      units: Array<{ id: string; path: string; specialists: string[]; mounts?: unknown }>;
    };
    expect(raw.units.map((unit) => unit.id)).toEqual(expect.arrayContaining(['alora-plus', 'aloradatabase']));
    expect(raw.units.some((unit) => unit.id === 'aloraclassic')).toBe(false);
    expect(raw.units.find((unit) => unit.id === 'aloradatabase')?.specialists).toEqual(['code', 'text', 'db']);
    expect(raw.units.every((unit) => !('mounts' in unit))).toBe(true);
    expect(raw.units.some((unit) => unit.path === '.')).toBe(false);
    expect(fs.existsSync(path.join(indexDirForRepo(plus), 'mounts.json'))).toBe(false);
    expect(fs.existsSync(path.join(ticket, '.mcp.json'))).toBe(false);
    const before = fs.readFileSync(file, 'utf8');

    opened = 0;
    await runInit(['--yes', '--target', plus, '--workspace', ws], {
      isTTY: () => true,
      log: quiet,
      persistAutoIndex: () => 'policy.json',
      runInitPage: async () => {
        opened += 1;
      },
    });
    expect(opened).toBe(0);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);

    const plain = tmp('sg-init-notty-');
    await runInit(['--target', plain, '--no-template'], {
      isTTY: () => false,
      log: quiet,
      persistAutoIndex: () => 'policy.json',
      runInitPage: async () => {
        opened += 1;
      },
    });
    expect(opened).toBe(0);
  });
});

describe('resolveRepoCodeProfile (ADR-0057 per-repo profile)', () => {
  it('reads the declaring unit, else the plugin folder hint, else none', () => {
    const resolved = {
      status: 'resolved' as const,
      path: 'C:/epic/.StarGate-SDD/discovery.json',
      epicRoot: 'C:/epic',
      config: {
        schemaVersion: 1 as const,
        inputHash: HASH,
        units: [{ id: 'plus', path: 'C:/epic/plus-renamed', specialists: ['code' as const], codeProfile: 'alora' }],
      },
    };
    expect(resolveRepoCodeProfile('C:/epic/plus-renamed', { loadDiscovery: () => resolved })).toBe('alora');
    const absent = () => ({ status: 'absent' as const });
    const folderProfile = (p: string) => (p.endsWith('special') ? 'demo' : undefined);
    expect(resolveRepoCodeProfile('C:/Repo/special', { loadDiscovery: absent, folderProfile })).toBe('demo');
    expect(resolveRepoCodeProfile('C:/Repo/other', { loadDiscovery: absent, folderProfile })).toBeUndefined();
    expect(resolveRepoCodeProfile('C:/Repo/special', { loadDiscovery: absent })).toBeUndefined();
  });
});
