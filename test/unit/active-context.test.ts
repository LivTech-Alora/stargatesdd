import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  NoActiveContextError,
  computeActiveContextHash,
  parseActiveContext,
  readActiveContext,
  writeActiveContext,
} from '../../src/domain/active-context.js';
import { resolveIndexUnitRoots } from '../../src/domain/index-unit.js';
import { McpRootsCache } from '../../src/adapters/mcp/mcp-roots-cache.js';
import { resolveToolRoots } from '../../src/adapters/mcp/resolve-tool-roots.js';

describe('active-context (ADR-0041)', () => {
  let tmpDir: string;
  let filePath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-active-ctx-'));
    filePath = path.join(tmpDir, 'active-context.json');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('writes and reads primary-first payload with hash/source', () => {
    const written = writeActiveContext(
      {
        epicRoot: 'C:/Repo/workspaces/ALORAMVC-1',
        primaryRoot: 'C:/Repo/alora-plus',
        extraRoots: ['C:/Repo/aloradatabase', 'C:/Repo/alora-plus-ui'],
        codeProfile: 'alora',
        source: 'verify-stargate',
        now: () => new Date('2026-08-06T12:00:00.000Z'),
      },
      filePath,
    );

    expect(written.activatedAt).toBe('2026-08-06T12:00:00.000Z');
    expect(written.codeProfile).toBe('alora');
    expect(written.source).toBe('verify-stargate');
    expect(written.hash).toBe(
      computeActiveContextHash(written.epicRoot, written.primaryRoot, written.extraRoots),
    );
    expect(written.extraRoots).toHaveLength(2);

    const read = readActiveContext(filePath);
    expect(read).toEqual(written);
  });

  it('parseActiveContext rejects incomplete payloads', () => {
    expect(parseActiveContext({})).toBeNull();
    expect(parseActiveContext({ epicRoot: 'C:/e' })).toBeNull();
    expect(parseActiveContext({ epicRoot: 'C:/e', primaryRoot: 'C:/p' })).toMatchObject({
      epicRoot: path.resolve('C:/e'),
      primaryRoot: path.resolve('C:/p'),
      extraRoots: [],
    });
  });

  it('dedupes primary from extraRoots on write', () => {
    const written = writeActiveContext(
      {
        epicRoot: 'C:/epic',
        primaryRoot: 'C:/Repo/alora-plus',
        extraRoots: ['C:/Repo/alora-plus', 'C:/Repo/aloradatabase'],
      },
      filePath,
    );
    expect(written.extraRoots.map((p) => path.basename(p))).toEqual(['aloradatabase']);
  });
});

describe('resolveIndexUnitRoots active_context tier (ADR-0041)', () => {
  it('uses active context after env is absent, primary-first (no alpha sort)', () => {
    const result = resolveIndexUnitRoots({
      activeContextPrimary: 'C:/Repo/zzz-primary',
      activeContextExtraRoots: ['C:/Repo/aaa-extra', 'C:/Repo/mmm-extra'],
      cwd: 'C:/ignored-cwd',
    });

    expect(result.resolutionTier).toBe('active_context');
    expect(result.mcpRootsFallback).toBe(true);
    expect(result.units.map((u) => path.basename(u.path))).toEqual([
      'zzz-primary',
      'aaa-extra',
      'mmm-extra',
    ]);
    expect(result.units.every((u) => u.source === 'active_context')).toBe(true);
  });

  it('prefers env over active context', () => {
    const result = resolveIndexUnitRoots({
      envWorkspaceRoot: 'C:/env/root',
      activeContextPrimary: 'C:/active/primary',
      activeContextExtraRoots: ['C:/active/extra'],
    });
    expect(result.resolutionTier).toBe('env');
    expect(result.units[0]!.path).toBe(path.resolve('C:/env/root'));
  });

  it('prefers tool over active context', () => {
    const result = resolveIndexUnitRoots({
      toolWorkspaceRoot: 'C:/tool/ws',
      activeContextPrimary: 'C:/active/primary',
    });
    expect(result.resolutionTier).toBe('tool');
  });

  it('merges active-context primary+extras into mcp_roots when IDE lists only ticket folder', () => {
    const result = resolveIndexUnitRoots({
      mcpRootUris: ['file:///workspace/ALORAMVC-1'],
      activeContextPrimary: 'C:/Repo/alora-plus',
      activeContextExtraRoots: ['C:/Repo/aloradatabase', 'C:/Repo/alora-plus-ui'],
      uriToPath: (uri: string) => uri.slice('file://'.length),
    });

    expect(result.resolutionTier).toBe('mcp_roots');
    expect(result.units.map((u) => path.basename(u.path)).sort()).toEqual([
      'ALORAMVC-1',
      'alora-plus',
      'alora-plus-ui',
      'aloradatabase',
    ]);
    expect(result.units.filter((u) => u.source === 'active_context')).toHaveLength(3);
  });

  it('merges active-context into tool tier without dropping tool workspace', () => {
    const result = resolveIndexUnitRoots({
      toolWorkspaceRoot: 'C:/tool/ticket',
      activeContextPrimary: 'C:/Repo/alora-plus',
      activeContextExtraRoots: ['C:/Repo/aloradatabase'],
    });

    expect(result.resolutionTier).toBe('tool');
    expect(result.units).toHaveLength(3);
    expect(result.units.filter((u) => u.source === 'active_context')).toHaveLength(2);
  });
});

describe('resolveToolRoots active context + loud fail (ADR-0041)', () => {
  it('resolves from injected active context when MCP/tool/env empty', () => {
    const cache = new McpRootsCache();
    cache.applyList([], false);

    const result = resolveToolRoots({
      cache,
      cwd: 'C:/cwd',
      activeContext: {
        epicRoot: path.resolve('C:/epic'),
        primaryRoot: path.resolve('C:/Repo/alora-plus'),
        extraRoots: [path.resolve('C:/Repo/aloradatabase')],
        activatedAt: '2026-08-06T00:00:00.000Z',
      },
      skipDiscoveryRead: true,
    });

    expect(result.resolution.resolutionTier).toBe('active_context');
    expect(result.workspaceRoot).toBe(path.resolve('C:/Repo/alora-plus'));
    expect(result.extraRoots).toEqual([path.resolve('C:/Repo/aloradatabase')]);
  });

  it('throws no_active_context when MCP requires roots and only cwd remains', () => {
    const cache = new McpRootsCache();
    cache.applyList([], false);

    expect(() =>
      resolveToolRoots({
        cache,
        cwd: 'C:/cwd',
        activeContext: null,
        skipDiscoveryRead: true,
        requireActiveContextOrRoots: true,
      }),
    ).toThrow(NoActiveContextError);

    try {
      resolveToolRoots({
        cache,
        cwd: 'C:/cwd',
        activeContext: null,
        skipDiscoveryRead: true,
        requireActiveContextOrRoots: true,
      });
    } catch (e) {
      expect(e).toBeInstanceOf(NoActiveContextError);
      expect((e as NoActiveContextError).code).toBe('no_active_context');
    }
  });

  it('allows cwd fallback when requireActiveContextOrRoots is false (CLI)', () => {
    const cache = new McpRootsCache();
    cache.applyList([], false);

    const result = resolveToolRoots({
      cache,
      cwd: 'C:/cli-cwd',
      activeContext: null,
        skipDiscoveryRead: true,
      requireActiveContextOrRoots: false,
    });
    expect(result.resolution.resolutionTier).toBe('cwd');
    expect(result.workspaceRoot).toBe(path.resolve('C:/cli-cwd'));
  });
});
