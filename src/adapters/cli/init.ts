import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { stripJsonc } from '../../domain/code-workspace.js';
import { formatExtraRootsCsv, parseExtraRootsEnv } from '../../domain/extra-roots-env.js';
import {
  DISCOVERY_HASH_ENV,
  stripGlobalTopologyEnv,
} from '../../domain/discovery-config.js';
import {
  resolveCodeProfileForTarget,
  resolveCompanionExtraRoots,
} from './detect-extra-roots.js';
import {
  projectMcpConfigPath,
  serversBagKey,
  userCursorMcpPath as cursorGlobalMcpPath,
  type InitMcpClientId,
  type McpClientId,
} from './mcp-clients.js';
import { userVscodeMcpPath, runCodeAddMcp } from './vscode-global.js';

export type { McpClientId };

export const MCP_SERVER_KEY = 'stargate-sdd';
export const RELATIVE_MCP_SERVER = path.join('dist', 'adapters', 'mcp', 'server.js');

export type InitClient = InitMcpClientId;

export type InitArgs = {
  yes: boolean;
  force: boolean;
  global: boolean;
  client: InitClient;
  target: string;
  source?: string;
  /** Force local node entry from the running package checkout (dogfooding). */
  local?: boolean;
  /** Force published npx entry (skip auto-local when dist exists). */
  npx?: boolean;
  /** Explicit companion roots (CSV); wins over `.code-workspace` detection. */
  extraRoots?: string[];
  /** Optional path to a `.code-workspace` used to detect companion folders. */
  workspaceFile?: string;
  /** Keep `.code-workspace` parent dir in EXTRA_ROOTS (default: exclude ticket `.`). */
  includeWorkspaceDir?: boolean;
  /** Explicit `STARGATE_CODE_PROFILE` (auto `alora` when target is `alora-plus`). */
  codeProfile?: string;
  /** ADR-0053: stamp discovery.json `inputHash` on project MCP env. */
  discoveryHash?: string;
  /**
   * With `--workspace`: skip ticket MCP writes and write to `--target` only.
   * Default is ticket-only when `--workspace` is set.
   */
  noWorkspaceMcp?: boolean;
  /**
   * With `--workspace`: also write project MCP into `--target` (legacy dual-write).
   * Default is ticket-only to avoid multi-root MCP picker duplicates.
   */
  alsoTargetMcp?: boolean;
};

export type McpServerEntry = {
  command: string;
  args: string[];
  env?: Record<string, string>;
};

export type McpJson = {
  mcpServers?: Record<string, unknown>;
  servers?: Record<string, unknown>;
  [key: string]: unknown;
};

export class InitError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'InitError';
  }
}

export type InitDeps = {
  existsSync?: (p: string) => boolean;
  readFileSync?: (p: string, encoding: BufferEncoding) => string;
  writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
  copyFileSync?: (src: string, dest: string) => void;
  mkdirSync?: (p: string, opts: { recursive: boolean }) => void;
  homedir?: () => string;
  now?: () => Date;
  confirm?: (message: string) => Promise<boolean>;
  log?: (message: string) => void;
  execFile?: typeof import('node:child_process').execFile;
  execSync?: typeof import('node:child_process').execSync;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  hasCodeCli?: () => boolean;
};

/**
 * Parse `stargate-sdd init` flags from argv (everything after `init`).
 */
export function parseInitArgs(argv: string[], cwd: string = process.cwd()): InitArgs {
  let yes = false;
  let force = false;
  let global = false;
  let client: InitClient = 'cursor';
  let target: string | undefined;
  let source: string | undefined;
  let local = false;
  let npx = false;
  let extraRoots: string[] | undefined;
  let workspaceFile: string | undefined;
  let includeWorkspaceDir = false;
  let codeProfile: string | undefined;
  let codeProfileSet = false;
  let discoveryHash: string | undefined;
  let noWorkspaceMcp = false;
  let alsoTargetMcp = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--yes' || arg === '-y') {
      yes = true;
      continue;
    }
    if (arg === '--force') {
      force = true;
      continue;
    }
    if (arg === '--global') {
      global = true;
      continue;
    }
    if (arg === '--client') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new InitError('Missing value after --client (expected cursor or vscode).');
      }
      if (value !== 'cursor' && value !== 'vscode') {
        throw new InitError(`Unknown init client: ${value}. Use cursor or vscode.`);
      }
      client = value;
      continue;
    }
    if (arg === '--cwd' || arg === '--target') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new InitError(`Missing path after ${arg}.`);
      }
      target = value;
      continue;
    }
    if (arg === '--source') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new InitError('Missing path after --source.');
      }
      source = value;
      continue;
    }
    if (arg === '--extra-roots') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new InitError('Missing value after --extra-roots (CSV of absolute paths).');
      }
      extraRoots = parseExtraRootsEnv(value);
      continue;
    }
    if (arg === '--workspace') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new InitError('Missing path after --workspace (expected a .code-workspace file).');
      }
      workspaceFile = value;
      continue;
    }
    if (arg === '--include-workspace-dir') {
      includeWorkspaceDir = true;
      continue;
    }
    if (arg === '--no-workspace-mcp') {
      noWorkspaceMcp = true;
      continue;
    }
    if (arg === '--also-target-mcp') {
      alsoTargetMcp = true;
      continue;
    }
    if (arg === '--code-profile') {
      const value = argv[++i];
      if (value === undefined || value.startsWith('-')) {
        throw new InitError('Missing value after --code-profile (e.g. alora).');
      }
      codeProfile = value;
      codeProfileSet = true;
      continue;
    }
    if (arg === '--discovery-hash') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new InitError('Missing value after --discovery-hash (sha256:<64 hex>).');
      }
      discoveryHash = value;
      continue;
    }
    if (arg === '--local') {
      local = true;
      continue;
    }
    if (arg === '--npx') {
      npx = true;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new InitError(`Unknown init flag: ${arg}`);
    }
    throw new InitError(`Unexpected argument: ${arg}`);
  }

  if (global && client === 'vscode') {
    // VS Code global is supported via code --add-mcp or user-profile fallback (ADR-0018 Phase 3).
  }
  if (local && npx) {
    throw new InitError('Use either --local or --npx, not both.');
  }
  if (npx && source) {
    throw new InitError('Use either --source or --npx, not both.');
  }
  if (noWorkspaceMcp && alsoTargetMcp) {
    throw new InitError('Use either --no-workspace-mcp or --also-target-mcp, not both.');
  }

  const resolvedTarget = path.resolve(cwd, target ?? cwd);
  return {
    yes,
    force,
    global,
    client,
    target: resolvedTarget,
    source: source ? path.resolve(cwd, source) : undefined,
    local: local || undefined,
    npx: npx || undefined,
    extraRoots,
    workspaceFile: workspaceFile ? path.resolve(cwd, workspaceFile) : undefined,
    includeWorkspaceDir: includeWorkspaceDir || undefined,
    codeProfile: resolveCodeProfileForTarget(
      resolvedTarget,
      codeProfileSet ? codeProfile : undefined,
    ),
    discoveryHash,
    noWorkspaceMcp: noWorkspaceMcp || undefined,
    alsoTargetMcp: alsoTargetMcp || undefined,
  };
}

function sameResolvedPath(a: string, b: string): boolean {
  const left = path.resolve(a);
  const right = path.resolve(b);
  if (process.platform === 'win32') {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

/**
 * Ticket / `.code-workspace` parent directory when it differs from `--target`.
 * Used for EXTRA_ROOTS checks and as the default MCP file home in workspace mode.
 * `STARGATE_WORKSPACE_ROOT` still stays `--target` (never the ticket folder).
 */
export function resolveWorkspaceMcpWriteRoot(opts: {
  workspaceFile?: string;
  target: string;
  noWorkspaceMcp?: boolean;
}): string | undefined {
  if (opts.noWorkspaceMcp || !opts.workspaceFile) {
    return undefined;
  }
  const workspaceDir = path.resolve(path.dirname(opts.workspaceFile));
  if (sameResolvedPath(workspaceDir, opts.target)) {
    return undefined;
  }
  return workspaceDir;
}

/**
 * Directories that receive project MCP config files.
 *
 * - No `--workspace`: `--target` only.
 * - With `--workspace` (default): ticket / workspace folder only (one MCP home).
 * - `--also-target-mcp`: ticket + `--target` (legacy dual-write).
 * - `--no-workspace-mcp`: `--target` only (skip ticket).
 *
 * Env inside each write still uses `STARGATE_WORKSPACE_ROOT` = `--target`.
 */
export function resolveMcpConfigWriteRoots(opts: {
  workspaceFile?: string;
  target: string;
  noWorkspaceMcp?: boolean;
  alsoTargetMcp?: boolean;
}): string[] {
  const target = path.resolve(opts.target);
  if (!opts.workspaceFile || opts.noWorkspaceMcp) {
    return [target];
  }
  const workspaceDir = path.resolve(path.dirname(opts.workspaceFile));
  if (sameResolvedPath(workspaceDir, target)) {
    return [target];
  }
  if (opts.alsoTargetMcp) {
    return [workspaceDir, target];
  }
  return [workspaceDir];
}

export function normalizeWorkspaceRootEnv(target: string): string {
  return path.resolve(target).replace(/\\/g, '/');
}

export type BuildServerEntryOptions = {
  /** When true, omit STARGATE_WORKSPACE_ROOT (ADR-0018 Phase 5 global policy). */
  global?: boolean;
  /** Force local node entry from the running package checkout. */
  local?: boolean;
  /** Force published npx entry (skip auto-local when dist exists). */
  npx?: boolean;
  /** Sticky companion roots written as `STARGATE_EXTRA_ROOTS` CSV. */
  extraRoots?: string[];
  /** Written as `STARGATE_CODE_PROFILE` when set. */
  codeProfile?: string;
  /** ADR-0053: stamp `inputHash` onto project MCP env (never global). */
  discoveryHash?: string;
};

/** Package root from this module (src/ or dist/ adapters/cli → ../../..). */
export function packageRootFromHere(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '../../..');
}

/**
 * When the running CLI is a built stargate-sdd checkout, return its root for local MCP entry.
 */
export function resolveLocalPackageRoot(deps: InitDeps = {}): string | undefined {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readFileSync = deps.readFileSync ?? fs.readFileSync;
  const root = packageRootFromHere();
  const serverJs = path.join(root, RELATIVE_MCP_SERVER);
  if (!existsSync(serverJs)) {
    return undefined;
  }
  const pkgJson = path.join(root, 'package.json');
  if (!existsSync(pkgJson)) {
    return undefined;
  }
  try {
    const pkg = JSON.parse(readFileSync(pkgJson, 'utf8')) as { name?: string };
    if (pkg.name === 'stargate-sdd') {
      return root;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function resolveSourceRoot(
  source: string | undefined,
  opts: Pick<BuildServerEntryOptions, 'local' | 'npx'>,
  deps: InitDeps,
): string | undefined {
  if (source) {
    return source;
  }
  if (opts.npx) {
    return undefined;
  }
  if (opts.local) {
    const localRoot = resolveLocalPackageRoot(deps);
    if (!localRoot) {
      throw new InitError(
        'Local MCP server not found. Run npm run build in the stargate-sdd checkout, or pass --source <toolRoot>.',
      );
    }
    return localRoot;
  }
  return resolveLocalPackageRoot(deps);
}

export function describeServerEntryMode(
  source: string | undefined,
  opts: Pick<BuildServerEntryOptions, 'local' | 'npx'> = {},
  deps: InitDeps = {},
): string {
  if (source) {
    return 'source (node …/server.js)';
  }
  if (opts.npx) {
    return 'npx -y stargate-sdd';
  }
  if (opts.local || resolveLocalPackageRoot(deps)) {
    return 'local (node …/server.js)';
  }
  return 'npx -y stargate-sdd';
}

export function buildServerEntry(
  target: string,
  source?: string,
  deps: InitDeps = {},
  opts: BuildServerEntryOptions = {},
): McpServerEntry {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const env: Record<string, string> = {};
  if (!opts.global) {
    env.STARGATE_WORKSPACE_ROOT = normalizeWorkspaceRootEnv(target);
    if (opts.extraRoots && opts.extraRoots.length > 0) {
      env.STARGATE_EXTRA_ROOTS = formatExtraRootsCsv(opts.extraRoots);
    }
    if (opts.codeProfile) {
      env.STARGATE_CODE_PROFILE = opts.codeProfile;
    }
    if (opts.discoveryHash) {
      env[DISCOVERY_HASH_ENV] = opts.discoveryHash;
    }
  }

  const sourceRoot = resolveSourceRoot(source, opts, deps);
  if (!sourceRoot) {
    return {
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      ...(Object.keys(env).length > 0 ? { env } : {}),
    };
  }

  const serverJs = path.resolve(sourceRoot, RELATIVE_MCP_SERVER);
  if (!existsSync(serverJs)) {
    throw new InitError(
      `Source MCP server not found: ${serverJs}. Build the package (npm run build) or pass a valid --source checkout root.`,
    );
  }

  return {
    command: 'node',
    args: [serverJs.replace(/\\/g, '/')],
    ...(Object.keys(env).length > 0 ? { env } : {}),
  };
}

/**
 * Merge env when replacing an existing `stargate-sdd` entry: keep unrelated keys,
 * overlay new STARGATE_* values, strip topology env for global registrations
 * (ADR-0053 §4: command/args + ops toggles only).
 */
export function mergeServerEntryEnv(
  previous: McpServerEntry | undefined,
  next: McpServerEntry,
  opts: { global?: boolean } = {},
): McpServerEntry {
  const prevEnv =
    previous?.env && typeof previous.env === 'object' && !Array.isArray(previous.env)
      ? { ...previous.env }
      : {};
  const nextEnv = next.env ?? {};
  let env: Record<string, string> = { ...prevEnv, ...nextEnv };
  if (opts.global) {
    env = stripGlobalTopologyEnv(env);
  }
  const keys = Object.keys(env);
  if (keys.length === 0) {
    const { env: _drop, ...rest } = next;
    return rest;
  }
  return { ...next, env };
}

function readExistingServerEntry(
  doc: McpJson | null,
  client: InitClient | McpClientId,
): McpServerEntry | undefined {
  if (!doc) return undefined;
  const mapKey = serversBagKey(client);
  const current = doc[mapKey];
  if (!current || typeof current !== 'object' || Array.isArray(current)) {
    return undefined;
  }
  const servers = current as Record<string, unknown>;
  const raw = servers[MCP_SERVER_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const entry = raw as McpServerEntry;
  if (typeof entry.command !== 'string' || !Array.isArray(entry.args)) {
    return undefined;
  }
  return entry;
}

export function userCursorMcpPath(deps: InitDeps = {}): string {
  const homedir = deps.homedir ?? os.homedir;
  return cursorGlobalMcpPath(homedir());
}

/**
 * Resolve the mcp.json path for project or user-profile (--global) writes.
 */
export function mcpConfigPath(
  target: string,
  opts: { global?: boolean; client?: InitClient } = {},
  deps: InitDeps = {},
): string {
  const client = opts.client ?? 'cursor';
  if (opts.global) {
    if (client === 'vscode') {
      return userVscodeMcpPath(deps);
    }
    return userCursorMcpPath(deps);
  }
  return projectMcpConfigPath(target, client);
}

export { serversBagKey };

/**
 * Merge `stargate-sdd` into existing mcp.json.
 * Keeps unrelated server keys; refuses when stargate-sdd exists unless force.
 */
export function mergeMcpConfig(
  existing: McpJson | null,
  entry: McpServerEntry,
  force: boolean,
  client: InitClient | McpClientId = 'cursor',
): McpJson {
  const key = serversBagKey(client);
  const base: McpJson = existing ? { ...existing } : {};
  const current = base[key];
  const servers: Record<string, unknown> =
    current && typeof current === 'object' && !Array.isArray(current)
      ? { ...(current as Record<string, unknown>) }
      : {};

  if (servers[MCP_SERVER_KEY] !== undefined && !force) {
    throw new InitError(
      `MCP server "${MCP_SERVER_KEY}" already exists in mcp.json. Re-run with --force to replace it.`,
    );
  }

  servers[MCP_SERVER_KEY] = entry;
  base[key] = servers;
  return base;
}

/**
 * Read an MCP JSON file. Missing, empty, BOM-only, JSONC, or unparseable
 * content returns `null` (never throws) so setup/init can recover.
 */
export function readMcpJson(filePath: string, deps: InitDeps = {}): McpJson | null {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readFileSync = deps.readFileSync ?? fs.readFileSync;
  if (!existsSync(filePath)) {
    return null;
  }
  const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  if (!raw.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(stripJsonc(raw)) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as McpJson;
  } catch {
    return null;
  }
}

/**
 * Load MCP JSON for a write/merge. When the file exists but is empty or
 * unparseable, back it up and treat as empty so setup does not abort.
 */
export function loadMcpJsonForWrite(filePath: string, deps: InitDeps = {}): McpJson | null {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const log = deps.log ?? console.log;
  const existing = readMcpJson(filePath, deps);
  if (existing !== null) {
    return existing;
  }
  if (!existsSync(filePath)) {
    return null;
  }
  const backupPath = backupMcpJson(filePath, deps);
  if (backupPath) {
    log(
      `Warning: unreadable or empty mcp.json at ${filePath}; backed up to ${backupPath} and treating as empty MCP config.`,
    );
  } else {
    log(
      `Warning: unreadable or empty mcp.json at ${filePath}; treating as empty MCP config.`,
    );
  }
  return null;
}

export function writeMcpJson(filePath: string, doc: McpJson, deps: InitDeps = {}): void {
  const mkdirSync = deps.mkdirSync ?? fs.mkdirSync;
  const writeFileSync = deps.writeFileSync ?? fs.writeFileSync;
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

/**
 * Copy an existing mcp.json to a timestamped `.bak` beside it (global init safety).
 */
export function backupMcpJson(filePath: string, deps: InitDeps = {}): string | null {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const copyFileSync = deps.copyFileSync ?? fs.copyFileSync;
  if (!existsSync(filePath)) {
    return null;
  }
  const now = deps.now ?? (() => new Date());
  const stamp = now()
    .toISOString()
    .replace(/[:.]/g, '-');
  const backupPath = `${filePath}.bak.${stamp}`;
  copyFileSync(filePath, backupPath);
  return backupPath;
}

export async function confirmWrite(message: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    throw new InitError(
      'Refusing to write mcp.json without confirmation. Re-run with --yes (non-interactive) or confirm in a TTY.',
    );
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await new Promise<string>((resolve) => {
      rl.question(`${message} [y/N] `, resolve);
    });
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

/** Project-scope MCP write for any ADR-0018 client (`setup` delegation). */
export function writeProjectMcpConfig(
  opts: {
    client: McpClientId;
    /** Index / env root (`STARGATE_WORKSPACE_ROOT`). */
    target: string;
    /**
     * Directory that receives the MCP config files.
     * Defaults to `target`. Use the `.code-workspace` parent for dual-write.
     */
    configRoot?: string;
    source?: string;
    local?: boolean;
    npx?: boolean;
    force: boolean;
    extraRoots?: string[];
    workspaceFile?: string;
    includeWorkspaceDir?: boolean;
    codeProfile?: string;
    discoveryHash?: string;
  },
  deps: InitDeps = {},
): string {
  const companions = resolveCompanionExtraRoots(
    {
      target: opts.target,
      explicitExtraRoots: opts.extraRoots,
      workspaceFile: opts.workspaceFile,
      includeWorkspaceDir: opts.includeWorkspaceDir,
    },
    deps,
  );
  const codeProfile =
    opts.codeProfile ?? resolveCodeProfileForTarget(opts.target);
  const built = buildServerEntry(opts.target, opts.source, deps, {
    global: false,
    local: opts.local,
    npx: opts.npx,
    extraRoots: companions,
    codeProfile,
    discoveryHash: opts.discoveryHash,
  });
  const writeRoot = opts.configRoot ?? opts.target;
  const filePath = projectMcpConfigPath(writeRoot, opts.client);
  const existing = loadMcpJsonForWrite(filePath, deps);
  const previous = readExistingServerEntry(existing, opts.client);
  const entry = mergeServerEntryEnv(previous, built, { global: false });
  const merged = mergeMcpConfig(existing, entry, opts.force, opts.client);
  writeMcpJson(filePath, merged, deps);
  return filePath;
}

/**
 * Write project MCP into the resolved MCP home(s).
 * With `--workspace`: ticket folder by default; opt in `--also-target-mcp` for target too.
 */
export function writeProjectMcpConfigs(
  opts: {
    client: McpClientId;
    target: string;
    source?: string;
    local?: boolean;
    npx?: boolean;
    force: boolean;
    extraRoots?: string[];
    workspaceFile?: string;
    includeWorkspaceDir?: boolean;
    codeProfile?: string;
    discoveryHash?: string;
    noWorkspaceMcp?: boolean;
    alsoTargetMcp?: boolean;
  },
  deps: InitDeps = {},
): string[] {
  const roots = resolveMcpConfigWriteRoots({
    workspaceFile: opts.workspaceFile,
    target: opts.target,
    noWorkspaceMcp: opts.noWorkspaceMcp,
    alsoTargetMcp: opts.alsoTargetMcp,
  });
  return roots.map((configRoot) =>
    writeProjectMcpConfig(
      {
        ...opts,
        configRoot,
      },
      deps,
    ),
  );
}

export function isInitMcpClient(client: McpClientId): client is InitMcpClientId {
  return client === 'cursor' || client === 'vscode';
}

/** VS Code user-profile registration via `code --add-mcp` with file fallback. */
export async function writeVscodeGlobalMcpConfig(
  opts: { entry: McpServerEntry; force: boolean; yes: boolean },
  deps: InitDeps = {},
): Promise<string> {
  const log = deps.log ?? console.log;
  const filePath = userVscodeMcpPath(deps);
  const existing = loadMcpJsonForWrite(filePath, deps);
  const servers = existing?.servers;
  const hasExisting =
    servers &&
    typeof servers === 'object' &&
    !Array.isArray(servers) &&
    (servers as Record<string, unknown>)[MCP_SERVER_KEY] !== undefined;

  if (hasExisting && !opts.force) {
    throw new InitError(
      `MCP server "${MCP_SERVER_KEY}" already exists in VS Code user config. Re-run with --force to replace it.`,
    );
  }

  const cliResult = await runCodeAddMcp(opts.entry, deps);
  if (cliResult.ok) {
    log(`Registered VS Code user-profile MCP via code --add-mcp (${MCP_SERVER_KEY})`);
    return cliResult.label;
  }

  if (cliResult.detail.includes('not found on PATH')) {
    log(`VS Code CLI (code) not found on PATH; writing ${filePath}`);
  } else {
    log(`code --add-mcp failed (${cliResult.detail}); falling back to ${filePath}`);
  }

  const merged = mergeMcpConfig(existing, opts.entry, opts.force, 'vscode');
  if (existing) {
    const backupPath = backupMcpJson(filePath, deps);
    if (backupPath) {
      log(`Backed up existing mcp.json to ${backupPath}`);
    }
  }
  writeMcpJson(filePath, merged, deps);
  log(`Wrote ${filePath}`);
  return filePath;
}

export async function runInit(argv: string[], deps: InitDeps = {}): Promise<string> {
  const log = deps.log ?? console.log;
  const args = parseInitArgs(argv);
  const companions = resolveCompanionExtraRoots(
    {
      target: args.target,
      explicitExtraRoots: args.extraRoots,
      workspaceFile: args.workspaceFile,
      includeWorkspaceDir: args.includeWorkspaceDir,
    },
    deps,
  );
  const codeProfile =
    args.codeProfile ?? resolveCodeProfileForTarget(args.target);
  const entryOpts = {
    global: args.global,
    local: args.local,
    npx: args.npx,
    extraRoots: companions,
    codeProfile,
    discoveryHash: args.discoveryHash,
  };
  const built = buildServerEntry(args.target, args.source, deps, entryOpts);
  const writeRoots = args.global
    ? [args.target]
    : resolveMcpConfigWriteRoots({
        workspaceFile: args.workspaceFile,
        target: args.target,
        noWorkspaceMcp: args.noWorkspaceMcp,
        alsoTargetMcp: args.alsoTargetMcp,
      });
  const primaryRoot = writeRoots[0] ?? args.target;
  const filePath = mcpConfigPath(primaryRoot, { global: args.global, client: args.client }, deps);
  const mode = describeServerEntryMode(args.source, entryOpts, deps);
  const extraRoots = writeRoots.slice(1);

  if (args.global && args.client === 'vscode') {
    const existingGlobal = loadMcpJsonForWrite(filePath, deps);
    const previous = readExistingServerEntry(existingGlobal, 'vscode');
    const entry = mergeServerEntryEnv(previous, built, { global: true });

    log(`Will write VS Code user-profile MCP config:`);
    log(`  scope: user-profile (--global)`);
    log(`  method: code --add-mcp (fallback: ${filePath})`);
    log(`  entry: ${mode}`);
    if (entry.env?.STARGATE_WORKSPACE_ROOT) {
      log(`  STARGATE_WORKSPACE_ROOT=${entry.env.STARGATE_WORKSPACE_ROOT}`);
    } else {
      log(`  STARGATE_WORKSPACE_ROOT: omitted (global registration)`);
    }
    if (entry.env?.STARGATE_EXTRA_ROOTS) {
      log(`  STARGATE_EXTRA_ROOTS=${entry.env.STARGATE_EXTRA_ROOTS}`);
    }
    if (entry.env?.STARGATE_CODE_PROFILE) {
      log(`  STARGATE_CODE_PROFILE=${entry.env.STARGATE_CODE_PROFILE}`);
    }

    if (!args.yes) {
      const confirm = deps.confirm ?? confirmWrite;
      const ok = await confirm('Register StarGate in VS Code user profile?');
      if (!ok) {
        throw new InitError('Aborted; MCP config was not modified.', 0);
      }
    }

    return writeVscodeGlobalMcpConfig({ entry, force: args.force, yes: args.yes }, deps);
  }

  const existing = loadMcpJsonForWrite(filePath, deps);
  const previous = readExistingServerEntry(existing, args.client);
  const entry = mergeServerEntryEnv(previous, built, { global: args.global });
  const merged = mergeMcpConfig(existing, entry, args.force, args.client);

  const scope = args.global ? 'user-profile (--global)' : `project (${args.client})`;
  log(`Will write MCP config:`);
  log(`  scope: ${scope}`);
  log(`  file: ${filePath}`);
  for (const root of extraRoots) {
    log(`  also: ${mcpConfigPath(root, { client: args.client }, deps)} (--also-target-mcp)`);
  }
  log(`  entry: ${mode}`);
  if (entry.env?.STARGATE_WORKSPACE_ROOT) {
    log(`  STARGATE_WORKSPACE_ROOT=${entry.env.STARGATE_WORKSPACE_ROOT}`);
  } else if (args.global) {
    log(`  STARGATE_WORKSPACE_ROOT: omitted (global registration)`);
  }
  if (entry.env?.STARGATE_EXTRA_ROOTS) {
    log(`  STARGATE_EXTRA_ROOTS=${entry.env.STARGATE_EXTRA_ROOTS}`);
  }
  if (entry.env?.STARGATE_CODE_PROFILE) {
    log(`  STARGATE_CODE_PROFILE=${entry.env.STARGATE_CODE_PROFILE}`);
  }

  if (!args.yes) {
    const confirm = deps.confirm ?? confirmWrite;
    const ok = await confirm('Write this mcp.json?');
    if (!ok) {
      throw new InitError('Aborted; mcp.json was not modified.', 0);
    }
  }

  if (args.global && existing) {
    const backupPath = backupMcpJson(filePath, deps);
    if (backupPath) {
      log(`Backed up existing mcp.json to ${backupPath}`);
    }
  }

  writeMcpJson(filePath, merged, deps);
  log(`Wrote ${filePath}`);

  for (const configRoot of extraRoots) {
    const alsoPath = writeProjectMcpConfig(
      {
        client: args.client,
        target: args.target,
        configRoot,
        source: args.source,
        local: args.local,
        npx: args.npx,
        force: args.force,
        extraRoots: args.extraRoots,
        workspaceFile: args.workspaceFile,
        includeWorkspaceDir: args.includeWorkspaceDir,
        codeProfile,
      },
      deps,
    );
    log(`Wrote ${alsoPath} (--also-target-mcp)`);
  }

  return filePath;
}
