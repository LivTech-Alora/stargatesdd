/**
 * Repo / epic init (ADR-0057). Writes per-repo artifacts only — never MCP config
 * (that is machine `setup`):
 *
 * - `discovery.json` with relative paths when the folder has companions
 *   (a plugin `init` template, `--workspace`, `--extra-roots`). An existing
 *   contract is read, never rewritten.
 * - text-exclude seeds (`.gitignore` + plugin known-unit defaults),
 *   workspace auto-index policy, optional index-now.
 *
 * Interactive (TTY, no `--yes`) opens the repos localhost page,
 * not the ticket template. `--yes` stays non-interactive and writes ticket
 * artifacts without that page.
 */
import path from 'node:path';
import {
  writeWorkspaceAutoIndexPolicy,
  type AutoIndexPolicy,
} from '../../domain/auto-index-policy.js';
import {
  epicRootForDiscoveryFile,
  loadDiscoveryConfig,
  type DiscoveryConfig,
  type DiscoverySpecialist,
} from '../../domain/discovery-config.js';
import { defaultGitToplevel } from '../../domain/index-unit.js';
import { loadConfig } from '../../domain/config.js';
import { createStarGateContext } from '../../infrastructure/composition.js';
import {
  clampIndexConcurrency,
  defaultIndexNowConcurrency,
  mapPool,
} from '../../infrastructure/indexing/concurrency.js';
import { createIndexProgressUi } from '../../infrastructure/indexing/progress-log.js';
import { createPluginRegistry, type PluginRegistry } from '../../plugins/registry.js';
import { resolveCompanionExtraRoots } from './detect-extra-roots.js';
import {
  primaryUnitPath,
  seedDiscoveryExcludePrefixes,
  writeDiscoveryDocument,
  type GeneratedDiscoveryUnit,
} from './discovery-setup.js';
import { seedGitignoreExcludesForRoots } from './gitignore-exclude-seed.js';
import {
  formatPasteableIndexCommands,
  type IndexNowUnit,
  type InitPageConfig,
  type InitPageModel,
  type InitTemplate,
  type InitTemplateOptions,
  type InitTemplateResult,
} from './init-template.js';
import { openInBrowser, resolveMrFusionDeepLink } from './mrfusion-deeplink.js';
import { runRepoDashboard } from './repos.js';

export class InitError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'InitError';
  }
}

export type InitArgs = {
  yes: boolean;
  /** Primary repo (default: git toplevel of cwd, else cwd). */
  target: string;
  /** `.code-workspace` whose folders are the epic's companions; its folder is the epic. */
  workspaceFile?: string;
  extraRoots?: string[];
  includeWorkspaceDir?: boolean;
  autoIndex: AutoIndexPolicy;
  seedDefaults: boolean;
  forceDefaults?: boolean;
  gitignoreExclude: boolean;
  /** Plugin template id to force, `false` for none, undefined to auto-offer (ADR-0058). */
  template?: string | false;
  includeDb?: boolean;
  indexNow?: boolean;
  enableOptional?: string[];
  connectRepo?: string;
  connectLabel?: string;
  noOpen?: boolean;
};

export type IndexNowUnitResult = {
  path: string;
  key: string;
  ok: boolean;
  error?: string;
  durationMs: number;
};

export interface InitPageFlowContext {
  readonly model: InitPageModel;
  readonly apply: (config: InitPageConfig) => Promise<string[]>;
  readonly log: (message: string) => void;
}

export type InitDeps = {
  cwd?: () => string;
  isTTY?: () => boolean;
  log?: (message: string) => void;
  gitToplevel?: (dir: string) => string | undefined;
  runIndexNow?: (units: IndexNowUnit[]) => Promise<IndexNowUnitResult[]>;
  persistAutoIndex?: (policy: AutoIndexPolicy, root: string) => string;
  /** Enabled plugins (default: from `loadConfig().plugins`). */
  plugins?: PluginRegistry;
  /** Test seam for the ticket page. Default opens the localhost server. */
  runInitPage?: (ctx: InitPageFlowContext) => Promise<void>;
  homedir?: () => string;
  env?: NodeJS.ProcessEnv;
  openBrowser?: (url: string) => boolean;
};

const AUTO_INDEX_VALUES: AutoIndexPolicy[] = ['off', 'ask', 'missing-text'];

function takeValue(argv: string[], i: number, flag: string): string {
  const value = argv[i + 1];
  if (!value || value.startsWith('-')) throw new InitError(`Missing value after ${flag}.`);
  return value;
}

function splitCsv(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseInitArgs(argv: string[], deps: InitDeps = {}): InitArgs {
  const cwd = (deps.cwd ?? process.cwd)();
  let yes = false;
  let target: string | undefined;
  let workspaceFile: string | undefined;
  let extraRoots: string[] | undefined;
  let includeWorkspaceDir = false;
  let autoIndex: AutoIndexPolicy = 'ask';
  let seedDefaults: boolean | undefined;
  let forceDefaults = false;
  let gitignoreExclude = true;
  let template: string | false | undefined;
  let includeDb: boolean | undefined;
  let indexNow: boolean | undefined;
  let enableOptional: string[] | undefined;
  let connectRepo: string | undefined;
  let connectLabel: string | undefined;
  let noOpen = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    switch (arg) {
      case '--yes':
      case '-y':
        yes = true;
        break;
      case '--target':
        target = takeValue(argv, i++, arg);
        break;
      case '--workspace':
        workspaceFile = takeValue(argv, i++, arg);
        break;
      case '--extra-roots':
        extraRoots = splitCsv(takeValue(argv, i++, arg)).map((p) => path.resolve(cwd, p));
        break;
      case '--include-workspace-dir':
        includeWorkspaceDir = true;
        break;
      case '--auto-index': {
        const value = takeValue(argv, i++, arg) as AutoIndexPolicy;
        if (!AUTO_INDEX_VALUES.includes(value)) {
          throw new InitError(`Unknown --auto-index value: ${value}. Use off, ask, or missing-text.`);
        }
        autoIndex = value;
        break;
      }
      case '--seed-defaults':
        seedDefaults = true;
        break;
      case '--no-seed-defaults':
        seedDefaults = false;
        break;
      case '--force-defaults':
        forceDefaults = true;
        break;
      case '--no-gitignore-exclude':
        gitignoreExclude = false;
        break;
      case '--template':
        template = takeValue(argv, i++, arg);
        break;
      case '--no-template':
        template = false;
        break;
      case '--include-db':
        includeDb = true;
        break;
      case '--no-db':
        includeDb = false;
        break;
      case '--index-now':
        indexNow = true;
        break;
      case '--no-index-now':
        indexNow = false;
        break;
      case '--enable-optional':
        enableOptional = splitCsv(takeValue(argv, i++, arg));
        break;
      case '--connect-repo':
        connectRepo = path.resolve(cwd, takeValue(argv, i++, arg));
        break;
      case '--connect-label':
        connectLabel = takeValue(argv, i++, arg);
        break;
      case '--no-open':
        noOpen = true;
        break;
      default:
        if (arg.startsWith('-')) {
          throw new InitError(`Unknown init flag: ${arg}. MCP registration moved to \`stargate-sdd setup\`.`);
        }
        throw new InitError(`Unexpected argument: ${arg}`);
    }
  }

  const resolvedTarget = target
    ? path.resolve(cwd, target)
    : ((deps.gitToplevel ?? defaultGitToplevel)(cwd) ?? path.resolve(cwd));
  const resolvedWorkspace = workspaceFile ? path.resolve(cwd, workspaceFile) : undefined;
  return {
    yes,
    target: resolvedTarget,
    workspaceFile: resolvedWorkspace,
    extraRoots,
    includeWorkspaceDir: includeWorkspaceDir || undefined,
    autoIndex,
    seedDefaults: shouldSeedDefaults({
      seedDefaults,
      workspaceFile: resolvedWorkspace,
      extraRoots,
    }),
    forceDefaults: forceDefaults || undefined,
    gitignoreExclude,
    template,
    includeDb,
    indexNow,
    enableOptional,
    connectRepo,
    connectLabel,
    ...(noOpen ? { noOpen: true } : {}),
  };
}

function displayPath(p: string): string {
  return p.replace(/\\/g, '/');
}

/** Epic folder for a generated contract: the `.code-workspace` folder, else the primary repo. */
export function epicRootFor(args: Pick<InitArgs, 'workspaceFile' | 'target'>): string {
  return args.workspaceFile ? path.dirname(args.workspaceFile) : args.target;
}

/**
 * Whether init seeds plugin known-unit defaults. ON with `--workspace` or
 * `--extra-roots`; otherwise only with `--seed-defaults`.
 */
export function shouldSeedDefaults(opts: {
  seedDefaults?: boolean;
  workspaceFile?: string;
  extraRoots?: string[];
}): boolean {
  if (opts.seedDefaults !== undefined) return opts.seedDefaults;
  return Boolean(opts.workspaceFile) || Boolean(opts.extraRoots?.length);
}

/** Index-now units for an existing contract: the contract's own units and specialists. */
export function indexNowUnitsFromDiscovery(
  config: DiscoveryConfig,
  opts: { includeDb?: boolean } = {},
): IndexNowUnit[] {
  return config.units.map((u) => ({
    path: path.resolve(u.path),
    key: u.id,
    specialistIds: opts.includeDb === false ? u.specialists.filter((s) => s !== 'db') : [...u.specialists],
    ...(u.codeProfile ? { codeProfile: u.codeProfile } : {}),
  }));
}

/** Template to run: forced by `--template`, else the first enabled one that offers itself. */
function pickInitTemplate(
  args: Pick<InitArgs, 'template' | 'target' | 'workspaceFile'>,
  plugins: PluginRegistry,
): InitTemplate | undefined {
  if (args.template === false) return undefined;
  const templates = plugins.initTemplates();
  if (typeof args.template === 'string') {
    const forced = templates.find((t) => t.id === args.template);
    if (!forced) {
      const ids = templates.map((t) => t.id).join(', ') || 'none';
      throw new InitError(
        `init template '${args.template}' is not available (enabled templates: ${ids}). ` +
          `If it ships as a plugin, run: stargate-sdd plugins enable ${args.template}`,
      );
    }
    return forced;
  }
  return templates.find((t) => t.shouldOffer({ target: args.target, workspaceFile: args.workspaceFile }));
}

/** Units for a generated discovery.json from a generic primary + companions. */
export function unitsFromCompanions(
  target: string,
  companions: string[],
  folderProfile: (repoRoot: string) => string | undefined = () => undefined,
): GeneratedDiscoveryUnit[] {
  const used = new Set<string>();
  const idFor = (p: string) => {
    const base = path.basename(path.resolve(p)) || 'repo';
    let id = base;
    for (let n = 2; used.has(id.toLowerCase()); n++) id = `${base}-${n}`;
    used.add(id.toLowerCase());
    return id;
  };
  return [target, ...companions].map((p) => {
    const codeProfile = folderProfile(p);
    return {
      id: idFor(p),
      path: path.resolve(p),
      specialists: ['code', 'text'] as DiscoverySpecialist[],
      ...(codeProfile ? { codeProfile } : {}),
    };
  });
}

/**
 * Index-now runner (ADR-0050): progress heartbeat, cheap-first via the
 * orchestrator, cross-root concurrency, per-unit OK/fail summary. The code
 * profile resolves per repo from location (ADR-0057).
 */
export async function defaultRunIndexNow(
  units: IndexNowUnit[],
  opts: { concurrency?: number; log?: (message: string) => void } = {},
): Promise<IndexNowUnitResult[]> {
  const log = opts.log ?? console.log;
  const concurrency = clampIndexConcurrency(
    opts.concurrency ?? defaultIndexNowConcurrency(units.length),
  );
  const progressUi = createIndexProgressUi({
    overwrite: concurrency === 1 && Boolean(process.stderr.isTTY),
  });
  const ctx = createStarGateContext(loadConfig());
  const results = await mapPool(units, concurrency, async (unit) => {
    const started = Date.now();
    try {
      console.error(`[StarGate index] unit=${unit.key} path=${displayPath(unit.path)} start`);
      await ctx.index.execute(unit.path, {
        repos: [unit.path],
        ...(unit.specialistIds?.length ? { specialistIds: unit.specialistIds } : {}),
        onProgress: progressUi.onProgress,
        concurrency: 1,
      });
      const durationMs = Date.now() - started;
      console.error(`[StarGate index] unit=${unit.key} OK (${durationMs}ms)`);
      return { path: unit.path, key: unit.key, ok: true, durationMs } satisfies IndexNowUnitResult;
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
    log(
      r.ok
        ? `  OK   ${r.key}  ${displayPath(r.path)}  (${r.durationMs}ms)`
        : `  FAIL ${r.key}  ${displayPath(r.path)}  — ${r.error ?? 'unknown'} (${r.durationMs}ms)`,
    );
  }
  return results;
}

export async function runInit(argv: string[], deps: InitDeps = {}): Promise<string[]> {
  const log = deps.log ?? console.log;
  const args = parseInitArgs(argv, deps);
  const isTTY = deps.isTTY?.() ?? Boolean(process.stdin.isTTY);
  const interactive = !args.yes && isTTY;

  if (interactive && !deps.runInitPage) {
    const mrfusionUrl = resolveMrFusionDeepLink('/projects/new', {
      homedir: deps.homedir,
      env: deps.env,
    });
    if (mrfusionUrl) {
      log(`Redirecting to Alora MrFusion: ${mrfusionUrl}`);
      if (!args.noOpen) {
        (deps.openBrowser ?? openInBrowser)(mrfusionUrl);
      }
      return [];
    }
    await runRepoDashboard({
      log,
      cwd: deps.cwd,
      isTTY: () => true,
      homedir: deps.homedir,
      env: deps.env,
      openBrowser: deps.openBrowser,
      noOpen: args.noOpen,
    });
    return [];
  }

  log('StarGate-SDD init — repo / epic artifacts (no MCP config; see `setup`)');
  log(`  primary: ${displayPath(args.target)}`);

  const plugins = deps.plugins ?? createPluginRegistry(loadConfig().plugins);

  // 1. Existing contract wins; it is generator-owned and never rewritten here.
  const lookupFrom = args.workspaceFile ? path.dirname(args.workspaceFile) : args.target;
  const existing = loadDiscoveryConfig({ cwd: lookupFrom });

  const finish = async (pageConfig?: InitPageConfig): Promise<string[]> => {
  const written: string[] = [];
  let discovery: DiscoveryConfig | undefined;
  let templated: InitTemplateResult | undefined;
  let discoveryPath: string | undefined;

  if (existing.status === 'resolved') {
    discovery = existing.config;
    discoveryPath = existing.path;
    log(`  discovery.json: ${existing.path} (existing contract)`);
  } else {
    const template = pickInitTemplate(args, plugins);
    if (template) {
      try {
        templated = await template.run({
          target: args.target,
          workspaceFile: args.workspaceFile,
          explicitExtraRoots: args.extraRoots,
          yes: pageConfig === undefined,
          includeDb: args.includeDb,
          indexNow: args.indexNow,
          enableOptional: args.enableOptional,
          connectRepo: args.connectRepo,
          connectLabel: args.connectLabel,
          autoIndex: args.autoIndex,
          ...(pageConfig ? { page: pageConfig } : {}),
          log,
        });
      } catch (e) {
        throw new InitError(e instanceof Error ? e.message : String(e));
      }
      if (!templated) log(`  ${template.id} template skipped — generic flow.`);
    }
  }

  // 2. Generate the contract when the folder has companions.
  if (!discovery) {
    const epicRoot = epicRootFor({
      workspaceFile: args.workspaceFile,
      target: templated?.primaryPath ?? args.target,
    });
    const units =
      templated?.units ??
      unitsFromCompanions(
        args.target,
        resolveCompanionExtraRoots({
          target: args.target,
          explicitExtraRoots: args.extraRoots,
          workspaceFile: args.workspaceFile,
          includeWorkspaceDir: args.includeWorkspaceDir,
        }),
        (p) => plugins.folderProfile(p),
      );
    // A single unit needs a contract only when its folder does not imply its profile.
    if (units.length > 1 || units.some((u) => u.codeProfile && u.codeProfile !== plugins.folderProfile(u.path))) {
      discoveryPath = writeDiscoveryDocument(epicRoot, units);
      written.push(discoveryPath);
      log(`Wrote ${displayPath(discoveryPath)} (${units.length} unit(s), paths relative to ${displayPath(epicRoot)})`);
      const reloaded = loadDiscoveryConfig({ cwd: epicRoot });
      if (reloaded.status === 'resolved') discovery = reloaded.config;
    } else {
      log('  single repo — no discovery.json needed (the git repo is the index unit)');
    }
  }

  const primary =
    existing.status === 'resolved' && discovery
      ? primaryUnitPath(discovery, args.target)
      : (templated?.primaryPath ?? args.target);
  const roots = discovery ? discovery.units.map((u) => path.resolve(u.path)) : [primary];

  // 3. Derived per-repo artifacts.
  if (existing.status === 'resolved' && discovery) {
    for (const r of seedDiscoveryExcludePrefixes(discovery, { force: args.forceDefaults, log })) {
      if (r.file && r.action === 'seeded') written.push(r.file);
    }
  } else if (templated) {
    written.push(...templated.writeArtifacts({ roots, forceDefaults: args.forceDefaults, log }));
  } else if (args.seedDefaults) {
    for (const template of plugins.initTemplates()) {
      written.push(...(template.seedDefaults?.(roots, { force: args.forceDefaults, log }) ?? []));
    }
  }
  if (args.gitignoreExclude) {
    for (const r of seedGitignoreExcludesForRoots(roots, { log })) {
      if (r.file && (r.action === 'seeded' || r.action === 'merged')) written.push(r.file);
    }
  }

  const policyRoot = epicRootFor({ workspaceFile: args.workspaceFile, target: primary });
  const autoIndex = templated?.autoIndex ?? pageConfig?.autoIndex ?? args.autoIndex;
  const policyPath = (
    deps.persistAutoIndex ?? ((p: AutoIndexPolicy, root: string) => writeWorkspaceAutoIndexPolicy(root, p))
  )(autoIndex, policyRoot);
  log(`Wrote auto-index policy (${autoIndex}): ${displayPath(policyPath)}`);
  written.push(policyPath);

  // 4. Optional index-now.
  const indexNow = templated ? templated.indexNow : pageConfig ? pageConfig.indexNow : args.indexNow === true;
  if (indexNow) {
    const units: IndexNowUnit[] =
      templated?.indexNowUnits ??
      (discovery
        ? indexNowUnitsFromDiscovery(discovery, { includeDb: args.includeDb })
        : roots.map((p) => ({ path: p, key: path.basename(p) })));
    log('');
    log('Index now — running index (cheap-first specialists; stderr progress)…');
    const run = deps.runIndexNow ?? ((u: IndexNowUnit[]) => defaultRunIndexNow(u, { log }));
    try {
      const results = await run(units);
      const failed = results.filter((r) => !r.ok);
      if (failed.length > 0) {
        log('Pasteable retry commands:');
        for (const line of formatPasteableIndexCommands(
          units.filter((u) => failed.some((f) => f.key === u.key || f.path === u.path)),
        )) {
          log(line);
        }
      }
    } catch (e) {
      log(`Index now — failed (${e instanceof Error ? e.message : String(e)}).`);
      log('Pasteable retry commands:');
      for (const line of formatPasteableIndexCommands(units)) log(line);
    }
  }

  log('');
  log('Next: open this folder in your MCP client — StarGate resolves it from location.');
  if (discoveryPath) {
    log(`  index units come from ${displayPath(discoveryPath)} (epic ${displayPath(epicRootForDiscoveryFile(discoveryPath))})`);
  }
  if (!indexNow) log('  index: stargate-sdd index (from this folder), or stargate_index in the MCP client');
  return written;
  };

  if (!interactive) return finish();

  const model = buildInitPageModel(
    args,
    plugins,
    existing.status === 'resolved' ? existing.path : undefined,
    log,
  );
  let written: string[] = [];
  if (deps.runInitPage) {
    await deps.runInitPage({
      model,
      log,
      apply: async (config) => {
        written = await finish(config);
        return written.map((file) => displayPath(file));
      },
    });
  }
  return written;
}

function templateOptions(args: InitArgs, log: (message: string) => void): InitTemplateOptions {
  return {
    target: args.target,
    workspaceFile: args.workspaceFile,
    explicitExtraRoots: args.extraRoots,
    yes: args.yes,
    includeDb: args.includeDb,
    indexNow: args.indexNow,
    enableOptional: args.enableOptional,
    connectRepo: args.connectRepo,
    connectLabel: args.connectLabel,
    autoIndex: args.autoIndex,
    log,
  };
}

function genericInitPageModel(args: InitArgs, notice?: string): InitPageModel {
  return {
    templateOffered: false,
    ...(notice ? { notice } : {}),
    rows: [],
    includeDb: false,
    includeDbDetected: false,
    indexNow: args.indexNow === true,
    autoIndex: args.autoIndex,
    connectEnabled: false,
    connectPath: '',
    connectLabel: '',
    classicSticky: false,
  };
}

function buildInitPageModel(
  args: InitArgs,
  plugins: PluginRegistry,
  existingPath: string | undefined,
  log: (message: string) => void,
): InitPageModel {
  if (existingPath) {
    return genericInitPageModel(
      args,
      `Existing discovery.json is kept (${displayPath(existingPath)}). This page sets the auto-index policy and index-now only.`,
    );
  }
  const template = pickInitTemplate(args, plugins);
  if (template?.pageModel) return template.pageModel(templateOptions(args, log));
  return genericInitPageModel(
    args,
    'No product template for this folder. Apply sets the auto-index policy and index-now.',
  );
}
