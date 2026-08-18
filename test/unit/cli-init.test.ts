import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InitError,
  backupMcpJson,
  buildServerEntry,
  describeServerEntryMode,
  loadMcpJsonForWrite,
  mergeMcpConfig,
  mergeServerEntryEnv,
  mcpConfigPath,
  normalizeWorkspaceRootEnv,
  packageRootFromHere,
  parseInitArgs,
  readMcpJson,
  resolveLocalPackageRoot,
  runInit,
  userCursorMcpPath,
  resolveWorkspaceMcpWriteRoot,
  resolveMcpConfigWriteRoots,
  writeProjectMcpConfig,
} from '../../src/adapters/cli/init.js';
import { projectMcpConfigPath } from '../../src/adapters/cli/mcp-clients.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-init-'));
  tempDirs.push(dir);
  return dir;
}

function expectedDefaultCommand(): 'node' | 'npx' {
  const serverJs = path.join(packageRootFromHere(), 'dist', 'adapters', 'mcp', 'server.js');
  return fs.existsSync(serverJs) ? 'node' : 'npx';
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('parseInitArgs', () => {
  it('defaults target to cwd and parses aliases', () => {
    const cwd = path.resolve('/tmp/project');
    expect(parseInitArgs([], cwd)).toEqual({
      yes: false,
      force: false,
      global: false,
      client: 'cursor',
      target: cwd,
      source: undefined,
      local: undefined,
      npx: undefined,
      extraRoots: undefined,
      workspaceFile: undefined,
      includeWorkspaceDir: undefined,
      codeProfile: undefined,
      noWorkspaceMcp: undefined,
    });
    const parsed = parseInitArgs(
      ['--yes', '--force', '--target', 'nested', '--source', '../tool'],
      cwd,
    );
    expect(parsed.yes).toBe(true);
    expect(parsed.force).toBe(true);
    expect(parsed.global).toBe(false);
    expect(parsed.client).toBe('cursor');
    expect(parsed.target).toBe(path.resolve(cwd, 'nested'));
    expect(parsed.source).toBe(path.resolve(cwd, '../tool'));
  });

  it('parses --extra-roots CSV and --workspace', () => {
    const cwd = path.resolve('/tmp/project');
    const parsed = parseInitArgs(
      [
        '--extra-roots',
        'C:/Repo/alora-plus,C:/Repo/other',
        '--workspace',
        'app.code-workspace',
        '--no-workspace-mcp',
      ],
      cwd,
    );
    expect(parsed.extraRoots).toEqual(['C:/Repo/alora-plus', 'C:/Repo/other']);
    expect(parsed.workspaceFile).toBe(path.resolve(cwd, 'app.code-workspace'));
    expect(parsed.noWorkspaceMcp).toBe(true);
  });

  it('accepts --cwd as an alias for --target', () => {
    const cwd = path.resolve('/tmp/a');
    expect(parseInitArgs(['--cwd', 'b'], cwd).target).toBe(path.resolve(cwd, 'b'));
  });

  it('parses --global and --client vscode', () => {
    const cwd = path.resolve('/tmp/project');
    expect(parseInitArgs(['--global', '--yes'], cwd)).toMatchObject({
      global: true,
      client: 'cursor',
      yes: true,
    });
    expect(parseInitArgs(['--client', 'vscode'], cwd).client).toBe('vscode');
  });

  it('parses --local and --npx', () => {
    const cwd = path.resolve('/tmp/project');
    expect(parseInitArgs(['--local'], cwd).local).toBe(true);
    expect(parseInitArgs(['--npx'], cwd).npx).toBe(true);
  });

  it('rejects --local with --npx', () => {
    expect(() => parseInitArgs(['--local', '--npx'], path.resolve('/tmp'))).toThrow(/not both/i);
  });
});

describe('resolveLocalPackageRoot', () => {
  it('returns package root when built server.js exists', () => {
    const root = packageRootFromHere();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    if (!fs.existsSync(serverJs)) {
      return;
    }
    expect(resolveLocalPackageRoot()).toBe(root);
  });

  it('returns undefined when server.js is missing', () => {
    expect(resolveLocalPackageRoot({ existsSync: () => false })).toBeUndefined();
  });
});

describe('describeServerEntryMode', () => {
  it('describes npx when forced', () => {
    expect(describeServerEntryMode(undefined, { npx: true }, { existsSync: () => true })).toBe(
      'npx -y stargate-sdd',
    );
  });

  it('describes local when dist exists', () => {
    const root = packageRootFromHere();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    if (!fs.existsSync(serverJs)) {
      return;
    }
    expect(describeServerEntryMode(undefined, {}, {})).toBe('local (node …/server.js)');
  });
});

describe('mcpConfigPath', () => {
  it('uses project .cursor/mcp.json by default', () => {
    const target = path.resolve('/repos/app');
    expect(mcpConfigPath(target)).toBe(path.join(target, '.cursor', 'mcp.json'));
  });

  it('uses project .vscode/mcp.json for vscode client', () => {
    const target = path.resolve('/repos/app');
    expect(mcpConfigPath(target, { client: 'vscode' })).toBe(
      path.join(target, '.vscode', 'mcp.json'),
    );
  });

  it('uses user-profile VS Code mcp.json for --global vscode', () => {
    const home = path.resolve('/home/op');
    expect(
      mcpConfigPath(path.resolve('/repos/app'), { global: true, client: 'vscode' }, {
        homedir: () => home,
        platform: 'linux',
      }),
    ).toBe(path.join(home, '.config', 'Code', 'User', 'mcp.json'));
  });

  it('uses user-profile .cursor/mcp.json for --global cursor', () => {
    const home = path.resolve('/home/op');
    expect(mcpConfigPath(path.resolve('/repos/app'), { global: true }, { homedir: () => home })).toBe(
      path.join(home, '.cursor', 'mcp.json'),
    );
    expect(userCursorMcpPath({ homedir: () => home })).toBe(path.join(home, '.cursor', 'mcp.json'));
  });
});

describe('buildServerEntry', () => {
  it('defaults to npx when no local dist is available', () => {
    const target = path.resolve('/repos/my-app');
    const entry = buildServerEntry(target, undefined, { existsSync: () => false }, { npx: true });
    expect(entry).toEqual({
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      env: { STARGATE_WORKSPACE_ROOT: normalizeWorkspaceRootEnv(target) },
    });
  });

  it('auto-uses local node entry when built dist exists at package root', () => {
    const target = path.resolve('/repos/my-app');
    const root = packageRootFromHere();
    const serverJs = path.join(root, 'dist', 'adapters', 'mcp', 'server.js');
    if (!fs.existsSync(serverJs)) {
      return;
    }
    const entry = buildServerEntry(target);
    expect(entry.command).toBe('node');
    expect(entry.args).toEqual([serverJs.replace(/\\/g, '/')]);
    expect(entry.env?.STARGATE_WORKSPACE_ROOT).toBe(normalizeWorkspaceRootEnv(target));
  });

  it('omits STARGATE_WORKSPACE_ROOT for global entries', () => {
    const target = path.resolve('/repos/my-app');
    const entry = buildServerEntry(target, undefined, { existsSync: () => false }, {
      global: true,
      npx: true,
    });
    expect(entry).toEqual({
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
    });
    expect(entry.env).toBeUndefined();
  });

  it('omits EXTRA_ROOTS and CODE_PROFILE on global entries even when provided', () => {
    const target = path.resolve('/repos/my-app');
    const entry = buildServerEntry(target, undefined, { existsSync: () => false }, {
      global: true,
      npx: true,
      extraRoots: ['C:/Repo/alora-plus'],
      codeProfile: 'alora',
      discoveryHash: 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    expect(entry.env).toBeUndefined();
  });

  it('writes STARGATE_EXTRA_ROOTS CSV when companions are provided', () => {
    const target = path.resolve('/repos/my-app');
    const entry = buildServerEntry(target, undefined, { existsSync: () => false }, {
      npx: true,
      extraRoots: ['C:\\Repo\\alora-plus', 'C:/Repo/other'],
    });
    expect(entry.env?.STARGATE_EXTRA_ROOTS).toBe('C:/Repo/alora-plus,C:/Repo/other');
    expect(entry.env?.STARGATE_WORKSPACE_ROOT).toBe(normalizeWorkspaceRootEnv(target));
  });

  it('writes STARGATE_CODE_PROFILE when provided', () => {
    const target = path.resolve('/repos/alora-plus');
    const entry = buildServerEntry(target, undefined, { existsSync: () => false }, {
      npx: true,
      codeProfile: 'alora',
    });
    expect(entry.env?.STARGATE_CODE_PROFILE).toBe('alora');
  });

  it('builds a node source entry when --source server.js exists', () => {
    const target = makeTempDir();
    const sourceRoot = makeTempDir();
    const serverJs = path.join(sourceRoot, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '// stub\n', 'utf8');

    const entry = buildServerEntry(target, sourceRoot);
    expect(entry.command).toBe('node');
    expect(entry.args).toEqual([serverJs.replace(/\\/g, '/')]);
    expect(entry.env.STARGATE_WORKSPACE_ROOT).toBe(normalizeWorkspaceRootEnv(target));
  });

  it('fails clearly when --local is set but dist is missing', () => {
    expect(() =>
      buildServerEntry(makeTempDir(), undefined, { existsSync: () => false }, { local: true }),
    ).toThrow(/Local MCP server not found/i);
  });

  it('fails clearly when --source server.js is missing', () => {
    const sourceRoot = makeTempDir();
    expect(() => buildServerEntry(makeTempDir(), sourceRoot)).toThrow(InitError);
    expect(() => buildServerEntry(makeTempDir(), sourceRoot)).toThrow(/Source MCP server not found/);
  });
});

describe('mergeServerEntryEnv', () => {
  it('preserves unrelated env keys when replacing stargate-sdd', () => {
    const previous = {
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      env: {
        STARGATE_WORKSPACE_ROOT: '/old',
        CUSTOM_FLAG: 'keep-me',
        STARGATE_EXTRA_ROOTS: 'C:/Repo/old-companion',
      },
    };
    const next = {
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      env: {
        STARGATE_WORKSPACE_ROOT: '/new',
        STARGATE_EXTRA_ROOTS: 'C:/Repo/alora-plus',
      },
    };
    expect(mergeServerEntryEnv(previous, next)).toEqual({
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      env: {
        STARGATE_WORKSPACE_ROOT: '/new',
        CUSTOM_FLAG: 'keep-me',
        STARGATE_EXTRA_ROOTS: 'C:/Repo/alora-plus',
      },
    });
  });

  it('strips WORKSPACE_ROOT and EXTRA_ROOTS for global merges', () => {
    const merged = mergeServerEntryEnv(
      { command: 'npx', args: ['-y', 'stargate-sdd'], env: { STARGATE_WORKSPACE_ROOT: '/x' } },
      { command: 'npx', args: ['-y', 'stargate-sdd'], env: { STARGATE_EXTRA_ROOTS: 'C:/Repo/a' } },
      { global: true },
    );
    expect(merged.env).toBeUndefined();
  });

  it('strips topology env (EXTRA_ROOTS / CODE_PROFILE / DISCOVERY_HASH) for global merges', () => {
    const merged = mergeServerEntryEnv(
      {
        command: 'npx',
        args: ['-y', 'stargate-sdd'],
        env: {
          STARGATE_WORKSPACE_ROOT: '/x',
          STARGATE_EXTRA_ROOTS: 'C:/Repo/a',
          STARGATE_CODE_PROFILE: 'alora',
          STARGATE_DISCOVERY_HASH: 'sha256:abc',
          STARGATE_WATCH: '1',
        },
      },
      {
        command: 'npx',
        args: ['-y', 'stargate-sdd'],
        env: { STARGATE_EXTRA_ROOTS: 'C:/Repo/a', STARGATE_CODE_PROFILE: 'alora' },
      },
      { global: true },
    );
    expect(merged.env?.STARGATE_WORKSPACE_ROOT).toBeUndefined();
    expect(merged.env?.STARGATE_EXTRA_ROOTS).toBeUndefined();
    expect(merged.env?.STARGATE_CODE_PROFILE).toBeUndefined();
    expect(merged.env?.STARGATE_DISCOVERY_HASH).toBeUndefined();
    expect(merged.env?.STARGATE_WATCH).toBe('1');
  });
});

describe('mergeMcpConfig', () => {
  const entry = {
    command: 'npx',
    args: ['-y', 'stargate-sdd'],
    env: { STARGATE_WORKSPACE_ROOT: '/repos/app' },
  };

  it('creates mcpServers when missing and keeps unrelated keys', () => {
    const merged = mergeMcpConfig({ other: true, mcpServers: { other: { command: 'x' } } }, entry, false);
    expect(merged.other).toBe(true);
    expect(merged.mcpServers).toEqual({
      other: { command: 'x' },
      'stargate-sdd': entry,
    });
  });

  it('writes servers key for vscode client', () => {
    const merged = mergeMcpConfig({ servers: { other: { command: 'x' } } }, entry, false, 'vscode');
    expect(merged.servers).toEqual({
      other: { command: 'x' },
      'stargate-sdd': entry,
    });
    expect(merged.mcpServers).toBeUndefined();
  });

  it('refuses when stargate-sdd already exists without --force', () => {
    expect(() =>
      mergeMcpConfig({ mcpServers: { 'stargate-sdd': { command: 'old' } } }, entry, false),
    ).toThrow(/already exists.*--force/i);
  });

  it('replaces stargate-sdd when --force is set', () => {
    const merged = mergeMcpConfig(
      { mcpServers: { 'stargate-sdd': { command: 'old' }, keep: { command: 'y' } } },
      entry,
      true,
    );
    expect(merged.mcpServers).toEqual({
      'stargate-sdd': entry,
      keep: { command: 'y' },
    });
  });
});

describe('backupMcpJson', () => {
  it('copies existing file to a timestamped bak path', () => {
    const dir = makeTempDir();
    const filePath = path.join(dir, 'mcp.json');
    fs.writeFileSync(filePath, '{"mcpServers":{}}', 'utf8');
    const bak = backupMcpJson(filePath, {
      now: () => new Date('2026-07-27T12:00:00.000Z'),
    });
    expect(bak).toBe(`${filePath}.bak.2026-07-27T12-00-00-000Z`);
    expect(fs.readFileSync(bak!, 'utf8')).toBe('{"mcpServers":{}}');
  });

  it('returns null when file is missing', () => {
    expect(backupMcpJson(path.join(makeTempDir(), 'missing.json'))).toBeNull();
  });
});

describe('readMcpJson / loadMcpJsonForWrite / writeProjectMcpConfig resilience', () => {
  it('returns null for a missing file', () => {
    expect(readMcpJson(path.join(makeTempDir(), 'missing.mcp.json'))).toBeNull();
  });

  it('returns null for an empty file', () => {
    const filePath = path.join(makeTempDir(), '.mcp.json');
    fs.writeFileSync(filePath, '   \n', 'utf8');
    expect(readMcpJson(filePath)).toBeNull();
  });

  it('returns null for invalid JSON instead of throwing', () => {
    const filePath = path.join(makeTempDir(), '.mcp.json');
    fs.writeFileSync(filePath, '{ not valid', 'utf8');
    expect(readMcpJson(filePath)).toBeNull();
  });

  it('parses BOM-prefixed and JSONC mcp.json', () => {
    const filePath = path.join(makeTempDir(), '.mcp.json');
    fs.writeFileSync(
      filePath,
      '\uFEFF{\n  // comment\n  "mcpServers": { "other": { "command": "x" } }\n}\n',
      'utf8',
    );
    expect(readMcpJson(filePath)).toEqual({
      mcpServers: { other: { command: 'x' } },
    });
  });

  it('backs up unreadable file and writeProjectMcpConfig merges without aborting', () => {
    const target = makeTempDir();
    const filePath = projectMcpConfigPath(target, 'claude-code');
    fs.writeFileSync(filePath, '{ truncated', 'utf8');
    const logs: string[] = [];
    const written = writeProjectMcpConfig(
      { client: 'claude-code', target, force: true },
      {
        log: (m) => logs.push(m),
        now: () => new Date('2026-08-12T12:00:00.000Z'),
      },
    );
    expect(written).toBe(filePath);
    expect(logs.some((m) => /unreadable or empty mcp\.json/i.test(m))).toBe(true);
    expect(fs.existsSync(`${filePath}.bak.2026-08-12T12-00-00-000Z`)).toBe(true);
    const doc = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      mcpServers: Record<string, unknown>;
    };
    expect(doc.mcpServers['stargate-sdd']).toBeDefined();
  });

  it('preserves other servers when existing mcp.json is valid', () => {
    const target = makeTempDir();
    const filePath = projectMcpConfigPath(target, 'claude-code');
    fs.writeFileSync(
      filePath,
      JSON.stringify({ mcpServers: { other: { command: 'keep-me' } } }, null, 2),
      'utf8',
    );
    writeProjectMcpConfig({ client: 'claude-code', target, force: true }, { log: () => undefined });
    const doc = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      mcpServers: Record<string, unknown>;
    };
    expect(doc.mcpServers.other).toEqual({ command: 'keep-me' });
    expect(doc.mcpServers['stargate-sdd']).toBeDefined();
  });

  it('loadMcpJsonForWrite returns null for missing without warning backup', () => {
    const logs: string[] = [];
    const missing = path.join(makeTempDir(), 'nope.json');
    expect(loadMcpJsonForWrite(missing, { log: (m) => logs.push(m) })).toBeNull();
    expect(logs).toHaveLength(0);
  });
});

describe('runInit (filesystem)', () => {
  it('writes .cursor/mcp.json with --yes and sets workspace env to target', async () => {
    const target = makeTempDir();
    const logs: string[] = [];
    const filePath = await runInit(['--yes', '--target', target], {
      log: (m) => logs.push(m),
    });
    expect(filePath).toBe(mcpConfigPath(target));
    const doc = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      mcpServers: { 'stargate-sdd': { command: string; args: string[]; env: Record<string, string> } };
    };
    const command = expectedDefaultCommand();
    expect(doc.mcpServers['stargate-sdd'].command).toBe(command);
    if (command === 'npx') {
      expect(doc.mcpServers['stargate-sdd']).toEqual({
        command: 'npx',
        args: ['-y', 'stargate-sdd'],
        env: { STARGATE_WORKSPACE_ROOT: normalizeWorkspaceRootEnv(target) },
      });
    } else {
      expect(doc.mcpServers['stargate-sdd'].args[0]).toMatch(/server\.js$/);
      expect(doc.mcpServers['stargate-sdd'].env.STARGATE_WORKSPACE_ROOT).toBe(
        normalizeWorkspaceRootEnv(target),
      );
    }
    expect(logs.some((l) => l.includes(filePath))).toBe(true);
  });

  it('writes STARGATE_EXTRA_ROOTS from --extra-roots', async () => {
    const target = makeTempDir();
    const companion = path.resolve(makeTempDir());
    const filePath = await runInit(
      ['--yes', '--target', target, '--extra-roots', companion, '--npx'],
      { log: () => undefined, existsSync: () => false },
    );
    const doc = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      mcpServers: { 'stargate-sdd': { env: Record<string, string> } };
    };
    expect(doc.mcpServers['stargate-sdd'].env.STARGATE_EXTRA_ROOTS).toBe(
      companion.replace(/\\/g, '/'),
    );
  });

  it('writes STARGATE_EXTRA_ROOTS from multi-folder .code-workspace', async () => {
    const target = makeTempDir();
    const companion = makeTempDir();
    fs.writeFileSync(
      path.join(target, 'demo.code-workspace'),
      JSON.stringify({
        folders: [{ path: '.' }, { path: companion.replace(/\\/g, '/') }],
      }),
      'utf8',
    );
    const filePath = await runInit(['--yes', '--target', target, '--npx'], {
      log: () => undefined,
      existsSync: (p) => fs.existsSync(p),
    });
    const doc = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      mcpServers: { 'stargate-sdd': { env: Record<string, string> } };
    };
    expect(doc.mcpServers['stargate-sdd'].env.STARGATE_EXTRA_ROOTS).toBe(
      path.resolve(companion).replace(/\\/g, '/'),
    );
  });

  it('writes project MCP into the .code-workspace directory only', async () => {
    const target = makeTempDir();
    const ticket = makeTempDir();
    const companion = makeTempDir();
    const wsFile = path.join(ticket, 'app.code-workspace');
    fs.writeFileSync(
      wsFile,
      JSON.stringify({
        folders: [{ path: '.' }, { path: companion.replace(/\\/g, '/') }],
      }),
      'utf8',
    );
    const logs: string[] = [];
    const filePath = await runInit(
      [
        '--yes',
        '--client',
        'vscode',
        '--target',
        target,
        '--workspace',
        wsFile,
        '--force',
        '--npx',
      ],
      { log: (m) => logs.push(m) },
    );

    const ticketPath = path.join(ticket, '.vscode', 'mcp.json');
    expect(filePath).toBe(ticketPath);
    expect(fs.existsSync(ticketPath)).toBe(true);
    expect(fs.existsSync(mcpConfigPath(target, { client: 'vscode' }))).toBe(false);
    expect(logs.some((l) => l.includes('--also-target-mcp'))).toBe(false);

    const rootEnv = normalizeWorkspaceRootEnv(target);
    const doc = JSON.parse(fs.readFileSync(ticketPath, 'utf8')) as {
      servers: { 'stargate-sdd': { env: Record<string, string> } };
    };
    expect(doc.servers['stargate-sdd'].env.STARGATE_WORKSPACE_ROOT).toBe(rootEnv);
    expect(doc.servers['stargate-sdd'].env.STARGATE_EXTRA_ROOTS).toBe(
      path.resolve(companion).replace(/\\/g, '/'),
    );
  });

  it('also writes target MCP with --also-target-mcp', async () => {
    const target = makeTempDir();
    const ticket = makeTempDir();
    const wsFile = path.join(ticket, 'app.code-workspace');
    fs.writeFileSync(wsFile, JSON.stringify({ folders: [{ path: '.' }] }), 'utf8');
    const logs: string[] = [];

    const filePath = await runInit(
      [
        '--yes',
        '--client',
        'vscode',
        '--target',
        target,
        '--workspace',
        wsFile,
        '--also-target-mcp',
        '--force',
        '--npx',
      ],
      { log: (m) => logs.push(m) },
    );

    expect(filePath).toBe(path.join(ticket, '.vscode', 'mcp.json'));
    expect(fs.existsSync(mcpConfigPath(target, { client: 'vscode' }))).toBe(true);
    expect(logs.some((l) => l.includes('--also-target-mcp'))).toBe(true);
  });

  it('resolveWorkspaceMcpWriteRoot skips when dirs match or opted out', () => {
    const dir = path.resolve('/repos/app');
    expect(
      resolveWorkspaceMcpWriteRoot({
        workspaceFile: path.join(dir, 'app.code-workspace'),
        target: dir,
      }),
    ).toBeUndefined();
    expect(
      resolveWorkspaceMcpWriteRoot({
        workspaceFile: path.join('/repos/ticket', 't.code-workspace'),
        target: dir,
        noWorkspaceMcp: true,
      }),
    ).toBeUndefined();
    expect(
      resolveWorkspaceMcpWriteRoot({
        workspaceFile: path.join('/repos/ticket', 't.code-workspace'),
        target: dir,
      }),
    ).toBe(path.resolve('/repos/ticket'));
  });

  it('resolveMcpConfigWriteRoots defaults to ticket-only with --workspace', () => {
    const target = path.resolve('/repos/alora-plus');
    const ticket = path.resolve('/repos/ticket');
    expect(
      resolveMcpConfigWriteRoots({
        workspaceFile: path.join(ticket, 't.code-workspace'),
        target,
      }),
    ).toEqual([ticket]);
    expect(
      resolveMcpConfigWriteRoots({
        workspaceFile: path.join(ticket, 't.code-workspace'),
        target,
        alsoTargetMcp: true,
      }),
    ).toEqual([ticket, target]);
    expect(
      resolveMcpConfigWriteRoots({
        workspaceFile: path.join(ticket, 't.code-workspace'),
        target,
        noWorkspaceMcp: true,
      }),
    ).toEqual([target]);
    expect(resolveMcpConfigWriteRoots({ target })).toEqual([target]);
  });

  it('refuses overwrite without --force', async () => {
    const target = makeTempDir();
    await runInit(['--yes', '--target', target], { log: () => undefined });
    await expect(runInit(['--yes', '--target', target], { log: () => undefined })).rejects.toThrow(
      /already exists.*--force/i,
    );
  });

  it('replaces with --force and preserves unrelated servers', async () => {
    const target = makeTempDir();
    const cursorDir = path.join(target, '.cursor');
    fs.mkdirSync(cursorDir, { recursive: true });
    fs.writeFileSync(
      path.join(cursorDir, 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          other: { command: 'echo' },
          'stargate-sdd': { command: 'old' },
        },
      }),
      'utf8',
    );

    await runInit(['--yes', '--force', '--cwd', target], { log: () => undefined });
    const doc = JSON.parse(fs.readFileSync(mcpConfigPath(target), 'utf8')) as {
      mcpServers: Record<string, { command: string }>;
    };
    expect(doc.mcpServers.other).toEqual({ command: 'echo' });
    expect(doc.mcpServers['stargate-sdd'].command).toBe(expectedDefaultCommand());
  });

  it('requires confirmation when --yes is omitted', async () => {
    const target = makeTempDir();
    await expect(
      runInit(['--target', target], {
        log: () => undefined,
        confirm: async () => false,
      }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/Aborted/i), exitCode: 0 });
    expect(fs.existsSync(mcpConfigPath(target))).toBe(false);
  });

  it('writes source shape when --source points at a built checkout', async () => {
    const target = makeTempDir();
    const sourceRoot = makeTempDir();
    const serverJs = path.join(sourceRoot, 'dist', 'adapters', 'mcp', 'server.js');
    fs.mkdirSync(path.dirname(serverJs), { recursive: true });
    fs.writeFileSync(serverJs, '#!/usr/bin/env node\n', 'utf8');

    await runInit(['--yes', '--target', target, '--source', sourceRoot], { log: () => undefined });
    const doc = JSON.parse(fs.readFileSync(mcpConfigPath(target), 'utf8')) as {
      mcpServers: { 'stargate-sdd': { command: string; args: string[]; env: Record<string, string> } };
    };
    expect(doc.mcpServers['stargate-sdd'].command).toBe('node');
    expect(doc.mcpServers['stargate-sdd'].args[0]).toBe(serverJs.replace(/\\/g, '/'));
    expect(doc.mcpServers['stargate-sdd'].env.STARGATE_WORKSPACE_ROOT).toBe(
      normalizeWorkspaceRootEnv(target),
    );
  });

  it('writes user-profile mcp.json with --global, backup, and --force', async () => {
    const home = makeTempDir();
    const target = makeTempDir();
    const cursorDir = path.join(home, '.cursor');
    fs.mkdirSync(cursorDir, { recursive: true });
    const globalPath = path.join(cursorDir, 'mcp.json');
    fs.writeFileSync(
      globalPath,
      JSON.stringify({ mcpServers: { other: { command: 'keep' }, 'stargate-sdd': { command: 'old' } } }),
      'utf8',
    );

    const logs: string[] = [];
    const filePath = await runInit(['--yes', '--global', '--force', '--target', target, '--npx'], {
      homedir: () => home,
      now: () => new Date('2026-07-27T15:30:00.000Z'),
      log: (m) => logs.push(m),
    });

    expect(filePath).toBe(globalPath);
    const doc = JSON.parse(fs.readFileSync(globalPath, 'utf8')) as {
      mcpServers: Record<string, { command: string; env?: Record<string, string> }>;
    };
    expect(doc.mcpServers.other).toEqual({ command: 'keep' });
    expect(doc.mcpServers['stargate-sdd'].command).toBe('npx');
    expect(doc.mcpServers['stargate-sdd'].env).toBeUndefined();
    expect(logs.some((l) => l.includes('.bak.2026-07-27T15-30-00-000Z'))).toBe(true);
    expect(fs.existsSync(`${globalPath}.bak.2026-07-27T15-30-00-000Z`)).toBe(true);
  });

  it('refuses --global overwrite without --force', async () => {
    const home = makeTempDir();
    const target = makeTempDir();
    fs.mkdirSync(path.join(home, '.cursor'), { recursive: true });
    fs.writeFileSync(
      path.join(home, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { 'stargate-sdd': { command: 'old' } } }),
      'utf8',
    );

    await expect(
      runInit(['--yes', '--global', '--target', target], {
        homedir: () => home,
        log: () => undefined,
      }),
    ).rejects.toThrow(/already exists.*--force/i);
  });

  it('writes .vscode/mcp.json with servers key for --client vscode', async () => {
    const target = makeTempDir();
    const filePath = await runInit(['--yes', '--client', 'vscode', '--target', target], {
      log: () => undefined,
    });
    expect(filePath).toBe(path.join(target, '.vscode', 'mcp.json'));
    const doc = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      servers: { 'stargate-sdd': { command: string } };
      mcpServers?: unknown;
    };
    expect(doc.servers['stargate-sdd'].command).toBe(expectedDefaultCommand());
    expect(doc.mcpServers).toBeUndefined();
  });

  it('writes VS Code global config via file fallback when code CLI is missing', async () => {
    const home = makeTempDir();
    const target = makeTempDir();
    const vscodeDir = path.join(home, 'AppData', 'Roaming', 'Code', 'User');
    fs.mkdirSync(vscodeDir, { recursive: true });
    const globalPath = path.join(vscodeDir, 'mcp.json');

    const filePath = await runInit(
      ['--yes', '--global', '--client', 'vscode', '--target', target, '--npx'],
      {
        homedir: () => home,
        platform: 'win32',
        env: { APPDATA: path.join(home, 'AppData', 'Roaming') },
        execSync: () => {
          throw new Error('missing');
        },
        log: () => undefined,
      },
    );

    expect(filePath).toBe(globalPath);
    const doc = JSON.parse(fs.readFileSync(globalPath, 'utf8')) as {
      servers: { 'stargate-sdd': { command: string; env?: Record<string, string> } };
    };
    expect(doc.servers['stargate-sdd'].command).toBe('npx');
    expect(doc.servers['stargate-sdd'].env).toBeUndefined();
  });

  it('uses code --add-mcp when VS Code CLI is available', async () => {
    const home = makeTempDir();
    const target = makeTempDir();
    const vscodeDir = path.join(home, 'AppData', 'Roaming', 'Code', 'User');
    fs.mkdirSync(vscodeDir, { recursive: true });
    const execFile = vi.fn((_cmd, _args, _opts, cb) => cb(null, '', ''));
    const filePath = await runInit(['--yes', '--global', '--client', 'vscode', '--target', target], {
      homedir: () => home,
      platform: 'win32',
      env: { APPDATA: path.join(home, 'AppData', 'Roaming') },
      execSync: () => Buffer.from('1.99.0'),
      execFile: execFile as never,
      log: () => undefined,
    });

    expect(filePath).toBe('vscode:user-profile (code --add-mcp)');
    expect(execFile).toHaveBeenCalled();
  });
});
