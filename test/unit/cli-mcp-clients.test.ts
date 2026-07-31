import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mergeMcpConfig } from '../../src/adapters/cli/init.js';
import {
  ALL_MCP_CLIENT_IDS,
  MCP_CLIENT_DESCRIPTORS,
  detectClients,
  globalMcpConfigPath,
  projectMcpConfigPath,
  serversBagKey,
} from '../../src/adapters/cli/mcp-clients.js';

const entry = {
  command: 'npx',
  args: ['-y', 'stargate-sdd'],
  env: { STARGATE_WORKSPACE_ROOT: '/repos/app' },
};

describe('MCP client descriptor table', () => {
  it('maps each client to the ADR-0018 schema key and project path', () => {
    expect(MCP_CLIENT_DESCRIPTORS.vscode).toMatchObject({
      serversBagKey: 'servers',
      projectRelativePath: path.join('.vscode', 'mcp.json'),
      supportsGlobal: true,
    });
    expect(MCP_CLIENT_DESCRIPTORS.cursor).toMatchObject({
      serversBagKey: 'mcpServers',
      projectRelativePath: path.join('.cursor', 'mcp.json'),
      supportsGlobal: true,
    });
    expect(MCP_CLIENT_DESCRIPTORS['claude-code']).toMatchObject({
      serversBagKey: 'mcpServers',
      projectRelativePath: '.mcp.json',
      supportsGlobal: false,
    });
  });

  it('resolves project config paths from the table', () => {
    const target = path.resolve('/repos/app');
    expect(projectMcpConfigPath(target, 'vscode')).toBe(path.join(target, '.vscode', 'mcp.json'));
    expect(projectMcpConfigPath(target, 'cursor')).toBe(path.join(target, '.cursor', 'mcp.json'));
    expect(projectMcpConfigPath(target, 'claude-code')).toBe(path.join(target, '.mcp.json'));
  });

  it('resolves global cursor and vscode paths', () => {
    const home = path.resolve('/home/op');
    expect(globalMcpConfigPath('cursor', home)).toBe(path.join(home, '.cursor', 'mcp.json'));
    expect(globalMcpConfigPath('vscode', home, { platform: 'linux' })).toBe(
      path.join(home, '.config', 'Code', 'User', 'mcp.json'),
    );
    expect(globalMcpConfigPath('claude-code', home)).toBeNull();
  });
});

describe('serversBagKey + mergeMcpConfig', () => {
  it('uses servers for vscode and mcpServers for cursor and claude-code', () => {
    expect(serversBagKey('vscode')).toBe('servers');
    expect(serversBagKey('cursor')).toBe('mcpServers');
    expect(serversBagKey('claude-code')).toBe('mcpServers');
  });

  it('writes claude-code project config under mcpServers', () => {
    const merged = mergeMcpConfig(null, entry, false, 'claude-code');
    expect(merged.mcpServers).toEqual({ 'stargate-sdd': entry });
    expect(merged.servers).toBeUndefined();
  });

  it('refuses overwrite without --force for every client schema', () => {
    for (const client of ALL_MCP_CLIENT_IDS) {
      const key = serversBagKey(client);
      const existing = { [key]: { 'stargate-sdd': { command: 'old' } } };
      expect(() => mergeMcpConfig(existing, entry, false, client)).toThrow(/already exists.*--force/i);
    }
  });
});

describe('detectClients', () => {
  const target = path.resolve('/repos/workspace');

  it('defaults to vscode when no signals match', () => {
    expect(
      detectClients(target, { existsSync: () => false, hasCodeCli: () => false }),
    ).toEqual(['vscode']);
  });

  it('detects vscode from .vscode folder or code CLI', () => {
    expect(
      detectClients(target, {
        existsSync: (p) => p === path.join(target, '.vscode'),
        hasCodeCli: () => false,
      }),
    ).toEqual(['vscode']);
    expect(
      detectClients(target, {
        existsSync: () => false,
        hasCodeCli: () => true,
      }),
    ).toEqual(['vscode']);
  });

  it('detects multiple clients in VS Code-first order', () => {
    const home = path.resolve('/home/op');
    const detected = detectClients(target, {
      homedir: () => home,
      hasCodeCli: () => false,
      existsSync: (p) =>
        p === path.join(target, '.cursor') ||
        p === path.join(target, '.mcp.json') ||
        p === path.join(home, '.cursor', 'mcp.json'),
    });
    expect(detected).toEqual(['cursor', 'claude-code']);
  });
});
