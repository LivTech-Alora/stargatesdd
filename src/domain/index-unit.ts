import path from 'node:path';

/** How an index-unit path entered the resolved candidate set (ADR-0016). */
export type IndexUnitSource =
  | 'mcp_root'
  | 'tool_workspace'
  | 'tool_extra_root'
  | 'tool_explicit_repo'
  | 'env_workspace'
  | 'env_extra_root'
  | 'cwd'
  | 'nested_git';

/** One workspace folder that may own `<path>/.StarGate-SDD/index.sqlite`. */
export interface IndexUnitDescriptor {
  /** Absolute filesystem path (resolved). */
  path: string;
  source: IndexUnitSource;
}

/** Inputs for root resolution before discovery describes each unit (ADR-0016 Phase 1). */
export interface RootResolutionInput {
  /** MCP `roots/list` `file://` URIs. Omit or `[]` when the client lacks roots capability. */
  mcpRootUris?: string[];
  toolWorkspaceRoot?: string;
  toolExtraRoots?: string[];
  toolExplicitRepos?: string[];
  envWorkspaceRoot?: string;
  envExtraRoots?: string[];
  cwd?: string;
  /** Converts MCP `file://` URIs to absolute paths (injected for tests). */
  uriToPath?: (uri: string) => string;
}

export type RootResolutionTier = 'mcp_roots' | 'tool' | 'env' | 'cwd';

export interface RootResolutionResult {
  units: IndexUnitDescriptor[];
  resolutionTier: RootResolutionTier;
  /** True when MCP roots were absent/empty and a lower tier supplied candidates. */
  mcpRootsFallback: boolean;
}

function defaultUriToPath(uri: string): string {
  if (!uri.startsWith('file://')) {
    throw new Error(`Not a file URI: ${uri}`);
  }
  let p = uri.slice('file://'.length);
  // file:///C:/path on Windows — strip the leading slash before the drive letter.
  if (p.startsWith('/') && /^\/[A-Za-z]:/.test(p)) {
    p = p.slice(1);
  }
  return decodeURIComponent(p);
}

function normalizeAbsolute(p: string): string {
  return path.resolve(p);
}

function addUnit(
  seen: Set<string>,
  units: IndexUnitDescriptor[],
  rawPath: string,
  source: IndexUnitSource,
): void {
  const abs = normalizeAbsolute(rawPath);
  const key = abs.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  units.push({ path: abs, source });
}

/**
 * Resolve index-unit candidate paths in ADR-0016 order:
 * 1. MCP client roots (`roots/list`) when non-empty
 * 2. Tool args: workspaceRoot, extraRoots, explicit repos
 * 3. Env: STARGATE_WORKSPACE_ROOT (+ STARGATE_EXTRA_ROOTS)
 * 4. process.cwd()
 *
 * Sticky `envExtraRoots` merge into MCP and tool tiers (same as tool `extraRoots`
 * on the MCP tier) so companion repos stay visible without per-call args.
 *
 * Nested `.git` expansion is a secondary heuristic applied in discovery (Phase 3), not here.
 */
export function resolveIndexUnitRoots(input: RootResolutionInput): RootResolutionResult {
  const uriToPath = input.uriToPath ?? defaultUriToPath;
  const seen = new Set<string>();
  const units: IndexUnitDescriptor[] = [];

  const mcpUris = input.mcpRootUris ?? [];
  if (mcpUris.length > 0) {
    for (const uri of mcpUris) {
      addUnit(seen, units, uriToPath(uri), 'mcp_root');
    }
    for (const extra of input.toolExtraRoots ?? []) {
      addUnit(seen, units, extra, 'tool_extra_root');
    }
    for (const extra of input.envExtraRoots ?? []) {
      addUnit(seen, units, extra, 'env_extra_root');
    }
    return {
      units: sortUnits(units),
      resolutionTier: 'mcp_roots',
      mcpRootsFallback: false,
    };
  }

  const toolPaths: Array<{ path: string; source: IndexUnitSource }> = [];
  if (input.toolWorkspaceRoot) {
    toolPaths.push({ path: input.toolWorkspaceRoot, source: 'tool_workspace' });
  }
  for (const extra of input.toolExtraRoots ?? []) {
    toolPaths.push({ path: extra, source: 'tool_extra_root' });
  }
  for (const repo of input.toolExplicitRepos ?? []) {
    toolPaths.push({ path: repo, source: 'tool_explicit_repo' });
  }
  if (toolPaths.length > 0) {
    for (const entry of toolPaths) {
      addUnit(seen, units, entry.path, entry.source);
    }
    for (const extra of input.envExtraRoots ?? []) {
      addUnit(seen, units, extra, 'env_extra_root');
    }
    return {
      units: sortUnits(units),
      resolutionTier: 'tool',
      mcpRootsFallback: true,
    };
  }

  const envPaths: Array<{ path: string; source: IndexUnitSource }> = [];
  if (input.envWorkspaceRoot) {
    envPaths.push({ path: input.envWorkspaceRoot, source: 'env_workspace' });
  }
  for (const extra of input.envExtraRoots ?? []) {
    envPaths.push({ path: extra, source: 'env_extra_root' });
  }
  if (envPaths.length > 0) {
    for (const entry of envPaths) {
      addUnit(seen, units, entry.path, entry.source);
    }
    return {
      units: sortUnits(units),
      resolutionTier: 'env',
      mcpRootsFallback: true,
    };
  }

  const cwd = input.cwd ?? process.cwd();
  addUnit(seen, units, cwd, 'cwd');
  return {
    units: sortUnits(units),
    resolutionTier: 'cwd',
    mcpRootsFallback: true,
  };
}

function sortUnits(units: IndexUnitDescriptor[]): IndexUnitDescriptor[] {
  return [...units].sort((a, b) => a.path.localeCompare(b.path));
}
