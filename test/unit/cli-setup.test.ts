import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSetupArgs, resolveSetupClients } from '../../src/adapters/cli/setup.js';

describe('parseSetupArgs', () => {
  const cwd = path.resolve('/tmp/project');

  it('defaults to detected clients, ask auto-index, and cwd target', () => {
    expect(parseSetupArgs([], cwd)).toEqual({
      yes: false,
      force: false,
      quick: false,
      global: false,
      clients: 'detected',
      autoIndex: 'ask',
      target: cwd,
      source: undefined,
    });
  });

  it('parses setup flags', () => {
    const parsed = parseSetupArgs(
      [
        '--yes',
        '--force',
        '--quick',
        '--global',
        '--clients',
        'vscode,claude-code',
        '--auto-index',
        'missing-text',
        '--target',
        'nested',
        '--source',
        '../tool',
      ],
      cwd,
    );
    expect(parsed).toMatchObject({
      yes: true,
      force: true,
      quick: true,
      global: true,
      clients: ['vscode', 'claude-code'],
      autoIndex: 'missing-text',
      target: path.resolve(cwd, 'nested'),
      source: path.resolve(cwd, '../tool'),
    });
  });

  it('accepts detected and all client modes', () => {
    expect(parseSetupArgs(['--clients', 'detected'], cwd).clients).toBe('detected');
    expect(parseSetupArgs(['--clients', 'all'], cwd).clients).toBe('all');
  });

  it('rejects unknown clients and auto-index values', () => {
    expect(() => parseSetupArgs(['--clients', 'copilot'], cwd)).toThrow(/Unknown MCP client/i);
    expect(() => parseSetupArgs(['--auto-index', 'always'], cwd)).toThrow(/Unknown --auto-index/i);
  });
});

describe('resolveSetupClients', () => {
  const target = path.resolve('/repos/app');

  it('returns all clients for --clients all', () => {
    expect(resolveSetupClients({ clients: 'all', target })).toEqual(['vscode', 'cursor', 'claude-code']);
  });

  it('uses detection for --clients detected', () => {
    expect(
      resolveSetupClients(
        { clients: 'detected', target },
        { existsSync: (p) => p === path.join(target, '.cursor') },
      ),
    ).toEqual(['cursor']);
  });

  it('preserves VS Code-first order for explicit lists', () => {
    expect(resolveSetupClients({ clients: ['claude-code', 'vscode', 'cursor'], target })).toEqual([
      'vscode',
      'cursor',
      'claude-code',
    ]);
  });
});
