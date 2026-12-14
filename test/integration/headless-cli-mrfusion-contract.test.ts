import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runInit } from '../../src/adapters/cli/init.js';
import { runSetup } from '../../src/adapters/cli/setup.js';
import { userClaudeJsonPath } from '../../src/adapters/cli/mcp-clients.js';
import { resolveIndexUnitRoots } from '../../src/domain/index-unit.js';
import { loadDiscoveryConfig } from '../../src/domain/discovery-config.js';
import { indexDbPath } from '../../src/domain/config.js';
import { resolveMrFusionDeepLink } from '../../src/adapters/cli/mrfusion-deeplink.js';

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
  const root = tmp('sg-pkg-');
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'stargate-sdd',
      version: '1.0.0',
      type: 'module',
      bin: { 'stargate-sdd': 'dist/adapters/cli/main.js', 'stargate-sdd-mcp': 'dist/adapters/mcp/server.js' },
      dependencies: { zod: '^3' },
    }),
  );
  for (const rel of ['dist/adapters/mcp/server.js', 'dist/adapters/cli/main.js']) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), '// stub\n');
  }
  const scripts = path.join(root, 'adapters', 'claude-code', 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  for (const name of ['session-start.mjs', 'post-tool-telemetry.mjs', 'lib.mjs']) {
    fs.writeFileSync(path.join(scripts, name), '// stub\n');
  }
  return root;
}

describe('Headless CLI + MrFusion contract (ADR-0048, ADR-0053, ADR-0057)', () => {
  it('init --yes writes relative discovery.json without mounts.json, MCP config, or browser UI', async () => {
    const epic = tmp('sg-epic-');
    const plusDir = path.join(epic, 'alora-plus');
    const uiDir = path.join(epic, 'alora-plus-ui');
    const dbDir = path.join(epic, 'aloradatabase');
    fs.mkdirSync(plusDir, { recursive: true });
    fs.mkdirSync(uiDir, { recursive: true });
    fs.mkdirSync(dbDir, { recursive: true });
    const wsFile = path.join(epic, 'ALORAMVC-9999.code-workspace');
    fs.writeFileSync(
      wsFile,
      JSON.stringify({
        folders: [
          { path: 'alora-plus' },
          { path: 'alora-plus-ui' },
          { path: 'aloradatabase' },
        ],
      }),
    );

    let openedBrowser = false;
    await runInit(['--yes', '--workspace', wsFile, '--no-index-now'], {
      cwd: () => epic,
      isTTY: () => false,
      openBrowser: () => {
        openedBrowser = true;
        return true;
      },
      log: () => undefined,
    });

    expect(openedBrowser).toBe(false);
    const discoveryPath = path.join(epic, '.StarGate-SDD', 'discovery.json');
    expect(fs.existsSync(discoveryPath)).toBe(true);
    expect(fs.existsSync(path.join(plusDir, '.StarGate-SDD', 'mounts.json'))).toBe(false);
    expect(fs.existsSync(path.join(epic, '.mcp.json'))).toBe(false);

    const discovery = JSON.parse(fs.readFileSync(discoveryPath, 'utf8')) as {
      units: Array<{ id: string; path: string; codeProfile?: string }>;
    };
    const plusUnit = discovery.units.find((u) => u.id === 'alora-plus');
    expect(plusUnit).toBeDefined();
    expect(plusUnit?.path).toBe('alora-plus');
    expect(plusUnit?.codeProfile).toBe('alora');
  });

  it('setup --yes honors ALORA_MANAGED_BY_MRFUSION=1 and interactive setup delegates to MrFusion deep link', async () => {
    const home = tmp('sg-home-');
    const pkg = fakePackage();
    const methodHome = path.join(home, '.alora-method');
    fs.mkdirSync(methodHome, { recursive: true });
    fs.writeFileSync(
      path.join(methodHome, 'daemon.lock.json'),
      JSON.stringify({ pid: process.pid, port: 47991, token: 'tok-abc' }),
    );

    const envManaged: NodeJS.ProcessEnv = {
      ALORA_MANAGED_BY_MRFUSION: '1',
      ALORA_METHOD_HOME: methodHome,
      ALORA_TRUST_DAEMON_LOCK: '1',
      USERPROFILE: home,
      APPDATA: path.join(home, 'AppData', 'Roaming'),
    };

    const lines = await runSetup(['--yes', '--no-open'], {
      homedir: () => home,
      env: envManaged,
      sourceRoot: pkg,
      installRuntimeDeps: () => undefined,
      persistAutoIndex: () => path.join(home, '.stargate-sdd', 'config.json'),
      cwd: () => home,
      isTTY: () => false,
      log: () => undefined,
    });

    expect(lines.some((l) => /MrFusion/i.test(l) || /skipped/i.test(l))).toBe(true);
    expect(fs.existsSync(userClaudeJsonPath({ homedir: () => home }))).toBe(false);
    expect(fs.existsSync(path.join(home, '.stargate', 'setup-config.json'))).toBe(true);
    expect(fs.existsSync(path.join(home, '.stargate', 'bin', 'stargate-sdd'))).toBe(true);

    const deepLink = resolveMrFusionDeepLink('/config/stargate-sdd', {
      homedir: () => home,
      env: envManaged,
    });
    expect(deepLink).toBe('http://127.0.0.1:47991/?token=tok-abc#/config/stargate-sdd');

    const redirected: string[] = [];
    await runSetup([], {
      homedir: () => home,
      env: envManaged,
      sourceRoot: pkg,
      installRuntimeDeps: () => undefined,
      persistAutoIndex: () => path.join(home, '.stargate-sdd', 'config.json'),
      cwd: () => home,
      isTTY: () => true,
      openBrowser: (url) => {
        redirected.push(url);
        return true;
      },
      log: () => undefined,
    });
    expect(redirected).toEqual([deepLink]);
  });

  it('two clones with relative discovery.json resolve distinct unit roots and distinct SQLite DB paths', () => {
    const base = tmp('sg-clones-');
    const cloneA = path.join(base, 'epic-a');
    const cloneB = path.join(base, 'epic-b');
    for (const clone of [cloneA, cloneB]) {
      fs.mkdirSync(path.join(clone, 'alora-plus'), { recursive: true });
      fs.mkdirSync(path.join(clone, '.StarGate-SDD'), { recursive: true });
      fs.writeFileSync(
        path.join(clone, '.StarGate-SDD', 'discovery.json'),
        JSON.stringify({
          schemaVersion: 1,
          inputHash: `sha256:${'a'.repeat(64)}`,
          units: [{ id: 'alora-plus', path: 'alora-plus', specialists: ['code', 'text'], codeProfile: 'alora' }],
        }),
      );
    }

    const cwdA = path.join(cloneA, 'alora-plus');
    const cwdB = path.join(cloneB, 'alora-plus');
    const resA = resolveIndexUnitRoots({ cwd: cwdA, discovery: loadDiscoveryConfig({ cwd: cwdA }) });
    const resB = resolveIndexUnitRoots({ cwd: cwdB, discovery: loadDiscoveryConfig({ cwd: cwdB }) });

    expect(resA.resolutionTier).toBe('discovery_config');
    expect(resB.resolutionTier).toBe('discovery_config');
    expect(resA.units[0]?.path).not.toBe(resB.units[0]?.path);
    expect(indexDbPath(resA.units[0]!.path)).not.toBe(indexDbPath(resB.units[0]!.path));
  });
});
