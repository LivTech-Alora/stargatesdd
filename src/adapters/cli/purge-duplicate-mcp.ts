import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripJsonc } from '../../domain/code-workspace.js';
import {
  MCP_SERVER_KEY,
  resolveLocalPackageRoot,
  type InitDeps,
  type McpJson,
} from './init.js';
import {
  projectMcpConfigPath,
  userCursorMcpPath,
  type McpClientId,
} from './mcp-clients.js';
import { userVscodeMcpPath, type VscodeGlobalDeps } from './vscode-global.js';

/** Bags that may hold MCP server maps (uninstall.ps1 / init parity). */
export const MCP_BAG_KEYS = ['servers', 'mcpServers'] as const;

export type StripDocStatus = 'updated' | 'delete_file' | 'not_found' | 'invalid';

export type StripDocResult = {
  status: StripDocStatus;
  doc?: McpJson;
};

export type StripFileStatus =
  | 'missing'
  | 'not_found'
  | 'updated'
  | 'delete_file'
  | 'empty'
  | 'invalid_json'
  | 'read_error'
  | 'write_error';

export type StripFileResult = {
  status: StripFileStatus;
  path: string;
  message?: string;
};

export type PurgeDuplicateMcpDeps = InitDeps &
  VscodeGlobalDeps & {
    unlinkSync?: (p: string) => void;
    log?: (message: string) => void;
  };

export type PurgeDuplicateMcpReport = {
  cleaned: string[];
  deleted: string[];
  failed: string[];
  skipped: string[];
};

/** Normalize for keep-set membership (case-insensitive on Windows). */
export function normalizeMcpPath(filePath: string): string {
  return path.resolve(filePath).replace(/\\/g, '/').toLowerCase();
}

/**
 * Strip `stargate-sdd` from in-memory MCP JSON (uninstall.ps1 Node pattern).
 */
export function stripStargateFromMcpDoc(doc: unknown): StripDocResult {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { status: 'invalid' };
  }
  const next: McpJson = { ...(doc as McpJson) };
  let found = false;

  for (const bagKey of MCP_BAG_KEYS) {
    const bag = next[bagKey];
    if (bag && typeof bag === 'object' && !Array.isArray(bag) && MCP_SERVER_KEY in bag) {
      const copy = { ...(bag as Record<string, unknown>) };
      delete copy[MCP_SERVER_KEY];
      found = true;
      if (Object.keys(copy).length === 0) {
        delete next[bagKey];
      } else {
        next[bagKey] = copy;
      }
    }
  }

  if (!found) {
    return { status: 'not_found' };
  }

  const remainingKeys = Object.keys(next).filter((key) => {
    if ((MCP_BAG_KEYS as readonly string[]).includes(key)) {
      const bag = next[key];
      return (
        bag && typeof bag === 'object' && !Array.isArray(bag) && Object.keys(bag as object).length > 0
      );
    }
    return true;
  });

  if (remainingKeys.length === 0) {
    return { status: 'delete_file', doc: next };
  }
  return { status: 'updated', doc: next };
}

/**
 * Strip `stargate-sdd` from a MCP JSON file on disk.
 */
export function stripStargateFromMcpFile(
  filePath: string,
  deps: PurgeDuplicateMcpDeps = {},
): StripFileResult {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readFileSync = deps.readFileSync ?? fs.readFileSync;
  const writeFileSync = deps.writeFileSync ?? fs.writeFileSync;
  const unlinkSync = deps.unlinkSync ?? fs.unlinkSync;
  const resolved = path.resolve(filePath);

  if (!existsSync(resolved)) {
    return { status: 'missing', path: resolved };
  }

  let raw: string;
  try {
    raw = readFileSync(resolved, 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) {
      raw = raw.slice(1);
    }
  } catch (e) {
    return {
      status: 'read_error',
      path: resolved,
      message: e instanceof Error ? e.message : String(e),
    };
  }

  if (!raw.trim()) {
    try {
      unlinkSync(resolved);
      return { status: 'empty', path: resolved };
    } catch (e) {
      return {
        status: 'write_error',
        path: resolved,
        message: e instanceof Error ? e.message : String(e),
      };
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonc(raw));
  } catch (e) {
    return {
      status: 'invalid_json',
      path: resolved,
      message: e instanceof Error ? e.message : String(e),
    };
  }

  const stripped = stripStargateFromMcpDoc(parsed);
  if (stripped.status === 'not_found') {
    return { status: 'not_found', path: resolved };
  }
  if (stripped.status === 'invalid') {
    return { status: 'invalid_json', path: resolved };
  }

  try {
    if (stripped.status === 'delete_file') {
      unlinkSync(resolved);
      return { status: 'delete_file', path: resolved };
    }
    writeFileSync(resolved, `${JSON.stringify(stripped.doc, null, 2)}\n`, 'utf8');
    return { status: 'updated', path: resolved };
  } catch (e) {
    return {
      status: 'write_error',
      path: resolved,
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Whether a MCP JSON file currently contains `stargate-sdd`. */
export function mcpFileHasStargate(filePath: string, deps: PurgeDuplicateMcpDeps = {}): boolean {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readFileSync = deps.readFileSync ?? fs.readFileSync;
  if (!existsSync(filePath)) return false;
  try {
    let raw = readFileSync(filePath, 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    if (!raw.trim()) return false;
    const status = stripStargateFromMcpDoc(JSON.parse(raw)).status;
    return status === 'updated' || status === 'delete_file';
  } catch {
    return false;
  }
}

/**
 * Candidate project MCP config paths under a scan root
 * (dotted/undotted Claude, VS Code, Cursor).
 */
export function projectMcpCandidatePaths(root: string): string[] {
  const resolved = path.resolve(root);
  return [
    path.join(resolved, '.mcp.json'),
    path.join(resolved, 'mcp.json'),
    projectMcpConfigPath(resolved, 'vscode'),
    projectMcpConfigPath(resolved, 'cursor'),
  ];
}

/**
 * Collect unique MCP config paths to consider for purge.
 */
export function collectDuplicateMcpScanPaths(
  opts: {
    scanRoots: string[];
    keepPaths?: string[];
    scanGlobals?: boolean;
  },
  deps: PurgeDuplicateMcpDeps = {},
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (p: string) => {
    const key = normalizeMcpPath(p);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(path.resolve(p));
  };

  for (const root of opts.scanRoots) {
    if (!root) continue;
    for (const candidate of projectMcpCandidatePaths(root)) {
      add(candidate);
    }
  }

  if (opts.scanGlobals !== false) {
    const homedir = deps.homedir ?? os.homedir;
    add(userVscodeMcpPath(deps));
    add(userCursorMcpPath(homedir()));
  }

  return out;
}

/**
 * Paths this setup run should keep (write targets + VS Code user global when
 * written or already registered).
 */
export function buildMcpKeepPaths(opts: {
  mcpWriteRoots: string[];
  selectedClients: McpClientId[];
  perClientGlobal: Map<McpClientId, boolean>;
  /** Optional override for Cursor global resolution in tests. */
  homedir?: string;
  deps?: PurgeDuplicateMcpDeps;
}): string[] {
  const deps = opts.deps ?? {};
  const homedirFn = opts.homedir
    ? () => opts.homedir!
    : (deps.homedir ?? os.homedir);
  const keep: string[] = [];
  const seen = new Set<string>();
  const add = (p: string) => {
    const key = normalizeMcpPath(p);
    if (seen.has(key)) return;
    seen.add(key);
    keep.push(path.resolve(p));
  };

  for (const client of opts.selectedClients) {
    const isGlobal = opts.perClientGlobal.get(client) === true;
    if (isGlobal) {
      if (client === 'vscode') {
        add(userVscodeMcpPath({ ...deps, homedir: homedirFn }));
      } else if (client === 'cursor') {
        add(userCursorMcpPath(homedirFn()));
      }
      continue;
    }
    for (const root of opts.mcpWriteRoots) {
      add(projectMcpConfigPath(root, client));
    }
  }

  // Preserve VS Code user global when already registered (even for project-only runs).
  const vscodeGlobal = userVscodeMcpPath({ ...deps, homedir: homedirFn });
  if (!seen.has(normalizeMcpPath(vscodeGlobal)) && mcpFileHasStargate(vscodeGlobal, deps)) {
    add(vscodeGlobal);
  }

  return keep;
}

/**
 * Scan roots for duplicate MCP purge (target, ticket, companions, package root).
 */
export function defaultDuplicateMcpScanRoots(
  opts: {
    target: string;
    workspaceFile?: string;
    companions?: string[];
    packageRoot?: string;
    deps?: PurgeDuplicateMcpDeps;
  },
): string[] {
  const roots: string[] = [];
  const seen = new Set<string>();
  const add = (p?: string) => {
    if (!p) return;
    const key = normalizeMcpPath(p);
    if (seen.has(key)) return;
    seen.add(key);
    roots.push(path.resolve(p));
  };

  add(opts.target);
  if (opts.workspaceFile) {
    add(path.dirname(opts.workspaceFile));
  }
  for (const c of opts.companions ?? []) {
    add(c);
  }
  add(opts.packageRoot ?? resolveLocalPackageRoot(opts.deps ?? {}));
  return roots;
}

/**
 * Default purge preference: ON for Alora template / `--workspace` setups.
 */
export function defaultPurgeDuplicateMcpForSetup(opts: {
  workspaceFile?: string;
  aloraTemplate?: boolean;
  usingAloraTemplate?: boolean;
}): boolean {
  if (opts.usingAloraTemplate || opts.aloraTemplate === true) return true;
  if (opts.workspaceFile) return true;
  return false;
}

/**
 * Strip stargate-sdd from candidate paths outside the keep-set.
 */
export function purgeDuplicateMcpRegistrations(
  opts: {
    scanRoots: string[];
    keepPaths: Iterable<string>;
    scanGlobals?: boolean;
  },
  deps: PurgeDuplicateMcpDeps = {},
): PurgeDuplicateMcpReport {
  const log = deps.log ?? (() => undefined);
  const keep = new Set([...opts.keepPaths].map(normalizeMcpPath));
  const cleaned: string[] = [];
  const deleted: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];

  const candidates = collectDuplicateMcpScanPaths(
    {
      scanRoots: opts.scanRoots,
      keepPaths: [...opts.keepPaths],
      scanGlobals: opts.scanGlobals,
    },
    deps,
  );

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (keep.has(normalizeMcpPath(resolved))) {
      skipped.push(`${resolved} (keep)`);
      continue;
    }
    const result = stripStargateFromMcpFile(resolved, deps);
    switch (result.status) {
      case 'updated':
        log(`  purged stargate-sdd from ${resolved}`);
        cleaned.push(resolved);
        break;
      case 'delete_file':
      case 'empty':
        log(`  purged (deleted MCP file) ${resolved}`);
        deleted.push(resolved);
        break;
      case 'missing':
      case 'not_found':
        skipped.push(resolved);
        break;
      case 'invalid_json':
      case 'read_error':
      case 'write_error':
        log(
          `  purge failed (${result.status}) ${resolved}` +
            (result.message ? `: ${result.message}` : ''),
        );
        failed.push(resolved);
        break;
      default:
        skipped.push(resolved);
    }
  }

  return { cleaned, deleted, failed, skipped };
}
