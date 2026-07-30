/**
 * MCP client roots cache (ADR-0016 Phase 2).
 * Client advertises `capabilities.roots`; server calls `roots/list` and refreshes on
 * `notifications/roots/list_changed` when the client supports listChanged.
 */

export interface McpRootEntry {
  uri: string;
  name?: string;
}

export interface McpRootsListClient {
  getClientCapabilities(): { roots?: { listChanged?: boolean } } | undefined;
  listRoots(): Promise<{ roots: McpRootEntry[] }>;
}

export type McpRootsCacheSnapshot = {
  /** Cached `file://` URIs only (non-file schemes dropped). */
  uris: string[];
  /** True when the client advertised the roots capability. */
  clientSupportsRoots: boolean;
  /** True after at least one refresh attempt (success or unsupported). */
  fetched: boolean;
};

/** Keep only usable filesystem roots. */
export function filterFileRootUris(roots: McpRootEntry[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    const uri = root?.uri;
    if (typeof uri !== 'string' || !uri.startsWith('file://')) continue;
    if (seen.has(uri)) continue;
    seen.add(uri);
    out.push(uri);
  }
  return out;
}

export class McpRootsCache {
  private uris: string[] = [];
  private clientSupportsRoots = false;
  private fetched = false;
  private inFlight: Promise<void> | undefined;

  snapshot(): McpRootsCacheSnapshot {
    return {
      uris: [...this.uris],
      clientSupportsRoots: this.clientSupportsRoots,
      fetched: this.fetched,
    };
  }

  getUris(): string[] {
    return [...this.uris];
  }

  /** Apply a roots/list payload (or clear when unsupported). */
  applyList(roots: McpRootEntry[], clientSupportsRoots: boolean): void {
    this.clientSupportsRoots = clientSupportsRoots;
    this.uris = clientSupportsRoots ? filterFileRootUris(roots) : [];
    this.fetched = true;
  }

  /**
   * Refresh from the connected MCP server. No-ops safely when the client lacks roots.
   * Concurrent callers share one in-flight request.
   */
  async refresh(client: McpRootsListClient): Promise<McpRootsCacheSnapshot> {
    if (this.inFlight) {
      await this.inFlight;
      return this.snapshot();
    }
    this.inFlight = this.refreshOnce(client).finally(() => {
      this.inFlight = undefined;
    });
    await this.inFlight;
    return this.snapshot();
  }

  /** Ensure a first fetch has completed (lazy path for tool calls racing init). */
  async ensureFetched(client: McpRootsListClient): Promise<McpRootsCacheSnapshot> {
    if (this.fetched) return this.snapshot();
    return this.refresh(client);
  }

  private async refreshOnce(client: McpRootsListClient): Promise<void> {
    const caps = client.getClientCapabilities();
    if (!caps?.roots) {
      this.applyList([], false);
      return;
    }
    try {
      const result = await client.listRoots();
      this.applyList(result.roots ?? [], true);
    } catch {
      // Keep prior cache if any; mark fetched so we do not spin forever.
      this.clientSupportsRoots = true;
      this.fetched = true;
    }
  }
}
