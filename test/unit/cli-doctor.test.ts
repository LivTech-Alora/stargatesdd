import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runDoctor } from '../../src/adapters/cli/doctor.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-doctor-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('runDoctor', () => {
  it('passes when Node, dist, and better-sqlite3 are healthy', () => {
    const root = makeTempDir();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '// stub\n', 'utf8');

    const logs: string[] = [];
    const report = runDoctor({
      nodeVersion: '22.1.0',
      enginesNode: '>=20',
      packageRoot: root,
      modulesVersion: '127',
      tryLoadBetterSqlite3: () => ({ ok: true, detail: 'better-sqlite3 loads in this Node process' }),
      log: (m) => logs.push(m),
    });

    expect(report.ok).toBe(true);
    expect(report.checks.every((c) => c.ok)).toBe(true);
    expect(logs[0]).toMatch(/doctor: OK/);
  });

  it('fails on old Node and missing dist', () => {
    const root = makeTempDir();
    const report = runDoctor({
      nodeVersion: '18.20.0',
      enginesNode: '>=20',
      packageRoot: root,
      tryLoadBetterSqlite3: () => ({ ok: true, detail: 'ok' }),
      log: () => undefined,
    });

    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'node')?.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'dist')?.ok).toBe(false);
  });

  it('fails when better-sqlite3 cannot load', () => {
    const root = makeTempDir();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '// stub\n', 'utf8');

    const report = runDoctor({
      nodeVersion: '22.0.0',
      enginesNode: '>=20',
      packageRoot: root,
      tryLoadBetterSqlite3: () => ({
        ok: false,
        detail: 'better-sqlite3 failed to load (NODE_MODULE_VERSION mismatch)',
      }),
      log: () => undefined,
    });

    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'better-sqlite3')?.ok).toBe(false);
  });
});
