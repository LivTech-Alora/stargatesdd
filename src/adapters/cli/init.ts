/**
 * Repo / epic init (ADR-0057). Writes per-repo artifacts only — never MCP config
 * (that is machine `setup`):
 *
 * - `discovery.json` with relative paths when the folder has companions
 *   (Alora product template, `--workspace`, `--extra-roots`). An existing
 *   contract is read, never rewritten.
 * - mounts, text-exclude seeds (`.gitignore` + known Alora stubs),
 *   workspace auto-index policy, optional index-now.
 */
import path from 'node:path';
import readline from 'node:readline';
import {
  writeWorkspaceAutoIndexPolicy,
  type AutoIndexPolicy,
} from '../../domain/auto-index-policy.js';
import { defaultCodeProfileForFolder } from '../../domain/code-profile.js';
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
import { seedAloraDefaultsForRoots, shouldSeedAloraDefaults } from './alora-defaults.js';
import {
  ALORA_PRIMARY_KEY,
  buildIndexNowUnits,
  formatPasteableIndexCommands,
  runAloraProductTemplateFlow,
  shouldOfferAloraTemplate,
  writeAloraClassicMountsJson,
  type AloraIndexNowUnit,
  type AloraTemplateSelection,
} from './alora-product-template.js';
import { resolveCompanionExtraRoots } from './detect-extra-roots.js';
import {
  seedDiscoveryExcludePrefixes,
  selectionFromDiscoveryConfig,
  writeDiscoveryDocument,
  writeDiscoveryMountsJson,
  type GeneratedDiscoveryUnit,
} from './discovery-setup.js';
import { seedGitignoreExcludesForRoots } from './gitignore-exclude-seed.js';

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
  aloraTemplate?: boolean;
  includeDb?: boolean;
  indexNow?: boolean;
  mounts?: boolean;
  classicSticky?: boolean;
  enableOptional?: string[];
  connectRepo?: string;
  connectLabel?: string;
};

export type IndexNowUnitResult = {
  path: string;
  key: string;
  ok: boolean;
  error?: string;
  durationMs: number;
};

export type InitDeps = {
  cwd?: () => string;
  isTTY?: () => boolean;
  ask?: (prompt: string) => Promise<string>;
  log?: (message: string) => void;
  gitToplevel?: (dir: string) => string | undefined;
  runIndexNow?: (units: AloraIndexNowUnit[]) => Promise<IndexNowUnitResult[]>;
  persistAutoIndex?: (policy: AutoIndexPolicy, root: string) => string;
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
  let aloraTemplate: boolean | undefined;
  let includeDb: boolean | undefined;
  let indexNow: boolean | undefined;
  let mounts: boolean | undefined;
  let classicSticky = false;
  let enableOptional: string[] | undefined;
  let connectRepo: string | undefined;
  let connectLabel: string | undefined;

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
      case '--alora-template':
        aloraTemplate = true;
        break;
      case '--no-alora-template':
        aloraTemplate = false;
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
      case '--mounts':
        mounts = true;
        break;
      case '--no-mounts':
        mounts = false;
        break;
      case '--classic-sticky':
        classicSticky = true;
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
    seedDefaults: shouldSeedAloraDefaults({
      seedDefaults,
      workspaceFile: resolvedWorkspace,
      extraRoots,
    }),
    forceDefaults: forceDefaults || undefined,
    gitignoreExclude,
    aloraTemplate,
    includeDb,
    indexNow,
    mounts,
    classicSticky: classicSticky || undefined,
    enableOptional,
    connectRepo,
    connectLabel,
  };
}

async function defaultAsk(prompt: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise<string>((resolve) => rl.question(prompt, resolve));
  } finally {
    rl.close();
  }
}

function displayPath(p: string): string {
  return p.replace(/\\/g, '/');
}

/** Epic folder for a generated contract: the `.code-workspace` folder, else the primary repo. */
export function epicRootFor(args: Pick<InitArgs, 'workspaceFile' | 'target'>): string {
  return args.workspaceFile ? path.dirname(args.workspaceFile) : args.target;
}

/** Units for a generated discovery.json from an Alora template selection. */
export function unitsFromTemplateSelection(selection: AloraTemplateSelection): GeneratedDiscoveryUnit[] {
  const units: GeneratedDiscoveryUnit[] = [
    {
      id: ALORA_PRIMARY_KEY,
      path: selection.primaryPath,
      specialists: ['code', 'text'],
      codeProfile: 'alora',
    },
  ];
  for (const unit of buildIndexNowUnits(selection).slice(1)) {
    const specialists = (unit.specialistIds ?? ['code', 'text']) as DiscoverySpecialist[];
    units.push({ id: unit.key, path: unit.path, specialists });
  }
  return units;
}

/** Units for a generated discovery.json from a generic primary + companions. */
export function unitsFromCompanions(target: string, companions: string[]): GeneratedDiscoveryUnit[] {
  const used = new Set<string>();
  const idFor = (p: string) => {
    const base = path.basename(path.resolve(p)) || 'repo';
    let id = base;
    for (let n = 2; used.has(id.toLowerCase()); n++) id = `${base}-${n}`;
    used.add(id.toLowerCase());
    return id;
  };
  return [target, ...companions].map((p) => {
    const codeProfile = defaultCodeProfileForFolder(p);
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
  units: AloraIndexNowUnit[],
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
  const ask = interactive ? (deps.ask ?? defaultAsk) : undefined;
  const written: string[] = [];

  log('StarGate-SDD init — repo / epic artifacts (no MCP config; see `setup`)');
  log(`  primary: ${displayPath(args.target)}`);

  // 1. Existing contract wins; it is generator-owned and never rewritten here.
  const lookupFrom = args.workspaceFile ? path.dirname(args.workspaceFile) : args.target;
  const existing = loadDiscoveryConfig({ cwd: lookupFrom });
  let discovery: DiscoveryConfig | undefined;
  let selection: AloraTemplateSelection | undefined;
  let discoveryPath: string | undefined;

  if (existing.status === 'resolved') {
    discovery = existing.config;
    discoveryPath = existing.path;
    log(`  discovery.json: ${existing.path} (existing contract)`);
    selection = selectionFromDiscoveryConfig(discovery, {
      target: args.target,
      includeDb: args.includeDb,
      indexNow: args.indexNow,
      autoIndex: args.autoIndex,
      // The MCP watcher is always on (STARGATE_WATCH=0 in the client env disables it).
      watchEnabled: true,
    });
  } else if (
    shouldOfferAloraTemplate({
      target: args.target,
      workspaceFile: args.workspaceFile,
      force: args.aloraTemplate,
    })
  ) {
    log('  Alora product template (ADR-0048)');
    try {
      const picked = await runAloraProductTemplateFlow({
        target: args.target,
        workspaceFile: args.workspaceFile,
        explicitExtraRoots: args.extraRoots,
        yes: !interactive,
        includeDb: args.includeDb,
        indexNow: args.indexNow,
        mounts: args.mounts,
        classicSticky: args.classicSticky,
        enableOptional: args.enableOptional,
        connectRepo: args.connectRepo,
        connectLabel: args.connectLabel,
        autoIndex: args.autoIndex,
        watchEnabled: true,
        ask,
        log,
      });
      if (picked.usedTemplate) selection = picked;
      else log('  Custom / non-Alora init — generic flow.');
    } catch (e) {
      throw new InitError(e instanceof Error ? e.message : String(e));
    }
  }

  // 2. Generate the contract when the folder has companions.
  if (!discovery) {
    const epicRoot = epicRootFor({
      workspaceFile: args.workspaceFile,
      target: selection?.primaryPath ?? args.target,
    });
    const units = selection
      ? unitsFromTemplateSelection(selection)
      : unitsFromCompanions(
          args.target,
          resolveCompanionExtraRoots({
            target: args.target,
            explicitExtraRoots: args.extraRoots,
            workspaceFile: args.workspaceFile,
            includeWorkspaceDir: args.includeWorkspaceDir,
          }),
        );
    if (units.length > 1 || units.some((u) => u.codeProfile && !defaultCodeProfileForFolder(u.path))) {
      discoveryPath = writeDiscoveryDocument(epicRoot, units);
      written.push(discoveryPath);
      log(`Wrote ${displayPath(discoveryPath)} (${units.length} unit(s), paths relative to ${displayPath(epicRoot)})`);
      const reloaded = loadDiscoveryConfig({ cwd: epicRoot });
      if (reloaded.status === 'resolved') discovery = reloaded.config;
    } else {
      log('  single repo — no discovery.json needed (the git repo is the index unit)');
    }
  }

  const primary = selection?.primaryPath ?? args.target;
  const roots = discovery ? discovery.units.map((u) => path.resolve(u.path)) : [primary];

  // 3. Derived per-repo artifacts.
  if (existing.status === 'resolved' && discovery) {
    for (const r of seedDiscoveryExcludePrefixes(discovery, { force: args.forceDefaults, log })) {
      if (r.file && r.action === 'seeded') written.push(r.file);
    }
    for (const file of writeDiscoveryMountsJson(discovery)) {
      log(`Wrote mounts: ${displayPath(file)}`);
      written.push(file);
    }
  } else {
    if (args.seedDefaults || selection) {
      for (const r of seedAloraDefaultsForRoots(roots, { force: args.forceDefaults, log })) {
        if (r.file && (r.action === 'seeded' || r.action === 'overwritten')) written.push(r.file);
      }
    }
    if (selection?.mounts.enabled) {
      const mountsFile = writeAloraClassicMountsJson(primary, selection.mounts);
      if (mountsFile) {
        log(`Wrote mounts: ${displayPath(mountsFile)}`);
        written.push(mountsFile);
      }
    }
  }
  if (args.gitignoreExclude) {
    for (const r of seedGitignoreExcludesForRoots(roots, { log })) {
      if (r.file && (r.action === 'seeded' || r.action === 'merged')) written.push(r.file);
    }
  }

  const policyRoot = epicRootFor({ workspaceFile: args.workspaceFile, target: primary });
  const autoIndex = selection?.autoIndex ?? args.autoIndex;
  const policyPath = (
    deps.persistAutoIndex ?? ((p: AutoIndexPolicy, root: string) => writeWorkspaceAutoIndexPolicy(root, p))
  )(autoIndex, policyRoot);
  log(`Wrote auto-index policy (${autoIndex}): ${displayPath(policyPath)}`);
  written.push(policyPath);

  // 4. Optional index-now.
  const indexNow = selection?.indexNow ?? args.indexNow === true;
  if (indexNow) {
    const units: AloraIndexNowUnit[] = selection
      ? buildIndexNowUnits(selection)
      : roots.map((p) => ({ path: p, key: path.basename(p) }));
    log('');
    log('Index now — running index (cheap-first specialists; stderr progress)…');
    const run = deps.runIndexNow ?? ((u: AloraIndexNowUnit[]) => defaultRunIndexNow(u, { log }));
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
}
