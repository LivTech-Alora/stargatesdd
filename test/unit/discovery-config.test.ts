import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { writeActiveContext } from '../../src/domain/active-context.js';
import {
  DiscoveryConfigError,
  canonicalizeDiscoveryPath,
  computeDiscoveryInputHash,
  discoveryConfigPath,
  isDiscoveryInputHash,
  loadDiscoveryConfig,
  parseDiscoveryConfig,
  stableStringify,
  type DiscoveryConfig,
} from '../../src/domain/discovery-config.js';
import { fixturePath, tempDir } from '../helpers.js';

const EXAMPLE_HASH =
  'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const ADR_EXAMPLE_IDS = [
  'alora-plus',
  'aloradatabase',
  'alora-plus-ui',
  'alora-central-documentation',
] as const;

function validConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    inputHash: EXAMPLE_HASH,
    units: [
      {
        id: 'alora-plus',
        path: 'C:/Repo/alora-plus',
        specialists: ['code', 'text'],
      },
    ],
    ...overrides,
  };
}

function writeDiscovery(epicRoot: string, payload: unknown): string {
  const filePath = discoveryConfigPath(epicRoot);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return filePath;
}

function writeEpicMarker(epicRoot: string): void {
  const claude = path.join(epicRoot, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(
    path.join(claude, 'repos.json'),
    `${JSON.stringify({ repos: [] }, null, 2)}\n`,
    'utf8',
  );
}

function isolatedLoad(tmp: string, extra: Parameters<typeof loadDiscoveryConfig>[0] = {}) {
  return loadDiscoveryConfig({
    env: {},
    cwd: tmp,
    activeContextPath: path.join(tmp, 'no-active-context.json'),
    ...extra,
  });
}

describe('discovery-config schema (ADR-0053 Phase 1)', () => {
  it('parses the ADR example fixture (workspace excluded)', () => {
    const raw = JSON.parse(
      fs.readFileSync(fixturePath('discovery', 'adr-0053-example.json'), 'utf8'),
    ) as unknown;
    const parsed = parseDiscoveryConfig(raw);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.inputHash).toBe(EXAMPLE_HASH);
    expect(parsed.units.map((u) => u.id)).toEqual([...ADR_EXAMPLE_IDS]);
    expect(parsed.units.some((u) => u.id === 'workspace')).toBe(false);
    expect(parsed.units.find((u) => u.id === 'alora-plus')?.codeProfile).toBe('alora');
    expect(parsed.units.find((u) => u.id === 'alora-plus')?.mounts).toHaveLength(2);
    expect(parsed.units.find((u) => u.id === 'aloradatabase')?.specialists).toEqual([
      'code',
      'text',
      'db',
    ]);
    expect(parsed.units.find((u) => u.id === 'alora-plus-ui')?.specialists).toEqual([
      'code',
      'text',
    ]);
    expect(parsed.units.find((u) => u.id === 'alora-central-documentation')).toMatchObject({
      specialists: ['text'],
      optional: true,
    });
    expect(parsed.watch).toEqual(['alora-plus', 'aloradatabase', 'alora-plus-ui']);
  });

  it('rejects unknown fields', () => {
    expect(() =>
      parseDiscoveryConfig(validConfig({ extraPolicy: true })),
    ).toThrow(DiscoveryConfigError);
    try {
      parseDiscoveryConfig(validConfig({ extraPolicy: true }));
    } catch (err) {
      expect(err).toBeInstanceOf(DiscoveryConfigError);
      expect((err as DiscoveryConfigError).message).toMatch(/unknown field/i);
      expect((err as DiscoveryConfigError).message).toMatch(/extraPolicy/);
    }
  });

  it('rejects autoIndex (ADR-0019 remains SoT)', () => {
    expect(() => parseDiscoveryConfig(validConfig({ autoIndex: 'ask' }))).toThrow(
      /autoIndex is forbidden/,
    );
  });

  it('canonicalizes Windows paths to slash-absolute C:/ form', () => {
    const parsed = parseDiscoveryConfig(
      validConfig({
        units: [
          {
            id: 'alora-plus',
            path: 'C:\\Repo\\alora-plus',
            specialists: ['code', 'text'],
          },
        ],
      }),
    );
    expect(parsed.units[0]!.path).toBe('C:/Repo/alora-plus');
    expect(canonicalizeDiscoveryPath('C:\\Repo\\alora-plus')).toBe('C:/Repo/alora-plus');
    expect(canonicalizeDiscoveryPath('C:/Repo/alora-plus')).toBe('C:/Repo/alora-plus');
    expect(canonicalizeDiscoveryPath('c:/Repo/alora-plus')).toBe('C:/Repo/alora-plus');
  });

  it('rejects relative unit paths', () => {
    expect(() =>
      parseDiscoveryConfig(
        validConfig({
          units: [{ id: 'alora-plus', path: 'alora-plus', specialists: ['code'] }],
        }),
      ),
    ).toThrow(/absolute/i);
  });

  it('rejects unknown specialist ui with an explicit error', () => {
    expect(() =>
      parseDiscoveryConfig(
        validConfig({
          units: [
            {
              id: 'alora-plus-ui',
              path: 'C:/Repo/alora-plus-ui',
              specialists: ['ui'],
            },
          ],
        }),
      ),
    ).toThrow(/Unknown specialist 'ui'/);
  });

  it('rejects empty specialists', () => {
    expect(() =>
      parseDiscoveryConfig(
        validConfig({
          units: [{ id: 'alora-plus', path: 'C:/Repo/alora-plus', specialists: [] }],
        }),
      ),
    ).toThrow(DiscoveryConfigError);
  });

  it('rejects unit-level role (template role must be mapped, never passed through)', () => {
    expect(() =>
      parseDiscoveryConfig(
        validConfig({
          units: [
            {
              id: 'alora-plus-ui',
              path: 'C:/Repo/alora-plus-ui',
              specialists: ['code', 'text'],
              role: 'ui',
            },
          ],
        }),
      ),
    ).toThrow(/unknown field/i);
  });

  it('accepts omitted role and root role x-informational only', () => {
    expect(parseDiscoveryConfig(validConfig()).role).toBeUndefined();
    expect(parseDiscoveryConfig(validConfig({ role: 'x-informational' })).role).toBe(
      'x-informational',
    );
    expect(() => parseDiscoveryConfig(validConfig({ role: 'governance' }))).toThrow(
      DiscoveryConfigError,
    );
  });

  it('validates inputHash format and does not require recomputing from repos.json', () => {
    expect(isDiscoveryInputHash(EXAMPLE_HASH)).toBe(true);
    expect(() => parseDiscoveryConfig(validConfig({ inputHash: 'not-a-hash' }))).toThrow(
      /inputHash/,
    );
    const hashA = computeDiscoveryInputHash({ b: 1, a: 'C:/Repo/alora-plus' });
    const hashB = computeDiscoveryInputHash({ a: 'C:/Repo/alora-plus', b: 1 });
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(stableStringify({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });
});

describe('discovery-config loader (ADR-0053 Phase 1)', () => {
  const temps: string[] = [];

  afterEach(() => {
    for (const dir of temps.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function tmp(prefix: string): string {
    const dir = tempDir(prefix);
    temps.push(dir);
    return dir;
  }

  it('returns absent when the file is missing (does not throw)', () => {
    const root = tmp('sg-disc-absent-');
    writeEpicMarker(root);
    const result = isolatedLoad(root);
    expect(result).toEqual({ status: 'absent' });
  });

  it('throws on malformed JSON', () => {
    const epic = tmp('sg-disc-malformed-');
    const filePath = discoveryConfigPath(epic);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, '{ not json', 'utf8');

    expect(() => isolatedLoad(epic)).toThrow(DiscoveryConfigError);
    expect(() => isolatedLoad(epic)).toThrow(/Malformed discovery\.json/);
  });

  it('throws on present but schema-invalid JSON (no silent infer fallback)', () => {
    const epic = tmp('sg-disc-invalid-');
    writeDiscovery(epic, { schemaVersion: 1 });
    expect(() => isolatedLoad(epic)).toThrow(DiscoveryConfigError);
  });

  it('loads a valid file from cwd', () => {
    const epic = tmp('sg-disc-cwd-');
    writeDiscovery(epic, validConfig());
    const result = isolatedLoad(epic);
    expect(result.status).toBe('resolved');
    if (result.status !== 'resolved') return;
    expect(result.source).toBe('cwd_walk');
    expect(result.config.units[0]!.id).toBe('alora-plus');
  });

  it('prefers STARGATE_DISCOVERY_CONFIG over epicRoot and cwd', () => {
    const root = tmp('sg-disc-env-');
    const envFile = path.join(root, 'override.json');
    const epic = path.join(root, 'epic');
    const otherCwd = path.join(root, 'cwd-epic');
    fs.mkdirSync(epic, { recursive: true });
    fs.mkdirSync(otherCwd, { recursive: true });
    fs.writeFileSync(
      envFile,
      JSON.stringify(
        validConfig({
          units: [
            { id: 'from-env', path: 'C:/Repo/from-env', specialists: ['text'] },
          ],
        }),
      ),
      'utf8',
    );
    writeDiscovery(
      epic,
      validConfig({
        units: [{ id: 'from-epic', path: 'C:/Repo/from-epic', specialists: ['text'] }],
      }),
    );
    writeDiscovery(
      otherCwd,
      validConfig({
        units: [{ id: 'from-cwd', path: 'C:/Repo/from-cwd', specialists: ['text'] }],
      }),
    );
    const acPath = path.join(root, 'active-context.json');
    writeActiveContext(
      { epicRoot: epic, primaryRoot: 'C:/Repo/alora-plus', extraRoots: [] },
      acPath,
    );

    const result = loadDiscoveryConfig({
      env: { STARGATE_DISCOVERY_CONFIG: envFile },
      cwd: otherCwd,
      activeContextPath: acPath,
    });
    expect(result.status).toBe('resolved');
    if (result.status !== 'resolved') return;
    expect(result.source).toBe('env');
    expect(result.config.units[0]!.id).toBe('from-env');
  });

  it('uses active-context epicRoot when env is unset', () => {
    const root = tmp('sg-disc-epic-');
    const epic = path.join(root, 'epic');
    const cwdEpic = path.join(root, 'cwd-epic');
    fs.mkdirSync(epic, { recursive: true });
    fs.mkdirSync(cwdEpic, { recursive: true });
    writeDiscovery(
      epic,
      validConfig({
        units: [{ id: 'from-epic', path: 'C:/Repo/from-epic', specialists: ['text'] }],
      }),
    );
    writeDiscovery(
      cwdEpic,
      validConfig({
        units: [{ id: 'from-cwd', path: 'C:/Repo/from-cwd', specialists: ['text'] }],
      }),
    );
    const acPath = path.join(root, 'active-context.json');
    writeActiveContext(
      { epicRoot: epic, primaryRoot: 'C:/Repo/alora-plus', extraRoots: [] },
      acPath,
    );

    const result = loadDiscoveryConfig({
      env: {},
      cwd: cwdEpic,
      activeContextPath: acPath,
    });
    expect(result.status).toBe('resolved');
    if (result.status !== 'resolved') return;
    expect(result.source).toBe('active_context');
    expect(result.config.units[0]!.id).toBe('from-epic');
  });

  it('walks cwd parents until discovery.json is found', () => {
    const epic = tmp('sg-disc-parents-');
    const nested = path.join(epic, 'docs', 'nested');
    fs.mkdirSync(nested, { recursive: true });
    writeDiscovery(epic, validConfig());

    const result = isolatedLoad(nested);
    expect(result.status).toBe('resolved');
    if (result.status !== 'resolved') return;
    expect(result.source).toBe('cwd_walk');
    expect(result.config.units[0]!.id).toBe('alora-plus');
  });

  it('does not jump to a sibling epic', () => {
    const parent = tmp('sg-disc-siblings-');
    const epicA = path.join(parent, 'ALORAMVC-A');
    const epicB = path.join(parent, 'ALORAMVC-B');
    const cwdA = path.join(epicA, 'docs');
    fs.mkdirSync(cwdA, { recursive: true });
    fs.mkdirSync(epicB, { recursive: true });
    writeEpicMarker(epicA);
    writeEpicMarker(epicB);
    writeDiscovery(epicB, validConfig());

    const result = isolatedLoad(cwdA);
    expect(result).toEqual({ status: 'absent' });
  });

  it('does not select a parent-of-epics discovery.json (same-epic boundary)', () => {
    const workspaces = tmp('sg-disc-parent-');
    const epicA = path.join(workspaces, 'ALORAMVC-A');
    const cwdA = path.join(epicA, 'docs');
    fs.mkdirSync(cwdA, { recursive: true });
    writeEpicMarker(epicA);
    writeDiscovery(workspaces, validConfig());

    const result = isolatedLoad(cwdA);
    expect(result).toEqual({ status: 'absent' });
  });

  it('env override pointing at a missing file is absent (no fallthrough)', () => {
    const root = tmp('sg-disc-env-miss-');
    writeDiscovery(root, validConfig());
    const result = loadDiscoveryConfig({
      env: { STARGATE_DISCOVERY_CONFIG: path.join(root, 'missing.json') },
      cwd: root,
      activeContextPath: path.join(root, 'no-ac.json'),
    });
    expect(result).toEqual({ status: 'absent' });
  });
});

describe('discovery-config types (compile-time shape)', () => {
  it('exposes schemaVersion 1 config without autoIndex', () => {
    const cfg: DiscoveryConfig = parseDiscoveryConfig(validConfig());
    expect(cfg.schemaVersion).toBe(1);
    expect('autoIndex' in cfg).toBe(false);
  });
});
