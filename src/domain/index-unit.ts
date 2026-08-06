import path from 'node:path';

/** How an index-unit path entered the resolved candidate set (ADR-0016 / ADR-0041). */
export type IndexUnitSource =
  | 'mcp_root'
  | 'tool_workspace'
  | 'tool_extra_root'
  | 'tool_explicit_repo'
  | 'env_workspace'
  | 'env_extra_root'
  | 'active_context'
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
  /** ADR-0041: machine-local active epic primary (after env, before cwd). */
  activeContextPrimary?: string;
  /** ADR-0041: companion roots from active context. */
  activeContextExtraRoots?: string[];
  cwd?: string;
  /** Converts MCP `file://` URIs to absolute paths (injected for tests). */
  uriToPath?: (uri: string) => string;
}

export type RootResolutionTier = 'mcp_roots' | 'tool' | 'env' | 'active_context' | 'cwd';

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
 * Resolve index-unit candidate paths in ADR-0016 / ADR-0041 order:
 * 1. MCP client roots (`roots/list`) when non-empty
 * 2. Tool args: workspaceRoot, extraRoots, explicit repos
 * 3. Env: STARGATE_WORKSPACE_ROOT (+ STARGATE_EXTRA_ROOTS)
 * 4. Active context: primaryRoot + extraRoots (ADR-0041; primary-first, not re-sorted)
 * 5. process.cwd() — CLI fallback; MCP should refuse via requireActiveContextOrRoots
 *
 * Sticky `envExtraRoots` and active-context primary+extras merge into MCP and tool
 * tiers so companion (and Alora primary) repos stay visible when the IDE only
 * advertises the ticket folder via `roots/list`.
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
    mergeActiveContextUnits(seen, units, input);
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
    mergeActiveContextUnits(seen, units, input);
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

  if (input.activeContextPrimary) {
    addUnit(seen, units, input.activeContextPrimary, 'active_context');
    for (const extra of input.activeContextExtraRoots ?? []) {
      addUnit(seen, units, extra, 'active_context');
    }
    // Preserve primary-first order (do not alphabetically re-sort).
    return {
      units,
      resolutionTier: 'active_context',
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

/** Merge active-context primary + extras into a higher tier (deduped). */
function mergeActiveContextUnits(
  seen: Set<string>,
  units: IndexUnitDescriptor[],
  input: RootResolutionInput,
): void {
  if (input.activeContextPrimary) {
    addUnit(seen, units, input.activeContextPrimary, 'active_context');
  }
  for (const extra of input.activeContextExtraRoots ?? []) {
    addUnit(seen, units, extra, 'active_context');
  }
}

function sortUnits(units: IndexUnitDescriptor[]): IndexUnitDescriptor[] {
  return [...units].sort((a, b) => a.path.localeCompare(b.path));
}
