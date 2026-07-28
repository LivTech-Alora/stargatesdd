import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeWorkspaceRootEnv } from '../../src/adapters/cli/init.js';
import {
  parseSetupArgs,
  quickDefaultClients,
  resolveSetupClients,
  runSetup,
  SetupError,
  wizardDefaultClients,
} from '../../src/adapters/cli/setup.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-setup-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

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
      local: undefined,
      npx: undefined,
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

describe('client defaults', () => {
  it('quick mode prefers vscode when detected', () => {
    expect(quickDefaultClients(['cursor', 'vscode'])).toEqual(['vscode']);
    expect(quickDefaultClients(['cursor'])).toEqual(['cursor']);
    expect(quickDefaultClients([])).toEqual(['vscode']);
  });

  it('wizard defaults to vscode only when vscode and cursor are detected', () => {
    expect(wizardDefaultClients(['vscode', 'cursor'])).toEqual(['vscode']);
    expect(wizardDefaultClients(['cursor', 'claude-code'])).toEqual(['cursor', 'claude-code']);
  });
});

describe('runSetup', () => {
  it('refuses non-TTY without --yes', async () => {
    const target = makeTempDir();
    await expect(
      runSetup(['--target', target], {
        isTTY: () => false,
        log: () => undefined,
      }),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/Refusing to run setup without confirmation/i),
    });
  });

  it('writes VS Code project config with --yes --quick', async () => {
    const target = makeTempDir();
    fs.mkdirSync(path.join(target, '.vscode'), { recursive: true });
    const runInitFn = vi.fn(async () => path.join(target, '.vscode', 'mcp.json'));

    const written = await runSetup(['--yes', '--quick', '--target', target], {
      isTTY: () => false,
      log: () => undefined,
      runInitFn,
    });

    expect(written).toHaveLength(1);
    expect(runInitFn).toHaveBeenCalledWith(
      ['--yes', '--client', 'vscode', '--target', target],
      expect.any(Object),
    );
  });

  it('delegates cursor project writes via runInit', async () => {
    const target = makeTempDir();
    fs.mkdirSync(path.join(target, '.cursor'), { recursive: true });
    const runInitFn = vi.fn(async () => path.join(target, '.cursor', 'mcp.json'));

    await runSetup(['--yes', '--clients', 'cursor', '--target', target], {
      isTTY: () => false,
      log: () => undefined,
      runInitFn,
    });

    expect(runInitFn).toHaveBeenCalledWith(
      ['--yes', '--client', 'cursor', '--target', target],
      expect.any(Object),
    );
  });

  it('writes claude-code project config using shared merge helpers', async () => {
    const target = makeTempDir();
    const runInitFn = vi.fn();

    const written = await runSetup(['--yes', '--clients', 'claude-code', '--target', target], {
      isTTY: () => false,
      log: () => undefined,
      runInitFn,
    });

    expect(runInitFn).not.toHaveBeenCalled();
    expect(written).toEqual([path.join(target, '.mcp.json')]);
    const doc = JSON.parse(fs.readFileSync(written[0]!, 'utf8')) as {
      mcpServers: { 'stargate-sdd': { env: Record<string, string> } };
    };
    expect(doc.mcpServers['stargate-sdd'].env.STARGATE_WORKSPACE_ROOT).toBe(
      normalizeWorkspaceRootEnv(target),
    );
  });

  it('registers vscode globally via runInit delegation', async () => {
    const target = makeTempDir();
    const runInitFn = vi.fn(async () => 'vscode:user-profile (code --add-mcp)');

    const written = await runSetup(['--yes', '--global', '--clients', 'vscode', '--target', target], {
      isTTY: () => false,
      log: () => undefined,
      runInitFn,
    });

    expect(written).toEqual(['vscode:user-profile (code --add-mcp)']);
    expect(runInitFn).toHaveBeenCalledWith(
      ['--yes', '--client', 'vscode', '--target', target, '--global'],
      expect.any(Object),
    );
  });

  it('rejects claude-code global registration', async () => {
    const target = makeTempDir();
    await expect(
      runSetup(['--yes', '--global', '--clients', 'claude-code', '--target', target], {
        isTTY: () => false,
        log: () => undefined,
        runInitFn: vi.fn(),
      }),
    ).rejects.toBeInstanceOf(SetupError);
  });

  it('supports multi-client global setup for vscode and cursor', async () => {
    const target = makeTempDir();
    const runInitFn = vi
      .fn()
      .mockResolvedValueOnce('vscode:user-profile (code --add-mcp)')
      .mockResolvedValueOnce(path.join('/home/op', '.cursor', 'mcp.json'));

    const written = await runSetup(
      ['--yes', '--global', '--clients', 'vscode,cursor', '--target', target],
      {
        isTTY: () => false,
        log: () => undefined,
        runInitFn,
      },
    );

    expect(written).toHaveLength(2);
    expect(runInitFn).toHaveBeenCalledTimes(2);
  });

  it('aborts when confirmation is declined', async () => {
    const target = makeTempDir();
    fs.mkdirSync(path.join(target, '.vscode'), { recursive: true });
    const runInitFn = vi.fn();

    await expect(
      runSetup(['--quick', '--target', target], {
        isTTY: () => true,
        confirm: async () => false,
        log: () => undefined,
        runInitFn,
      }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/Aborted/i), exitCode: 0 });

    expect(runInitFn).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(target, '.vscode', 'mcp.json'))).toBe(false);
  });

  it('uses wizard default clients when interactive prompt accepts defaults', async () => {
    const target = makeTempDir();
    fs.mkdirSync(path.join(target, '.vscode'), { recursive: true });
    fs.mkdirSync(path.join(target, '.cursor'), { recursive: true });
    const runInitFn = vi.fn(async () => path.join(target, '.vscode', 'mcp.json'));

    await runSetup(['--target', target], {
      isTTY: () => true,
      ask: async () => '',
      confirm: async () => true,
      log: () => undefined,
      runInitFn,
    });

    expect(runInitFn).toHaveBeenCalledWith(
      ['--yes', '--client', 'vscode', '--target', target],
      expect.any(Object),
    );
  });
});
