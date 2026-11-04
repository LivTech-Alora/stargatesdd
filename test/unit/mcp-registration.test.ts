import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectClients,
  serversBagKey,
  userClaudeJsonPath,
  userCursorMcpPath,
  userMcpConfigPath,
  userVscodeMcpPath,
} from '../../src/adapters/cli/mcp-clients.js';
import {
  buildUserServerEntry,
  findProjectRegistrations,
  listUserRegistrations,
  readUserRegistration,
  registerUserClient,
  removeProjectRegistrations,
  unregisterUserClient,
} from '../../src/adapters/cli/mcp-registration.js';

const temps: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function fakeHome() {
  const home = tmp('sg-reg-home-');
  return {
    home,
    deps: {
      homedir: () => home,
      platform: 'linux' as NodeJS.Platform,
      env: {} as NodeJS.ProcessEnv,
      now: () => new Date('2026-11-03T10:00:00.000Z'),
    },
  };
}

const ENTRY_OPTS = { nodePath: 'C:\\node\\node.exe', serverScript: 'C:\\h\\.stargate\\app\\current\\dist\\adapters\\mcp\\server.js' };

describe('user-level client paths (ADR-0057)', () => {
  it('maps clients to user config files and server bags', () => {
    const deps = { homedir: () => '/home/op', platform: 'linux' as NodeJS.Platform, env: {} };
    expect(userClaudeJsonPath(deps)).toBe(path.join('/home/op', '.claude.json'));
    expect(userCursorMcpPath(deps)).toBe(path.join('/home/op', '.cursor', 'mcp.json'));
    expect(userVscodeMcpPath(deps)).toBe(path.join('/home/op', '.config', 'Code', 'User', 'mcp.json'));
    expect(userVscodeMcpPath({ platform: 'win32', env: { APPDATA: 'C:/Users/op/AppData/Roaming' } })).toBe(
      path.join('C:/Users/op/AppData/Roaming', 'Code', 'User', 'mcp.json'),
    );
    expect(serversBagKey('vscode')).toBe('servers');
    expect(serversBagKey('claude-code')).toBe('mcpServers');
    expect(serversBagKey('cursor')).toBe('mcpServers');
  });

  it('detects installed clients and defaults to Claude Code', () => {
    expect(detectClients({ existsSync: () => false, hasCli: () => false, homedir: () => '/h' })).toEqual([
      'claude-code',
    ]);
    expect(
      detectClients({
        existsSync: (p) => p.endsWith('.cursor'),
        hasCli: (name) => name === 'code',
        homedir: () => '/h',
        platform: 'linux',
        env: {},
      }),
    ).toEqual(['vscode', 'cursor']);
  });
});

describe('registerUserClient', () => {
  it('builds an env-free entry with absolute node and forward slashes', () => {
    expect(buildUserServerEntry('claude-code', ENTRY_OPTS)).toEqual({
      type: 'stdio',
      command: 'C:/node/node.exe',
      args: ['C:/h/.stargate/app/current/dist/adapters/mcp/server.js'],
    });
    expect(buildUserServerEntry('cursor', ENTRY_OPTS)).not.toHaveProperty('type');
    expect(buildUserServerEntry('vscode', ENTRY_OPTS)).not.toHaveProperty('env');
  });

  it('upserts into ~/.claude.json keeping every other key', () => {
    const { deps } = fakeHome();
    const file = userClaudeJsonPath(deps);
    fs.writeFileSync(
      file,
      JSON.stringify({
        numStartups: 7,
        projects: { 'C:/Repo/x': { allowedTools: [] } },
        mcpServers: { atlassian: { command: 'npx', args: ['atl'] }, 'stargate-sdd': { command: 'old', args: [] } },
      }),
    );
    registerUserClient('claude-code', buildUserServerEntry('claude-code', ENTRY_OPTS), deps);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(doc.numStartups).toBe(7);
    expect(doc.projects).toEqual({ 'C:/Repo/x': { allowedTools: [] } });
    expect(doc.mcpServers.atlassian).toEqual({ command: 'npx', args: ['atl'] });
    expect(doc.mcpServers['stargate-sdd'].command).toBe('C:/node/node.exe');
    expect(readUserRegistration('claude-code', deps)?.args[0]).toContain('/app/current/');
  });

  it('writes VS Code under servers with a backup of the previous file', () => {
    const { deps } = fakeHome();
    const file = userMcpConfigPath('vscode', deps);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '// jsonc comment\n{ "servers": { "other": { "command": "x", "args": [] } } }\n');
    registerUserClient('vscode', buildUserServerEntry('vscode', ENTRY_OPTS), deps);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(Object.keys(doc.servers).sort()).toEqual(['other', 'stargate-sdd']);
    expect(fs.readdirSync(path.dirname(file)).some((n) => n.endsWith('.bak'))).toBe(true);
  });

  it('is a no-op when the entry is already current', () => {
    const { deps } = fakeHome();
    const entry = buildUserServerEntry('cursor', ENTRY_OPTS);
    const file = registerUserClient('cursor', entry, deps);
    const before = fs.statSync(file).mtimeMs;
    registerUserClient('cursor', entry, deps);
    expect(fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.bak'))).toHaveLength(0);
    expect(fs.statSync(file).mtimeMs).toBe(before);
  });

  it('unregisters only the stargate-sdd key', () => {
    const { deps } = fakeHome();
    registerUserClient('cursor', buildUserServerEntry('cursor', ENTRY_OPTS), deps);
    expect(listUserRegistrations(deps).map((r) => r.client)).toEqual(['cursor']);
    expect(unregisterUserClient('cursor', deps)).toBe(userCursorMcpPath(deps));
    expect(unregisterUserClient('cursor', deps)).toBeUndefined();
    expect(listUserRegistrations(deps)).toEqual([]);
  });
});

describe('legacy project-scope entries (ADR-0057 Phase 4)', () => {
  it('finds project files and Claude local-scope entries, then strips them with backups', () => {
    const { deps } = fakeHome();
    const ticket = tmp('sg-reg-ticket-');
    const known = tmp('sg-reg-known-');
    fs.writeFileSync(
      path.join(ticket, '.mcp.json'),
      JSON.stringify({ mcpServers: { 'stargate-sdd': { command: 'node', args: ['x'], env: { STARGATE_WORKSPACE_ROOT: 'C:/a' } }, atlassian: { command: 'a', args: [] } } }),
    );
    fs.mkdirSync(path.join(known, '.vscode'));
    fs.writeFileSync(
      path.join(known, '.vscode', 'mcp.json'),
      JSON.stringify({ servers: { 'stargate-sdd': { command: 'node', args: ['x'] } } }),
    );
    fs.writeFileSync(
      userClaudeJsonPath(deps),
      JSON.stringify({
        projects: {
          [known]: { mcpServers: { 'stargate-sdd': { command: 'node', args: [] }, keep: { command: 'k', args: [] } } },
        },
      }),
    );

    const hits = findProjectRegistrations([ticket], deps);
    expect(hits.map((h) => h.kind).sort()).toEqual(['claude-local', 'file', 'file']);

    const removed = removeProjectRegistrations(hits, deps);
    expect(removed).toHaveLength(3);
    const ticketDoc = JSON.parse(fs.readFileSync(path.join(ticket, '.mcp.json'), 'utf8'));
    expect(ticketDoc.mcpServers).toEqual({ atlassian: { command: 'a', args: [] } });
    expect(fs.existsSync(path.join(known, '.vscode', 'mcp.json'))).toBe(false);
    expect(removed.find((r) => r.deletedFile)?.backup).toMatch(/\.bak$/);
    const claude = JSON.parse(fs.readFileSync(userClaudeJsonPath(deps), 'utf8'));
    expect(claude.projects[known].mcpServers).toEqual({ keep: { command: 'k', args: [] } });
    expect(findProjectRegistrations([ticket], deps)).toEqual([]);
  });
});
