import {
  NoActiveContextError,
  readActiveContext,
  resolveActiveContextPath,
  type ActiveContext,
} from '../../domain/active-context.js';
import {
  loadDiscoveryConfig,
  type DiscoveryConfigLoadResult,
} from '../../domain/discovery-config.js';
import {
  resolveIndexUnitRoots,
  type RootResolutionInput,
  type RootResolutionResult,
} from '../../domain/index-unit.js';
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
  /** Present when the active-context file was read (even if a higher tier won). */
  activeContext?: ActiveContext | null;
  /** ADR-0053: skip nested `.git` expansion when the contract supplied the unit set. */
  skipNestedGit: boolean;
};

/**
 * Build ADR-0016 / ADR-0041 root resolution from MCP cache + tool args + env + active context.
 * Maps the result to the existing discover(workspaceRoot, extraRoots) shape.
 * Sticky `envExtraRoots` (from `STARGATE_EXTRA_ROOTS`) and active-context
 * primary+extras merge across MCP/tool tiers (ticket-only `roots/list` still
 * gains Alora primary + companions after `/cmd-verify-stargate` activate).
 *
 * When `requireActiveContextOrRoots` is true (MCP tools), refuse silent cwd fallback
 * with `NoActiveContextError` (`no_active_context`).
 */
export function resolveToolRoots(input: {
  cache: McpRootsCache;
  tool?: ToolRootsArgs;
  envWorkspaceRoot?: string;
  envExtraRoots?: string[];
  cwd?: string;
  /** Injected active context (tests). When omitted, reads the machine-local file. */
  activeContext?: ActiveContext | null;
  /** Skip disk read when true and `activeContext` was not passed. */
  skipActiveContextRead?: boolean;
  /**
   * MCP path: throw `NoActiveContextError` when resolution would be cwd-only
   * (no MCP roots, tool, env, or active context).
   */
  requireActiveContextOrRoots?: boolean;
  /** Override active-context file path (tests). */
  activeContextPath?: string;
  /** Injected discovery result (tests). When omitted, loads via ADR-0053 lookup. */
  discovery?: DiscoveryConfigLoadResult;
  /** Skip disk discovery lookup when true and `discovery` was not passed. */
  skipDiscoveryRead?: boolean;
  /** Override process.env for discovery lookup (tests). */
  env?: NodeJS.ProcessEnv;
}): ResolvedToolRoots {
  const tool = input.tool ?? {};
  const activeContext =
    input.activeContext !== undefined
      ? input.activeContext
      : input.skipActiveContextRead
        ? null
        : readActiveContext(input.activeContextPath ?? resolveActiveContextPath());

  const discovery: DiscoveryConfigLoadResult =
    input.discovery ??
    (input.skipDiscoveryRead
      ? { status: 'absent' }
      : loadDiscoveryConfig({
          env: input.env ?? process.env,
          cwd: input.cwd,
          activeContextPath: input.activeContextPath,
          readActiveContext: () => activeContext,
        }));

  const resolutionInput: RootResolutionInput = {
    mcpRootUris: input.cache.getUris(),
    toolWorkspaceRoot: tool.workspaceRoot,
    toolExtraRoots: tool.extraRoots,
    toolExplicitRepos: tool.repos,
    envWorkspaceRoot: input.envWorkspaceRoot,
    envExtraRoots: input.envExtraRoots,
    activeContextPrimary: activeContext?.primaryRoot,
    activeContextExtraRoots: activeContext?.extraRoots,
    cwd: input.cwd,
    discovery,
  };
  const resolution = resolveIndexUnitRoots(resolutionInput);

  if (input.requireActiveContextOrRoots && resolution.resolutionTier === 'cwd') {
    throw new NoActiveContextError();
  }

  const unitPaths = resolution.units.map((u) => u.path);
  const workspaceRoot = unitPaths[0]!;
  const extraRoots = unitPaths.slice(1);
  return {
    workspaceRoot,
    extraRoots,
    unitPaths,
    resolution,
    activeContext,
    skipNestedGit: Boolean(resolution.discoveryResolved),
  };
}

export { NoActiveContextError };
