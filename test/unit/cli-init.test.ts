import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  InitError,
  backupMcpJson,
  buildServerEntry,
  mergeMcpConfig,
  mcpConfigPath,
  normalizeWorkspaceRootEnv,
  parseInitArgs,
  runInit,
  userCursorMcpPath,
} from '../../src/adapters/cli/init.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-init-'));
  tempDirs.push(dir);
  return dir;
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

  it('rejects --global with --client vscode', () => {
    expect(() => parseInitArgs(['--global', '--client', 'vscode'], path.resolve('/tmp'))).toThrow(
      /--global is only supported for the Cursor client/i,
    );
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

  it('uses user-profile .cursor/mcp.json for --global', () => {
    const home = path.resolve('/home/op');
    expect(mcpConfigPath(path.resolve('/repos/app'), { global: true }, { homedir: () => home })).toBe(
      path.join(home, '.cursor', 'mcp.json'),
    );
    expect(userCursorMcpPath({ homedir: () => home })).toBe(path.join(home, '.cursor', 'mcp.json'));
  });
});

describe('buildServerEntry', () => {
  it('defaults to npx -y stargate-sdd and sets STARGATE_WORKSPACE_ROOT to target', () => {
    const target = path.resolve('/repos/my-app');
    const entry = buildServerEntry(target);
    expect(entry).toEqual({
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      env: { STARGATE_WORKSPACE_ROOT: normalizeWorkspaceRootEnv(target) },
    });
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

  it('fails clearly when --source server.js is missing', () => {
    const sourceRoot = makeTempDir();
    expect(() => buildServerEntry(makeTempDir(), sourceRoot)).toThrow(InitError);
    expect(() => buildServerEntry(makeTempDir(), sourceRoot)).toThrow(/Source MCP server not found/);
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
    expect(doc.mcpServers['stargate-sdd']).toEqual({
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      env: { STARGATE_WORKSPACE_ROOT: normalizeWorkspaceRootEnv(target) },
    });
    expect(logs.some((l) => l.includes(filePath))).toBe(true);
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
    expect(doc.mcpServers['stargate-sdd'].command).toBe('npx');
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
    const filePath = await runInit(['--yes', '--global', '--force', '--target', target], {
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
    expect(doc.mcpServers['stargate-sdd'].env?.STARGATE_WORKSPACE_ROOT).toBe(
      normalizeWorkspaceRootEnv(target),
    );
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
    expect(doc.servers['stargate-sdd'].command).toBe('npx');
    expect(doc.mcpServers).toBeUndefined();
  });
});
