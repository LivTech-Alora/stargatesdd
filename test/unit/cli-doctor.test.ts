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

/** Isolate Windows APPDATA so doctor does not see the operator's real VS Code mcp.json. */
function isolatedEnv(fakeHome: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    APPDATA: path.join(fakeHome, 'AppData', 'Roaming'),
    HOME: fakeHome,
    USERPROFILE: fakeHome,
  };
  delete env.STARGATE_DISCOVERY_CONFIG;
  return env;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('runDoctor', () => {
  it('passes when Node, dist, better-sqlite3, and MCP config are healthy', () => {
    const root = makeTempDir();
    const fakeHome = makeTempDir();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '// stub\n', 'utf8');
    fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.vscode', 'mcp.json'),
      JSON.stringify({ servers: { 'stargate-sdd': { command: 'npx', args: ['-y', 'stargate-sdd'] } } }),
      'utf8',
    );

    const logs: string[] = [];
    const report = runDoctor({
      nodeVersion: '22.1.0',
      enginesNode: '>=20',
      packageRoot: root,
      workspaceRoot: root,
      homedir: () => fakeHome,
      env: isolatedEnv(fakeHome),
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
    const fakeHome = makeTempDir();
    const report = runDoctor({
      nodeVersion: '18.20.0',
      enginesNode: '>=20',
      packageRoot: root,
      workspaceRoot: root,
      homedir: () => fakeHome,
      env: isolatedEnv(fakeHome),
      tryLoadBetterSqlite3: () => ({ ok: true, detail: 'ok' }),
      log: () => undefined,
    });

    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'node')?.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'dist')?.ok).toBe(false);
  });

  it('fails when better-sqlite3 cannot load', () => {
    const root = makeTempDir();
    const fakeHome = makeTempDir();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '// stub\n', 'utf8');

    const report = runDoctor({
      nodeVersion: '22.0.0',
      enginesNode: '>=20',
      packageRoot: root,
      workspaceRoot: root,
      homedir: () => fakeHome,
      env: isolatedEnv(fakeHome),
      tryLoadBetterSqlite3: () => ({
        ok: false,
        detail: 'better-sqlite3 failed to load (NODE_MODULE_VERSION mismatch)',
      }),
      log: () => undefined,
    });

    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'better-sqlite3')?.ok).toBe(false);
  });

  it('skips unparseable global mcp.json without aborting', () => {
    const root = makeTempDir();
    const fakeHome = makeTempDir();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '// stub\n', 'utf8');
    fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.vscode', 'mcp.json'),
      JSON.stringify({ servers: { 'stargate-sdd': { command: 'npx', args: ['-y', 'stargate-sdd'] } } }),
      'utf8',
    );
    const cursorDir = path.join(fakeHome, '.cursor');
    fs.mkdirSync(cursorDir, { recursive: true });
    fs.writeFileSync(path.join(cursorDir, 'mcp.json'), '{ not valid json', 'utf8');

    const report = runDoctor({
      nodeVersion: '22.0.0',
      enginesNode: '>=20',
      packageRoot: root,
      workspaceRoot: root,
      homedir: () => fakeHome,
      env: isolatedEnv(fakeHome),
      tryLoadBetterSqlite3: () => ({ ok: true, detail: 'ok' }),
      log: () => undefined,
    });

    expect(report.ok).toBe(true);
    expect(report.checks.find((c) => c.id === 'mcp-config')?.ok).toBe(true);
    expect(report.checks.find((c) => c.id === 'mcp-config')?.detail).toMatch(/unreadable mcp\.json skipped/i);
  });

  it('reports missing MCP config and passes when stargate-sdd is registered', () => {
    const root = makeTempDir();
    const fakeHome = makeTempDir();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '// stub\n', 'utf8');

    const missing = runDoctor({
      nodeVersion: '22.0.0',
      enginesNode: '>=20',
      packageRoot: root,
      workspaceRoot: root,
      homedir: () => fakeHome,
      env: isolatedEnv(fakeHome),
      tryLoadBetterSqlite3: () => ({ ok: true, detail: 'ok' }),
      log: () => undefined,
    });
    expect(missing.checks.find((c) => c.id === 'mcp-config')?.ok).toBe(false);
    expect(missing.checks.find((c) => c.id === 'mcp-config')?.detail).toMatch(/stargate-sdd setup/i);

    const vscodeDir = path.join(root, '.vscode');
    fs.mkdirSync(vscodeDir, { recursive: true });
    fs.writeFileSync(
      path.join(vscodeDir, 'mcp.json'),
      JSON.stringify({ servers: { 'stargate-sdd': { command: 'npx', args: ['-y', 'stargate-sdd'] } } }),
      'utf8',
    );

    const found = runDoctor({
      nodeVersion: '22.0.0',
      enginesNode: '>=20',
      packageRoot: root,
      workspaceRoot: root,
      homedir: () => fakeHome,
      env: isolatedEnv(fakeHome),
      tryLoadBetterSqlite3: () => ({ ok: true, detail: 'ok' }),
      log: () => undefined,
    });
    expect(found.checks.find((c) => c.id === 'mcp-config')?.ok).toBe(true);
    expect(found.checks.find((c) => c.id === 'mcp-config')?.detail).toMatch(/project\/vscode/i);
  });

  it('fails global-topology-env when user-profile MCP pins EXTRA_ROOTS', () => {
    const root = makeTempDir();
    const fakeHome = makeTempDir();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '// stub\n', 'utf8');
    const vscodeDir = path.join(fakeHome, 'AppData', 'Roaming', 'Code', 'User');
    fs.mkdirSync(vscodeDir, { recursive: true });
    fs.writeFileSync(
      path.join(vscodeDir, 'mcp.json'),
      JSON.stringify({
        servers: {
          'stargate-sdd': {
            command: 'npx',
            args: ['-y', 'stargate-sdd'],
            env: { STARGATE_EXTRA_ROOTS: 'C:/Repo/alora-plus' },
          },
        },
      }),
      'utf8',
    );

    const report = runDoctor({
      nodeVersion: '22.1.0',
      enginesNode: '>=20',
      packageRoot: root,
      workspaceRoot: root,
      homedir: () => fakeHome,
      env: isolatedEnv(fakeHome),
      tryLoadBetterSqlite3: () => ({ ok: true, detail: 'ok' }),
      log: () => undefined,
    });

    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'global-topology-env')?.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'global-topology-env')?.detail).toMatch(
      /STARGATE_EXTRA_ROOTS/,
    );
  });

  it('fails discovery-hash when contract stamp does not match project MCP', () => {
    const root = makeTempDir();
    const fakeHome = makeTempDir();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '// stub\n', 'utf8');
    fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.vscode', 'mcp.json'),
      JSON.stringify({
        servers: {
          'stargate-sdd': {
            command: 'npx',
            args: ['-y', 'stargate-sdd'],
            env: {
              STARGATE_DISCOVERY_HASH:
                'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            },
          },
        },
      }),
      'utf8',
    );
    const hash = 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const discoveryPath = path.join(root, '.StarGate-SDD', 'discovery.json');
    fs.mkdirSync(path.dirname(discoveryPath), { recursive: true });
    fs.writeFileSync(
      discoveryPath,
      JSON.stringify({
        schemaVersion: 1,
        inputHash: hash,
        units: [
          {
            id: 'alora-plus',
            path: path.resolve(root).replace(/\\/g, '/'),
            specialists: ['code', 'text'],
          },
        ],
      }),
      'utf8',
    );

    const env = isolatedEnv(fakeHome);
    env.STARGATE_DISCOVERY_CONFIG = discoveryPath;

    const report = runDoctor({
      nodeVersion: '22.1.0',
      enginesNode: '>=20',
      packageRoot: root,
      workspaceRoot: root,
      homedir: () => fakeHome,
      env,
      tryLoadBetterSqlite3: () => ({ ok: true, detail: 'ok' }),
      log: () => undefined,
    });

    expect(report.checks.find((c) => c.id === 'discovery-hash')?.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'discovery-hash')?.detail).toMatch(/regenerate/i);
  });
});
