/**
 * Machine setup (ADR-0057): one StarGate install per user.
 *
 *   npx github:LivTech-Alora/stargatesdd setup
 *
 * 1. Copies the package to ~/.stargate/app/<version>-<hash> (`current` junction).
 * 2. Collects choices — HTML page (default in a TTY), terminal prompts
 *    (`--terminal`), `--config <json|file>`, or `--yes` defaults.
 * 3. Registers one user-level MCP entry per client (no env), merges or removes
 *    Claude Code hooks, writes the user auto-index policy, and strips legacy
 *    project-scope entries. The page also sends the folders to index, written
 *    to ~/.stargate-sdd/repos.json (`--config` may carry `repos`; absent leaves it).
 *
 * 4. ADR-0066: the page also edits each listed repo's `.StarGate-SDD/text-exclude.json`
 *    (folders the index skips); `--text-exclude` and `--import-gitignore` add to it.
 *
 * Per-repo artifacts (discovery.json, index-now) are `init`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import {
  writeUserAutoIndexPolicy,
  type AutoIndexPolicy,
} from '../../domain/auto-index-policy.js';
import { writePluginSelection } from '../../domain/plugin-selection.js';
import {
  commitRepoPageRows,
  DEFAULT_REPO_PATHS,
  loadRepoRegistry,
  PREDEFINED_REPO_KINDS,
  REPO_REGISTRY_FILE,
  RepoRegistryError,
} from '../../domain/repo-registry.js';
import {
  appCliMain,
  appCurrentPath,
  appServerScript,
  binDir,
  installApp,
  isOnPath,
  writeCliShims,
  runningPackageRoot,
  type AppInstallDeps,
  type AppInstallResult,
} from './app-install.js';
import {
  ClaudeHooksSetupError,
  installClaudeCodeHooks,
  removeClaudeCodeHooks,
} from './claude-hooks-setup.js';
import {
  ALL_MCP_CLIENT_IDS,
  detectClients,
  isMcpClientId,
  MCP_CLIENT_LABELS,
  type DetectClientsDeps,
  type McpClientId,
} from './mcp-clients.js';
import {
  buildUserServerEntry,
  findProjectRegistrations,
  registerUserClient,
  removeProjectRegistrations,
  unregisterUserClient,
  type ProjectRegistration,
  type RegistrationFsDeps,
} from './mcp-registration.js';
import {
  defaultSetupConfig,
  readSavedSetupConfig,
  readSetupConfigArg,
  writeSavedSetupConfig,
  SetupConfigError,
  type SetupConfig,
  type SetupRepoRow,
} from './setup-config.js';
import { isManagedByMrFusion, openInBrowser, resolveMrFusionDeepLink } from './mrfusion-deeplink.js';
import {
  applyCliExclusions,
  applyTextExcludeEdits,
  parseTextExcludeFlag,
  TextExcludeSetupError,
} from './text-exclude-setup.js';

export class SetupError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'SetupError';
  }
}

export type SetupArgs = {
  yes: boolean;
  config?: SetupConfig;
  /** Ask in the terminal instead of opening the HTML page. */
  terminal: boolean;
  /** Print the page URL instead of opening a browser. */
  noOpen: boolean;
  /** Point ~/.stargate/app/current at the running checkout instead of copying. */
  link: boolean;
  /** Close the setup page HTTP server immediately after Apply completes (ADR-0067). */
  exitAfterApply: boolean;
  /** Skip mutating client MCP configs and Claude Code hooks (delegated to Alora MrFusion). */
  noRegisterMcp: boolean;
  /** `--text-exclude <repo>=<folder>[,<folder>...]` (ADR-0066 Phase 3). Additive. */
  textExclude: { repo: string; prefixes: string[] }[];
  /** `--import-gitignore <repo>`: adds the simple root `.gitignore` folders (ADR-0043 rule). */
  importGitignore: string[];
};

export type SetupDeps = AppInstallDeps &
  DetectClientsDeps &
  RegistrationFsDeps & {
    cwd?: () => string;
    isTTY?: () => boolean;
    ask?: (prompt: string) => Promise<string>;
    /** Node binary written into MCP entries and hooks (default: this process). */
    nodePath?: string;
    /** Package to install (default: the running package). */
    sourceRoot?: string;
    persistAutoIndex?: (policy: AutoIndexPolicy) => string;
    installHooksFn?: typeof installClaudeCodeHooks;
    removeHooksFn?: typeof removeClaudeCodeHooks;
    claudeSettingsPath?: string;
    /** Machine repo list (default: ~/.stargate-sdd/repos.json under `homedir`). */
    repoRegistryFile?: string;
    /** HTML flow (injected in tests): returns once the page applied. */
    runPageFlow?: (ctx: PageFlowContext) => Promise<void>;
    openBrowser?: (url: string) => boolean;
  };

export type PageFlowContext = {
  defaults: SetupConfig;
  detected: McpClientId[];
  projectEntries: string[];
  /** "Folders to index" rows for the page. */
  repoRows: SetupRepoRow[];
  repoRegistryFile: string;
  app: AppInstallResult;
  nodePath: string;
  noOpen: boolean;
  exitAfterApply: boolean;
  apply: (config: SetupConfig) => Promise<string[]>;
  log: (message: string) => void;
};

export function parseSetupArgs(argv: string[]): SetupArgs {
  const args: SetupArgs = {
    yes: false,
    terminal: false,
    noOpen: false,
    link: false,
    exitAfterApply: false,
    noRegisterMcp: false,
    textExclude: [],
    importGitignore: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--yes' || arg === '-y') args.yes = true;
    else if (arg === '--terminal') args.terminal = true;
    else if (arg === '--no-open') args.noOpen = true;
    else if (arg === '--link') args.link = true;
    else if (arg === '--exit-after-apply') args.exitAfterApply = true;
    else if (arg === '--no-register-mcp') args.noRegisterMcp = true;
    else if (arg === '--config') {
      const value = argv[++i];
      if (!value) throw new SetupError('Missing value after --config (JSON or file path).');
      try {
        args.config = readSetupConfigArg(value);
      } catch (e) {
        throw new SetupError(e instanceof Error ? e.message : String(e));
      }
    } else if (arg === '--text-exclude') {
      const value = argv[++i];
      if (!value) throw new SetupError('Missing value after --text-exclude (<repo>=<folder>[,<folder>...]).');
      try {
        args.textExclude.push(parseTextExcludeFlag(value));
      } catch (e) {
        throw new SetupError(e instanceof Error ? e.message : String(e));
      }
    } else if (arg === '--import-gitignore') {
      const value = argv[++i];
      if (!value) throw new SetupError('Missing repo folder after --import-gitignore.');
      args.importGitignore.push(value);
    } else if (arg.startsWith('-')) {
      throw new SetupError(`Unknown setup flag: ${arg}. Per-repo options moved to \`stargate-sdd init\`.`);
    } else {
      throw new SetupError(`Unexpected argument: ${arg}`);
    }
  }
  return args;
}

function displayPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function describeProjectEntry(hit: ProjectRegistration): string {
  return hit.kind === 'file'
    ? displayPath(hit.path)
    : `${displayPath(hit.path)} → projects["${hit.project}"]`;
}

async function defaultAsk(prompt: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise<string>((resolve) => rl.question(prompt, resolve));
  } finally {
    rl.close();
  }
}

function parseYesNo(answer: string, fallback: boolean): boolean {
  const t = answer.trim().toLowerCase();
  if (!t) return fallback;
  return t === 'y' || t === 'yes';
}

/** Terminal fallback for the HTML page (`--terminal`). */
export async function askSetupConfig(
  defaults: SetupConfig,
  detected: McpClientId[],
  projectEntries: string[],
  ask: (prompt: string) => Promise<string>,
  log: (message: string) => void,
): Promise<SetupConfig> {
  log('');
  log('MCP clients (user level):');
  ALL_MCP_CLIENT_IDS.forEach((id, i) => {
    const mark = detected.includes(id) ? ' (detected)' : '';
    log(`  ${i + 1}. ${MCP_CLIENT_LABELS[id]}${mark}`);
  });
  const defaultIdx = defaults.clients.map((c) => ALL_MCP_CLIENT_IDS.indexOf(c) + 1).join(',');
  const rawClients = await ask(`Clients [${defaultIdx}]: `);
  let clients = defaults.clients;
  if (rawClients.trim()) {
    const picked = rawClients
      .split(/[,\s]+/)
      .filter(Boolean)
      .map((token) => {
        const n = Number(token);
        if (Number.isInteger(n) && n >= 1 && n <= ALL_MCP_CLIENT_IDS.length) {
          return ALL_MCP_CLIENT_IDS[n - 1]!;
        }
        if (isMcpClientId(token)) return token;
        throw new SetupError(`Unknown client: ${token}`);
      });
    clients = ALL_MCP_CLIENT_IDS.filter((c) => picked.includes(c));
  }
  if (clients.length === 0) throw new SetupError('Select at least one MCP client.');

  const hooks = clients.includes('claude-code')
    ? parseYesNo(
        await ask(`Claude Code hooks (session briefing + telemetry)? [${defaults.hooks ? 'Y/n' : 'y/N'}] `),
        defaults.hooks,
      )
    : false;

  const rawPolicy = (await ask(`Auto-index policy off|ask|missing-text [${defaults.autoIndex}]: `))
    .trim()
    .toLowerCase();
  const autoIndex: AutoIndexPolicy =
    rawPolicy === 'off' || rawPolicy === 'ask' || rawPolicy === 'missing-text'
      ? rawPolicy
      : defaults.autoIndex;

  let removeProjectEntries = false;
  if (projectEntries.length > 0) {
    log('Legacy project-scope stargate-sdd entries:');
    for (const p of projectEntries) log(`  - ${p}`);
    removeProjectEntries = parseYesNo(await ask('Remove them (a .bak is kept per file)? [Y/n] '), true);
  }
  return { clients, hooks, autoIndex, removeProjectEntries };
}

function setupRepoRegistryFile(deps: SetupDeps): string {
  if (deps.repoRegistryFile) return deps.repoRegistryFile;
  const home = (deps.homedir ?? os.homedir)();
  return path.join(home, '.stargate-sdd', REPO_REGISTRY_FILE);
}

/**
 * Page rows: the saved list, or (no saved list) the predefined kinds with
 * their default path only when that folder exists on this machine.
 */
export function setupRepoRows(
  registryFile: string,
  exists: (p: string) => boolean = fs.existsSync,
): SetupRepoRow[] {
  const saved = loadRepoRegistry(registryFile);
  if (saved.length > 0) {
    return saved.map((entry) => ({
      kind: entry.kind,
      path: entry.path,
      specialists: [...entry.specialists],
      ...(entry.codeProfile ? { codeProfile: entry.codeProfile } : {}),
    }));
  }
  return PREDEFINED_REPO_KINDS.map((kind) => {
    const candidate = DEFAULT_REPO_PATHS[kind];
    return { kind, path: exists(candidate) ? candidate : '' };
  });
}

/** Write repos.json from the page rows. No file and nothing to save: leave it absent. */
function applySetupRepos(
  rows: readonly SetupRepoRow[],
  ctx: { cwd: string },
  deps: SetupDeps,
): string {
  const registryFile = setupRepoRegistryFile(deps);
  const hasPath = rows.some((row) => row.path.trim().length > 0);
  if (!hasPath && !fs.existsSync(registryFile)) return 'No folders to index registered.';
  try {
    const entries = commitRepoPageRows(rows, ctx.cwd, registryFile, deps.platform ?? process.platform);
    return `Folders to index (${entries.length}): ${displayPath(registryFile)}`;
  } catch (e) {
    if (e instanceof RepoRegistryError) throw new SetupError(e.message);
    throw e;
  }
}

/** Apply one setup config. Returns human log lines (also shown in the page). */
export function applySetupConfig(
  config: SetupConfig,
  ctx: { cwd: string; nodePath: string; noRegisterMcp?: boolean },
  deps: SetupDeps = {},
): string[] {
  const lines: string[] = [];
  const homedir = deps.homedir;
  const serverScript = appServerScript(homedir);
  const managedByMrFusion = Boolean(
    ctx.noRegisterMcp || isManagedByMrFusion(deps.env ?? process.env),
  );

  if (managedByMrFusion) {
    lines.push('Skipped MCP client and Claude hook registration (managed by Alora MrFusion).');
  } else {
    for (const client of ALL_MCP_CLIENT_IDS) {
      if (config.clients.includes(client)) {
        const entry = buildUserServerEntry(client, { nodePath: ctx.nodePath, serverScript });
        const file = registerUserClient(client, entry, deps);
        lines.push(`Registered ${MCP_CLIENT_LABELS[client]}: ${displayPath(file)}`);
      } else {
        const file = unregisterUserClient(client, deps);
        if (file) lines.push(`Removed ${MCP_CLIENT_LABELS[client]} entry: ${displayPath(file)}`);
      }
    }

    const hookDeps = {
      homedir: deps.homedir,
      existsSync: deps.existsSync,
      readFileSync: deps.readFileSync,
      writeFileSync: deps.writeFileSync,
      mkdirSync: deps.mkdirSync,
      log: (m: string) => lines.push(m),
    };
    try {
      if (config.hooks && config.clients.includes('claude-code')) {
        (deps.installHooksFn ?? installClaudeCodeHooks)({
          packageHome: appCurrentPath(homedir),
          nodePath: ctx.nodePath,
          settingsPath: deps.claudeSettingsPath,
          deps: hookDeps,
        });
      } else {
        (deps.removeHooksFn ?? removeClaudeCodeHooks)({
          settingsPath: deps.claudeSettingsPath,
          deps: hookDeps,
        });
      }
    } catch (e) {
      if (e instanceof ClaudeHooksSetupError) throw new SetupError(e.message, e.exitCode);
      throw e;
    }
  }

  const policyPath = (deps.persistAutoIndex ?? ((p: AutoIndexPolicy) => writeUserAutoIndexPolicy(p)))(
    config.autoIndex,
  );
  lines.push(`Auto-index policy ${config.autoIndex}: ${displayPath(policyPath)}`);

  if (config.plugins) {
    const pluginsPath = writePluginSelection(config.plugins, { homedir: deps.homedir });
    lines.push(`Enabled plugins (${config.plugins.join(', ') || 'none'}): ${displayPath(pluginsPath)}`);
  }

  if (config.repos) lines.push(applySetupRepos(config.repos, ctx, deps));
  if (config.textExcludes && config.textExcludes.length) {
    const allowed = config.repos
      ? config.repos.map((row) => row.path.trim()).filter(Boolean)
      : loadRepoRegistry(setupRepoRegistryFile(deps)).map((entry) => entry.path);
    try {
      lines.push(...applyTextExcludeEdits(config.textExcludes, allowed));
    } catch (e) {
      if (e instanceof TextExcludeSetupError) throw new SetupError(e.message);
      throw e;
    }
  }

  if (config.removeProjectEntries && !managedByMrFusion) {
    const hits = findProjectRegistrations([ctx.cwd], deps);
    const removed = removeProjectRegistrations(hits, deps);
    for (const r of removed) {
      const what = r.deletedFile ? 'Deleted (only StarGate inside)' : 'Removed project entry';
      const backup = r.backup ? ` (backup ${displayPath(r.backup)})` : '';
      lines.push(`${what}: ${describeProjectEntry(r)}${backup}`);
    }
    if (removed.length === 0) lines.push('No legacy project-scope entries to remove.');
  }
  return lines;
}

export async function runSetup(argv: string[], deps: SetupDeps = {}): Promise<string[]> {
  const log = deps.log ?? console.log;
  const args = parseSetupArgs(argv);
  const isTTY = deps.isTTY?.() ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);
  if (!args.config && !args.yes && !isTTY) {
    throw new SetupError(
      'No terminal for interactive setup. Re-run with --yes (defaults) or --config <json|file>.',
    );
  }
  const cwd = (deps.cwd ?? process.cwd)();
  const nodePath = deps.nodePath ?? process.execPath;

  log('StarGate-SDD setup — one install per machine (ADR-0057)');
  const app = installApp(
    { sourceRoot: deps.sourceRoot ?? runningPackageRoot(), link: args.link },
    { homedir: deps.homedir, installRuntimeDeps: deps.installRuntimeDeps, log },
  );
  log(
    `  app: ${displayPath(app.current)} → ${displayPath(app.target)}${
      app.mode === 'link' ? ' (linked checkout)' : ''
    }${app.changed ? '' : ' (unchanged)'}`,
  );

  writeCliShims(nodePath, deps.homedir);
  const shims = binDir(deps.homedir);
  log(
    isOnPath(shims, deps.env)
      ? `  cli: stargate-sdd (${displayPath(shims)})`
      : `  cli: add ${displayPath(shims)} to PATH to run \`stargate-sdd\` directly`,
  );

  const detected = detectClients(deps);
  let projectHits: ProjectRegistration[];
  try {
    projectHits = findProjectRegistrations([cwd], deps);
  } catch (e) {
    throw new SetupError(e instanceof Error ? e.message : String(e));
  }
  const projectEntries = projectHits.map(describeProjectEntry);
  const home = (deps.homedir ?? os.homedir)();
  // A saved choice wins over detection defaults, so a silent `setup --yes` update keeps it (ADR-0059).
  const defaults = readSavedSetupConfig(home) ?? defaultSetupConfig(detected);
  const noRegisterMcp = Boolean(
    args.noRegisterMcp || isManagedByMrFusion(deps.env ?? process.env),
  );
  const apply = async (config: SetupConfig): Promise<string[]> => {
    try {
      const applied = applySetupConfig(config, { cwd, nodePath, noRegisterMcp }, deps);
      writeSavedSetupConfig(home, config);
      return applied;
    } catch (e) {
      if (e instanceof SetupConfigError) throw new SetupError(e.message);
      throw e;
    }
  };

  let lines: string[];
  if (args.config) {
    lines = await apply(args.config);
  } else if (args.yes) {
    lines = await apply(defaults);
  } else if (args.terminal) {
    const config = await askSetupConfig(
      defaults,
      detected,
      projectEntries,
      deps.ask ?? defaultAsk,
      log,
    );
    lines = await apply(config);
  } else if (deps.runPageFlow) {
    let applied: string[] = [];
    const repoRegistryFile = setupRepoRegistryFile(deps);
    await deps.runPageFlow({
      defaults,
      detected,
      projectEntries,
      repoRows: setupRepoRows(repoRegistryFile),
      repoRegistryFile,
      app,
      nodePath,
      noOpen: args.noOpen,
      exitAfterApply: args.exitAfterApply,
      apply: async (config) => {
        applied = await apply(config);
        return applied;
      },
      log,
    });
    lines = applied;
  } else {
    const mrfusionUrl = resolveMrFusionDeepLink('/config/stargate-sdd', {
      homedir: deps.homedir,
      env: deps.env,
    });
    if (mrfusionUrl) {
      log(`Redirecting to Alora MrFusion: ${mrfusionUrl}`);
      if (!args.noOpen) {
        (deps.openBrowser ?? openInBrowser)(mrfusionUrl);
      }
      return [`Redirected to Alora MrFusion: ${mrfusionUrl}`];
    }
    const config = await askSetupConfig(
      defaults,
      detected,
      projectEntries,
      deps.ask ?? defaultAsk,
      log,
    );
    lines = await apply(config);
  }

  if (args.textExclude.length || args.importGitignore.length) {
    try {
      lines = [
        ...lines,
        ...applyCliExclusions(args, {
          cwd,
          allowedRepos: loadRepoRegistry(setupRepoRegistryFile(deps)).map((entry) => entry.path),
        }),
      ];
    } catch (e) {
      if (e instanceof TextExcludeSetupError || e instanceof RepoRegistryError) throw new SetupError(e.message);
      throw e;
    }
  }

  for (const line of lines) log(`  ${line}`);
  log('');
  log('Done. Restart your MCP clients (VS Code: Developer: Reload Window).');
  log('Per repo / epic (optional): run `stargate-sdd init` inside the folder for discovery.json and excludes.');
  if (!lines.some((line) => line.startsWith('Folders to index') || line.startsWith('No folders to index'))) {
    log('Folders to index: `stargate-sdd repos` (or the setup page) edits ~/.stargate-sdd/repos.json.');
  }
  return lines;
}
