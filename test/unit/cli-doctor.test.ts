import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { switchCurrent, appCurrentPath, appRoot } from '../../src/adapters/cli/app-install.js';
import { runDoctor } from '../../src/adapters/cli/doctor.js';
import { userClaudeJsonPath } from '../../src/adapters/cli/mcp-clients.js';
import { runUninstall, UninstallError } from '../../src/adapters/cli/uninstall.js';
import type { RootResolutionResult } from '../../src/domain/index-unit.js';

const temps: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function installedHome(): { home: string; server: string } {
  const home = tmp('sg-doc-home-');
  const copy = path.join(appRoot(() => home), '1.0.0-abcdef12');
  const server = path.join(copy, 'dist', 'adapters', 'mcp', 'server.js');
  fs.mkdirSync(path.dirname(server), { recursive: true });
  fs.writeFileSync(server, '// stub\n');
  switchCurrent(appCurrentPath(() => home), copy);
  return { home, server: path.join(appCurrentPath(() => home), 'dist', 'adapters', 'mcp', 'server.js') };
}

const gitRoots = (cwd: string): RootResolutionResult => ({
  units: [{ path: cwd, source: 'cwd_git' }],
  resolutionTier: 'cwd_git',
  anchor: cwd,
});

function baseDeps(home: string, cwd: string) {
  return {
    nodeVersion: '22.1.0',
    enginesNode: '>=20',
    packageRoot: appCurrentPath(() => home),
    modulesVersion: '127',
    cwd,
    homedir: () => home,
    env: { APPDATA: path.join(home, 'AppData', 'Roaming') } as NodeJS.ProcessEnv,
    tryLoadBetterSqlite3: () => ({ ok: true, detail: 'ok' }),
    resolveRoots: gitRoots,
    log: () => undefined,
  };
}


describe('runDoctor (ADR-0057 user install)', () => {
  it('passes with a user install, an env-free registration, and no legacy entries', () => {
    const { home, server } = installedHome();
    const cwd = tmp('sg-doc-cwd-');
    fs.writeFileSync(
      userClaudeJsonPath({ homedir: () => home }),
      JSON.stringify({ mcpServers: { 'stargate-sdd': { type: 'stdio', command: 'node', args: [server] } } }),
    );
    const report = runDoctor(baseDeps(home, cwd));
    expect(report.checks.find((c) => c.id === 'app')?.ok).toBe(true);
    expect(report.checks.find((c) => c.id === 'mcp-user')?.detail).toContain('Claude Code');
    expect(report.checks.find((c) => c.id === 'roots')?.detail).toContain('git repo of');
    expect(report.ok).toBe(true);
  });

  it('fails without a registration and points at npx setup', () => {
    const { home } = installedHome();
    const report = runDoctor(baseDeps(home, tmp('sg-doc-cwd-')));
    const check = report.checks.find((c) => c.id === 'mcp-user')!;
    expect(check.ok).toBe(false);
    expect(check.detail).toContain('npx github:LivTech-Alora/stargatesdd setup');
  });

  it('flags env-pinned registrations and legacy project entries', () => {
    const { home, server } = installedHome();
    const cwd = tmp('sg-doc-cwd-');
    fs.writeFileSync(
      userClaudeJsonPath({ homedir: () => home }),
      JSON.stringify({
        mcpServers: {
          'stargate-sdd': { command: 'node', args: [server], env: { STARGATE_WORKSPACE_ROOT: 'C:/Repo/alora-plus' } },
        },
      }),
    );
    fs.writeFileSync(
      path.join(cwd, '.mcp.json'),
      JSON.stringify({ mcpServers: { 'stargate-sdd': { command: 'node', args: ['x'] } } }),
    );
    const report = runDoctor(baseDeps(home, cwd));
    expect(report.checks.find((c) => c.id === 'mcp-user')?.ok).toBe(false);
    expect(report.checks.find((c) => c.id === 'legacy-project-entries')?.ok).toBe(false);
    expect(report.ok).toBe(false);
  });
});

describe('runUninstall', () => {
  it('requires --yes', () => {
    expect(() => runUninstall([])).toThrow(UninstallError);
  });

  it('removes registrations, hooks, legacy entries, and ~/.stargate', () => {
    const { home, server } = installedHome();
    const cwd = tmp('sg-un-cwd-');
    const claudeJson = userClaudeJsonPath({ homedir: () => home });
    fs.writeFileSync(
      claudeJson,
      JSON.stringify({ numStartups: 3, mcpServers: { 'stargate-sdd': { command: 'node', args: [server] } } }),
    );
    fs.writeFileSync(
      path.join(cwd, '.mcp.json'),
      JSON.stringify({ mcpServers: { 'stargate-sdd': { command: 'node', args: ['x'] }, other: { command: 'o', args: [] } } }),
    );
    const settings = path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(
      settings,
      JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node "x/adapters/claude-code/scripts/session-start.mjs"' }] }] } }),
    );

    runUninstall(['--yes'], {
      homedir: () => home,
      platform: 'linux',
      env: {},
      cwd: () => cwd,
      claudeSettingsPath: settings,
      log: () => undefined,
    });

    expect(JSON.parse(fs.readFileSync(claudeJson, 'utf8'))).toEqual({ numStartups: 3, mcpServers: {} });
    expect(JSON.parse(fs.readFileSync(path.join(cwd, '.mcp.json'), 'utf8')).mcpServers).toEqual({
      other: { command: 'o', args: [] },
    });
    expect(JSON.stringify(JSON.parse(fs.readFileSync(settings, 'utf8')))).not.toContain('claude-code/scripts');
    expect(fs.existsSync(path.join(home, '.stargate'))).toBe(false);
  });
});
