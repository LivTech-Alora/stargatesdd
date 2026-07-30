import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { buildServerEntry, normalizeWorkspaceRootEnv } from '../../src/adapters/cli/init.js';
import {
  buildCodeAddMcpPayload,
  hasCodeCliSync,
  runCodeAddMcp,
  userVscodeMcpPath,
} from '../../src/adapters/cli/vscode-global.js';

describe('userVscodeMcpPath', () => {
  it('resolves Windows AppData path', () => {
    expect(
      userVscodeMcpPath({
        platform: 'win32',
        homedir: () => 'C:\\Users\\op',
        env: { APPDATA: 'C:\\Users\\op\\AppData\\Roaming' },
      }),
    ).toBe(path.join('C:\\Users\\op\\AppData\\Roaming', 'Code', 'User', 'mcp.json'));
  });

  it('resolves macOS and Linux paths', () => {
    const home = '/home/op';
    expect(userVscodeMcpPath({ platform: 'darwin', homedir: () => home })).toBe(
      path.join(home, 'Library', 'Application Support', 'Code', 'User', 'mcp.json'),
    );
    expect(userVscodeMcpPath({ platform: 'linux', homedir: () => home })).toBe(
      path.join(home, '.config', 'Code', 'User', 'mcp.json'),
    );
  });
});

describe('buildCodeAddMcpPayload', () => {
  it('builds JSON without env when global entry omits workspace root', () => {
    const entry = buildServerEntry(path.resolve('/repos/app'), undefined, { existsSync: () => false }, {
      global: true,
      npx: true,
    });
    const payload = JSON.parse(buildCodeAddMcpPayload(entry)) as {
      name: string;
      command: string;
      args: string[];
      env?: Record<string, string>;
    };
    expect(payload).toEqual({
      name: 'stargate-sdd',
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
    });
    expect(payload.env).toBeUndefined();
  });

  it('includes env when project entry sets STARGATE_WORKSPACE_ROOT', () => {
    const entry = buildServerEntry(path.resolve('/repos/app'));
    const payload = JSON.parse(buildCodeAddMcpPayload(entry)) as {
      env: Record<string, string>;
    };
    expect(payload.env.STARGATE_WORKSPACE_ROOT).toBe(normalizeWorkspaceRootEnv('/repos/app'));
  });
});

describe('hasCodeCliSync', () => {
  it('returns true when code --version succeeds', () => {
    expect(
      hasCodeCliSync({
        execSync: () => Buffer.from('1.99.0'),
      }),
    ).toBe(true);
  });

  it('returns false when code --version fails', () => {
    expect(
      hasCodeCliSync({
        execSync: () => {
          throw new Error('not found');
        },
      }),
    ).toBe(false);
  });
});

describe('runCodeAddMcp', () => {
  it('invokes code --add-mcp with user target', async () => {
    const execFile = vi.fn((_cmd, _args, _opts, cb) => cb(null, '', ''));
    const entry = buildServerEntry(path.resolve('/repos/app'), undefined, { existsSync: () => false }, {
      global: true,
      npx: true,
    });
    const result = await runCodeAddMcp(entry, {
      execSync: () => Buffer.from(''),
      execFile: execFile as never,
    });
    expect(result).toEqual({ ok: true, label: 'vscode:user-profile (code --add-mcp)' });
    expect(execFile).toHaveBeenCalledWith(
      'code',
      expect.arrayContaining(['--add-mcp', buildCodeAddMcpPayload(entry), '--mcp-target', 'user']),
      expect.any(Object),
      expect.any(Function),
    );
  });

  it('returns failure when code CLI is missing', async () => {
    const entry = buildServerEntry(path.resolve('/repos/app'), undefined, { existsSync: () => false }, {
      global: true,
      npx: true,
    });
    const result = await runCodeAddMcp(entry, {
      execSync: () => {
        throw new Error('missing');
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.detail).toMatch(/not found on PATH/i);
    }
  });
});
