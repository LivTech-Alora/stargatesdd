import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  loadDiscoveryConfig,
  type DiscoveryConfigLoadResult,
} from './discovery-config.js';

/** How an index-unit path entered the resolved candidate set (ADR-0016 / ADR-0053 / ADR-0057). */
export type IndexUnitSource =
  | 'discovery_config'
  | 'mcp_root'
  | 'tool_workspace'
  | 'tool_extra_root'
  | 'tool_explicit_repo'
  | 'cwd_git'
  | 'cwd'
  | 'repo_registry'
  | 'nested_git';

/** One workspace folder that may own `<path>/.StarGate-SDD/index.sqlite`. */
export interface IndexUnitDescriptor {
  /** Absolute filesystem path (resolved). */
  path: string;
  source: IndexUnitSource;
}

/** Inputs for root resolution before discovery describes each unit. */
export interface RootResolutionInput {
  /** MCP `roots/list` `file://` URIs. Omit or `[]` when the client lacks roots capability. */
  mcpRootUris?: string[];
  toolWorkspaceRoot?: string;
  toolExtraRoots?: string[];
  toolExplicitRepos?: string[];
  cwd?: string;
  /** Converts MCP `file://` URIs to absolute paths (injected for tests). */
  uriToPath?: (uri: string) => string;
  /**
   * ADR-0053: when `status === 'resolved'`, the contract **is** the unit set.
   * Callers look it up from {@link resolutionAnchor}.
   */
  discovery?: DiscoveryConfigLoadResult;
  /** `git rev-parse --show-toplevel` for a directory (injected for tests). */
  gitToplevel?: (dir: string) => string | undefined;
  /**
   * Absolute paths from the user repo list (`~/.stargate-sdd/repos.json`).
   * Read only when location tiers 1–4 are empty. Existing directories become
   * the unit set. Missing paths are reported and are not roots.
   * Omitted: leave the cwd tier unchanged.
   */
  repoRegistryPaths?: readonly string[];
  /**
   * Same as {@link repoRegistryPaths}, loaded only when tiers 1–4 are empty
   * so a malformed list cannot override `discovery.json` or client roots.
   */
  loadRepoRegistryPaths?: () => readonly string[];
  /** True when `absPath` is an existing directory (injected for tests). */
  directoryExists?: (absPath: string) => boolean;
}

export type RootResolutionTier =
  | 'discovery_config'
  | 'mcp_roots'
  | 'tool'
  | 'cwd_git'
  | 'cwd'
  | 'repo_registry';

export interface RootResolutionResult {
  units: IndexUnitDescriptor[];
  resolutionTier: RootResolutionTier;
  /** Directory the resolution started from (discovery walk / git toplevel). */
  anchor: string;
  /** True when `discovery.json` supplied the unit set (ADR-0053). */
  discoveryResolved?: boolean;
  /** Path of the `discovery.json` that supplied the unit set. */
  discoveryPath?: string;
  /**
   * User-list paths that are not existing directories.
   * Reported only when the list was consulted. Not used as roots.
   */
  missing?: string[];
}

export function defaultUriToPath(uri: string): string {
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

const gitToplevelCache = new Map<string, string | undefined>();

/**
 * `git rev-parse --show-toplevel` from `dir`; undefined outside a work tree.
 * Memoized per directory (the MCP server asks on every tool call).
 */
export function defaultGitToplevel(dir: string): string | undefined {
  const key = path.resolve(dir).toLowerCase();
  if (gitToplevelCache.has(key)) return gitToplevelCache.get(key);
  const result = readGitToplevel(dir);
  gitToplevelCache.set(key, result);
  return result;
}

function readGitToplevel(dir: string): string | undefined {
  try {
    const r = spawnSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: dir,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    if (r.status !== 0) return undefined;
    const out = r.stdout.trim();
    return out ? path.resolve(out) : undefined;
  } catch {
    return undefined;
  }
}

function addUnit(
  seen: Set<string>,
  units: IndexUnitDescriptor[],
  rawPath: string,
  source: IndexUnitSource,
): void {
  const abs = path.resolve(rawPath);
  const key = abs.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  units.push({ path: abs, source });
}

function sortUnits(units: IndexUnitDescriptor[]): IndexUnitDescriptor[] {
  return [...units].sort((a, b) => a.path.localeCompare(b.path));
}

/** Existing directory. A file, a broken path, or a permissions error is not a root. */
export function defaultDirectoryExists(absPath: string): boolean {
  try {
    return fs.statSync(absPath).isDirectory();
  } catch {
    return false;
  }
}

/**
 * User-list paths that exist become index units, in list order.
 * Paths that are not directories are returned in `missing` and are not roots.
 * An empty existing set means the caller should keep the cwd tier.
 */
export function repoRegistryUnits(
  paths: readonly string[],
  directoryExists: (absPath: string) => boolean = defaultDirectoryExists,
): { units: IndexUnitDescriptor[]; missing: string[] } {
  const seen = new Set<string>();
  const units: IndexUnitDescriptor[] = [];
  const missing: string[] = [];
  for (const raw of paths) {
    const trimmed = raw.trim();
    if (!trimmed) {
      missing.push(raw);
      continue;
    }
    const abs = path.resolve(trimmed);
    const key = abs.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!directoryExists(abs)) {
      missing.push(abs);
      continue;
    }
    units.push({ path: abs, source: 'repo_registry' });
  }
  return { units, missing };
}

/**
 * Directory the resolution starts from: first MCP root, else tool
 * `workspaceRoot`, else cwd. The `discovery.json` walk starts here.
 */
export function resolutionAnchor(input: RootResolutionInput): string {
  const uriToPath = input.uriToPath ?? defaultUriToPath;
  const firstUri = input.mcpRootUris?.[0];
  if (firstUri) return path.resolve(uriToPath(firstUri));
  if (input.toolWorkspaceRoot) return path.resolve(input.toolWorkspaceRoot);
  return path.resolve(input.cwd ?? process.cwd());
}

/**
 * Resolve index-unit candidate paths (ADR-0057). Location first — no topology
 * env. The user repo list is not a location tier; it fills in only when 1–4
 * are empty:
 * 1. `discovery.json` found by walking up from the anchor (contract = unit set)
 * 2. MCP client roots (`roots/list`) when non-empty
 * 3. Tool args: workspaceRoot, extraRoots, explicit repos
 * 4. Git toplevel of the cwd
 * 5. User repo list, only when the caller supplies it and 1–4 found nothing.
 *    Existing directories are the roots (`repo_registry`). Missing paths are
 *    reported and are not roots. The list never replaces a higher tier.
 * 6. The cwd itself (CLI only; the MCP server refuses this tier)
 *
 * Nested `.git` expansion is a secondary heuristic applied in discovery, not here.
 */
export function resolveIndexUnitRoots(input: RootResolutionInput): RootResolutionResult {
  const anchor = resolutionAnchor(input);
  const seen = new Set<string>();
  const units: IndexUnitDescriptor[] = [];

  if (input.discovery?.status === 'resolved') {
    // Declared order is kept (primary first).
    for (const unit of input.discovery.config.units) {
      addUnit(seen, units, unit.path, 'discovery_config');
    }
    return {
      units,
      resolutionTier: 'discovery_config',
      anchor,
      discoveryResolved: true,
      discoveryPath: input.discovery.path,
    };
  }

  const uriToPath = input.uriToPath ?? defaultUriToPath;
  const mcpUris = input.mcpRootUris ?? [];
  if (mcpUris.length > 0) {
    for (const uri of mcpUris) {
      addUnit(seen, units, uriToPath(uri), 'mcp_root');
    }
    for (const extra of input.toolExtraRoots ?? []) {
      addUnit(seen, units, extra, 'tool_extra_root');
    }
    return { units: sortUnits(units), resolutionTier: 'mcp_roots', anchor };
  }

  if (input.toolWorkspaceRoot) {
    addUnit(seen, units, input.toolWorkspaceRoot, 'tool_workspace');
  }
  for (const extra of input.toolExtraRoots ?? []) {
    addUnit(seen, units, extra, 'tool_extra_root');
  }
  for (const repo of input.toolExplicitRepos ?? []) {
    addUnit(seen, units, repo, 'tool_explicit_repo');
  }
  if (units.length > 0) {
    return { units: sortUnits(units), resolutionTier: 'tool', anchor };
  }

  const cwd = path.resolve(input.cwd ?? process.cwd());
  const toplevel = (input.gitToplevel ?? defaultGitToplevel)(cwd);
  if (toplevel) {
    addUnit(seen, units, toplevel, 'cwd_git');
    return { units, resolutionTier: 'cwd_git', anchor: cwd };
  }

  // Location tiers are empty. The user list is a fallback, not a second contract.
  const registryPaths = input.loadRepoRegistryPaths
    ? input.loadRepoRegistryPaths()
    : input.repoRegistryPaths;
  if (registryPaths) {
    const { units: registered, missing } = repoRegistryUnits(
      registryPaths,
      input.directoryExists ?? defaultDirectoryExists,
    );
    if (registered.length > 0) {
      return {
        units: registered,
        resolutionTier: 'repo_registry',
        anchor: cwd,
        ...(missing.length > 0 ? { missing } : {}),
      };
    }
    if (missing.length > 0) {
      addUnit(seen, units, cwd, 'cwd');
      return { units, resolutionTier: 'cwd', anchor: cwd, missing };
    }
  }

  addUnit(seen, units, cwd, 'cwd');
  return { units, resolutionTier: 'cwd', anchor: cwd };
}

/**
 * Full resolution with the `discovery.json` walk from the anchor. Used by the
 * CLI (cwd) and the MCP adapter (MCP roots / tool args / cwd).
 */
export function resolveRootsFromLocation(
  input: Omit<RootResolutionInput, 'discovery'> & {
    /** Injected discovery result (tests). When omitted, walks from the anchor. */
    discovery?: DiscoveryConfigLoadResult;
  },
): RootResolutionResult {
  const discovery =
    input.discovery ?? loadDiscoveryConfig({ cwd: resolutionAnchor(input) });
  return resolveIndexUnitRoots({ ...input, discovery });
}

/** One-line human summary of why these roots were chosen. */
export function describeRootResolution(result: RootResolutionResult): string {
  const paths = result.units.map((u) => u.path.replace(/\\/g, '/')).join(', ');
  switch (result.resolutionTier) {
    case 'discovery_config':
      return `discovery.json ${result.discoveryPath ?? ''} → ${paths}`.replace('  ', ' ');
    case 'mcp_roots':
      return `MCP client roots → ${paths}`;
    case 'tool':
      return `tool arguments → ${paths}`;
    case 'cwd_git':
      return `git repo of ${result.anchor.replace(/\\/g, '/')} → ${paths}`;
    case 'repo_registry':
      return `repo registry → ${paths}${formatMissingPaths(result.missing)}`;
    case 'cwd':
      return `current folder (not a git repo) → ${paths}${formatMissingPaths(result.missing)}`;
  }
}

function formatMissingPaths(missing: readonly string[] | undefined): string {
  if (!missing?.length) return '';
  return `; missing ${missing.map((p) => p.replace(/\\/g, '/')).join(', ')}`;
}

/**
 * Folder that owns machine-wide side stores (telemetry, translate cache) for a
 * process started in `cwd`: the epic of a resolved `discovery.json`, else the
 * git toplevel, else `cwd` (ADR-0057).
 */
export function locationHome(
  cwd: string = process.cwd(),
  deps: { gitToplevel?: (dir: string) => string | undefined } = {},
): string {
  const discovery = loadDiscoveryConfig({ cwd });
  if (discovery.status === 'resolved') return path.resolve(discovery.epicRoot);
  return (deps.gitToplevel ?? defaultGitToplevel)(cwd) ?? path.resolve(cwd);
}
