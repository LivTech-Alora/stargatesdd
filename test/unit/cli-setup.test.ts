import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeWorkspaceRootEnv } from '../../src/adapters/cli/init.js';
import {
  parseClientSelection,
  parseSetupArgs,
  quickDefaultClients,
  resolvePerClientGlobal,
  resolveSetupClients,
  runSetup,
  SetupError,
  warnGlobalTopologyEnv,
  wizardDefaultClients,
} from '../../src/adapters/cli/setup.js';
import { workspaceConfigPath } from '../../src/domain/auto-index-policy.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-setup-'));
  tempDirs.push(dir);
  return dir;
}

function persistUnderTarget(target: string) {
  return (
    policy: 'off' | 'ask' | 'missing-text',
    scope: 'workspace' | 'user',
    t: string,
  ): string => {
    const file =
      scope === 'user' ? path.join(target, 'user-auto-index.json') : workspaceConfigPath(t);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ autoIndex: policy }), 'utf8');
    return file;
  };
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
      extraRoots: undefined,
      workspaceFile: undefined,
      includeWorkspaceDir: undefined,
      codeProfile: undefined,
      seedDefaults: false,
      forceDefaults: undefined,
      gitignoreExclude: true,
      noWorkspaceMcp: undefined,
      alsoTargetMcp: undefined,
      aloraTemplate: undefined,
      includeDb: undefined,
      indexNow: undefined,
      mounts: undefined,
      classicSticky: undefined,
      enableOptional: undefined,
      connectRepo: undefined,
      connectLabel: undefined,
      watchEnabled: undefined,
      purgeDuplicateMcp: undefined,
      hooks: undefined,
      fromDiscoveryConfig: undefined,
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
        '--extra-roots',
        'C:/Repo/alora-plus',
        '--workspace',
        'ws.code-workspace',
        '--code-profile',
        'alora',
        '--include-workspace-dir',
        '--force-defaults',
        '--no-workspace-mcp',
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
      extraRoots: ['C:/Repo/alora-plus'],
      workspaceFile: path.resolve(cwd, 'ws.code-workspace'),
      includeWorkspaceDir: true,
      codeProfile: 'alora',
      seedDefaults: true,
      forceDefaults: true,
      noWorkspaceMcp: true,
    });
  });

  it('defaults seedDefaults on when --workspace is present', () => {
    expect(parseSetupArgs(['--workspace', 'ws.code-workspace'], cwd).seedDefaults).toBe(true);
  });

  it('honors --no-seed-defaults even with --workspace', () => {
    expect(
      parseSetupArgs(
        ['--workspace', 'ws.code-workspace', '--no-seed-defaults'],
        cwd,
      ).seedDefaults,
    ).toBe(false);
  });

  it('honors --seed-defaults without workspace', () => {
    expect(parseSetupArgs(['--seed-defaults'], cwd).seedDefaults).toBe(true);
  });

  it('parses --from-discovery-config', () => {
    expect(parseSetupArgs(['--from-discovery-config'], cwd).fromDiscoveryConfig).toBe(true);
  });

  it('honors --no-gitignore-exclude', () => {
    expect(parseSetupArgs(['--no-gitignore-exclude'], cwd).gitignoreExclude).toBe(false);
  });

  it('parses --hooks and --no-hooks', () => {
    expect(parseSetupArgs(['--hooks'], cwd).hooks).toBe(true);
    expect(parseSetupArgs(['--no-hooks'], cwd).hooks).toBe(false);
    expect(parseSetupArgs([], cwd).hooks).toBeUndefined();
  });

  it('auto-sets codeProfile alora when target basename is alora-plus', () => {
    const parsed = parseSetupArgs(['--target', 'C:/Repo/alora-plus'], cwd);
    expect(parsed.codeProfile).toBe('alora');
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

describe('warnGlobalTopologyEnv', () => {
  it('warns when leftover EXTRA_ROOTS is pinned on global VS Code MCP', () => {
    const fakeHome = makeTempDir();
    const vscodeDir = path.join(fakeHome, 'AppData', 'Roaming', 'Code', 'User');
    fs.mkdirSync(vscodeDir, { recursive: true });
    fs.writeFileSync(
      path.join(vscodeDir, 'mcp.json'),
      JSON.stringify({
        servers: {
          'stargate-sdd': {
            command: 'npx',
            args: ['-y', 'stargate-sdd'],
            env: { STARGATE_EXTRA_ROOTS: 'C:/Repo/alora-plus', STARGATE_CODE_PROFILE: 'alora' },
          },
        },
      }),
      'utf8',
    );
    const logs: string[] = [];
    warnGlobalTopologyEnv((m) => logs.push(m), {
      homedir: () => fakeHome,
      env: { APPDATA: path.join(fakeHome, 'AppData', 'Roaming') },
    });
    expect(logs.some((l) => /still has topology env/i.test(l))).toBe(true);
    expect(logs.some((l) => /STARGATE_EXTRA_ROOTS/.test(l))).toBe(true);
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
        { existsSync: (p) => p === path.join(target, '.cursor'), hasCodeCli: () => false },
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

describe('runSetup purge-duplicate-mcp', () => {
  it('purges duplicate stargate-sdd from companion while keeping ticket MCP home', async () => {
    const home = makeTempDir();
    const ticket = path.join(home, 'ticket');
    const plus = path.join(home, 'alora-plus');
    fs.mkdirSync(path.join(ticket, '.vscode'), { recursive: true });
    fs.mkdirSync(path.join(plus, '.vscode'), { recursive: true });
    const ws = path.join(ticket, 't.code-workspace');
    fs.writeFileSync(ws, JSON.stringify({ folders: [{ path: '.' }, { path: '../alora-plus' }] }), 'utf8');

    const entry = { command: 'node', args: ['x'] };
    fs.writeFileSync(
      path.join(plus, '.vscode', 'mcp.json'),
      JSON.stringify({ servers: { 'stargate-sdd': entry, other: { command: 'z' } } }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(plus, 'mcp.json'),
      JSON.stringify({ mcpServers: { 'stargate-sdd': entry } }),
      'utf8',
    );

    const runInitFn = vi.fn(async () => path.join(ticket, '.vscode', 'mcp.json'));
    const logs: string[] = [];

    await runSetup(
      [
        '--yes',
        '--quick',
        '--force',
        '--npx',
        '--no-alora-template',
        '--purge-duplicate-mcp',
        '--clients',
        'vscode,claude-code',
        '--workspace',
        ws,
        '--target',
        plus,
      ],
      {
        isTTY: () => false,
        log: (m) => logs.push(m),
        runInitFn,
        persistAutoIndex: persistUnderTarget(plus),
      },
    );

    expect(fs.existsSync(path.join(plus, 'mcp.json'))).toBe(false);
    const plusDoc = JSON.parse(fs.readFileSync(path.join(plus, '.vscode', 'mcp.json'), 'utf8')) as {
      servers: Record<string, unknown>;
    };
    expect(plusDoc.servers['stargate-sdd']).toBeUndefined();
    expect(plusDoc.servers.other).toEqual({ command: 'z' });
    expect(logs.some((l) => /purge-duplicate-mcp: yes/i.test(l))).toBe(true);
  });
});

describe('purge-duplicate-mcp flags', () => {
  it('parses --purge-duplicate-mcp / --no-purge-duplicate-mcp', () => {
    expect(parseSetupArgs(['--yes', '--purge-duplicate-mcp']).purgeDuplicateMcp).toBe(true);
    expect(parseSetupArgs(['--yes', '--no-purge-duplicate-mcp']).purgeDuplicateMcp).toBe(false);
    expect(parseSetupArgs(['--yes']).purgeDuplicateMcp).toBeUndefined();
  });
});

describe('client defaults', () => {
  it('quick mode prefers vscode when detected (generic path)', () => {
    expect(quickDefaultClients(['cursor', 'vscode'])).toEqual(['vscode']);
    expect(quickDefaultClients(['cursor'])).toEqual(['cursor']);
    expect(quickDefaultClients([])).toEqual(['vscode']);
  });

  it('quick mode prefers vscode+claude-code on Alora path', () => {
    expect(quickDefaultClients(['cursor', 'vscode'], { preferClaudeCode: true })).toEqual([
      'vscode',
      'claude-code',
    ]);
    expect(quickDefaultClients([], { preferClaudeCode: true })).toEqual(['vscode', 'claude-code']);
  });

  it('wizard defaults to vscode+claude-code (bootstrap alignment)', () => {
    expect(wizardDefaultClients(['vscode', 'cursor'])).toEqual(['vscode', 'claude-code']);
    expect(wizardDefaultClients(['cursor', 'claude-code'])).toEqual(['vscode', 'claude-code']);
    expect(wizardDefaultClients([])).toEqual(['vscode', 'claude-code']);
  });
});

describe('parseClientSelection', () => {
  it('allows any ALL_MCP_CLIENT_IDS value (detection is not a gate)', () => {
    const logs: string[] = [];
    expect(
      parseClientSelection('claude-code,vscode', {
        detected: ['vscode'],
        log: (m) => logs.push(m),
        target: 'C:/Repo/ticket',
      }),
    ).toEqual(['vscode', 'claude-code']);
    expect(logs.some((l) => /claude-code was not detected/i.test(l))).toBe(true);
  });

  it('does not throw when selecting claude-code when not detected', () => {
    expect(() =>
      parseClientSelection('claude-code', { detected: ['vscode', 'cursor'] }),
    ).not.toThrow();
  });

  it('rejects unknown client ids', () => {
    expect(() => parseClientSelection('copilot', { detected: [] })).toThrow(/Unknown MCP client/i);
  });
});

describe('resolvePerClientGlobal', () => {
  it('keeps claude-code on project when global requested (soft split)', () => {
    const logs: string[] = [];
    const map = resolvePerClientGlobal(['vscode', 'claude-code'], true, (m) => logs.push(m));
    expect(map.get('vscode')).toBe(true);
    expect(map.get('claude-code')).toBe(false);
    expect(logs.some((l) => /does not support --global/i.test(l))).toBe(true);
  });

  it('all project when global false', () => {
    const map = resolvePerClientGlobal(['vscode', 'claude-code'], false);
    expect(map.get('vscode')).toBe(false);
    expect(map.get('claude-code')).toBe(false);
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
      persistAutoIndex: persistUnderTarget(target),
    });

    expect(written).toHaveLength(2);
    expect(written[1]).toBe(workspaceConfigPath(target));
    expect(JSON.parse(fs.readFileSync(written[1]!, 'utf8')).autoIndex).toBe('ask');
    expect(runInitFn).toHaveBeenCalledWith(
      ['--yes', '--client', 'vscode', '--target', target],
      expect.any(Object),
    );
  });

  it('forwards --extra-roots to init argv', async () => {
    const target = makeTempDir();
    fs.mkdirSync(path.join(target, '.vscode'), { recursive: true });
    const runInitFn = vi.fn(async () => path.join(target, '.vscode', 'mcp.json'));

    await runSetup(
      ['--yes', '--quick', '--target', target, '--extra-roots', 'C:/Repo/alora-plus'],
      {
        isTTY: () => false,
        log: () => undefined,
        runInitFn,
        persistAutoIndex: persistUnderTarget(target),
      },
    );

    expect(runInitFn).toHaveBeenCalledWith(
      expect.arrayContaining(['--extra-roots', 'C:/Repo/alora-plus']),
      expect.any(Object),
    );
  });

  it('seeds text-exclude for known companions when --extra-roots is set', async () => {
    const target = makeTempDir();
    const base = makeTempDir();
    const db = path.join(base, 'aloradatabase');
    const classic = path.join(base, 'aloraclassic');
    fs.mkdirSync(db);
    fs.mkdirSync(classic);
    fs.mkdirSync(path.join(target, '.vscode'), { recursive: true });
    const runInitFn = vi.fn(async () => path.join(target, '.vscode', 'mcp.json'));
    const logs: string[] = [];

    await runSetup(
      [
        '--yes',
        '--quick',
        '--target',
        target,
        '--extra-roots',
        `${db.replace(/\\/g, '/')},${classic.replace(/\\/g, '/')}`,
      ],
      {
        isTTY: () => false,
        log: (m) => logs.push(m),
        runInitFn,
        persistAutoIndex: persistUnderTarget(target),
      },
    );

    expect(fs.existsSync(path.join(db, '.StarGate-SDD', 'text-exclude.json'))).toBe(true);
    expect(fs.existsSync(path.join(classic, '.StarGate-SDD', 'text-exclude.json'))).toBe(true);
    expect(logs.some((l) => l.includes('Seeded text-exclude for aloradatabase'))).toBe(true);
    expect(logs.some((l) => l.includes('Seeded text-exclude for aloraclassic'))).toBe(true);
  });

  it('skips seeding when --no-seed-defaults is set', async () => {
    const target = makeTempDir();
    const base = makeTempDir();
    const classic = path.join(base, 'aloraclassic');
    fs.mkdirSync(classic);
    fs.mkdirSync(path.join(target, '.vscode'), { recursive: true });
    const runInitFn = vi.fn(async () => path.join(target, '.vscode', 'mcp.json'));

    await runSetup(
      [
        '--yes',
        '--quick',
        '--target',
        target,
        '--extra-roots',
        classic.replace(/\\/g, '/'),
        '--no-seed-defaults',
      ],
      {
        isTTY: () => false,
        log: () => undefined,
        runInitFn,
        persistAutoIndex: persistUnderTarget(target),
      },
    );

    expect(fs.existsSync(path.join(classic, '.StarGate-SDD', 'text-exclude.json'))).toBe(false);
  });

  it('delegates cursor project writes via runInit', async () => {
    const target = makeTempDir();
    fs.mkdirSync(path.join(target, '.cursor'), { recursive: true });
    const runInitFn = vi.fn(async () => path.join(target, '.cursor', 'mcp.json'));

    await runSetup(['--yes', '--clients', 'cursor', '--target', target], {
      isTTY: () => false,
      log: () => undefined,
      runInitFn,
      persistAutoIndex: persistUnderTarget(target),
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
      persistAutoIndex: persistUnderTarget(target),
    });

    expect(runInitFn).not.toHaveBeenCalled();
    expect(written[0]).toBe(path.join(target, '.mcp.json'));
    expect(written[1]).toBe(workspaceConfigPath(target));
    const doc = JSON.parse(fs.readFileSync(written[0]!, 'utf8')) as {
      mcpServers: { 'stargate-sdd': { env: Record<string, string> } };
    };
    expect(doc.mcpServers['stargate-sdd'].env.STARGATE_WORKSPACE_ROOT).toBe(
      normalizeWorkspaceRootEnv(target),
    );
  });

  it('writes MCP into the .code-workspace folder only (ticket MCP home)', async () => {
    const target = makeTempDir();
    const ticket = makeTempDir();
    const wsFile = path.join(ticket, 'ticket.code-workspace');
    fs.writeFileSync(
      wsFile,
      JSON.stringify({
        folders: [{ path: '.' }, { path: target }],
      }),
      'utf8',
    );
    const logs: string[] = [];

    const written = await runSetup(
      [
        '--yes',
        '--clients',
        'claude-code,vscode',
        '--target',
        target,
        '--workspace',
        wsFile,
        '--force',
        '--npx',
      ],
      {
        isTTY: () => false,
        log: (m) => logs.push(m),
        persistAutoIndex: persistUnderTarget(target),
      },
    );

    const ticketMcp = path.join(ticket, '.mcp.json');
    const ticketVscode = path.join(ticket, '.vscode', 'mcp.json');
    const targetMcp = path.join(target, '.mcp.json');
    const targetVscode = path.join(target, '.vscode', 'mcp.json');
    expect(written).toContain(ticketMcp);
    expect(written).toContain(ticketVscode);
    expect(written).not.toContain(targetMcp);
    expect(written).not.toContain(targetVscode);
    expect(fs.existsSync(ticketVscode)).toBe(true);
    expect(fs.existsSync(targetMcp)).toBe(false);
    expect(logs.some((l) => l.includes('MCP home (ticket folder)'))).toBe(true);

    const rootEnv = normalizeWorkspaceRootEnv(target);
    for (const file of [ticketMcp]) {
      const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        mcpServers: { 'stargate-sdd': { env: Record<string, string> } };
      };
      expect(doc.mcpServers['stargate-sdd'].env.STARGATE_WORKSPACE_ROOT).toBe(rootEnv);
      expect(doc.mcpServers['stargate-sdd'].env.STARGATE_WORKSPACE_ROOT).not.toBe(
        normalizeWorkspaceRootEnv(ticket),
      );
    }
    for (const file of [ticketVscode]) {
      const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        servers: { 'stargate-sdd': { env: Record<string, string> } };
      };
      expect(doc.servers['stargate-sdd'].env.STARGATE_WORKSPACE_ROOT).toBe(rootEnv);
    }
  });

  it('writes target MCP as well with --also-target-mcp', async () => {
    const target = makeTempDir();
    const ticket = makeTempDir();
    const wsFile = path.join(ticket, 'ticket.code-workspace');
    fs.writeFileSync(wsFile, JSON.stringify({ folders: [{ path: '.' }] }), 'utf8');

    const written = await runSetup(
      [
        '--yes',
        '--clients',
        'claude-code',
        '--target',
        target,
        '--workspace',
        wsFile,
        '--also-target-mcp',
        '--force',
        '--npx',
      ],
      {
        isTTY: () => false,
        log: () => undefined,
        persistAutoIndex: persistUnderTarget(target),
      },
    );

    expect(written).toContain(path.join(ticket, '.mcp.json'));
    expect(written).toContain(path.join(target, '.mcp.json'));
  });

  it('skips ticket MCP with --no-workspace-mcp (target-only)', async () => {
    const target = makeTempDir();
    const ticket = makeTempDir();
    const wsFile = path.join(ticket, 'ticket.code-workspace');
    fs.writeFileSync(wsFile, JSON.stringify({ folders: [{ path: '.' }] }), 'utf8');

    await runSetup(
      [
        '--yes',
        '--clients',
        'claude-code',
        '--target',
        target,
        '--workspace',
        wsFile,
        '--no-workspace-mcp',
        '--force',
        '--npx',
      ],
      {
        isTTY: () => false,
        log: () => undefined,
        persistAutoIndex: persistUnderTarget(target),
      },
    );

    expect(fs.existsSync(path.join(target, '.mcp.json'))).toBe(true);
    expect(fs.existsSync(path.join(ticket, '.mcp.json'))).toBe(false);
  });

  it('registers vscode globally via runInit delegation', async () => {
    const target = makeTempDir();
    const runInitFn = vi.fn(async () => 'vscode:user-profile (code --add-mcp)');

    const written = await runSetup(['--yes', '--global', '--clients', 'vscode', '--target', target], {
      isTTY: () => false,
      log: () => undefined,
      runInitFn,
      persistAutoIndex: persistUnderTarget(target),
    });

    expect(written[0]).toBe('vscode:user-profile (code --add-mcp)');
    expect(written[1]).toBe(path.join(target, 'user-auto-index.json'));
    expect(runInitFn).toHaveBeenCalledWith(
      ['--yes', '--client', 'vscode', '--target', target, '--global'],
      expect.any(Object),
    );
  });

  it('soft-splits claude-code to project when --global is set with vscode', async () => {
    const target = makeTempDir();
    const logs: string[] = [];
    const runInitFn = vi.fn(async () => 'vscode:user-profile (code --add-mcp)');

    const written = await runSetup(
      ['--yes', '--global', '--clients', 'vscode,claude-code', '--target', target, '--force', '--npx'],
      {
        isTTY: () => false,
        log: (m) => logs.push(m),
        runInitFn,
        persistAutoIndex: persistUnderTarget(target),
      },
    );

    expect(runInitFn).toHaveBeenCalledWith(
      expect.arrayContaining(['--global', '--client', 'vscode']),
      expect.any(Object),
    );
    expect(written).toContain(path.join(target, '.mcp.json'));
    expect(logs.some((l) => /does not support --global/i.test(l))).toBe(true);
    expect(logs.some((l) => /mixed \(global for vscode\/cursor; project for claude-code\)/i.test(l))).toBe(
      true,
    );
  });

  it('writes claude-code to project (no abort) when --global --clients claude-code alone', async () => {
    const target = makeTempDir();
    const logs: string[] = [];

    const written = await runSetup(
      ['--yes', '--global', '--clients', 'claude-code', '--target', target, '--force', '--npx'],
      {
        isTTY: () => false,
        log: (m) => logs.push(m),
        runInitFn: vi.fn(),
        persistAutoIndex: persistUnderTarget(target),
      },
    );

    expect(written).toContain(path.join(target, '.mcp.json'));
    expect(logs.some((l) => /does not support --global/i.test(l))).toBe(true);
    expect(fs.existsSync(path.join(target, '.mcp.json'))).toBe(true);
  });

  it('allows interactive selection of claude-code when not detected', async () => {
    const target = makeTempDir();
    fs.mkdirSync(path.join(target, '.vscode'), { recursive: true });
    const logs: string[] = [];
    const prompts: string[] = [];
    const runInitFn = vi.fn(async () => path.join(target, '.vscode', 'mcp.json'));

    await runSetup(['--target', target, '--force', '--npx'], {
      isTTY: () => true,
      ask: async (prompt) => {
        prompts.push(prompt);
        if (/Clients to configure/i.test(prompt)) return 'claude-code';
        if (/Registration scope/i.test(prompt)) return 'p';
        return '';
      },
      confirm: async () => true,
      log: (m) => logs.push(m),
      runInitFn,
      persistAutoIndex: persistUnderTarget(target),
      // Detect vscode only — claude-code not detected
      existsSync: (p) => p === path.join(target, '.vscode') || fs.existsSync(p),
      hasCodeCli: () => true,
    });

    expect(prompts.some((p) => /detection is only a suggestion/i.test(p))).toBe(true);
    expect(prompts.some((p) => /Claude Code needs project/i.test(p))).toBe(true);
    expect(logs.some((l) => /claude-code was not detected/i.test(l))).toBe(true);
    expect(fs.existsSync(path.join(target, '.mcp.json'))).toBe(true);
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
        persistAutoIndex: persistUnderTarget(target),
      },
    );

    expect(written).toHaveLength(3);
    expect(runInitFn).toHaveBeenCalledTimes(2);
    expect(written[2]).toBe(path.join(target, 'user-auto-index.json'));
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

  it('uses wizard default clients (vscode+claude-code) when interactive prompt accepts defaults', async () => {
    const target = makeTempDir();
    fs.mkdirSync(path.join(target, '.vscode'), { recursive: true });
    fs.mkdirSync(path.join(target, '.cursor'), { recursive: true });
    const runInitFn = vi.fn(async () => path.join(target, '.vscode', 'mcp.json'));
    const prompts: string[] = [];

    await runSetup(['--target', target, '--force', '--npx'], {
      isTTY: () => true,
      ask: async (prompt) => {
        prompts.push(prompt);
        // Accept defaults for clients + scope
        return '';
      },
      confirm: async () => true,
      log: () => undefined,
      runInitFn,
      persistAutoIndex: persistUnderTarget(target),
    });

    expect(prompts.some((p) => /\[vscode,claude-code\]/i.test(p))).toBe(true);
    expect(runInitFn).toHaveBeenCalledWith(
      expect.arrayContaining(['--client', 'vscode']),
      expect.any(Object),
    );
    expect(fs.existsSync(path.join(target, '.mcp.json'))).toBe(true);
  });

  it('persists --auto-index missing-text to workspace policy file', async () => {
    const target = makeTempDir();
    fs.mkdirSync(path.join(target, '.vscode'), { recursive: true });
    const runInitFn = vi.fn(async () => path.join(target, '.vscode', 'mcp.json'));

    const written = await runSetup(
      ['--yes', '--quick', '--auto-index', 'missing-text', '--target', target],
      {
        isTTY: () => false,
        log: () => undefined,
        runInitFn,
      },
    );

    const policyFile = workspaceConfigPath(target);
    expect(written).toContain(policyFile);
    expect(JSON.parse(fs.readFileSync(policyFile, 'utf8')).autoIndex).toBe('missing-text');
  });

  it('errors when --from-discovery-config is set but no contract resolves', async () => {
    const target = makeTempDir();
    const fakeHome = makeTempDir();
    await expect(
      runSetup(['--yes', '--from-discovery-config', '--clients', 'claude-code', '--target', target], {
        isTTY: () => false,
        log: () => undefined,
        homedir: () => fakeHome,
        env: { APPDATA: path.join(fakeHome, 'AppData', 'Roaming') },
        persistAutoIndex: persistUnderTarget(target),
      }),
    ).rejects.toThrow(/requires a resolved discovery\.json/i);
  });

  it('derives MCP env, mounts, exclude seeds, and preserves atlassian from discovery.json', async () => {
    const root = makeTempDir();
    const fakeHome = makeTempDir();
    const plus = path.join(root, 'alora-plus');
    const db = path.join(root, 'aloradatabase');
    const docs = path.join(root, 'custom-docs');
    const classicBp = path.join(root, 'classic', 'AloraBP');
    for (const dir of [plus, db, docs, classicBp]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const hash = 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const discoveryPath = path.join(root, 'discovery.json');
    fs.writeFileSync(
      discoveryPath,
      JSON.stringify({
        schemaVersion: 1,
        inputHash: hash,
        units: [
          {
            id: 'alora-plus',
            path: plus.replace(/\\/g, '/'),
            specialists: ['code', 'text'],
            codeProfile: 'alora',
            mounts: [
              {
                id: 'AloraBP',
                path: classicBp.replace(/\\/g, '/'),
                excludePathPrefixes: ['Deploy', 'Alora'],
              },
            ],
          },
          {
            id: 'aloradatabase',
            path: db.replace(/\\/g, '/'),
            specialists: ['code', 'text', 'db'],
            excludePathPrefixes: ['Alora Databases/Scripts'],
          },
          {
            id: 'custom-docs',
            path: docs.replace(/\\/g, '/'),
            specialists: ['text'],
          },
        ],
      }),
      'utf8',
    );
    const mcpPath = path.join(plus, '.mcp.json');
    fs.writeFileSync(
      mcpPath,
      JSON.stringify({
        mcpServers: {
          atlassian: { command: 'npx', args: ['-y', 'mcp-atlassian'] },
        },
      }),
      'utf8',
    );

    const env: NodeJS.ProcessEnv = {
      APPDATA: path.join(fakeHome, 'AppData', 'Roaming'),
      STARGATE_DISCOVERY_CONFIG: discoveryPath,
    };

    const written = await runSetup(
      [
        '--yes',
        '--from-discovery-config',
        '--clients',
        'claude-code',
        '--target',
        plus,
        '--npx',
        '--no-gitignore-exclude',
      ],
      {
        isTTY: () => false,
        log: () => undefined,
        homedir: () => fakeHome,
        env,
        persistAutoIndex: persistUnderTarget(plus),
      },
    );

    const doc = JSON.parse(fs.readFileSync(mcpPath, 'utf8')) as {
      mcpServers: Record<string, { env?: Record<string, string>; command?: string }>;
    };
    expect(doc.mcpServers.atlassian.command).toBe('npx');
    expect(doc.mcpServers['stargate-sdd'].env?.STARGATE_DISCOVERY_HASH).toBe(hash);
    expect(doc.mcpServers['stargate-sdd'].env?.STARGATE_CODE_PROFILE).toBe('alora');
    expect(doc.mcpServers['stargate-sdd'].env?.STARGATE_EXTRA_ROOTS).toContain(
      db.replace(/\\/g, '/'),
    );
    expect(doc.mcpServers['stargate-sdd'].env?.STARGATE_EXTRA_ROOTS).toContain(
      docs.replace(/\\/g, '/'),
    );

    const mountsFile = path.join(plus, '.StarGate-SDD', 'mounts.json');
    expect(fs.existsSync(mountsFile)).toBe(true);
    const mounts = JSON.parse(fs.readFileSync(mountsFile, 'utf8')) as {
      sourceHash: string;
      walkRoots: Array<{ id: string }>;
    };
    expect(mounts.sourceHash).toBe(hash);
    expect(mounts.walkRoots.map((m) => m.id)).toEqual(['AloraBP']);

    const excludeFile = path.join(db, '.StarGate-SDD', 'text-exclude.json');
    expect(fs.existsSync(excludeFile)).toBe(true);
    const exclude = JSON.parse(fs.readFileSync(excludeFile, 'utf8')) as {
      sourceHash: string;
      pathPrefixes: string[];
    };
    expect(exclude.sourceHash).toBe(hash);
    expect(exclude.pathPrefixes).toContain('Alora Databases/Scripts');
    expect(written.some((p) => p.replace(/\\/g, '/').endsWith('mounts.json'))).toBe(true);

    const logs: string[] = [];
    await runSetup(
      [
        '--yes',
        '--from-discovery-config',
        '--clients',
        'claude-code',
        '--target',
        plus,
        '--npx',
        '--no-gitignore-exclude',
      ],
      {
        isTTY: () => false,
        log: (m) => logs.push(m),
        homedir: () => fakeHome,
        env,
        persistAutoIndex: persistUnderTarget(plus),
      },
    );
    expect(logs.some((l) => /unchanged contract|skipping MCP/i.test(l))).toBe(true);
  });
});
