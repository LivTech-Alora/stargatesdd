import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BootstrapError,
  buildSetupArgvFromBootstrap,
  inferAloraPlusTarget,
  parseBootstrapArgs,
  printBootstrapDoneBanner,
  runBootstrap,
  verifyBootstrap,
} from '../../src/adapters/cli/bootstrap.js';
import { normalizeWorkspaceRootEnv } from '../../src/adapters/cli/init.js';
import { workspaceConfigPath } from '../../src/domain/auto-index-policy.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-bootstrap-'));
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

describe('parseBootstrapArgs', () => {
  const cwd = path.resolve('/tmp/project');

  it('requires --workspace', () => {
    expect(() => parseBootstrapArgs([], cwd)).toThrow(/requires --workspace/i);
  });

  it('parses workspace and optional target', () => {
    const parsed = parseBootstrapArgs(
      ['--workspace', 'ticket/ALORAMVC.code-workspace', '--target', 'C:/Repo/alora-plus'],
      cwd,
    );
    expect(parsed.workspaceFile).toBe(path.resolve(cwd, 'ticket/ALORAMVC.code-workspace'));
    expect(parsed.target).toBe(path.resolve(cwd, 'C:/Repo/alora-plus'));
  });

  it('absorbs --yes --quick --force --clients without error', () => {
    expect(() =>
      parseBootstrapArgs(
        [
          '--workspace',
          'ws.code-workspace',
          '--yes',
          '--quick',
          '--force',
          '--clients',
          'vscode',
        ],
        cwd,
      ),
    ).not.toThrow();
  });
});

describe('inferAloraPlusTarget', () => {
  it('picks the first folder basename alora-plus', () => {
    const ticket = makeTempDir();
    const plus = path.join(makeTempDir(), 'alora-plus');
    fs.mkdirSync(plus, { recursive: true });
    const other = path.join(makeTempDir(), 'aloradatabase');
    fs.mkdirSync(other, { recursive: true });
    const wsFile = path.join(ticket, 'ALORAMVC-1.code-workspace');
    fs.writeFileSync(
      wsFile,
      JSON.stringify({
        folders: [{ path: '.' }, { path: other }, { path: plus }],
      }),
      'utf8',
    );
    expect(inferAloraPlusTarget(wsFile)).toBe(path.resolve(plus));
  });

  it('errors clearly when alora-plus is missing', () => {
    const ticket = makeTempDir();
    const wsFile = path.join(ticket, 'ticket.code-workspace');
    fs.writeFileSync(wsFile, JSON.stringify({ folders: [{ path: '.' }] }), 'utf8');
    expect(() => inferAloraPlusTarget(wsFile)).toThrow(/No workspace folder basename "alora-plus"/i);
  });
});

describe('buildSetupArgvFromBootstrap', () => {
  it('forces yes/quick/force and vscode,claude-code', () => {
    const argv = buildSetupArgvFromBootstrap(
      { workspaceFile: 'C:/ws/ticket.code-workspace' },
      'C:/Repo/alora-plus',
    );
    expect(argv).toEqual([
      '--yes',
      '--quick',
      '--force',
      '--clients',
      'vscode,claude-code',
      '--target',
      'C:/Repo/alora-plus',
      '--workspace',
      'C:/ws/ticket.code-workspace',
    ]);
  });
});

describe('verifyBootstrap', () => {
  it('fails on undotted mcp.json in the ticket folder', () => {
    const target = makeTempDir();
    const ticket = makeTempDir();
    const plus = path.join(target, 'alora-plus');
    fs.mkdirSync(plus, { recursive: true });
    const wsFile = path.join(ticket, 'ticket.code-workspace');
    fs.writeFileSync(
      wsFile,
      JSON.stringify({ folders: [{ path: '.' }, { path: plus }] }),
      'utf8',
    );
    fs.mkdirSync(path.join(plus, '.vscode'), { recursive: true });
    const entry = {
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      env: {
        STARGATE_WORKSPACE_ROOT: normalizeWorkspaceRootEnv(plus),
        STARGATE_CODE_PROFILE: 'alora',
      },
    };
    fs.writeFileSync(
      path.join(plus, '.vscode', 'mcp.json'),
      JSON.stringify({ servers: { 'stargate-sdd': entry } }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(plus, '.mcp.json'),
      JSON.stringify({ mcpServers: { 'stargate-sdd': entry } }),
      'utf8',
    );
    fs.writeFileSync(path.join(ticket, 'mcp.json'), JSON.stringify({ mcpServers: {} }), 'utf8');

    const result = verifyBootstrap({ target: plus, workspaceFile: wsFile, npx: true });
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => /no leading dot/i.test(i.message))).toBe(true);
  });

  it('creates missing .mcp.json when VS Code config exists', () => {
    const plus = path.join(makeTempDir(), 'alora-plus');
    fs.mkdirSync(plus, { recursive: true });
    const ticket = makeTempDir();
    const wsFile = path.join(ticket, 'ticket.code-workspace');
    fs.writeFileSync(
      wsFile,
      JSON.stringify({ folders: [{ path: '.' }, { path: plus }] }),
      'utf8',
    );
    const entry = {
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      env: {
        STARGATE_WORKSPACE_ROOT: normalizeWorkspaceRootEnv(plus),
        STARGATE_CODE_PROFILE: 'alora',
        STARGATE_EXTRA_ROOTS: path.resolve(makeTempDir()).replace(/\\/g, '/'),
      },
    };
    for (const root of [plus, ticket]) {
      fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
      fs.writeFileSync(
        path.join(root, '.vscode', 'mcp.json'),
        JSON.stringify({ servers: { 'stargate-sdd': entry } }),
        'utf8',
      );
    }

    const result = verifyBootstrap({ target: plus, workspaceFile: wsFile, npx: true });
    expect(result.ok).toBe(true);
    expect(result.repaired.length).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(plus, '.mcp.json'))).toBe(true);
    expect(fs.existsSync(path.join(ticket, '.mcp.json'))).toBe(true);
  });
});

describe('runBootstrap', () => {
  it('infers alora-plus, dual-writes, verifies, and prints Done banner', async () => {
    const plus = path.join(makeTempDir(), 'alora-plus');
    fs.mkdirSync(plus, { recursive: true });
    const db = path.join(makeTempDir(), 'aloradatabase');
    fs.mkdirSync(db, { recursive: true });
    const ticket = makeTempDir();
    const wsFile = path.join(ticket, 'ALORAMVC-99.code-workspace');
    fs.writeFileSync(
      wsFile,
      JSON.stringify({
        folders: [{ path: '.' }, { path: plus }, { path: db }],
      }),
      'utf8',
    );
    const logs: string[] = [];

    const written = await runBootstrap(['--workspace', wsFile, '--npx'], {
      isTTY: () => false,
      log: (m) => logs.push(m),
      persistAutoIndex: persistUnderTarget(plus),
    });

    expect(written).toContain(path.join(plus, '.vscode', 'mcp.json'));
    expect(written).toContain(path.join(plus, '.mcp.json'));
    expect(fs.existsSync(path.join(ticket, '.vscode', 'mcp.json'))).toBe(true);
    expect(fs.existsSync(path.join(ticket, '.mcp.json'))).toBe(true);
    expect(written).toContain(path.join(ticket, '.mcp.json'));

    const rootEnv = normalizeWorkspaceRootEnv(plus);
    for (const file of [
      path.join(plus, '.mcp.json'),
      path.join(ticket, '.mcp.json'),
    ]) {
      const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        mcpServers: { 'stargate-sdd': { env: Record<string, string> } };
      };
      expect(doc.mcpServers['stargate-sdd'].env.STARGATE_WORKSPACE_ROOT).toBe(rootEnv);
      expect(doc.mcpServers['stargate-sdd'].env.STARGATE_CODE_PROFILE).toBe('alora');
      const extras = doc.mcpServers['stargate-sdd'].env.STARGATE_EXTRA_ROOTS ?? '';
      expect(extras.toLowerCase()).not.toContain(ticket.toLowerCase().replace(/\\/g, '/'));
    }

    const blob = logs.join('\n');
    expect(blob).toContain('Done in 3 steps');
    expect(blob).toContain('VERIFY OK');
    expect(blob).toContain('npm run cli -- tools');
  });

  it('throws BootstrapError when alora-plus is absent', async () => {
    const ticket = makeTempDir();
    const wsFile = path.join(ticket, 'ticket.code-workspace');
    fs.writeFileSync(wsFile, JSON.stringify({ folders: [{ path: '.' }] }), 'utf8');
    await expect(runBootstrap(['--workspace', wsFile], { log: () => {} })).rejects.toBeInstanceOf(
      BootstrapError,
    );
  });
});

describe('printBootstrapDoneBanner', () => {
  it('mentions reload, new chat, and tools', () => {
    const lines: string[] = [];
    printBootstrapDoneBanner((m) => lines.push(m));
    const blob = lines.join('\n');
    expect(blob).toContain('Reload Window');
    expect(blob).toContain('NEW chat');
    expect(blob).toContain('npm run cli -- tools');
  });
});
