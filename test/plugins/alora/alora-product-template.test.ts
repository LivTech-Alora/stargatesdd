import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultInitPageConfig } from '../../../src/adapters/cli/init-template.js';
import {
  buildAloraInitPageModel,
  buildIndexNowUnits,
  buildStickyExtrasFromRows,
  collectPathsByBasename,
  detectAloraDbLayout,
  formatIndexNowPlan,
  formatTemplateSummary,
  runAloraProductTemplateFlow,
  shouldOfferAloraTemplate,
  type ResolvedTemplatePath,
} from '../../../src/plugins/alora/cli/alora-product-template.js';
import { parseInitArgs, runInit } from '../../../src/adapters/cli/init.js';
import { loadDiscoveryConfig } from '../../../src/domain/discovery-config.js';
import { workspaceConfigPath } from '../../../src/domain/auto-index-policy.js';
import { indexDirForRepo } from '../../../src/domain/config.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'stargate-alora-tpl-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function persistUnderTarget() {
  return (policy: 'off' | 'ask' | 'missing-text', root: string): string => {
    const file = workspaceConfigPath(root);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ autoIndex: policy }), 'utf8');
    return file;
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('shouldOfferAloraTemplate', () => {
  it('offers when target basename is alora-plus', () => {
    expect(shouldOfferAloraTemplate({ target: 'C:/Repo/alora-plus' })).toBe(true);
  });

  it('offers when workspace lists alora-plus', () => {
    const ticket = makeTempDir();
    const plus = path.join(makeTempDir(), 'alora-plus');
    fs.mkdirSync(plus, { recursive: true });
    const ws = path.join(ticket, 't.code-workspace');
    fs.writeFileSync(ws, JSON.stringify({ folders: [{ path: plus }] }), 'utf8');
    expect(shouldOfferAloraTemplate({ target: ticket, workspaceFile: ws })).toBe(true);
  });
});

describe('detectAloraDbLayout', () => {
  it('detects sqlproj and dbo', () => {
    const db = makeTempDir();
    fs.writeFileSync(path.join(db, 'Alora.sqlproj'), '<Project />');
    expect(detectAloraDbLayout(db)).toBe(true);

    const dbo = makeTempDir();
    fs.mkdirSync(path.join(dbo, 'dbo'));
    expect(detectAloraDbLayout(dbo)).toBe(true);

    expect(detectAloraDbLayout(makeTempDir())).toBe(false);
  });
});

describe('runAloraProductTemplateFlow --yes', () => {
  it('requires CORE alora-plus; sticky default companions; classic not sticky; no epic', async () => {
    const base = makeTempDir();
    const plus = path.join(base, 'alora-plus');
    const db = path.join(base, 'aloradatabase');
    const ui = path.join(base, 'alora-plus-ui');
    const docs = path.join(base, 'alora-central-documentation');
    const classic = path.join(base, 'aloraclassic');
    const ticket = path.join(base, 'ALORAMVC-1');
    for (const p of [plus, db, ui, docs, classic, ticket]) fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(db, 'x.sqlproj'), '<Project />');
    fs.mkdirSync(path.join(classic, 'AloraBP'), { recursive: true });
    fs.mkdirSync(path.join(classic, 'AloraDL'), { recursive: true });

    const ws = path.join(ticket, 't.code-workspace');
    fs.writeFileSync(
      ws,
      JSON.stringify({
        folders: [
          { path: '.' },
          { path: plus },
          { path: db },
          { path: ui },
          { path: docs },
          { path: classic },
        ],
      }),
      'utf8',
    );

    const selection = await runAloraProductTemplateFlow({
      target: plus,
      workspaceFile: ws,
      yes: true,
    });

    expect(selection.usedTemplate).toBe(true);
    expect(selection.primaryPath.toLowerCase()).toBe(path.resolve(plus).toLowerCase());
    expect(selection.stickyExtras.map((p) => path.basename(p).toLowerCase()).sort()).toEqual([
      'alora-central-documentation',
      'alora-plus-ui',
      'aloradatabase',
    ]);
    expect(selection.stickyExtras.some((p) => p.toLowerCase().includes('aloramvc'))).toBe(false);
    expect(selection.includeDb).toBe(true); // sqlproj detected
    expect(selection.indexNow).toBe(false);
    expect(selection).not.toHaveProperty('mounts');
    expect(selection.stickyExtras.some((p) => path.basename(p).toLowerCase() === 'aloraclassic')).toBe(
      false,
    );
    expect(selection.autoIndex).toBe('ask');
  });

  it('exclude via missing path drops sticky; optional enable adds sticky', async () => {
    const base = makeTempDir();
    const plus = path.join(base, 'alora-plus');
    const ui = path.join(base, 'alora-plus-ui');
    const api = path.join(base, 'webservice2');
    for (const p of [plus, ui, api]) fs.mkdirSync(p, { recursive: true });

    const selection = await runAloraProductTemplateFlow({
      target: plus,
      explicitExtraRoots: [ui, api],
      yes: true,
      enableOptional: ['webservice2'],
      includeDb: false,
    });

    const bases = selection.stickyExtras.map((p) => path.basename(p).toLowerCase()).sort();
    expect(bases).toEqual(['alora-plus-ui', 'webservice2']);
    expect(selection.includeDb).toBe(false);
  });

  it('connect-repo becomes sticky; classic stays an optional companion', async () => {
    const base = makeTempDir();
    const plus = path.join(base, 'alora-plus');
    const classic = path.join(base, 'aloraclassic');
    const other = path.join(base, 'custom-api');
    for (const p of [plus, classic, other]) fs.mkdirSync(p, { recursive: true });

    const selection = await runAloraProductTemplateFlow({
      target: plus,
      explicitExtraRoots: [classic],
      yes: true,
      connectRepo: other,
      connectLabel: 'custom',
    });

    const bases = selection.stickyExtras.map((p) => path.basename(p).toLowerCase()).sort();
    expect(bases).not.toContain('aloraclassic');
    expect(bases).toContain('custom-api');
    expect(selection.connectAnother.enabled).toBe(true);
  });

  it('page POST of the filled defaults matches --yes for the same flags', async () => {
    const base = makeTempDir();
    const plus = path.join(base, 'alora-plus');
    const db = path.join(base, 'aloradatabase');
    const ui = path.join(base, 'alora-plus-ui');
    const api = path.join(base, 'webservice2');
    const other = path.join(base, 'custom-api');
    for (const p of [plus, db, ui, api, other]) fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(db, 'db.sqlproj'), '<Project />');

    const flags = {
      target: plus,
      explicitExtraRoots: [db, ui, api],
      includeDb: false as const,
      indexNow: true,
      autoIndex: 'missing-text' as const,
      enableOptional: ['webservice2'],
      connectRepo: other,
      connectLabel: 'custom',
    };
    const fromYes = await runAloraProductTemplateFlow({ ...flags, yes: true });
    const posted = defaultInitPageConfig(buildAloraInitPageModel(flags));
    const fromPage = await runAloraProductTemplateFlow({ ...flags, page: posted });

    const names = (paths: string[]) => paths.map((p) => path.basename(p).toLowerCase()).sort();
    expect(fromPage.usedTemplate).toBe(fromYes.usedTemplate);
    expect(fromPage.primaryPath.toLowerCase()).toBe(fromYes.primaryPath.toLowerCase());
    expect(names(fromPage.stickyExtras)).toEqual(names(fromYes.stickyExtras));
    expect(names(fromPage.stickyExtras)).toEqual(['alora-plus-ui', 'aloradatabase', 'custom-api', 'webservice2']);
    expect(fromPage.includeDb).toBe(fromYes.includeDb);
    expect(fromPage.includeDb).toBe(false);
    expect(fromPage.indexNow).toBe(fromYes.indexNow);
    expect(fromPage.indexNow).toBe(true);
    expect(fromPage.autoIndex).toBe(fromYes.autoIndex);
    expect(fromPage.connectAnother).toEqual(fromYes.connectAnother);
    expect(fromPage.stickyExtras.some((p) => path.basename(p).toLowerCase() === 'aloraclassic')).toBe(false);
  });

  it('page POST can exclude a companion and opt classic in; --yes cannot', async () => {
    const base = makeTempDir();
    const plus = path.join(base, 'alora-plus');
    const db = path.join(base, 'aloradatabase');
    const ui = path.join(base, 'alora-plus-ui');
    const classic = path.join(base, 'aloraclassic');
    for (const p of [plus, db, ui, classic]) fs.mkdirSync(p, { recursive: true });

    const flags = { target: plus, explicitExtraRoots: [db, ui, classic] };
    const fromYes = await runAloraProductTemplateFlow({ ...flags, yes: true });
    expect(fromYes.stickyExtras.map((p) => path.basename(p).toLowerCase())).not.toContain('aloraclassic');

    const model = buildAloraInitPageModel(flags);
    expect(model.templateOffered).toBe(true);
    expect(model.rows.map((r) => r.key)).toEqual(
      expect.arrayContaining(['alora-plus', 'aloradatabase', 'aloraclassic', 'webservice2']),
    );
    expect(model.classicSticky).toBe(false);
    const posted = defaultInitPageConfig(model);
    const selection = await runAloraProductTemplateFlow({
      ...flags,
      page: {
        ...posted,
        classicSticky: true,
        rows: posted.rows.map((row) => (row.key === 'aloradatabase' ? { ...row, exclude: true } : row)),
      },
    });
    const names = selection.stickyExtras.map((p) => path.basename(p).toLowerCase()).sort();
    expect(names).toEqual(['alora-plus-ui', 'aloraclassic']);
    expect(selection.rows.every((r) => !/aloramvc|epic/i.test(r.key))).toBe(true);
  });

  it('ignores empty extra rows and rejects a missing extra directory', async () => {
    const base = makeTempDir();
    const plus = path.join(base, 'alora-plus');
    const extra = path.join(base, 'notes-repo');
    const second = path.join(base, 'second-repo');
    fs.mkdirSync(plus, { recursive: true });
    fs.mkdirSync(extra, { recursive: true });
    fs.mkdirSync(second, { recursive: true });
    const flags = { target: plus };
    const posted = defaultInitPageConfig(buildAloraInitPageModel(flags));
    const selection = await runAloraProductTemplateFlow({
      ...flags,
      page: { ...posted, extraPaths: ['', '   ', extra, second] },
    });
    expect(selection.stickyExtras.map((p) => path.basename(p).toLowerCase()).sort()).toEqual([
      'notes-repo',
      'second-repo',
    ]);
    expect(buildIndexNowUnits(selection).map((unit) => unit.key).sort()).toEqual([
      'alora-plus',
      'notes-repo',
      'second-repo',
    ]);

    const missing = path.join(base, 'missing-repo');
    await expect(
      runAloraProductTemplateFlow({
        ...flags,
        page: { ...posted, extraPaths: [missing] },
      }),
    ).rejects.toThrow(/Extra directory does not exist/);
  });
});

describe('buildIndexNowUnits / sticky helpers', () => {
  it('includes db specialistIds only when includeDb', () => {
    const rows: ResolvedTemplatePath[] = [
      {
        key: 'alora-plus',
        path: 'C:/Repo/alora-plus',
        fromDisk: true,
        sticky: true,
        enabled: true,
        optional: false,
      },
      {
        key: 'aloradatabase',
        path: 'C:/Repo/aloradatabase',
        fromDisk: true,
        sticky: true,
        enabled: true,
        optional: false,
      },
    ];
    const withDb = buildIndexNowUnits({
      templateId: 'alora-product-v1',
      usedTemplate: true,
      primaryPath: 'C:/Repo/alora-plus',
      stickyExtras: buildStickyExtrasFromRows(rows, { enabled: false }),
      includeDb: true,
      indexNow: true,
      autoIndex: 'ask',
      watchEnabled: true,
      connectAnother: { enabled: false },
      rows,
    });
    expect(withDb.find((u) => u.key === 'aloradatabase')?.specialistIds).toEqual([
      'code',
      'text',
      'db',
    ]);
  });

  it('notes alora-plus-ui as code+text without a ui specialist', () => {
    const rows: ResolvedTemplatePath[] = [
      {
        key: 'alora-plus',
        path: 'C:/Repo/alora-plus',
        fromDisk: true,
        sticky: true,
        enabled: true,
        optional: false,
      },
      {
        key: 'alora-plus-ui',
        path: 'C:/Repo/alora-plus-ui',
        fromDisk: true,
        sticky: true,
        enabled: true,
        optional: false,
      },
    ];
    const units = buildIndexNowUnits({
      templateId: 'alora-product-v1',
      usedTemplate: true,
      primaryPath: 'C:/Repo/alora-plus',
      stickyExtras: buildStickyExtrasFromRows(rows, { enabled: false }),
      includeDb: false,
      indexNow: true,
      autoIndex: 'ask',
      watchEnabled: true,
      connectAnother: { enabled: false },
      rows,
    });
    const ui = units.find((u) => u.key === 'alora-plus-ui');
    expect(ui?.specialistIds).toBeUndefined();
    expect(ui?.note).toMatch(/code\+text/i);
    expect(ui?.note).toMatch(/no dedicated ui specialist/i);

    const plan = formatIndexNowPlan(units).join('\n');
    expect(plan).toMatch(/alora-plus-ui.*code\+text/i);
    expect(plan).not.toMatch(/specialistIds:\s*ui\b/);
  });

  it('adds extra directories once and disambiguates a repeated id', () => {
    const rows: ResolvedTemplatePath[] = [
      {
        key: 'alora-plus',
        path: 'C:/Repo/alora-plus',
        fromDisk: true,
        sticky: true,
        enabled: true,
        optional: false,
      },
    ];
    const units = buildIndexNowUnits({
      templateId: 'alora-product-v1',
      usedTemplate: true,
      primaryPath: 'C:/Repo/alora-plus',
      stickyExtras: [],
      includeDb: false,
      indexNow: false,
      autoIndex: 'ask',
      watchEnabled: true,
      connectAnother: { enabled: false },
      extraDirectories: ['C:/Repo/alora-plus', 'C:/Repo/other/alora-plus', 'C:/Repo/notes', ''],
      rows,
    });
    expect(units.map((unit) => unit.key)).toEqual(['alora-plus', 'alora-plus-2', 'notes']);
  });
});

describe('formatTemplateSummary', () => {
  it('mentions VS Code + Claude Code defaults and ui code+text note', () => {
    const lines = formatTemplateSummary([
      {
        key: 'alora-plus',
        path: 'C:/Repo/alora-plus',
        fromDisk: true,
        sticky: true,
        enabled: true,
        optional: false,
      },
    ]);
    const text = lines.join('\n');
    expect(text).toMatch(/VS Code \+ Claude Code/i);
    expect(text).toMatch(/alora-plus-ui indexes as code\+text/i);
    expect(text).toMatch(/no dedicated ui specialist/i);
    expect(text).not.toMatch(/mounts\.json|AloraBP|Classic mounts/i);
  });
});

describe('init ADR-0048 flags + integration (ADR-0057)', () => {
  it('parses template flags', () => {
    const cwd = path.resolve('/tmp/project');
    const parsed = parseInitArgs(
      [
        '--yes',
        '--template',
        'alora',
        '--include-db',
        '--index-now',
        '--enable-optional',
        'webservice2,oasiscalculator',
        '--connect-repo',
        'C:/Repo/other',
        '--connect-label',
        'other',
        '--target',
        'C:/Repo/alora-plus',
      ],
      { cwd: () => cwd, gitToplevel: () => undefined },
    );
    expect(parsed).toMatchObject({
      yes: true,
      template: 'alora',
      includeDb: true,
      indexNow: true,
      enableOptional: ['webservice2', 'oasiscalculator'],
      connectLabel: 'other',
    });
  });

  it('init --yes writes a relative discovery.json for the epic and can index-now via dep', async () => {
    const ticket = makeTempDir();
    const plus = path.join(ticket, 'alora-plus');
    const db = path.join(ticket, 'aloradatabase');
    const ui = path.join(ticket, 'alora-plus-ui');
    for (const p of [plus, db, ui]) fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(db, 'db.sqlproj'), '<Project />');
    const ws = path.join(ticket, 'ALORAMVC.code-workspace');
    fs.writeFileSync(
      ws,
      JSON.stringify({
        folders: [{ path: '.' }, { path: 'alora-plus' }, { path: 'aloradatabase' }, { path: 'alora-plus-ui' }],
      }),
      'utf8',
    );

    const indexed: string[] = [];
    const written = await runInit(
      ['--yes', '--target', plus, '--workspace', ws, '--index-now', '--include-db'],
      {
        isTTY: () => false,
        log: () => undefined,
        persistAutoIndex: persistUnderTarget(),
        runIndexNow: async (units) => {
          for (const u of units) indexed.push(`${u.key}:${(u.specialistIds ?? []).join(',')}`);
          return units.map((u) => ({ path: u.path, key: u.key, ok: true, durationMs: 1 }));
        },
      },
    );

    const file = path.join(ticket, '.StarGate-SDD', 'discovery.json');
    expect(written.map((w) => path.resolve(w))).toContain(path.resolve(file));
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      units: Array<{ id: string; path: string; specialists: string[]; codeProfile?: string }>;
    };
    expect(raw.units.map((u) => u.path)).toEqual(
      expect.arrayContaining(['alora-plus', 'aloradatabase', 'alora-plus-ui']),
    );
    expect(raw.units.every((u) => !path.isAbsolute(u.path))).toBe(true);
    expect(raw.units.find((u) => u.id === 'alora-plus')?.codeProfile).toBe('alora');
    expect(raw.units.find((u) => u.id === 'aloradatabase')?.specialists).toEqual(['code', 'text', 'db']);
    expect(raw.units.some((u) => u.path === '.')).toBe(false);
    expect(raw.units.every((u) => !('mounts' in u))).toBe(true);
    expect(fs.existsSync(path.join(indexDirForRepo(plus), 'mounts.json'))).toBe(false);

    const loaded = loadDiscoveryConfig({ cwd: path.join(plus) });
    expect(loaded.status).toBe('resolved');

    expect(indexed.some((s) => s.startsWith('aloradatabase:code,text,db'))).toBe(true);
    expect(indexed.some((s) => s.startsWith('alora-plus:'))).toBe(true);
  });
});

describe('collectPathsByBasename', () => {
  it('maps workspace folders by basename', () => {
    const ticket = makeTempDir();
    const plus = path.join(makeTempDir(), 'alora-plus');
    fs.mkdirSync(plus, { recursive: true });
    const ws = path.join(ticket, 't.code-workspace');
    fs.writeFileSync(ws, JSON.stringify({ folders: [{ path: plus }] }), 'utf8');
    const map = collectPathsByBasename({ target: plus, workspaceFile: ws });
    expect(map.get('alora-plus')?.toLowerCase()).toBe(path.resolve(plus).toLowerCase());
  });
});
