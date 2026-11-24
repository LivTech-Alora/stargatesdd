import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoveryConfigPath } from '../../src/domain/discovery-config.js';
import {
  describeRootResolution,
  locationHome,
  resolutionAnchor,
  resolveIndexUnitRoots,
  resolveRootsFromLocation,
} from '../../src/domain/index-unit.js';
import { tempDir } from '../helpers.js';

const HASH = 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const noGit = () => undefined;

describe('resolveIndexUnitRoots (ADR-0057 location-derived tiers)', () => {
  it('uses MCP roots as index units (multi-root siblings, sorted)', () => {
    const result = resolveIndexUnitRoots({
      mcpRootUris: ['file:///C:/ws/docs', 'file:///C:/ws/alora-plus'],
      gitToplevel: noGit,
    });
    expect(result.resolutionTier).toBe('mcp_roots');
    expect(result.units.map((u) => u.path)).toEqual([
      path.resolve('C:/ws/alora-plus'),
      path.resolve('C:/ws/docs'),
    ]);
    expect(result.units.every((u) => u.source === 'mcp_root')).toBe(true);
    expect(result.anchor).toBe(path.resolve('C:/ws/docs'));
  });

  it('merges tool extraRoots into the MCP tier without duplicates', () => {
    const result = resolveIndexUnitRoots({
      mcpRootUris: ['file:///C:/ws/a'],
      toolExtraRoots: ['C:/ws/a', 'C:/ws/b'],
    });
    expect(result.units.map((u) => u.source)).toEqual(['mcp_root', 'tool_extra_root']);
  });

  it('falls back to tool workspace + extraRoots + explicit repos', () => {
    const result = resolveIndexUnitRoots({
      toolWorkspaceRoot: 'C:/tool/ws',
      toolExtraRoots: ['C:/tool/extra'],
      toolExplicitRepos: ['C:/tool/repo'],
      gitToplevel: noGit,
    });
    expect(result.resolutionTier).toBe('tool');
    expect(result.units.map((u) => u.source).sort()).toEqual([
      'tool_explicit_repo',
      'tool_extra_root',
      'tool_workspace',
    ]);
    expect(result.anchor).toBe(path.resolve('C:/tool/ws'));
  });

  it('uses the git toplevel of the cwd when nothing else locates a repo', () => {
    const result = resolveIndexUnitRoots({
      cwd: 'C:/Repo/alora-plus/src/Web',
      gitToplevel: () => path.resolve('C:/Repo/alora-plus'),
    });
    expect(result.resolutionTier).toBe('cwd_git');
    expect(result.units).toEqual([{ path: path.resolve('C:/Repo/alora-plus'), source: 'cwd_git' }]);
  });

  it('two clones of the same branch resolve to two different repos', () => {
    const toplevel = (dir: string) =>
      dir.toLowerCase().includes('aloramvc-32865')
        ? path.resolve('C:/Repo/ALORAMVC-32865/alora-plus')
        : path.resolve('C:/Repo/alora-plus');
    const a = resolveIndexUnitRoots({ cwd: 'C:/Repo/alora-plus', gitToplevel: toplevel });
    const b = resolveIndexUnitRoots({
      cwd: 'C:/Repo/ALORAMVC-32865/alora-plus',
      gitToplevel: toplevel,
    });
    expect(a.units[0]!.path).not.toBe(b.units[0]!.path);
    expect(b.units[0]!.path).toBe(path.resolve('C:/Repo/ALORAMVC-32865/alora-plus'));
  });

  it('falls back to the cwd itself outside a git work tree', () => {
    const result = resolveIndexUnitRoots({ cwd: 'C:/scratch', gitToplevel: noGit });
    expect(result.resolutionTier).toBe('cwd');
    expect(result.units).toEqual([{ path: path.resolve('C:/scratch'), source: 'cwd' }]);
  });

  it('decodes Windows file URIs with drive letters', () => {
    const result = resolveIndexUnitRoots({ mcpRootUris: ['file:///C:/Repo/alora-plus'] });
    expect(result.units[0]!.path).toBe(path.resolve('C:/Repo/alora-plus'));
  });

  it('anchors on the first MCP root, then tool workspace, then cwd', () => {
    expect(resolutionAnchor({ mcpRootUris: ['file:///C:/a'], toolWorkspaceRoot: 'C:/b', cwd: 'C:/c' })).toBe(
      path.resolve('C:/a'),
    );
    expect(resolutionAnchor({ toolWorkspaceRoot: 'C:/b', cwd: 'C:/c' })).toBe(path.resolve('C:/b'));
    expect(resolutionAnchor({ cwd: 'C:/c' })).toBe(path.resolve('C:/c'));
  });
});

describe('resolveIndexUnitRoots (ADR-0053 discovery contract)', () => {
  function resolved(units: Array<{ id: string; path: string }>) {
    return {
      status: 'resolved' as const,
      path: 'C:/epic/.StarGate-SDD/discovery.json',
      epicRoot: 'C:/epic',
      config: {
        schemaVersion: 1 as const,
        inputHash: HASH,
        units: units.map((u) => ({
          id: u.id,
          path: u.path,
          specialists: ['code', 'text'] as Array<'code' | 'text'>,
        })),
      },
    };
  }

  it('uses contract units in declared order and ignores undeclared MCP / tool winners', () => {
    const result = resolveIndexUnitRoots({
      discovery: resolved([
        { id: 'alora-plus', path: 'C:/Repo/alora-plus' },
        { id: 'aloradatabase', path: 'C:/Repo/aloradatabase' },
      ]),
      mcpRootUris: ['file:///C:/Repo/alora-plus', 'file:///C:/undeclared/ticket'],
      toolExtraRoots: ['C:/also/undeclared'],
    });
    expect(result.resolutionTier).toBe('discovery_config');
    expect(result.discoveryResolved).toBe(true);
    expect(result.discoveryPath).toBe('C:/epic/.StarGate-SDD/discovery.json');
    expect(result.units.map((u) => path.basename(u.path))).toEqual(['alora-plus', 'aloradatabase']);
    expect(describeRootResolution(result)).toContain('discovery.json');
  });
});

describe('resolveRootsFromLocation (discovery walk from the anchor)', () => {
  const temps: string[] = [];
  afterEach(() => {
    for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  function writeContract(epic: string, units: Array<{ id: string; path: string }>): void {
    const file = discoveryConfigPath(epic);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 1,
        inputHash: HASH,
        units: units.map((u) => ({ ...u, specialists: ['code', 'text'] })),
      }),
    );
  }

  it('finds the epic contract from a repo inside the epic (relative paths)', () => {
    const epic = tempDir('sg-roots-epic-');
    temps.push(epic);
    fs.mkdirSync(path.join(epic, 'alora-plus', 'src'), { recursive: true });
    writeContract(epic, [
      { id: 'alora-plus', path: 'alora-plus' },
      { id: 'aloradatabase', path: 'aloradatabase' },
    ]);
    const result = resolveRootsFromLocation({
      cwd: path.join(epic, 'alora-plus', 'src'),
      gitToplevel: noGit,
    });
    expect(result.resolutionTier).toBe('discovery_config');
    expect(result.units.map((u) => path.resolve(u.path))).toEqual([
      path.join(epic, 'alora-plus'),
      path.join(epic, 'aloradatabase'),
    ]);
    expect(locationHome(path.join(epic, 'alora-plus'), { gitToplevel: noGit })).toBe(path.resolve(epic));
  });

  it('walks from the first MCP root, not from the server cwd', () => {
    const epic = tempDir('sg-roots-mcp-');
    const elsewhere = tempDir('sg-roots-cwd-');
    temps.push(epic, elsewhere);
    writeContract(epic, [{ id: 'one', path: 'one' }]);
    const result = resolveRootsFromLocation({
      mcpRootUris: [`file:///${epic.replace(/\\/g, '/')}`],
      cwd: elsewhere,
      gitToplevel: noGit,
    });
    expect(result.resolutionTier).toBe('discovery_config');
    expect(path.resolve(result.units[0]!.path)).toBe(path.join(epic, 'one'));
  });
});

describe('repos.json fallback (does not override location tiers)', () => {
  const temps: string[] = [];
  afterEach(() => {
    for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  function failIfRead(): string[] {
    throw new Error('repos.json must not be read when automatic roots exist');
  }

  it('discovery.json wins over repos.json', () => {
    const result = resolveIndexUnitRoots({
      discovery: {
        status: 'resolved',
        path: 'C:/epic/.StarGate-SDD/discovery.json',
        epicRoot: 'C:/epic',
        config: {
          schemaVersion: 1,
          inputHash: HASH,
          units: [
            { id: 'alora-plus', path: 'C:/Repo/alora-plus', specialists: ['code', 'text'] },
            { id: 'notes', path: 'C:/Repo/notes', specialists: ['text'] },
          ],
        },
      },
      mcpRootUris: ['file:///C:/client/open'],
      loadRepoRegistryPaths: failIfRead,
      gitToplevel: noGit,
    });
    expect(result.resolutionTier).toBe('discovery_config');
    expect(result.units.map((u) => path.basename(u.path))).toEqual(['alora-plus', 'notes']);
    expect(result.missing).toBeUndefined();
  });

  it('client roots, tool args, and the git checkout ignore repos.json', () => {
    const client = resolveIndexUnitRoots({
      mcpRootUris: ['file:///C:/client/open'],
      loadRepoRegistryPaths: failIfRead,
      gitToplevel: noGit,
    });
    expect(client.resolutionTier).toBe('mcp_roots');
    expect(client.units.map((u) => path.basename(u.path))).toEqual(['open']);

    const tool = resolveIndexUnitRoots({
      toolWorkspaceRoot: 'C:/tool/ws',
      loadRepoRegistryPaths: failIfRead,
      gitToplevel: noGit,
    });
    expect(tool.resolutionTier).toBe('tool');

    const git = resolveIndexUnitRoots({
      cwd: 'C:/Repo/alora-plus/src',
      loadRepoRegistryPaths: failIfRead,
      gitToplevel: () => path.resolve('C:/Repo/alora-plus'),
    });
    expect(git.resolutionTier).toBe('cwd_git');
    expect(git.units[0]!.path).toBe(path.resolve('C:/Repo/alora-plus'));
  });

  it('uses repos.json when automatic resolution has no roots', () => {
    const root = tempDir('sg-registry-fallback-');
    temps.push(root);
    const later = path.join(root, 'z-repo');
    const earlier = path.join(root, 'a-repo');
    fs.mkdirSync(later);
    fs.mkdirSync(earlier);
    const scratch = path.join(root, 'scratch');
    fs.mkdirSync(scratch);

    const result = resolveIndexUnitRoots({
      cwd: scratch,
      gitToplevel: noGit,
      repoRegistryPaths: [later, earlier],
    });
    expect(result.resolutionTier).toBe('repo_registry');
    expect(result.units).toEqual([
      { path: path.resolve(later), source: 'repo_registry' },
      { path: path.resolve(earlier), source: 'repo_registry' },
    ]);
    expect(result.missing).toBeUndefined();
    expect(describeRootResolution(result)).toContain('repo registry');
  });

  it('reports a missing registry directory and does not use it as a root', () => {
    const root = tempDir('sg-registry-missing-');
    temps.push(root);
    const present = path.join(root, 'present');
    fs.mkdirSync(present);
    const missing = path.join(root, 'not-here');
    const scratch = path.join(root, 'scratch');
    fs.mkdirSync(scratch);

    const mixed = resolveIndexUnitRoots({
      cwd: scratch,
      gitToplevel: noGit,
      repoRegistryPaths: [present, missing],
    });
    expect(mixed.resolutionTier).toBe('repo_registry');
    expect(mixed.units.map((u) => u.path)).toEqual([path.resolve(present)]);
    expect(mixed.missing).toEqual([path.resolve(missing)]);
    expect(describeRootResolution(mixed)).toContain('missing');
    expect(describeRootResolution(mixed)).toContain('not-here');

    const onlyMissing = resolveIndexUnitRoots({
      cwd: scratch,
      gitToplevel: noGit,
      repoRegistryPaths: [missing],
    });
    expect(onlyMissing.units.map((u) => u.path)).not.toContain(path.resolve(missing));
    expect(onlyMissing.missing).toEqual([path.resolve(missing)]);
    expect(onlyMissing.resolutionTier).toBe('cwd');
    expect(onlyMissing.units).toEqual([{ path: path.resolve(scratch), source: 'cwd' }]);
  });
});
