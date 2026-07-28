import { describe, it, expect, vi } from 'vitest';
import {
  McpRootsCache,
  filterFileRootUris,
  type McpRootsListClient,
} from '../../src/adapters/mcp/mcp-roots-cache.js';

describe('filterFileRootUris', () => {
  it('keeps file:// URIs and drops other schemes', () => {
    expect(
      filterFileRootUris([
        { uri: 'file:///C:/Repo/docs' },
        { uri: 'https://example.com' },
        { uri: 'file:///C:/Repo/alora-plus', name: 'code' },
        { uri: 'file:///C:/Repo/docs' },
      ]),
    ).toEqual(['file:///C:/Repo/docs', 'file:///C:/Repo/alora-plus']);
  });
});

describe('McpRootsCache (ADR-0016 Phase 2)', () => {
  it('marks unsupported when client lacks roots capability', async () => {
    const cache = new McpRootsCache();
    const client: McpRootsListClient = {
      getClientCapabilities: () => ({}),
      listRoots: vi.fn(),
    };

    const snap = await cache.refresh(client);
    expect(snap.clientSupportsRoots).toBe(false);
    expect(snap.fetched).toBe(true);
    expect(snap.uris).toEqual([]);
    expect(client.listRoots).not.toHaveBeenCalled();
  });

  it('caches file:// roots from listRoots when client advertises roots', async () => {
    const cache = new McpRootsCache();
    const client: McpRootsListClient = {
      getClientCapabilities: () => ({ roots: { listChanged: true } }),
      listRoots: async () => ({
        roots: [
          { uri: 'file:///workspace/docs', name: 'docs' },
          { uri: 'file:///workspace/alora-plus' },
          { uri: 'vscode-vfs://ignored' },
        ],
      }),
    };

    const snap = await cache.refresh(client);
    expect(snap.clientSupportsRoots).toBe(true);
    expect(snap.uris).toEqual(['file:///workspace/docs', 'file:///workspace/alora-plus']);
  });

  it('refreshes on a second call (list_changed path)', async () => {
    const cache = new McpRootsCache();
    let roots = [{ uri: 'file:///a' }];
    const client: McpRootsListClient = {
      getClientCapabilities: () => ({ roots: {} }),
      listRoots: async () => ({ roots }),
    };

    await cache.refresh(client);
    expect(cache.getUris()).toEqual(['file:///a']);

    roots = [{ uri: 'file:///b' }, { uri: 'file:///c' }];
    await cache.refresh(client);
    expect(cache.getUris()).toEqual(['file:///b', 'file:///c']);
  });

  it('ensureFetched is a no-op after the first refresh', async () => {
    const listRoots = vi.fn(async () => ({ roots: [{ uri: 'file:///x' }] }));
    const cache = new McpRootsCache();
    const client: McpRootsListClient = {
      getClientCapabilities: () => ({ roots: {} }),
      listRoots,
    };

    await cache.ensureFetched(client);
    await cache.ensureFetched(client);
    expect(listRoots).toHaveBeenCalledTimes(1);
  });

  it('coalesces concurrent refresh calls', async () => {
    let resolveList!: (v: { roots: { uri: string }[] }) => void;
    const listRoots = vi.fn(
      () =>
        new Promise<{ roots: { uri: string }[] }>((resolve) => {
          resolveList = resolve;
        }),
    );
    const cache = new McpRootsCache();
    const client: McpRootsListClient = {
      getClientCapabilities: () => ({ roots: {} }),
      listRoots,
    };

    const p1 = cache.refresh(client);
    const p2 = cache.refresh(client);
    resolveList({ roots: [{ uri: 'file:///one' }] });
    await Promise.all([p1, p2]);

    expect(listRoots).toHaveBeenCalledTimes(1);
    expect(cache.getUris()).toEqual(['file:///one']);
  });
});
