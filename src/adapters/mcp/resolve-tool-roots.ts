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
};

/**
 * Build ADR-0016 root resolution from MCP cache + tool args + env/cwd fallbacks.
 * Maps the result to the existing discover(workspaceRoot, extraRoots) shape.
 */
export function resolveToolRoots(input: {
  cache: McpRootsCache;
  tool?: ToolRootsArgs;
  envWorkspaceRoot?: string;
  cwd?: string;
}): ResolvedToolRoots {
  const tool = input.tool ?? {};
  const resolutionInput: RootResolutionInput = {
    mcpRootUris: input.cache.getUris(),
    toolWorkspaceRoot: tool.workspaceRoot,
    toolExtraRoots: tool.extraRoots,
    toolExplicitRepos: tool.repos,
    envWorkspaceRoot: input.envWorkspaceRoot,
    cwd: input.cwd,
  };
  const resolution = resolveIndexUnitRoots(resolutionInput);
  const unitPaths = resolution.units.map((u) => u.path);
  const workspaceRoot = unitPaths[0]!;
  const extraRoots = unitPaths.slice(1);
  return { workspaceRoot, extraRoots, unitPaths, resolution };
}
