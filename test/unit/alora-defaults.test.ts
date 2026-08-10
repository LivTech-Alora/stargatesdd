import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  lookupAloraUnitDefaults,
  seedAloraDefaultsForRoots,
  shouldSeedAloraDefaults,
} from '../../src/adapters/cli/alora-defaults.js';
import { textExcludeConfigPath } from '../../src/domain/config.js';

const tempDirs: string[] = [];

function makeTempDir(name = 'stargate-alora-defaults-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('lookupAloraUnitDefaults', () => {
  it('matches folder basename case-insensitively', () => {
    expect(lookupAloraUnitDefaults('C:/Repo/AloraDatabase')?.name).toBe('aloradatabase');
    expect(lookupAloraUnitDefaults('D:\\Compartida\\MisRepos\\aloraclassic')?.name).toBe(
      'aloraclassic',
    );
  });

  it('returns text-exclude prefixes for db and classic only', () => {
    expect(lookupAloraUnitDefaults('/x/aloradatabase')?.textExcludePrefixes).toEqual([
      'Alora Databases/Scripts',
      'Alora Databases/Snapshots',
      'AloraDictionary/AloraDictionary/Scripts',
      'WebGlobal/Scripts',
    ]);
    expect(lookupAloraUnitDefaults('/x/aloraclassic')?.textExcludePrefixes).toEqual([
      'Alora',
      'Deploy',
    ]);
  });

  it('recognizes alora-plus / ui / docs without file seeds', () => {
    expect(lookupAloraUnitDefaults('/x/alora-plus')?.textExcludePrefixes).toBeUndefined();
    expect(lookupAloraUnitDefaults('/x/alora-plus-ui')?.textExcludePrefixes).toBeUndefined();
    expect(
      lookupAloraUnitDefaults('/x/alora-central-documentation')?.textExcludePrefixes,
    ).toBeUndefined();
  });

  it('recognizes optional API companion basenames (ADR-0048)', () => {
    expect(lookupAloraUnitDefaults('/x/webservice2')?.name).toBe('webservice2');
    expect(lookupAloraUnitDefaults('/x/alora-gateway')?.name).toBe('alora-gateway');
    expect(lookupAloraUnitDefaults('/x/alora-ai-orchestrator-api')?.name).toBe(
      'alora-ai-orchestrator-api',
    );
    expect(lookupAloraUnitDefaults('/x/oasiscalculator')?.name).toBe('oasiscalculator');
    expect(lookupAloraUnitDefaults('/x/webservice2')?.textExcludePrefixes).toBeUndefined();
  });

  it('returns undefined for unknown folders', () => {
    expect(lookupAloraUnitDefaults('/x/random-ticket')).toBeUndefined();
    expect(lookupAloraUnitDefaults('/x/StarGate-SDD')).toBeUndefined();
  });
});

describe('shouldSeedAloraDefaults', () => {
  it('defaults ON when workspace or extra-roots present', () => {
    expect(shouldSeedAloraDefaults({ workspaceFile: 'a.code-workspace' })).toBe(true);
    expect(shouldSeedAloraDefaults({ extraRoots: ['C:/Repo/aloradatabase'] })).toBe(true);
    expect(shouldSeedAloraDefaults({})).toBe(false);
  });

  it('honors explicit --seed-defaults / --no-seed-defaults', () => {
    expect(shouldSeedAloraDefaults({ seedDefaults: true })).toBe(true);
    expect(
      shouldSeedAloraDefaults({
        seedDefaults: false,
        workspaceFile: 'a.code-workspace',
      }),
    ).toBe(false);
  });
});

describe('seedAloraDefaultsForRoots', () => {
  it('seeds text-exclude for aloradatabase and aloraclassic when missing', () => {
    const base = makeTempDir();
    const db = path.join(base, 'aloradatabase');
    const classic = path.join(base, 'aloraclassic');
    const plus = path.join(base, 'alora-plus');
    const unknown = path.join(base, 'ticket-folder');
    fs.mkdirSync(db);
    fs.mkdirSync(classic);
    fs.mkdirSync(plus);
    fs.mkdirSync(unknown);

    const logs: string[] = [];
    const results = seedAloraDefaultsForRoots([db, classic, plus, unknown], {
      log: (m) => logs.push(m),
    });

    expect(results.map((r) => r.action)).toEqual([
      'seeded',
      'seeded',
      'skipped-no-defaults',
      'skipped-unknown',
    ]);

    const dbExclude = JSON.parse(fs.readFileSync(textExcludeConfigPath(db), 'utf8')) as {
      pathPrefixes: string[];
    };
    expect(dbExclude.pathPrefixes).toContain('Alora Databases/Scripts');
    expect(dbExclude.pathPrefixes).toContain('WebGlobal/Scripts');

    const classicExclude = JSON.parse(
      fs.readFileSync(textExcludeConfigPath(classic), 'utf8'),
    ) as { pathPrefixes: string[] };
    expect(classicExclude.pathPrefixes).toEqual(['Alora', 'Deploy']);

    expect(fs.existsSync(textExcludeConfigPath(plus))).toBe(false);
    expect(logs.some((l) => l.includes('Seeded text-exclude for aloradatabase'))).toBe(true);
    expect(logs.some((l) => l.includes('Seeded text-exclude for aloraclassic'))).toBe(true);
  });

  it('does not overwrite existing text-exclude without force', () => {
    const base = makeTempDir();
    const classic = path.join(base, 'aloraclassic');
    fs.mkdirSync(path.join(classic, '.StarGate-SDD'), { recursive: true });
    const file = textExcludeConfigPath(classic);
    fs.writeFileSync(file, JSON.stringify({ pathPrefixes: ['Custom'] }, null, 2), 'utf8');

    const results = seedAloraDefaultsForRoots([classic], {});
    expect(results).toEqual([
      expect.objectContaining({ action: 'skipped-exists', unit: 'aloraclassic' }),
    ]);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).pathPrefixes).toEqual(['Custom']);
  });

  it('overwrites when force is true', () => {
    const base = makeTempDir();
    const classic = path.join(base, 'aloraclassic');
    fs.mkdirSync(path.join(classic, '.StarGate-SDD'), { recursive: true });
    const file = textExcludeConfigPath(classic);
    fs.writeFileSync(file, JSON.stringify({ pathPrefixes: ['Custom'] }, null, 2), 'utf8');

    const results = seedAloraDefaultsForRoots([classic], { force: true });
    expect(results[0]?.action).toBe('overwritten');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).pathPrefixes).toEqual(['Alora', 'Deploy']);
  });
});
