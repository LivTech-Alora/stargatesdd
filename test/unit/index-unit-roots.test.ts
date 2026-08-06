import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { resolveIndexUnitRoots } from '../../src/domain/index-unit.js';

const posixUriToPath = (uri: string) => {
  if (!uri.startsWith('file://')) throw new Error(uri);
  return uri.slice('file://'.length);
};

describe('resolveIndexUnitRoots (ADR-0016 Phase 1)', () => {
  it('uses MCP roots as primary index units (multi-root siblings)', () => {
    const result = resolveIndexUnitRoots({
      mcpRootUris: [
        'file:///workspace/docs',
        'file:///workspace/alora-plus',
        'file:///workspace/alora-plus-ui',
      ],
      uriToPath: posixUriToPath,
      toolWorkspaceRoot: '/ignored/when-mcp-present',
    });

    expect(result.resolutionTier).toBe('mcp_roots');
    expect(result.mcpRootsFallback).toBe(false);
    expect(result.units).toHaveLength(3);
    expect(result.units.map((u) => u.source)).toEqual(['mcp_root', 'mcp_root', 'mcp_root']);
    expect(result.units.map((u) => path.basename(u.path))).toEqual([
      'alora-plus',
      'alora-plus-ui',
      'docs',
    ]);
  });

  it('treats a docs folder without .git as a first-class MCP root unit', () => {
    const result = resolveIndexUnitRoots({
      mcpRootUris: ['file:///workspace/docs', 'file:///workspace/alora-plus'],
      uriToPath: posixUriToPath,
    });

    const docs = result.units.find((u) => path.basename(u.path) === 'docs');
    expect(docs).toBeDefined();
    expect(docs!.source).toBe('mcp_root');
  });

  it('falls back to tool workspace + extraRoots when MCP roots are unsupported', () => {
    const result = resolveIndexUnitRoots({
      toolWorkspaceRoot: '/ws/parent',
      toolExtraRoots: ['/ws/sibling-api'],
    });

    expect(result.resolutionTier).toBe('tool');
    expect(result.mcpRootsFallback).toBe(true);
    expect(result.units).toHaveLength(2);
    expect(result.units[0]!.source).toBe('tool_workspace');
    expect(result.units[1]!.source).toBe('tool_extra_root');
  });

  it('falls back to tool explicit repos when workspace root is omitted', () => {
    const result = resolveIndexUnitRoots({
      toolExplicitRepos: ['/ws/repo-a', '/ws/repo-b'],
    });

    expect(result.resolutionTier).toBe('tool');
    expect(result.units).toHaveLength(2);
    expect(result.units.every((u) => u.source === 'tool_explicit_repo')).toBe(true);
  });

  it('falls back to env workspace when tool args are absent', () => {
    const result = resolveIndexUnitRoots({
      envWorkspaceRoot: '/env/root',
      envExtraRoots: ['/env/extra'],
    });

    expect(result.resolutionTier).toBe('env');
    expect(result.mcpRootsFallback).toBe(true);
    expect(result.units.map((u) => u.source).sort()).toEqual(['env_extra_root', 'env_workspace']);
  });

  it('falls back to cwd when MCP, tool, env, and active context are absent', () => {
    const result = resolveIndexUnitRoots({ cwd: '/fallback/cwd' });

    expect(result.resolutionTier).toBe('cwd');
    expect(result.mcpRootsFallback).toBe(true);
    expect(result.units).toEqual([{ path: path.resolve('/fallback/cwd'), source: 'cwd' }]);
  });

  it('deduplicates paths across MCP roots and tool extraRoots', () => {
    const result = resolveIndexUnitRoots({
      mcpRootUris: ['file:///workspace/alora-plus'],
      toolExtraRoots: ['/workspace/alora-plus', '/workspace/docs'],
      uriToPath: posixUriToPath,
    });

    expect(result.units).toHaveLength(2);
  });

  it('merges sticky envExtraRoots into MCP roots tier', () => {
    const result = resolveIndexUnitRoots({
      mcpRootUris: ['file:///workspace/stargate'],
      envExtraRoots: ['/workspace/alora-plus'],
      uriToPath: posixUriToPath,
    });

    expect(result.resolutionTier).toBe('mcp_roots');
    expect(result.mcpRootsFallback).toBe(false);
    expect(result.units).toHaveLength(2);
    expect(result.units.map((u) => u.source).sort()).toEqual(['env_extra_root', 'mcp_root']);
    expect(result.units.map((u) => path.basename(u.path)).sort()).toEqual([
      'alora-plus',
      'stargate',
    ]);
  });

  it('merges sticky envExtraRoots into tool tier without dropping tool extras', () => {
    const result = resolveIndexUnitRoots({
      toolWorkspaceRoot: '/ws/parent',
      toolExtraRoots: ['/ws/sibling-api'],
      envExtraRoots: ['/ws/alora-plus', '/ws/sibling-api'],
    });

    expect(result.resolutionTier).toBe('tool');
    expect(result.units).toHaveLength(3);
    expect(result.units.filter((u) => u.source === 'env_extra_root')).toHaveLength(1);
  });

  it('decodes Windows file URIs with drive letters', () => {
    const result = resolveIndexUnitRoots({
      mcpRootUris: ['file:///C:/Repo/alora-plus'],
    });

    expect(result.units[0]!.path).toBe(path.resolve('C:/Repo/alora-plus'));
  });
});
