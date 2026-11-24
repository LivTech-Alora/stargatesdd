import type { DiscoveryConfigLoadResult } from '../../domain/discovery-config.js';
import {
  describeRootResolution,
  resolveRootsFromLocation,
  type RootResolutionResult,
} from '../../domain/index-unit.js';
import type { StatusRootResolution } from '../../domain/types.js';
import type { McpRootsCache } from './mcp-roots-cache.js';

export type ToolRootsArgs = {
  workspaceRoot?: string;
  extraRoots?: string[];
  repos?: string[];
};

export type ResolvedToolRoots = {
  workspaceRoot: string;
  /** Sibling / additional roots for discovery (empty when a single unit). */
  extraRoots: string[];
  /** Absolute paths of all resolved index-unit candidates. */
  unitPaths: string[];
  resolution: RootResolutionResult;
  /** ADR-0053: skip nested `.git` expansion when the contract supplied the unit set. */
  skipNestedGit: boolean;
};

/**
 * Raised by the MCP path when nothing locates a repo: no `discovery.json`, no
 * MCP roots, no tool args, the cwd is not inside a git work tree, and the user
 * repo list has no existing directory (ADR-0057). A user-level server started
 * from the home folder must not index it.
 */
export class WorkspaceRootNotFoundError extends Error {
  readonly code = 'no_workspace_root' as const;

  constructor(
    readonly cwd: string,
    readonly missing: readonly string[] = [],
  ) {
    const missingNote = missing.length
      ? ` Repo registry paths not found: ${missing.map((p) => p.replace(/\\/g, '/')).join(', ')}.`
      : '';
    super(
      `No repository found for ${cwd.replace(/\\/g, '/')}.${missingNote} Open the repo (or epic) folder in the ` +
        'MCP client, or pass workspaceRoot to the tool.',
    );
    this.name = 'WorkspaceRootNotFoundError';
  }
}

/**
 * ADR-0057 root resolution for MCP tools: discovery.json walked up from the
 * anchor → MCP roots → tool args → git toplevel of the cwd. The user repo list
 * is used only when those tiers are empty.
 */
export function resolveToolRoots(input: {
  cache: McpRootsCache;
  tool?: ToolRootsArgs;
  cwd?: string;
  /** MCP path: throw `WorkspaceRootNotFoundError` instead of using a non-repo cwd. */
  requireRepoRoot?: boolean;
  /** Injected discovery result (tests). When omitted, walks from the anchor. */
  discovery?: DiscoveryConfigLoadResult;
  /** Injected git toplevel lookup (tests). */
  gitToplevel?: (dir: string) => string | undefined;
  /**
   * User repo list. Loaded only when location tiers are empty.
   * Existing directories become the roots. Missing paths are not roots.
   */
  loadRepoRegistryPaths?: () => readonly string[];
  /** Existing-directory check (tests). */
  directoryExists?: (absPath: string) => boolean;
}): ResolvedToolRoots {
  const tool = input.tool ?? {};
  const resolution = resolveRootsFromLocation({
    mcpRootUris: input.cache.getUris(),
    toolWorkspaceRoot: tool.workspaceRoot,
    toolExtraRoots: tool.extraRoots,
    toolExplicitRepos: tool.repos,
    cwd: input.cwd,
    discovery: input.discovery,
    gitToplevel: input.gitToplevel,
    loadRepoRegistryPaths: input.loadRepoRegistryPaths,
    directoryExists: input.directoryExists,
  });

  if (input.requireRepoRoot && resolution.resolutionTier === 'cwd') {
    throw new WorkspaceRootNotFoundError(resolution.anchor, resolution.missing ?? []);
  }

  const unitPaths = resolution.units.map((u) => u.path);
  return {
    workspaceRoot: unitPaths[0]!,
    extraRoots: unitPaths.slice(1),
    unitPaths,
    resolution,
    skipNestedGit:
      Boolean(resolution.discoveryResolved) || resolution.resolutionTier === 'repo_registry',
  };
}

/** Status payload describing the chosen roots. */
export function statusRootsFromResolution(resolution: RootResolutionResult): StatusRootResolution {
  return {
    tier: resolution.resolutionTier,
    anchor: resolution.anchor.replace(/\\/g, '/'),
    ...(resolution.discoveryPath ? { discoveryPath: resolution.discoveryPath } : {}),
    ...(resolution.missing?.length
      ? { missing: resolution.missing.map((p) => p.replace(/\\/g, '/')) }
      : {}),
    reason: describeRootResolution(resolution),
  };
}
