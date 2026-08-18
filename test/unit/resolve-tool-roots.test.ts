import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { McpRootsCache } from '../../src/adapters/mcp/mcp-roots-cache.js';
import { resolveToolRoots } from '../../src/adapters/mcp/resolve-tool-roots.js';

describe('resolveToolRoots (ADR-0016 Phase 2)', () => {
  it('feeds MCP cache URIs into resolveIndexUnitRoots mcp_roots tier', () => {
    const cache = new McpRootsCache();
    cache.applyList(
      [
        { uri: 'file:///C:/ws/docs' },
        { uri: 'file:///C:/ws/alora-plus' },
      ],
      true,
    );

    const result = resolveToolRoots({ cache, cwd: 'C:/ignored', activeContext: null,
      skipDiscoveryRead: true });

    expect(result.resolution.resolutionTier).toBe('mcp_roots');
    expect(result.resolution.mcpRootsFallback).toBe(false);
    expect(result.unitPaths).toEqual([
      path.resolve('C:/ws/alora-plus'),
      path.resolve('C:/ws/docs'),
    ]);
    expect(result.workspaceRoot).toBe(path.resolve('C:/ws/alora-plus'));
    expect(result.extraRoots).toEqual([path.resolve('C:/ws/docs')]);
  });

  it('falls back to tool workspace when MCP cache is empty', () => {
    const cache = new McpRootsCache();
    cache.applyList([], false);

    const result = resolveToolRoots({
      cache,
      tool: { workspaceRoot: 'C:/tool/ws', extraRoots: ['C:/tool/extra'] },
      envWorkspaceRoot: 'C:/env',
      activeContext: null,
      skipDiscoveryRead: true,
    });

    expect(result.resolution.resolutionTier).toBe('tool');
    expect(result.resolution.mcpRootsFallback).toBe(true);
    expect(result.unitPaths).toHaveLength(2);
  });

  it('falls back to env then cwd', () => {
    const cache = new McpRootsCache();
    cache.applyList([], false);

    const env = resolveToolRoots({
      cache,
      envWorkspaceRoot: 'C:/env/root',
      cwd: 'C:/cwd',
      activeContext: null,
      skipDiscoveryRead: true,
    });
    expect(env.resolution.resolutionTier).toBe('env');
    expect(env.workspaceRoot).toBe(path.resolve('C:/env/root'));

    const cwd = resolveToolRoots({ cache, cwd: 'C:/cwd', activeContext: null,
      skipDiscoveryRead: true });
    expect(cwd.resolution.resolutionTier).toBe('cwd');
    expect(cwd.workspaceRoot).toBe(path.resolve('C:/cwd'));
  });

  it('merges tool extraRoots with MCP roots without duplicating', () => {
    const cache = new McpRootsCache();
    cache.applyList([{ uri: 'file:///C:/ws/alora-plus' }], true);

    const result = resolveToolRoots({
      cache,
      tool: {
        extraRoots: ['C:/ws/alora-plus', 'C:/ws/docs'],
      },
      activeContext: null,
      skipDiscoveryRead: true,
    });

    expect(result.resolution.resolutionTier).toBe('mcp_roots');
    expect(result.unitPaths).toHaveLength(2);
  });

  it('merges sticky envExtraRoots with MCP roots (companion without tool extraRoots)', () => {
    const cache = new McpRootsCache();
    cache.applyList([{ uri: 'file:///C:/Repo/StarGate-SDD' }], true);

    const result = resolveToolRoots({
      cache,
      envExtraRoots: ['C:/Repo/alora-plus'],
      activeContext: null,
      skipDiscoveryRead: true,
    });

    expect(result.resolution.resolutionTier).toBe('mcp_roots');
    expect(result.unitPaths).toEqual([
      path.resolve('C:/Repo/alora-plus'),
      path.resolve('C:/Repo/StarGate-SDD'),
    ]);
    expect(result.resolution.units.map((u) => u.source).sort()).toEqual([
      'env_extra_root',
      'mcp_root',
    ]);
  });
});

describe('resolveToolRoots (ADR-0053 discovery contract)', () => {
  it('returns contract units and skipNestedGit when discovery is resolved', () => {
    const cache = new McpRootsCache();
    cache.applyList([{ uri: 'file:///C:/ticket' }], true);

    const result = resolveToolRoots({
      cache,
      activeContext: null,
      discovery: {
        status: 'resolved',
        source: 'env',
        path: 'C:/epic/.StarGate-SDD/discovery.json',
        config: {
          schemaVersion: 1,
          inputHash:
            'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
          units: [
            {
              id: 'alora-plus',
              path: 'C:/Repo/alora-plus',
              specialists: ['code', 'text'],
            },
          ],
        },
      },
    });

    expect(result.resolution.resolutionTier).toBe('discovery_config');
    expect(result.skipNestedGit).toBe(true);
    expect(result.unitPaths).toEqual([path.resolve('C:/Repo/alora-plus')]);
  });
});
