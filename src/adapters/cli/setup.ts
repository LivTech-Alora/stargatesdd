import os from 'node:os';
import readline from 'node:readline';
import path from 'node:path';
import {
  writeUserAutoIndexPolicy,
  writeWorkspaceAutoIndexPolicy,
  type AutoIndexPolicy,
} from '../../domain/auto-index-policy.js';
import { formatExtraRootsCsv, parseExtraRootsEnv } from '../../domain/extra-roots-env.js';
import {
  seedAloraDefaultsForRoots,
  shouldSeedAloraDefaults,
} from './alora-defaults.js';
import {
  buildIndexNowUnits,
  formatPasteableIndexCommands,
  runAloraProductTemplateFlow,
  shouldOfferAloraTemplate,
  writeAloraClassicMountsJson,
  type AloraIndexNowUnit,
  type AloraTemplateSelection,
} from './alora-product-template.js';
import { seedGitignoreExcludesForRoots } from './gitignore-exclude-seed.js';
import {
  clampIndexConcurrency,
  defaultIndexNowConcurrency,
  mapPool,
} from '../../infrastructure/indexing/concurrency.js';
import { createIndexProgressUi } from '../../infrastructure/indexing/progress-log.js';
import { loadConfig } from '../../domain/config.js';
import { createStarGateContext } from '../../infrastructure/composition.js';
import {
  buildMcpKeepPaths,
  collectDuplicateMcpScanPaths,
  defaultDuplicateMcpScanRoots,
  defaultPurgeDuplicateMcpForSetup,
  mcpFileHasStargate,
  normalizeMcpPath,
  purgeDuplicateMcpRegistrations,
} from './purge-duplicate-mcp.js';
import {
  resolveCodeProfileForTarget,
  resolveCompanionExtraRoots,
} from './detect-extra-roots.js';
import {
  describeServerEntryMode,
  isInitMcpClient,
  mcpConfigPath,
  readMcpJson,
  resolveLocalPackageRoot,
  resolveMcpConfigWriteRoots,
  resolveWorkspaceMcpWriteRoot,
  runInit,
  writeProjectMcpConfig,
  writeProjectMcpConfigs,
  type InitDeps,
  MCP_SERVER_KEY,
} from './init.js';
import { hasCodeCliSync, userVscodeMcpPath } from './vscode-global.js';
import {
  listedGlobalTopologyEnvKeys,
  loadDiscoveryConfig,
  type DiscoveryConfig,
} from '../../domain/discovery-config.js';
import {
  codeProfileFromDiscovery,
  discoveryDerivedArtifactsMatchHash,
  extraRootsFromDiscovery,
  seedDiscoveryExcludePrefixes,
  selectionFromDiscoveryConfig,
  writeDiscoveryMountsJson,
} from './discovery-setup.js';
import {
  ALL_MCP_CLIENT_IDS,
  detectClients,
  isMcpClientId,
  MCP_CLIENT_DESCRIPTORS,
  projectMcpConfigPath,
  serversBagKey,
  userCursorMcpPath,
  type DetectClientsDeps,
  type InitMcpClientId,
  type McpClientId,
} from './mcp-clients.js';
import {
  ClaudeHooksSetupError,
  installClaudeCodeHooks,
  resolveHooksPackageHome,
  userClaudeSettingsPath,
} from './claude-hooks-setup.js';

export type SetupClientsMode = 'detected' | 'all' | McpClientId[];

export type { AutoIndexPolicy };

export type SetupArgs = {
  yes: boolean;
  force: boolean;
  quick: boolean;
  global: boolean;
  clients: SetupClientsMode;
  autoIndex: AutoIndexPolicy;
  target: string;
  source?: string;
  local?: boolean;
  npx?: boolean;
  /** Explicit companion roots (CSV); wins over `.code-workspace` detection. */
  extraRoots?: string[];
  /** Optional path to a `.code-workspace` used to detect companion folders. */
  workspaceFile?: string;
  /** Keep `.code-workspace` parent dir in EXTRA_ROOTS (default: exclude ticket `.`). */
  includeWorkspaceDir?: boolean;
  /** Explicit `STARGATE_CODE_PROFILE` (auto `alora` when target is `alora-plus`). */
  codeProfile?: string;
  /**
   * Seed known Alora `text-exclude.json` stubs (basename match).
   * Default ON when `--workspace` / `--extra-roots` present; OFF otherwise.
   * `--seed-defaults` / `--no-seed-defaults` override.
   */
  seedDefaults?: boolean;
  /** Overwrite existing seeded default files (default: never overwrite). */
  forceDefaults?: boolean;
  /**
   * Merge simple root `.gitignore` directory prefixes into `text-exclude.json`
   * (ADR-0043). Default ON; `--no-gitignore-exclude` disables.
   */
  gitignoreExclude?: boolean;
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
  /**
   * Force Alora product template menu on/off (ADR-0048).
   * Default: auto when target/workspace looks like Alora (alora-plus present).
   */
  aloraTemplate?: boolean;
  /** Non-interactive: include `db` on aloradatabase index-now / specialist plan. */
  includeDb?: boolean;
  /** Non-interactive: run index after setup write (default off — no silent dump-all). */
  indexNow?: boolean;
  /** Non-interactive: write classic AloraBP/AloraDL mounts under plus (default when classic known). */
  mounts?: boolean;
  /** Non-interactive: sticky-index whole aloraclassic (default N — prefer mounts). */
  classicSticky?: boolean;
  /** Non-interactive: enable optional API companion keys (CSV). */
  enableOptional?: string[];
  /** Non-interactive: Connect another repo path → sticky EXTRA_ROOTS. */
  connectRepo?: string;
  connectLabel?: string;
  /** Non-interactive watcher preference note (default on; disable via STARGATE_WATCH=0). */
  watchEnabled?: boolean;
  /**
   * Purge duplicate `stargate-sdd` MCP registrations outside the keep set
   * (ticket project MCP + chosen globals). Undefined = auto (Alora/workspace default on).
   */
  purgeDuplicateMcp?: boolean;
  /**
   * Opt-in Claude Code lifecycle hooks merge into ~/.claude/settings.json (ADR-0051).
   * Undefined = interactive prompt (default Y) when clients include claude-code;
   * `--yes`/bootstrap leave hooks off unless `--hooks`.
   */
  hooks?: boolean;
  /**
   * Require a resolved `discovery.json` (ADR-0053). Error if the contract is absent.
   * When a contract resolves (with or without this flag), setup reads it and does
   * not consult the Alora hardcoded table.
   */
  fromDiscoveryConfig?: boolean;
  /** Stamp written onto project MCP env when a contract resolved. */
  discoveryHash?: string;
};

export class SetupError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'SetupError';
  }
}

export type IndexNowUnitResult = {
  path: string;
  key: string;
  ok: boolean;
  error?: string;
  durationMs: number;
};

export type SetupDeps = InitDeps &
  DetectClientsDeps & {
    isTTY?: () => boolean;
    ask?: (prompt: string) => Promise<string>;
    runInitFn?: typeof runInit;
    /** Persist auto-index policy after MCP writes (ADR-0019 Phase 5). */
    persistAutoIndex?: (
      policy: AutoIndexPolicy,
      scope: 'workspace' | 'user',
      target: string,
    ) => string;
    /** ADR-0048 / ADR-0050 index-now runner (injectable for tests). */
    runIndexNow?: (
      units: AloraIndexNowUnit[],
    ) => Promise<void | IndexNowUnitResult[]>;
    /** ADR-0051 hooks install (injectable for tests). */
    installHooksFn?: typeof installClaudeCodeHooks;
    /** Override Claude user settings path (tests). */
    claudeSettingsPath?: string;
  };

const AUTO_INDEX_VALUES: AutoIndexPolicy[] = ['off', 'ask', 'missing-text'];

function defaultPersistAutoIndex(
  policy: AutoIndexPolicy,
  scope: 'workspace' | 'user',
  target: string,
): string {
  return scope === 'user'
    ? writeUserAutoIndexPolicy(policy)
    : writeWorkspaceAutoIndexPolicy(target, policy);
}

function parseClientsFlag(value: string): SetupClientsMode {
  if (value === 'detected' || value === 'all') {
    return value;
  }
  const ids = value.split(',').map((part) => part.trim());
  if (ids.length === 0) {
    throw new SetupError('Empty --clients value. Use detected, all, or a comma-separated client list.');
  }
  for (const id of ids) {
    if (!isMcpClientId(id)) {
      throw new SetupError(
        `Unknown MCP client: ${id}. Use cursor, vscode, or claude-code (comma-separated).`,
      );
    }
  }
  return ids as McpClientId[];
}

/**
 * Parse `stargate-sdd setup` flags from argv (everything after `setup`).
 */
export function parseSetupArgs(argv: string[], cwd: string = process.cwd()): SetupArgs {
  let yes = false;
  let force = false;
  let quick = false;
  let global = false;
  let clients: SetupClientsMode = 'detected';
  let autoIndex: AutoIndexPolicy = 'ask';
  let target: string | undefined;
  let source: string | undefined;
  let local = false;
  let npx = false;
  let extraRoots: string[] | undefined;
  let workspaceFile: string | undefined;
  let includeWorkspaceDir = false;
  let codeProfile: string | undefined;
  let codeProfileSet = false;
  let seedDefaults: boolean | undefined;
  let forceDefaults = false;
  let gitignoreExclude = true;
  let noWorkspaceMcp = false;
  let alsoTargetMcp = false;
  let aloraTemplate: boolean | undefined;
  let includeDb: boolean | undefined;
  let indexNow: boolean | undefined;
  let mounts: boolean | undefined;
  let classicSticky = false;
  let enableOptional: string[] | undefined;
  let connectRepo: string | undefined;
  let connectLabel: string | undefined;
  let watchEnabled: boolean | undefined;
  let purgeDuplicateMcp: boolean | undefined;
  let hooks: boolean | undefined;
  let fromDiscoveryConfig = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--from-discovery-config') {
      fromDiscoveryConfig = true;
      continue;
    }
    if (arg === '--yes' || arg === '-y') {
      yes = true;
      continue;
    }
    if (arg === '--hooks') {
      hooks = true;
      continue;
    }
    if (arg === '--no-hooks') {
      hooks = false;
      continue;
    }
    if (arg === '--force') {
      force = true;
      continue;
    }
    if (arg === '--quick') {
      quick = true;
      continue;
    }
    if (arg === '--global') {
      global = true;
      continue;
    }
    if (arg === '--seed-defaults') {
      seedDefaults = true;
      continue;
    }
    if (arg === '--no-seed-defaults') {
      seedDefaults = false;
      continue;
    }
    if (arg === '--force-defaults') {
      forceDefaults = true;
      continue;
    }
    if (arg === '--no-gitignore-exclude') {
      gitignoreExclude = false;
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
    if (arg === '--purge-duplicate-mcp') {
      purgeDuplicateMcp = true;
      continue;
    }
    if (arg === '--no-purge-duplicate-mcp') {
      purgeDuplicateMcp = false;
      continue;
    }
    if (arg === '--alora-template') {
      aloraTemplate = true;
      continue;
    }
    if (arg === '--no-alora-template') {
      aloraTemplate = false;
      continue;
    }
    if (arg === '--include-db') {
      includeDb = true;
      continue;
    }
    if (arg === '--no-db') {
      includeDb = false;
      continue;
    }
    if (arg === '--index-now') {
      indexNow = true;
      continue;
    }
    if (arg === '--no-index-now') {
      indexNow = false;
      continue;
    }
    if (arg === '--mounts') {
      mounts = true;
      continue;
    }
    if (arg === '--no-mounts') {
      mounts = false;
      continue;
    }
    if (arg === '--classic-sticky') {
      classicSticky = true;
      continue;
    }
    if (arg === '--no-watch') {
      watchEnabled = false;
      continue;
    }
    if (arg === '--enable-optional') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError(
          'Missing value after --enable-optional (CSV of optional API keys).',
        );
      }
      enableOptional = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      continue;
    }
    if (arg === '--connect-repo') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing path after --connect-repo.');
      }
      connectRepo = value;
      continue;
    }
    if (arg === '--connect-label') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing value after --connect-label.');
      }
      connectLabel = value;
      continue;
    }
    if (arg === '--clients') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing value after --clients (expected detected, all, or client list).');
      }
      clients = parseClientsFlag(value);
      continue;
    }
    if (arg === '--auto-index') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing value after --auto-index (expected off, ask, or missing-text).');
      }
      if (!AUTO_INDEX_VALUES.includes(value as AutoIndexPolicy)) {
        throw new SetupError(`Unknown --auto-index value: ${value}. Use off, ask, or missing-text.`);
      }
      autoIndex = value as AutoIndexPolicy;
      continue;
    }
    if (arg === '--cwd' || arg === '--target') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError(`Missing path after ${arg}.`);
      }
      target = value;
      continue;
    }
    if (arg === '--source') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing path after --source.');
      }
      source = value;
      continue;
    }
    if (arg === '--extra-roots') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing value after --extra-roots (CSV of absolute paths).');
      }
      extraRoots = parseExtraRootsEnv(value);
      continue;
    }
    if (arg === '--workspace') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing path after --workspace (expected a .code-workspace file).');
      }
      workspaceFile = value;
      continue;
    }
    if (arg === '--include-workspace-dir') {
      includeWorkspaceDir = true;
      continue;
    }
    if (arg === '--code-profile') {
      const value = argv[++i];
      if (value === undefined || value.startsWith('-')) {
        throw new SetupError('Missing value after --code-profile (e.g. alora).');
      }
      codeProfile = value;
      codeProfileSet = true;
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
      throw new SetupError(`Unknown setup flag: ${arg}`);
    }
    throw new SetupError(`Unexpected argument: ${arg}`);
  }

  if (local && npx) {
    throw new SetupError('Use either --local or --npx, not both.');
  }
  if (npx && source) {
    throw new SetupError('Use either --source or --npx, not both.');
  }
  if (noWorkspaceMcp && alsoTargetMcp) {
    throw new SetupError('Use either --no-workspace-mcp or --also-target-mcp, not both.');
  }

  const resolvedTarget = path.resolve(cwd, target ?? cwd);
  const resolvedWorkspace = workspaceFile
    ? path.resolve(cwd, workspaceFile)
    : undefined;
  return {
    yes,
    force,
    quick,
    global,
    clients,
    autoIndex,
    target: resolvedTarget,
    source: source ? path.resolve(cwd, source) : undefined,
    local: local || undefined,
    npx: npx || undefined,
    extraRoots,
    workspaceFile: resolvedWorkspace,
    includeWorkspaceDir: includeWorkspaceDir || undefined,
    codeProfile: resolveCodeProfileForTarget(
      resolvedTarget,
      codeProfileSet ? codeProfile : undefined,
    ),
    seedDefaults: shouldSeedAloraDefaults({
      seedDefaults,
      workspaceFile: resolvedWorkspace,
      extraRoots,
    }),
    forceDefaults: forceDefaults || undefined,
    gitignoreExclude,
    noWorkspaceMcp: noWorkspaceMcp || undefined,
    alsoTargetMcp: alsoTargetMcp || undefined,
    aloraTemplate,
    includeDb,
    indexNow,
    mounts,
    classicSticky: classicSticky || undefined,
    enableOptional,
    connectRepo: connectRepo ? path.resolve(cwd, connectRepo) : undefined,
    connectLabel,
    watchEnabled,
    purgeDuplicateMcp,
    hooks,
    fromDiscoveryConfig: fromDiscoveryConfig || undefined,
  };
}

/**
 * Resolve `--clients` to a concrete client list (VS Code-first order preserved).
 */
export function resolveSetupClients(
  args: Pick<SetupArgs, 'clients' | 'target'>,
  deps: DetectClientsDeps = {},
): McpClientId[] {
  if (args.clients === 'all') {
    return [...ALL_MCP_CLIENT_IDS];
  }
  if (args.clients === 'detected') {
    return detectClients(args.target, deps);
  }
  const order = new Map(ALL_MCP_CLIENT_IDS.map((id, index) => [id, index]));
  return [...args.clients].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}

/**
 * `--quick` default clients.
 * Alora / template path prefers vscode+claude-code (bootstrap alignment).
 * Generic path: VS Code only when detected, else first detected client.
 */
export function quickDefaultClients(
  detected: McpClientId[],
  opts: { preferClaudeCode?: boolean } = {},
): McpClientId[] {
  if (opts.preferClaudeCode) {
    return ['vscode', 'claude-code'];
  }
  if (detected.includes('vscode')) {
    return ['vscode'];
  }
  return detected.length > 0 ? [detected[0]!] : ['vscode'];
}

/**
 * Interactive wizard default — VS Code + Claude Code (bootstrap alignment).
 * Detection is a suggestion only; cursor-only machines still get this default.
 */
export function wizardDefaultClients(_detected?: McpClientId[]): McpClientId[] {
  return ['vscode', 'claude-code'];
}

function sortClients(ids: McpClientId[]): McpClientId[] {
  const order = new Map(ALL_MCP_CLIENT_IDS.map((id, index) => [id, index]));
  return [...ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}

/**
 * Parse comma-separated client ids. Any `ALL_MCP_CLIENT_IDS` value is allowed
 * (detection is not a gate). Soft-warns via `log` when a pick was not detected.
 */
export function parseClientSelection(
  raw: string,
  opts: {
    detected?: McpClientId[];
    log?: (message: string) => void;
    target?: string;
  } = {},
): McpClientId[] {
  const ids = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (ids.length === 0) {
    throw new SetupError('Select at least one MCP client.');
  }
  const detected = new Set(opts.detected ?? []);
  const log = opts.log;
  const target = opts.target ?? '.';
  for (const id of ids) {
    if (!isMcpClientId(id)) {
      throw new SetupError(`Unknown MCP client: ${id}. Use cursor, vscode, or claude-code.`);
    }
    if (log && !detected.has(id)) {
      const configHint =
        id === 'claude-code'
          ? projectMcpConfigPath(target, 'claude-code')
          : id === 'vscode'
            ? projectMcpConfigPath(target, 'vscode')
            : projectMcpConfigPath(target, 'cursor');
      log(
        `Note: ${id} was not detected on this machine — will create project MCP config (${configHint}).`,
      );
    }
  }
  return sortClients(ids as McpClientId[]);
}

function validateGlobalClient(client: McpClientId): void {
  const descriptor = MCP_CLIENT_DESCRIPTORS[client];
  if (!descriptor.supportsGlobal) {
    throw new SetupError(
      `Global registration is not supported for ${client}. Omit --global or choose a different client.`,
    );
  }
}

/** Whether a client can be written with `--global`. */
export function clientSupportsGlobal(client: McpClientId): boolean {
  return MCP_CLIENT_DESCRIPTORS[client].supportsGlobal;
}

function describeWriteTarget(client: McpClientId, target: string, global: boolean, deps: InitDeps): string {
  if (global) {
    if (client === 'vscode') {
      if (deps.hasCodeCli?.() ?? hasCodeCliSync(deps)) {
        return 'vscode user profile (code --add-mcp)';
      }
      return userVscodeMcpPath(deps);
    }
    return mcpConfigPath(target, { global: true, client: 'cursor' }, deps);
  }
  return projectMcpConfigPath(target, client);
}

function samePathLabel(a: string, b: string): boolean {
  const left = path.resolve(a).replace(/\\/g, '/').toLowerCase();
  const right = path.resolve(b).replace(/\\/g, '/').toLowerCase();
  return left === right;
}

async function defaultAsk(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new SetupError(
      'Refusing to run setup without confirmation. Re-run with --yes (non-interactive) or use an interactive terminal.',
    );
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise<string>((resolve) => {
      rl.question(prompt, resolve);
    });
  } finally {
    rl.close();
  }
}

async function defaultConfirm(message: string): Promise<boolean> {
  const answer = await defaultAsk(`${message} [y/N] `);
  return /^y(es)?$/i.test(answer.trim());
}

async function resolveInteractiveClients(
  args: SetupArgs,
  detected: McpClientId[],
  deps: SetupDeps,
  opts: { preferClaudeCode?: boolean } = {},
): Promise<McpClientId[]> {
  const log = deps.log ?? console.log;
  if (args.clients !== 'detected') {
    return resolveSetupClients(args, deps);
  }
  if (args.quick) {
    return quickDefaultClients(detected, { preferClaudeCode: opts.preferClaudeCode });
  }
  const isTTY = deps.isTTY?.() ?? process.stdin.isTTY;
  if (!isTTY || args.yes) {
    // Non-interactive without explicit --clients: Alora prefers vscode+claude-code.
    if (opts.preferClaudeCode) {
      return ['vscode', 'claude-code'];
    }
    return detected.length > 0 ? detected : ['vscode', 'claude-code'];
  }
  const defaults = wizardDefaultClients(detected);
  const ask = deps.ask ?? defaultAsk;
  const detectedLabel = detected.length > 0 ? detected.join(', ') : '(none)';
  const answer = await ask(
    `Detected MCP clients: ${detectedLabel}\n` +
      `Clients to configure (comma-separated: vscode,claude-code,cursor — detection is only a suggestion) [${defaults.join(',')}]: `,
  );
  return parseClientSelection(answer.trim() || defaults.join(','), {
    detected,
    log,
    target: args.target,
  });
}

async function resolveInteractiveScope(
  args: SetupArgs,
  selected: McpClientId[],
  deps: SetupDeps,
): Promise<boolean> {
  if (args.global) {
    return true;
  }
  if (args.quick || args.yes) {
    return false;
  }
  const isTTY = deps.isTTY?.() ?? process.stdin.isTTY;
  if (!isTTY) {
    return false;
  }
  const ask = deps.ask ?? defaultAsk;
  const hasClaude = selected.includes('claude-code');
  const prompt = hasClaude
    ? 'Registration scope — [p]roject or [g]lobal? Claude Code needs project `.mcp.json` on the ticket folder — prefer [p]. [p]: '
    : 'Registration scope — [p]roject or [g]lobal? Prefer [p] for ticket MCP; [g] for always-on MCP + active-context activate (ADR-0041). [p]: ';
  const answer = await ask(prompt);
  const choice = answer.trim().toLowerCase();
  if (!choice || choice.startsWith('p')) {
    return false;
  }
  if (choice.startsWith('g')) {
    return true;
  }
  throw new SetupError('Invalid scope. Enter p for project or g for global.');
}

/**
 * When scope is global but some clients lack supportsGlobal (claude-code),
 * keep those on project and write the rest globally — do not abort setup.
 */
export function resolvePerClientGlobal(
  selected: McpClientId[],
  global: boolean,
  log: (message: string) => void = console.log,
): Map<McpClientId, boolean> {
  const out = new Map<McpClientId, boolean>();
  if (!global) {
    for (const c of selected) out.set(c, false);
    return out;
  }
  const projectOnly = selected.filter((c) => !clientSupportsGlobal(c));
  if (projectOnly.length > 0) {
    log(
      `Note: ${projectOnly.join(', ')} does not support --global — writing project MCP (ticket .mcp.json); ` +
        `other clients use user-profile global as requested.`,
    );
  }
  for (const c of selected) {
    out.set(c, clientSupportsGlobal(c));
  }
  return out;
}

function buildInitArgv(
  client: InitMcpClientId,
  args: SetupArgs,
  global: boolean,
): string[] {
  const argv = ['--yes', '--client', client, '--target', args.target];
  if (args.force) {
    argv.push('--force');
  }
  if (global) {
    argv.push('--global');
  }
  if (args.source) {
    argv.push('--source', args.source);
  }
  if (args.local) {
    argv.push('--local');
  }
  if (args.npx) {
    argv.push('--npx');
  }
  if (args.extraRoots && args.extraRoots.length > 0) {
    argv.push('--extra-roots', formatExtraRootsCsv(args.extraRoots));
  }
  if (args.workspaceFile) {
    argv.push('--workspace', args.workspaceFile);
  }
  if (args.includeWorkspaceDir) {
    argv.push('--include-workspace-dir');
  }
  if (args.codeProfile) {
    argv.push('--code-profile', args.codeProfile);
  }
  if (args.noWorkspaceMcp) {
    argv.push('--no-workspace-mcp');
  }
  if (args.alsoTargetMcp) {
    argv.push('--also-target-mcp');
  }
  if (args.discoveryHash) {
    argv.push('--discovery-hash', args.discoveryHash);
  }
  return argv;
}

/**
 * Decide whether to install Claude Code lifecycle hooks (ADR-0051).
 * Interactive default Y when clients include claude-code; --yes leaves off unless --hooks.
 */
export async function resolveInstallHooks(
  args: SetupArgs,
  selected: McpClientId[],
  deps: SetupDeps,
): Promise<boolean> {
  if (!selected.includes('claude-code')) {
    return false;
  }
  if (args.hooks === true) return true;
  if (args.hooks === false) return false;
  if (args.yes) return false;

  const ask = deps.ask ?? defaultAsk;
  const ans = await ask('Install Claude Code lifecycle hooks? [Y/n] ');
  const trimmed = ans.trim().toLowerCase();
  if (trimmed === '') return true;
  return trimmed === 'y' || trimmed === 'yes';
}

/** Print exact next commands after a successful setup (ops UX). */
export function printSetupNextSteps(
  args: SetupArgs,
  companions: string[],
  log: (message: string) => void = console.log,
  selection?: AloraTemplateSelection,
): void {
  const target = args.target.replace(/\\/g, '/');
  const extras = companions.length > 0 ? formatExtraRootsCsv(companions) : undefined;
  const profile = args.codeProfile ?? resolveCodeProfileForTarget(args.target);

  log('');
  log('Next steps:');
  log('  1. Reload the IDE MCP host (VS Code: Developer: Reload Window; trust project MCP).');
  log('  2. In the same shell as the StarGate checkout, set env then discover:');
  log(`       $env:STARGATE_WORKSPACE_ROOT = "${target}"`);
  if (extras) {
    log(`       $env:STARGATE_EXTRA_ROOTS = "${extras}"`);
  }
  if (profile) {
    log(`       $env:STARGATE_CODE_PROFILE = "${profile}"`);
  }
  if (selection && !selection.watchEnabled) {
    log('       $env:STARGATE_WATCH = "0"');
  }
  log('       npm run cli -- discover');
  log(`  3. Index primary: npm run cli -- index "${target}"`);
  if (extras) {
    const dbHint = selection?.includeDb
      ? 'aloradatabase: --specialistIds code,text,db'
      : 'aloradatabase: add --specialistIds code,text,db only when Include db was Yes';
    log(`     Then index each companion (${dbHint}).`);
  }
  log('  4. Smoke: npm run cli -- search --specialist code --query YourSymbol --repo <path-from-discover>');
  log('  Operator tools: discover, index, search, grep, neighbors, status (npm run cli -- tools)');
  log('  Claude hooks (opt-in): docs/guides/claude-code-hooks.md — setup prompts when clients include claude-code');
  log('  Mounts guide: docs/guides/satellite-mounts.md');
  log('  Product template: docs/design/alora-epic-default-template.md');
}

/**
 * Setup Index-now runner (ADR-0050): progress heartbeat, cheap-first via orchestrator,
 * cross-root concurrency (default 2 when ≥2 units), per-unit OK/fail summary.
 *
 * Each unit builds its own StarGate context under a short env lock so
 * `STARGATE_CODE_PROFILE` does not race across parallel roots.
 */
export async function defaultRunIndexNow(
  units: AloraIndexNowUnit[],
  opts: {
    concurrency?: number;
    log?: (message: string) => void;
  } = {},
): Promise<IndexNowUnitResult[]> {
  const log = opts.log ?? console.log;
  const concurrency = clampIndexConcurrency(
    opts.concurrency ?? defaultIndexNowConcurrency(units.length),
  );
  const progressUi = createIndexProgressUi({
    overwrite: concurrency === 1 && Boolean(process.stderr.isTTY),
  });

  /** Serialize only loadConfig / composition (env profile); index runs outside the lock. */
  let envTail: Promise<void> = Promise.resolve();
  function withCodeProfileEnv<T>(
    codeProfile: string | undefined,
    fn: () => T,
  ): Promise<T> {
    const run = envTail.then(() => {
      if (!codeProfile) return fn();
      const prev = process.env.STARGATE_CODE_PROFILE;
      try {
        process.env.STARGATE_CODE_PROFILE = codeProfile;
        return fn();
      } finally {
        if (prev === undefined) delete process.env.STARGATE_CODE_PROFILE;
        else process.env.STARGATE_CODE_PROFILE = prev;
      }
    });
    envTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  const results = await mapPool(units, concurrency, async (unit) => {
    const started = Date.now();
    try {
      const ctx = await withCodeProfileEnv(unit.codeProfile, () =>
        createStarGateContext(loadConfig()),
      );
      console.error(
        `[StarGate index] unit=${unit.key} path=${unit.path.replace(/\\/g, '/')} start`,
      );
      await ctx.index.execute(unit.path, {
        repos: [unit.path],
        ...(unit.specialistIds?.length ? { specialistIds: unit.specialistIds } : {}),
        onProgress: progressUi.onProgress,
        concurrency: 1,
      });
      const durationMs = Date.now() - started;
      console.error(`[StarGate index] unit=${unit.key} OK (${durationMs}ms)`);
      return {
        path: unit.path,
        key: unit.key,
        ok: true,
        durationMs,
      } satisfies IndexNowUnitResult;
    } catch (e) {
      const durationMs = Date.now() - started;
      const error = e instanceof Error ? e.message : String(e);
      console.error(`[StarGate index] unit=${unit.key} FAIL — ${error}`);
      return {
        path: unit.path,
        key: unit.key,
        ok: false,
        error,
        durationMs,
      } satisfies IndexNowUnitResult;
    }
  });

  progressUi.stop();

  log('');
  log(`Index now summary (concurrency=${concurrency}):`);
  for (const r of results) {
    if (r.ok) {
      log(`  OK   ${r.key}  ${r.path.replace(/\\/g, '/')}  (${r.durationMs}ms)`);
    } else {
      log(
        `  FAIL ${r.key}  ${r.path.replace(/\\/g, '/')}  — ${r.error ?? 'unknown'} (${r.durationMs}ms)`,
      );
    }
  }
  return results;
}

function printAloraTemplateDoneSummary(
  selection: AloraTemplateSelection,
  written: string[],
  log: (message: string) => void,
): void {
  log('');
  log('Alora product template — summary');
  log(`  primary: ${selection.primaryPath.replace(/\\/g, '/')}`);
  log(
    `  sticky extras: ${
      selection.stickyExtras.length
        ? selection.stickyExtras.map((p) => p.replace(/\\/g, '/')).join(', ')
        : '(none)'
    }`,
  );
  log(`  include db: ${selection.includeDb ? 'yes' : 'no'}`);
  log(`  mounts: ${selection.mounts.enabled ? 'yes' : 'no'}`);
  log(`  index-now: ${selection.indexNow ? 'yes' : 'no'}`);
  log(`  auto-index (attach): ${selection.autoIndex}`);
  log(
    `  watcher: ${selection.watchEnabled ? 'ON (MCP lifetime; STARGATE_WATCH=0 to disable)' : 'operator prefers off'}`,
  );
  log(`  writes: ${written.length} path(s)`);
}

function readMcpEntryEnv(
  filePath: string,
  client: McpClientId,
  deps: SetupDeps,
): Record<string, string> | undefined {
  const doc = readMcpJson(filePath, deps);
  if (!doc) return undefined;
  const bag = doc[serversBagKey(client)];
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return undefined;
  const entry = (bag as Record<string, unknown>)[MCP_SERVER_KEY];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return undefined;
  const env = (entry as { env?: Record<string, string> }).env;
  return env && typeof env === 'object' ? env : undefined;
}

/** ADR-0053 §4: warn when leftover topology env is pinned on a global MCP registration. */
export function warnGlobalTopologyEnv(
  log: (message: string) => void,
  deps: SetupDeps = {},
): void {
  const homedir = deps.homedir ?? os.homedir;
  const targets: Array<{ client: McpClientId; path: string }> = [
    { client: 'vscode', path: userVscodeMcpPath(deps) },
    { client: 'cursor', path: userCursorMcpPath(homedir()) },
  ];
  for (const t of targets) {
    const env = readMcpEntryEnv(t.path, t.client, deps);
    const keys = listedGlobalTopologyEnvKeys(env);
    if (keys.length === 0) continue;
    log(
      `Warning: global ${t.client} MCP at ${t.path.replace(/\\/g, '/')} still has topology env (${keys.join(', ')}). ` +
        'Global registration must not carry STARGATE_EXTRA_ROOTS / STARGATE_CODE_PROFILE / STARGATE_WORKSPACE_ROOT (ADR-0053). ' +
        'Re-run setup --global --force to strip leftover topology.',
    );
  }
}

/**
 * Interactive onboarding wizard — detects clients, confirms scope, delegates writes to `init`.
 * When a `discovery.json` contract resolves (ADR-0053), it is the unit set and the Alora
 * hardcoded table is not consulted. Otherwise ADR-0048 template flow stays the fallback.
 */
export async function runSetup(argv: string[], deps: SetupDeps = {}): Promise<string[]> {
  const log = deps.log ?? console.log;
  let args = parseSetupArgs(argv);
  const isTTY = deps.isTTY?.() ?? process.stdin.isTTY;

  if (!args.yes && !isTTY) {
    throw new SetupError(
      'Refusing to run setup without confirmation. Re-run with --yes (non-interactive) or use an interactive terminal.',
    );
  }

  let templateSelection: AloraTemplateSelection | undefined;
  let discoveryConfig: DiscoveryConfig | undefined;
  const discoveryLoad = loadDiscoveryConfig({
    env: deps.env ?? process.env,
    cwd: args.target,
  });
  if (args.fromDiscoveryConfig && discoveryLoad.status !== 'resolved') {
    throw new SetupError(
      'setup --from-discovery-config requires a resolved discovery.json (STARGATE_DISCOVERY_CONFIG, active-context epicRoot, or cwd/parents).',
    );
  }
  if (discoveryLoad.status === 'resolved') {
    discoveryConfig = discoveryLoad.config;
    log('StarGate-SDD setup — discovery.json contract (ADR-0053)');
    templateSelection = selectionFromDiscoveryConfig(discoveryConfig, {
      target: args.target,
      includeDb: args.includeDb,
      indexNow: args.indexNow,
      autoIndex: args.autoIndex,
      watchEnabled: args.watchEnabled,
    });
    const profile =
      codeProfileFromDiscovery(discoveryConfig, templateSelection.primaryPath) ??
      args.codeProfile;
    args = {
      ...args,
      target: templateSelection.primaryPath,
      extraRoots: extraRootsFromDiscovery(discoveryConfig, templateSelection.primaryPath),
      codeProfile: profile,
      discoveryHash: discoveryConfig.inputHash,
      seedDefaults:
        args.seedDefaults !== false &&
        (templateSelection.stickyExtras.length > 0 || Boolean(args.workspaceFile)),
    };
  }

  const offerTemplate =
    !discoveryConfig &&
    shouldOfferAloraTemplate({
      target: args.target,
      workspaceFile: args.workspaceFile,
      force: args.aloraTemplate,
    });

  if (offerTemplate) {
    log('StarGate-SDD setup — Alora product template (ADR-0048)');
    try {
      templateSelection = await runAloraProductTemplateFlow({
        target: args.target,
        workspaceFile: args.workspaceFile,
        explicitExtraRoots: args.extraRoots,
        yes: args.yes || args.quick,
        includeDb: args.includeDb,
        indexNow: args.indexNow,
        mounts: args.mounts,
        classicSticky: args.classicSticky,
        enableOptional: args.enableOptional,
        connectRepo: args.connectRepo,
        connectLabel: args.connectLabel,
        autoIndex: args.autoIndex,
        watchEnabled: args.watchEnabled,
        ask: args.yes || args.quick ? undefined : deps.ask ?? defaultAsk,
        log,
      });
    } catch (e) {
      throw new SetupError(e instanceof Error ? e.message : String(e));
    }

    if (templateSelection.usedTemplate) {
      args = {
        ...args,
        target: templateSelection.primaryPath,
        extraRoots: templateSelection.stickyExtras,
        codeProfile:
          args.codeProfile ??
          resolveCodeProfileForTarget(templateSelection.primaryPath) ??
          'alora',
        autoIndex: templateSelection.autoIndex,
        // Seed defaults when template companions are present.
        seedDefaults:
          args.seedDefaults !== false &&
          (templateSelection.stickyExtras.length > 0 || Boolean(args.workspaceFile)),
      };
    } else {
      log('  Custom / non-Alora setup — using generic ADR-0018 flow.');
      templateSelection = undefined;
    }
  }

  const detected = resolveSetupClients({ clients: 'detected', target: args.target }, deps);
  const preferClaudeCode = Boolean(templateSelection?.usedTemplate || offerTemplate);
  const selected = await resolveInteractiveClients(args, detected, deps, { preferClaudeCode });
  const wantGlobal = await resolveInteractiveScope(args, selected, deps);

  if (selected.length === 0) {
    throw new SetupError('No MCP clients selected.');
  }

  // Soft-split: claude-code stays project when operator asked for global.
  const perClientGlobal = resolvePerClientGlobal(selected, wantGlobal, log);
  const anyGlobal = [...perClientGlobal.values()].some(Boolean);
  const anyProject = [...perClientGlobal.values()].some((g) => !g);
  const mixedScope = wantGlobal && anyGlobal && anyProject;

  if (anyGlobal) {
    log(
      '  global MCP: command/args + ops toggles only (no STARGATE_EXTRA_ROOTS / STARGATE_CODE_PROFILE / STARGATE_WORKSPACE_ROOT)',
    );
    warnGlobalTopologyEnv(log, deps);
  }

  const mode = describeServerEntryMode(args.source, { local: args.local, npx: args.npx }, deps);
  const companions =
    templateSelection?.usedTemplate
      ? templateSelection.stickyExtras
      : resolveCompanionExtraRoots(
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
  const scopeLabel = mixedScope
    ? 'mixed (global for vscode/cursor; project for claude-code)'
    : wantGlobal && anyGlobal
      ? 'user-profile (--global)'
      : 'project';
  if (!discoveryConfig && (!offerTemplate || !templateSelection)) {
    log('StarGate-SDD setup');
  }
  log(`  target: ${args.target}`);
  log(`  scope: ${scopeLabel}`);
  log(`  clients: ${selected.join(', ')}`);
  log(`  entry: ${mode}`);
  if (companions.length > 0) {
    log(`  STARGATE_EXTRA_ROOTS: ${formatExtraRootsCsv(companions)}`);
  } else if (args.workspaceFile) {
    log('  STARGATE_EXTRA_ROOTS: (none — ticket "." excluded; pass --include-workspace-dir to keep it)');
  }
  if (codeProfile) {
    log(`  STARGATE_CODE_PROFILE: ${codeProfile}`);
  }
  if (args.discoveryHash) {
    log(`  STARGATE_DISCOVERY_HASH: ${args.discoveryHash}`);
  }
  if (args.seedDefaults) {
    log(
      `  seed-defaults: on${args.forceDefaults ? ' (--force-defaults)' : ' (missing files only)'} — known Alora text-exclude stubs`,
    );
  } else {
    log('  seed-defaults: off');
  }
  log(
    args.gitignoreExclude === false
      ? '  gitignore-exclude: off (--no-gitignore-exclude)'
      : '  gitignore-exclude: on — simple root .gitignore dirs → text-exclude.json',
  );
  // Auto-index: workspace when any project client; user when fully global.
  const autoIndexScope: 'workspace' | 'user' = anyProject || !wantGlobal ? 'workspace' : 'user';
  log(`  auto-index: ${args.autoIndex} → ${autoIndexScope === 'user' ? 'user ~/.stargate-sdd/config.json' : 'workspace .stargate-sdd.json'}`);
  if (templateSelection) {
    log(`  include-db: ${templateSelection.includeDb ? 'yes' : 'no'}`);
    log(`  index-now: ${templateSelection.indexNow ? 'yes' : 'no'}`);
    log(`  mounts: ${templateSelection.mounts.enabled ? 'yes' : 'no'}`);
  }
  // Project MCP write roots (ticket home) — used for non-global clients.
  const mcpWriteRoots = resolveMcpConfigWriteRoots({
    workspaceFile: args.workspaceFile,
    target: args.target,
    noWorkspaceMcp: args.noWorkspaceMcp,
    alsoTargetMcp: args.alsoTargetMcp,
  });
  const workspaceMcpRoot = resolveWorkspaceMcpWriteRoot({
    workspaceFile: args.workspaceFile,
    target: args.target,
    noWorkspaceMcp: args.noWorkspaceMcp,
  });
  if (anyProject) {
    if (workspaceMcpRoot && args.alsoTargetMcp) {
      log(`  MCP home: ${workspaceMcpRoot} (ticket) + ${args.target} (--also-target-mcp)`);
    } else if (workspaceMcpRoot) {
      log(`  MCP home (ticket folder): ${workspaceMcpRoot}`);
    } else if (args.workspaceFile && args.noWorkspaceMcp) {
      log('  MCP home: --target only (--no-workspace-mcp)');
    }
  }
  log('  planned writes:');
  for (const client of selected) {
    const clientGlobal = perClientGlobal.get(client) === true;
    if (clientGlobal) {
      log(`    - ${client}: ${describeWriteTarget(client, args.target, true, deps)} (global)`);
      continue;
    }
    for (const root of mcpWriteRoots) {
      const label =
        workspaceMcpRoot && samePathLabel(root, workspaceMcpRoot)
          ? ' (ticket / MCP home)'
          : workspaceMcpRoot && samePathLabel(root, args.target)
            ? ' (--also-target-mcp)'
            : '';
      log(`    - ${client}: ${projectMcpConfigPath(root, client)}${label}`);
    }
  }

  const keepMcpPaths = buildMcpKeepPaths({
    mcpWriteRoots,
    selectedClients: selected,
    perClientGlobal,
    deps,
  });
  const scanRoots = defaultDuplicateMcpScanRoots({
    target: args.target,
    workspaceFile: args.workspaceFile,
    companions,
    packageRoot: resolveLocalPackageRoot(deps),
    deps,
  });
  const candidates = collectDuplicateMcpScanPaths(
    {
      scanRoots,
      keepPaths: keepMcpPaths,
      scanGlobals: true,
    },
    deps,
  );
  const keepKeys = new Set(keepMcpPaths.map(normalizeMcpPath));
  const duplicateHits = candidates.filter(
    (p) => !keepKeys.has(normalizeMcpPath(p)) && mcpFileHasStargate(p, deps),
  );
  const usingAloraTemplate = Boolean(templateSelection?.usedTemplate);
  let doPurge = args.purgeDuplicateMcp;
  if (doPurge === undefined) {
    const auto = defaultPurgeDuplicateMcpForSetup({
      workspaceFile: args.workspaceFile,
      aloraTemplate: args.aloraTemplate,
      usingAloraTemplate,
    });
    if (args.yes) {
      doPurge = auto;
    } else if (duplicateHits.length === 0) {
      doPurge = false;
    } else {
      const ask = deps.ask ?? defaultAsk;
      const def = auto ? 'Y/n' : 'y/N';
      const ans = await ask(
        `Purge duplicate stargate-sdd MCP registrations outside ticket/global keep set? [${def}] `,
      );
      const trimmed = ans.trim().toLowerCase();
      if (trimmed === '') {
        doPurge = auto;
      } else {
        doPurge = trimmed === 'y' || trimmed === 'yes';
      }
    }
  }
  log(
    doPurge
      ? '  purge-duplicate-mcp: yes (strip stargate-sdd outside keep set; other MCP servers kept)'
      : '  purge-duplicate-mcp: no',
  );
  if (doPurge) {
    log('  keep MCP paths:');
    for (const p of keepMcpPaths) {
      log(`    - ${p}`);
    }
  }

  const doHooks = await resolveInstallHooks(args, selected, deps);
  log(
    doHooks
      ? `  claude-hooks: yes → ${userClaudeSettingsPath().replace(/\\/g, '/')} (lifecycle; not MCP)`
      : selected.includes('claude-code')
        ? '  claude-hooks: no (pass --hooks to merge SessionStart/cwd/PostToolUse into ~/.claude/settings.json)'
        : '  claude-hooks: skipped (claude-code not in clients)',
  );

  if (!args.yes) {
    const confirm = deps.confirm ?? defaultConfirm;
    const ok = await confirm('Apply this setup?');
    if (!ok) {
      throw new SetupError('Aborted; MCP config was not modified.', 0);
    }
  }

  if (doPurge) {
    const report = purgeDuplicateMcpRegistrations(
      {
        scanRoots,
        keepPaths: keepMcpPaths,
        scanGlobals: true,
      },
      { ...deps, log },
    );
    const n = report.cleaned.length + report.deleted.length;
    if (n === 0) {
      log('  purge-duplicate-mcp: no duplicate stargate-sdd entries found outside keep set');
    } else {
      log(
        `  purge-duplicate-mcp: cleaned ${report.cleaned.length}, deleted ${report.deleted.length}, failed ${report.failed.length}`,
      );
    }
  }

  const runInitFn = deps.runInitFn ?? runInit;
  const written: string[] = [];

  const projectClients = selected.filter((c) => perClientGlobal.get(c) !== true);
  const skipDerived =
    Boolean(discoveryConfig) &&
    !args.force &&
    discoveryDerivedArtifactsMatchHash(discoveryConfig!, {
      mcpWriteRoots,
      clients: projectClients.length > 0 ? projectClients : selected,
      deps,
    });
  if (skipDerived) {
    log('  discovery.json unchanged — skipping MCP / mounts / exclude writes (no-op)');
  }

  // Ensure init/delegation sees the resolved profile (auto alora for alora-plus).
  const argsWithProfile: SetupArgs = {
    ...args,
    codeProfile,
    extraRoots: companions.length > 0 ? companions : args.extraRoots,
    discoveryHash: args.discoveryHash,
  };

  if (!skipDerived) {
  for (const client of selected) {
    const clientGlobal = perClientGlobal.get(client) === true;
    if (isInitMcpClient(client)) {
      const initArgv = buildInitArgv(client, argsWithProfile, clientGlobal);
      const filePath = await runInitFn(initArgv, deps);
      written.push(filePath);
      // When tests stub runInitFn, materialize MCP homes (real runInit already writes).
      if (deps.runInitFn && !clientGlobal) {
        for (const configRoot of mcpWriteRoots) {
          const materialized = writeProjectMcpConfig(
            {
              client,
              target: args.target,
              configRoot,
              source: args.source,
              local: args.local,
              npx: args.npx,
              force: args.force,
              extraRoots: companions.length > 0 ? companions : args.extraRoots,
              workspaceFile: args.workspaceFile,
              includeWorkspaceDir: args.includeWorkspaceDir,
              codeProfile,
              discoveryHash: args.discoveryHash,
            },
            deps,
          );
          if (!written.includes(materialized)) {
            log(`Wrote ${materialized} (MCP home)`);
            written.push(materialized);
          }
        }
      }
      continue;
    }

    if (clientGlobal) {
      validateGlobalClient(client);
    }

    const filePaths = writeProjectMcpConfigs(
      {
        client,
        target: args.target,
        source: args.source,
        local: args.local,
        npx: args.npx,
        force: args.force,
        extraRoots: companions.length > 0 ? companions : args.extraRoots,
        workspaceFile: args.workspaceFile,
        includeWorkspaceDir: args.includeWorkspaceDir,
        codeProfile,
        discoveryHash: args.discoveryHash,
        noWorkspaceMcp: args.noWorkspaceMcp,
        alsoTargetMcp: args.alsoTargetMcp,
      },
      deps,
    );
    for (const filePath of filePaths) {
      log(`Wrote ${filePath}`);
      written.push(filePath);
    }
  }
  }

  const policyPath = (deps.persistAutoIndex ?? defaultPersistAutoIndex)(
    args.autoIndex,
    autoIndexScope,
    args.target,
  );
  log(`Wrote auto-index policy (${args.autoIndex}): ${policyPath}`);
  written.push(policyPath);

  // Target + companions only (ticket "." already excluded from companions).
  const seedRoots = [args.target, ...companions];

  if (!skipDerived && discoveryConfig) {
    const seeded = seedDiscoveryExcludePrefixes(
      discoveryConfig,
      { force: args.forceDefaults, log },
      deps,
    );
    for (const r of seeded) {
      if (r.file && r.action === 'seeded') {
        written.push(r.file);
      }
    }
  } else if (!skipDerived && args.seedDefaults) {
    const seeded = seedAloraDefaultsForRoots(seedRoots, {
      force: args.forceDefaults,
      log,
    });
    for (const r of seeded) {
      if (r.file && (r.action === 'seeded' || r.action === 'overwritten')) {
        written.push(r.file);
      }
    }
  }

  if (!skipDerived && args.gitignoreExclude !== false) {
    const fromGit = seedGitignoreExcludesForRoots(seedRoots, { log });
    for (const r of fromGit) {
      if (r.file && (r.action === 'seeded' || r.action === 'merged')) {
        written.push(r.file);
      }
    }
  }

  if (doHooks) {
    try {
      const packageHome = resolveHooksPackageHome({
        explicitHome: args.source,
        env: deps.env ?? process.env,
        resolveLocalPackageRoot: () => resolveLocalPackageRoot(deps),
      });
      const installFn = deps.installHooksFn ?? installClaudeCodeHooks;
      const hooksPath = installFn({
        packageHome,
        settingsPath: deps.claudeSettingsPath,
        deps: {
          existsSync: deps.existsSync,
          readFileSync: deps.readFileSync,
          writeFileSync: deps.writeFileSync,
          mkdirSync: deps.mkdirSync,
          homedir: deps.homedir,
          log,
        },
      });
      written.push(hooksPath);
    } catch (e) {
      if (e instanceof ClaudeHooksSetupError) {
        throw new SetupError(e.message, e.exitCode);
      }
      throw e;
    }
  }

  if (!skipDerived && discoveryConfig) {
    const mountsFiles = writeDiscoveryMountsJson(discoveryConfig, deps);
    for (const mountsFile of mountsFiles) {
      log(`Wrote mounts: ${mountsFile.replace(/\\/g, '/')}`);
      written.push(mountsFile);
    }
  } else if (!skipDerived && templateSelection?.mounts.enabled) {
    const mountsFile = writeAloraClassicMountsJson(args.target, templateSelection.mounts);
    if (mountsFile) {
      log(`Wrote mounts: ${mountsFile.replace(/\\/g, '/')}`);
      written.push(mountsFile);
    }
  }

  if (templateSelection?.indexNow) {
    const units = buildIndexNowUnits(templateSelection);
    const concurrency = defaultIndexNowConcurrency(units.length);
    log('');
    log(
      `Index now — running index (concurrency=${concurrency}; cheap-first specialists; stderr progress)…`,
    );
    const runIndex = deps.runIndexNow ?? defaultRunIndexNow;
    try {
      const results = await runIndex(units);
      const failed =
        Array.isArray(results) && results.length
          ? results.filter((r) => !r.ok)
          : [];
      if (failed.length) {
        log(
          `Index now — finished with ${failed.length} failure(s); MCP config was still saved.`,
        );
        log('Pasteable retry commands:');
        for (const line of formatPasteableIndexCommands(
          units.filter((u) => failed.some((f) => f.key === u.key || f.path === u.path)),
        )) {
          log(line);
        }
      } else {
        log('Index now — completed.');
      }
    } catch (e) {
      log(
        `Index now — failed (${e instanceof Error ? e.message : String(e)}); MCP config was still saved.`,
      );
      log('Pasteable retry commands:');
      for (const line of formatPasteableIndexCommands(units)) log(line);
    }
  }

  if (templateSelection) {
    printAloraTemplateDoneSummary(templateSelection, written, log);
  }

  printSetupNextSteps(argsWithProfile, companions, log, templateSelection);

  return written;
}
