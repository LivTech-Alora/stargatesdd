import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isManagedByMrFusion, resolveMrFusionDeepLink } from '../../src/adapters/cli/mrfusion-deeplink.js';
import { runInit } from '../../src/adapters/cli/init.js';
import { runRepos } from '../../src/adapters/cli/repos.js';
import { runSetup } from '../../src/adapters/cli/setup.js';

const temps: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function fakePackage(): string {
  const root = tmp('sg-dl-pkg-');
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'stargate-sdd', version: '1.0.0', type: 'module', dependencies: {} }),
  );
  for (const rel of ['dist/adapters/mcp/server.js', 'dist/adapters/cli/main.js']) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), '// stub\n');
  }
  const scripts = path.join(root, 'adapters', 'claude-code', 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  fs.writeFileSync(path.join(scripts, 'session-start.mjs'), '// stub\n');
  return root;
}

function writeDaemonLock(home: string, pid = process.pid): string {
  const methodHome = path.join(home, '.alora-method');
  fs.mkdirSync(methodHome, { recursive: true });
  const lockPath = path.join(methodHome, 'daemon.lock.json');
  fs.writeFileSync(
    lockPath,
    JSON.stringify({ pid, port: 49201, token: 'tok-abc-123' }),
    'utf8',
  );
  return lockPath;
}

describe('MrFusion deep-link redirection (ADR-0068 / Wave 5)', () => {
  it('resolves MrFusion deep links only when daemon lock PID is alive', () => {
    const home = tmp('sg-dl-home-');
    expect(resolveMrFusionDeepLink('/config/stargate-sdd', { homedir: () => home, env: {} })).toBeNull();

    writeDaemonLock(home, 99999999);
    expect(resolveMrFusionDeepLink('/config/stargate-sdd', { homedir: () => home, env: {} })).toBeNull();

    writeDaemonLock(home, process.pid);
    expect(resolveMrFusionDeepLink('/config/stargate-sdd', { homedir: () => home, env: {} })).toBe(
      'http://127.0.0.1:49201/?token=tok-abc-123#/config/stargate-sdd',
    );
  });

  it('redirects interactive setup --no-open, repos --no-open, and init --no-open to MrFusion when daemon is active', async () => {
    const home = tmp('sg-dl-run-');
    const pkg = fakePackage();
    writeDaemonLock(home, process.pid);
    const logs: string[] = [];
    const opened: string[] = [];

    const setupRes = await runSetup(['--no-open'], {
      homedir: () => home,
      sourceRoot: pkg,
      installRuntimeDeps: () => undefined,
      isTTY: () => true,
      env: {},
      log: (m) => logs.push(m),
      openBrowser: (u) => {
        opened.push(u);
        return true;
      },
    });
    expect(setupRes.some((line) => line.includes('#/config/stargate-sdd'))).toBe(true);
    expect(opened).toEqual([]);

    logs.length = 0;
    await runRepos(['--no-open'], {
      homedir: () => home,
      isTTY: () => true,
      env: {},
      log: (m) => logs.push(m),
      openBrowser: (u) => {
        opened.push(u);
        return true;
      },
    });
    expect(logs.some((m) => m.includes('http://127.0.0.1:49201/?token=tok-abc-123#/config/stargate-sdd'))).toBe(true);

    logs.length = 0;
    const targetDir = tmp('sg-dl-init-');
    await runInit(['--no-open'], {
      cwd: () => targetDir,
      gitToplevel: () => targetDir,
      homedir: () => home,
      isTTY: () => true,
      env: {},
      log: (m) => logs.push(m),
      openBrowser: (u) => {
        opened.push(u);
        return true;
      },
    });
    expect(logs.some((m) => m.includes('http://127.0.0.1:49201/?token=tok-abc-123#/projects/new'))).toBe(true);
    expect(opened).toEqual([]);
  });

  it('does not redirect headless --yes runs even when MrFusion daemon is active', async () => {
    const home = tmp('sg-dl-headless-');
    const pkg = fakePackage();
    writeDaemonLock(home, process.pid);

    const yesLogs: string[] = [];
    const yesOut = await runSetup(['--yes', '--no-register-mcp'], {
      homedir: () => home,
      sourceRoot: pkg,
      installRuntimeDeps: () => undefined,
      isTTY: () => false,
      env: {},
      log: (m) => yesLogs.push(m),
    });
    expect(yesOut.some((m) => m.includes('#/config/stargate-sdd'))).toBe(false);

    let seamCalled = false;
    await runRepos([], {
      homedir: () => home,
      isTTY: () => true,
      env: {},
      log: () => undefined,
      runPage: async () => {
        seamCalled = true;
        return { saved: false, rows: [] };
      },
    });
    expect(seamCalled).toBe(true);
  });
});

describe('isManagedByMrFusion (ADR-194)', () => {
  it('honors ALORA_MANAGED_BY_MRFUSION and ignores retired legacy names', () => {
    expect(isManagedByMrFusion({ ALORA_MANAGED_BY_MRFUSION: '1' })).toBe(true);
    expect(isManagedByMrFusion({ ALORA_MANAGED_BY_CEREBRO: '1' })).toBe(false);
    expect(isManagedByMrFusion({})).toBe(false);
  });
});
