import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { McpRootsCache } from '../../src/adapters/mcp/mcp-roots-cache.js';
import {
  resolveToolRoots,
  statusRootsFromResolution,
  WorkspaceRootNotFoundError,
} from '../../src/adapters/mcp/resolve-tool-roots.js';
import { tempDir } from '../helpers.js';

const absent = { status: 'absent' as const };
const noGit = () => undefined;

function emptyCache(): McpRootsCache {
  const cache = new McpRootsCache();
  cache.applyList([], false);
  return cache;
}

describe('resolveToolRoots (ADR-0057)', () => {
  it('feeds MCP cache URIs into the mcp_roots tier', () => {
    const cache = new McpRootsCache();
    cache.applyList([{ uri: 'file:///C:/ws/docs' }, { uri: 'file:///C:/ws/alora-plus' }], true);
    const result = resolveToolRoots({ cache, cwd: 'C:/ignored', discovery: absent, gitToplevel: noGit });
    expect(result.resolution.resolutionTier).toBe('mcp_roots');
    expect(result.workspaceRoot).toBe(path.resolve('C:/ws/alora-plus'));
    expect(result.extraRoots).toEqual([path.resolve('C:/ws/docs')]);
    expect(result.skipNestedGit).toBe(false);
  });

  it('falls back to tool args when the client has no roots', () => {
    const result = resolveToolRoots({
      cache: emptyCache(),
      tool: { workspaceRoot: 'C:/tool/ws', extraRoots: ['C:/tool/extra'] },
      discovery: absent,
      gitToplevel: noGit,
    });
    expect(result.resolution.resolutionTier).toBe('tool');
    expect(result.unitPaths).toEqual([path.resolve('C:/tool/extra'), path.resolve('C:/tool/ws')]);
  });

  it('uses the git repo of the server cwd (user-level entry without env)', () => {
    const result = resolveToolRoots({
      cache: emptyCache(),
      cwd: 'C:/Repo/alora-plus/src',
      discovery: absent,
      gitToplevel: () => path.resolve('C:/Repo/alora-plus'),
      requireRepoRoot: true,
    });
    expect(result.resolution.resolutionTier).toBe('cwd_git');
    expect(result.workspaceRoot).toBe(path.resolve('C:/Repo/alora-plus'));
  });

  it('refuses a non-repo cwd on the MCP path (no_workspace_root)', () => {
    expect(() =>
      resolveToolRoots({
        cache: emptyCache(),
        cwd: 'C:/Users/someone',
        discovery: absent,
        gitToplevel: noGit,
        requireRepoRoot: true,
      }),
    ).toThrow(WorkspaceRootNotFoundError);
  });

  it('uses the repo registry when location tiers are empty and reports a missing path', () => {
    const root = tempDir('sg-tool-registry-');
    const present = path.join(root, 'present');
    fs.mkdirSync(present);
    const missing = path.join(root, 'not-here');
    try {
      const result = resolveToolRoots({
        cache: emptyCache(),
        cwd: root,
        discovery: absent,
        gitToplevel: noGit,
        requireRepoRoot: true,
        loadRepoRegistryPaths: () => [present, missing],
      });
      expect(result.resolution.resolutionTier).toBe('repo_registry');
      expect(result.unitPaths).toEqual([path.resolve(present)]);
      expect(result.skipNestedGit).toBe(true);
      const status = statusRootsFromResolution(result.resolution);
      expect(status.tier).toBe('repo_registry');
      expect(status.missing).toEqual([path.resolve(missing).replace(/\\/g, '/')]);
      expect(status.reason).toContain('not-here');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not read the repo registry when discovery.json resolved', () => {
    const result = resolveToolRoots({
      cache: emptyCache(),
      cwd: 'C:/Users/someone',
      requireRepoRoot: true,
      gitToplevel: noGit,
      loadRepoRegistryPaths: () => {
        throw new Error('repos.json must not be read when discovery.json resolved');
      },
      discovery: {
        status: 'resolved',
        path: 'C:/epic/.StarGate-SDD/discovery.json',
        epicRoot: 'C:/epic',
        config: {
          schemaVersion: 1,
          inputHash: 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          units: [{ id: 'alora-plus', path: 'C:/epic/alora-plus', specialists: ['code', 'text'] }],
        },
      },
    });
    expect(result.resolution.resolutionTier).toBe('discovery_config');
    expect(result.workspaceRoot).toBe(path.resolve('C:/epic/alora-plus'));
  });

  it('returns contract units and skipNestedGit when discovery resolves', () => {
    const result = resolveToolRoots({
      cache: emptyCache(),
      discovery: {
        status: 'resolved',
        path: 'C:/epic/.StarGate-SDD/discovery.json',
        epicRoot: 'C:/epic',
        config: {
          schemaVersion: 1,
          inputHash: 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          units: [
            { id: 'alora-plus', path: 'C:/epic/alora-plus', specialists: ['code', 'text'] },
            { id: 'aloradatabase', path: 'C:/epic/aloradatabase', specialists: ['db'] },
          ],
        },
      },
      gitToplevel: noGit,
    });
    expect(result.skipNestedGit).toBe(true);
    expect(result.workspaceRoot).toBe(path.resolve('C:/epic/alora-plus'));
    const status = statusRootsFromResolution(result.resolution);
    expect(status.tier).toBe('discovery_config');
    expect(status.discoveryPath).toBe('C:/epic/.StarGate-SDD/discovery.json');
    expect(status.reason).toContain('discovery.json');
  });
});

describe('resolveToolRoots with real git clones (ADR-0057 regression)', () => {
  const temps: string[] = [];
  afterEach(() => {
    for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  function gitInit(dir: string): void {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    const r = spawnSync('git', ['init', '-q'], { cwd: dir, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
  }

  it('a second clone of the same branch never points at the first clone', () => {
    const root = tempDir('sg-clones-');
    temps.push(root);
    const first = path.join(root, 'alora-plus');
    const second = path.join(root, 'ALORAMVC-32865', 'alora-plus');
    gitInit(first);
    gitInit(second);

    const fromFirst = resolveToolRoots({ cache: emptyCache(), cwd: path.join(first, 'src'), requireRepoRoot: true });
    const fromSecond = resolveToolRoots({ cache: emptyCache(), cwd: path.join(second, 'src'), requireRepoRoot: true });

    expect(fs.realpathSync(fromFirst.workspaceRoot)).toBe(fs.realpathSync(first));
    expect(fs.realpathSync(fromSecond.workspaceRoot)).toBe(fs.realpathSync(second));
    expect(fromSecond.resolution.resolutionTier).toBe('cwd_git');
  });
});

describe('isEntryModule (server started through the current junction)', () => {
  it('matches the entry script through a junction / symlink', async () => {
    const { isEntryModule } = await import('../../src/adapters/mcp/server.js');
    const { pathToFileURL } = await import('node:url');
    const root = tempDir('sg-entry-');
    const real = path.join(root, 'app-1');
    fs.mkdirSync(real);
    const script = path.join(real, 'server.js');
    fs.writeFileSync(script, '');
    const link = path.join(root, 'current');
    fs.symlinkSync(real, link, process.platform === 'win32' ? 'junction' : 'dir');
    expect(isEntryModule(pathToFileURL(script).href, path.join(link, 'server.js'))).toBe(true);
    expect(isEntryModule(pathToFileURL(script).href, path.join(root, 'other.js'))).toBe(false);
    expect(isEntryModule(pathToFileURL(script).href, undefined)).toBe(false);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
