import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildIndexNowUnits,
  buildStickyExtrasFromRows,
  collectPathsByBasename,
  detectAloraDbLayout,
  formatIndexNowPlan,
  formatTemplateSummary,
  isForbiddenPlusMountPath,
  runAloraProductTemplateFlow,
  shouldOfferAloraTemplate,
  suggestClassicMountPaths,
  writeAloraClassicMountsJson,
  type ResolvedTemplatePath,
} from '../../src/adapters/cli/alora-product-template.js';
import { parseInitArgs, runInit } from '../../src/adapters/cli/init.js';
import { loadDiscoveryConfig } from '../../src/domain/discovery-config.js';
import { workspaceConfigPath } from '../../src/domain/auto-index-policy.js';
import { mountsConfigPath } from '../../src/domain/config.js';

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

  it('honors --no-alora-template force off', () => {
    expect(shouldOfferAloraTemplate({ target: 'C:/Repo/alora-plus', force: false })).toBe(false);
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

describe('detectAloraDbLayout / mounts guards', () => {
  it('detects sqlproj and dbo', () => {
    const db = makeTempDir();
    fs.writeFileSync(path.join(db, 'Alora.sqlproj'), '<Project />');
    expect(detectAloraDbLayout(db)).toBe(true);

    const dbo = makeTempDir();
    fs.mkdirSync(path.join(dbo, 'dbo'));
    expect(detectAloraDbLayout(dbo)).toBe(true);

    expect(detectAloraDbLayout(makeTempDir())).toBe(false);
  });

  it('forbids aloradatabase/dbo as plus mounts', () => {
    expect(isForbiddenPlusMountPath('C:/Repo/aloradatabase')).toBe(true);
    expect(isForbiddenPlusMountPath('C:/Repo/aloradatabase/dbo')).toBe(true);
    expect(isForbiddenPlusMountPath('C:/Repo/aloraclassic/AloraBP')).toBe(false);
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
    expect(selection.mounts.enabled).toBe(true);
    expect(selection.mounts.aloraBp?.toLowerCase()).toContain('alorabp');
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
      mounts: false,
    });

    const bases = selection.stickyExtras.map((p) => path.basename(p).toLowerCase()).sort();
    expect(bases).toEqual(['alora-plus-ui', 'webservice2']);
    expect(selection.includeDb).toBe(false);
  });

  it('connect-repo becomes sticky; classic-sticky opts in classic', async () => {
    const base = makeTempDir();
    const plus = path.join(base, 'alora-plus');
    const classic = path.join(base, 'aloraclassic');
    const other = path.join(base, 'custom-api');
    for (const p of [plus, classic, other]) fs.mkdirSync(p, { recursive: true });

    const selection = await runAloraProductTemplateFlow({
      target: plus,
      explicitExtraRoots: [classic],
      yes: true,
      classicSticky: true,
      connectRepo: other,
      connectLabel: 'custom',
      mounts: false,
    });

    const bases = selection.stickyExtras.map((p) => path.basename(p).toLowerCase()).sort();
    expect(bases).toContain('aloraclassic');
    expect(bases).toContain('custom-api');
    expect(selection.connectAnother.enabled).toBe(true);
  });

  it('interactive remap can exclude companion and skip epic', async () => {
    const base = makeTempDir();
    const plus = path.join(base, 'alora-plus');
    const db = path.join(base, 'aloradatabase');
    const ui = path.join(base, 'alora-plus-ui');
    for (const p of [plus, db, ui]) fs.mkdirSync(p, { recursive: true });

    const answers = [
      'Y', // continue template
      '', // keep plus
      '-', // exclude db
      '', // keep ui
      '-', // exclude docs (missing)
      '-', // exclude classic
      'n', // opt webservice2
      'n', // gateway
      'n', // orchestrator
      'n', // oasis
      'n', // connect
      'n', // mounts
      'n', // index-now
      'ask', // policy
      'Y', // watcher
    ];
    let i = 0;
    const ask = async () => answers[i++] ?? '';

    const selection = await runAloraProductTemplateFlow({
      target: plus,
      explicitExtraRoots: [db, ui],
      ask,
      log: () => undefined,
    });

    expect(selection.usedTemplate).toBe(true);
    expect(selection.stickyExtras.map((p) => path.basename(p).toLowerCase())).toEqual([
      'alora-plus-ui',
    ]);
    expect(selection.rows.every((r) => !/aloramvc|epic/i.test(r.key))).toBe(true);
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
      mounts: { enabled: false },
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
      mounts: { enabled: false },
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
  });
});

describe('writeAloraClassicMountsJson', () => {
  it('writes BP/DL under plus and never dbo', () => {
    const plus = path.join(makeTempDir(), 'alora-plus');
    const classic = makeTempDir();
    const bp = path.join(classic, 'AloraBP');
    const dl = path.join(classic, 'AloraDL');
    fs.mkdirSync(plus, { recursive: true });
    fs.mkdirSync(bp, { recursive: true });
    fs.mkdirSync(dl, { recursive: true });

    const file = writeAloraClassicMountsJson(plus, {
      enabled: true,
      aloraBp: bp,
      aloraDl: dl,
    });
    expect(file).toBe(mountsConfigPath(plus));
    const raw = JSON.parse(fs.readFileSync(file!, 'utf8')) as {
      walkRoots: Array<{ id: string; path: string }>;
    };
    expect(raw.walkRoots.map((w) => w.id).sort()).toEqual(['AloraBP', 'AloraDL']);
    expect(raw.walkRoots.every((w) => !/aloradatabase|dbo/i.test(w.path))).toBe(true);
  });

  it('skips forbidden database mounts', () => {
    const plus = path.join(makeTempDir(), 'alora-plus');
    const db = path.join(makeTempDir(), 'aloradatabase');
    fs.mkdirSync(plus, { recursive: true });
    fs.mkdirSync(db, { recursive: true });
    expect(
      writeAloraClassicMountsJson(plus, { enabled: true, aloraBp: db, aloraDl: db }),
    ).toBeUndefined();
  });
});

describe('init ADR-0048 flags + integration (ADR-0057)', () => {
  it('parses template flags', () => {
    const cwd = path.resolve('/tmp/project');
    const parsed = parseInitArgs(
      [
        '--yes',
        '--alora-template',
        '--include-db',
        '--index-now',
        '--no-mounts',
        '--classic-sticky',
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
      aloraTemplate: true,
      includeDb: true,
      indexNow: true,
      mounts: false,
      classicSticky: true,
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
      ['--yes', '--target', plus, '--workspace', ws, '--index-now', '--include-db', '--no-mounts'],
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

    const loaded = loadDiscoveryConfig({ cwd: path.join(plus) });
    expect(loaded.status).toBe('resolved');

    expect(indexed.some((s) => s.startsWith('aloradatabase:code,text,db'))).toBe(true);
    expect(indexed.some((s) => s.startsWith('alora-plus:'))).toBe(true);
  });
});

describe('collectPathsByBasename / suggest mounts', () => {
  it('maps workspace folders by basename', () => {
    const ticket = makeTempDir();
    const plus = path.join(makeTempDir(), 'alora-plus');
    fs.mkdirSync(plus, { recursive: true });
    const ws = path.join(ticket, 't.code-workspace');
    fs.writeFileSync(ws, JSON.stringify({ folders: [{ path: plus }] }), 'utf8');
    const map = collectPathsByBasename({ target: plus, workspaceFile: ws });
    expect(map.get('alora-plus')?.toLowerCase()).toBe(path.resolve(plus).toLowerCase());
  });

  it('suggests BP/DL under classic only', () => {
    const classic = makeTempDir();
    fs.mkdirSync(path.join(classic, 'AloraBP'), { recursive: true });
    const suggested = suggestClassicMountPaths(classic);
    expect(suggested.aloraBp).toBeTruthy();
    expect(suggested.aloraDl).toBeUndefined();
  });
});
