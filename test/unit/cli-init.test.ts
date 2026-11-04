import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildDiscoveryDocument,
  discoveryRelativePath,
} from '../../src/adapters/cli/discovery-setup.js';
import { InitError, parseInitArgs, runInit, unitsFromCompanions } from '../../src/adapters/cli/init.js';
import { resolveRepoCodeProfile } from '../../src/domain/code-profile.js';
import { discoveryConfigPath, loadDiscoveryConfig } from '../../src/domain/discovery-config.js';
import { mountsConfigPath } from '../../src/domain/config.js';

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

describe('discovery.json generation', () => {
  it('writes paths relative to the epic, absolute only across drives', () => {
    expect(discoveryRelativePath('C:/epic', 'C:/epic/alora-plus')).toBe('alora-plus');
    expect(discoveryRelativePath('C:/epic/alora-plus', 'C:/epic/aloradatabase')).toBe('../aloradatabase');
    expect(discoveryRelativePath('C:/epic', 'C:/epic')).toBe('.');
    if (process.platform === 'win32') {
      expect(discoveryRelativePath('C:/epic', 'D:/other/repo')).toBe('D:/other/repo');
    }
    const doc = buildDiscoveryDocument('C:/epic', unitsFromCompanions('C:/epic/alora-plus', ['C:/epic/aloradatabase']));
    expect(doc.units).toEqual([
      { id: 'alora-plus', path: 'alora-plus', specialists: ['code', 'text'], codeProfile: 'alora' },
      { id: 'aloradatabase', path: 'aloradatabase', specialists: ['code', 'text'] },
    ]);
    expect(String(doc.inputHash)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

describe('runInit', () => {
  it('single repo: no discovery.json, writes policy and gitignore excludes only', async () => {
    const repo = tmp('sg-init-single-');
    fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules/\nbin/\n');
    const written = await runInit(['--yes', '--target', repo, '--no-alora-template'], {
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
    await runInit(['--yes', '--target', primary, '--extra-roots', companion, '--no-alora-template'], {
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

  it('existing contract: derives mounts and never rewrites discovery.json', async () => {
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
    const mounts = JSON.parse(fs.readFileSync(mountsConfigPath(plus), 'utf8'));
    expect(mounts.walkRoots[0].path.toLowerCase()).toBe(bp.replace(/\\/g, '/').toLowerCase());
  });
});

describe('resolveRepoCodeProfile (ADR-0057 per-repo profile)', () => {
  it('reads the declaring unit, else the alora-plus folder name, else none', () => {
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
    expect(resolveRepoCodeProfile('C:/Repo/alora-plus', { loadDiscovery: () => ({ status: 'absent' }) })).toBe('alora');
    expect(resolveRepoCodeProfile('C:/Repo/other', { loadDiscovery: () => ({ status: 'absent' }) })).toBeUndefined();
  });
});
