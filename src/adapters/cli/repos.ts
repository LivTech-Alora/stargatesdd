/**
 * Machine repo page and non-interactive registry commands.
 * Interactive `repos` opens a localhost HTML page.
 * Writes `~/.stargate-sdd/repos.json` only. Not a ticket `discovery.json`.
 * Does not write MCP config or mounts.json, and does not delete index databases.
 * Does not change how MCP chooses roots.
 */
import {
  addRepoEntries,
  canonicalRepoPath,
  commitRepoPageRows,
  formatRepoListLine,
  initialRepoPageRows,
  loadRepoRegistry,
  parseRepoKind,
  removeRepoEntries,
  repoRegistryPath,
  saveRepoRegistry,
  type RepoKind,
  type RepoPageRow,
  RepoRegistryError,
} from '../../domain/repo-registry.js';
import { type RepoPageRowInput, startReposPageServer } from './repos-page.js';
import { openInBrowser } from './setup-page.js';

export class ReposError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'ReposError';
  }
}

export interface RepoPageResult {
  readonly saved: boolean;
  readonly rows: readonly RepoPageRowInput[];
}

export interface ReposDeps {
  cwd?: () => string;
  isTTY?: () => boolean;
  log?: (message: string) => void;
  registryFile?: string;
  platform?: NodeJS.Platform;
  /** Tests inject this. The default serves the localhost page and must not run under npm test. */
  runPage?: (rows: readonly RepoPageRow[]) => Promise<RepoPageResult>;
  openBrowser?: (url: string) => boolean;
}

export interface RepoAddFlag {
  readonly kind: RepoKind;
  readonly path: string;
}

function takeValue(argv: string[], i: number, flag: string): string {
  const value = argv[i + 1];
  if (!value || value.startsWith('-')) throw new ReposError(`Missing value after ${flag}.`);
  return value;
}

/** Pairs of `--kind` then `--path`. Both flags repeat for another clone. */
export function parseRepoAddArgs(argv: string[]): RepoAddFlag[] {
  const adds: RepoAddFlag[] = [];
  let pending: RepoKind | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--kind') {
      if (pending) throw new ReposError('--kind requires --path before the next --kind.');
      pending = parseRepoKind(takeValue(argv, i, arg));
      i += 1;
      continue;
    }
    if (arg === '--path') {
      if (!pending) throw new ReposError('--path requires a preceding --kind.');
      adds.push({ kind: pending, path: takeValue(argv, i, arg) });
      pending = undefined;
      i += 1;
      continue;
    }
    throw new ReposError(`Unknown repos add flag: ${arg}`);
  }
  if (pending) throw new ReposError('--kind requires --path.');
  if (adds.length === 0) throw new ReposError('repos add requires --kind and --path.');
  return adds;
}

export function parseRepoRemoveArgs(argv: string[]): string[] {
  const paths: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg !== '--path') throw new ReposError(`Unknown repos remove flag: ${arg}. Use --path.`);
    paths.push(takeValue(argv, i, arg));
    i += 1;
  }
  if (paths.length === 0) throw new ReposError('repos remove requires --path.');
  return paths;
}

function registryFileOf(deps: ReposDeps): string {
  return deps.registryFile ?? repoRegistryPath();
}

function displayPath(p: string): string {
  return p.replace(/\\/g, '/');
}

export async function runRepoDashboard(deps: ReposDeps = {}): Promise<void> {
  const log = deps.log ?? console.log;
  const registryFile = registryFileOf(deps);
  const cwd = (deps.cwd ?? process.cwd)();
  const platform = deps.platform ?? process.platform;
  const saved = loadRepoRegistry(registryFile);
  const rows = initialRepoPageRows(saved);
  log('StarGate repos — type a path and Save.');
  log(`  registry: ${displayPath(registryFile)}`);
  log('  Not a ticket discovery.json. No MCP config. No mounts.json.');
  log('  Opening a folder still uses discovery.json. This page only remembers the machine list.');

  if (deps.runPage) {
    const result = await deps.runPage(rows);
    if (!result.saved) {
      log('Repos page closed without Save.');
      return;
    }
    const entries = commitRepoPageRows(result.rows, cwd, registryFile, platform);
    log(`Wrote ${displayPath(registryFile)} (${entries.length} repo(s)).`);
    log('Did not write MCP config, mounts.json, or discovery.json.');
    return;
  }

  const page = await startReposPageServer(
    { rows, platform, registryLabel: displayPath(registryFile) },
    async (posted) => {
      const entries = commitRepoPageRows(posted, cwd, registryFile, platform);
      const lines = [
        `Wrote ${displayPath(registryFile)} (${entries.length} repo(s)).`,
        'Did not write MCP config, mounts.json, or discovery.json.',
      ];
      for (const line of lines) log(line);
      return lines;
    },
  );
  log(`  page: ${page.url}`);
  const open = deps.openBrowser ?? openInBrowser;
  if (!open(page.url)) log('  Open the page URL in a browser.');
  log('  Waiting for Save in the browser. Ctrl+C cancels.');
  try {
    await page.done;
  } catch (e) {
    if (e instanceof ReposError) throw e;
    throw new ReposError(e instanceof Error ? e.message : String(e));
  }
}

export async function runRepos(argv: string[], deps: ReposDeps = {}): Promise<void> {
  try {
    await runReposCommand(argv, deps);
  } catch (e) {
    if (e instanceof ReposError) throw e;
    if (e instanceof RepoRegistryError) throw new ReposError(e.message);
    throw e;
  }
}

async function runReposCommand(argv: string[], deps: ReposDeps): Promise<void> {
  const log = deps.log ?? console.log;
  const cwd = (deps.cwd ?? process.cwd)();
  const registryFile = registryFileOf(deps);
  const [sub, ...rest] = argv;

  if (sub === 'list') {
    if (rest.length > 0) throw new ReposError('repos list takes no arguments.');
    const entries = loadRepoRegistry(registryFile);
    if (entries.length === 0) {
      log(`No repos in ${displayPath(registryFile)}`);
      return;
    }
    for (const entry of entries) log(formatRepoListLine(entry));
    return;
  }

  if (sub === 'add') {
    const adds = parseRepoAddArgs(rest);
    const before = loadRepoRegistry(registryFile);
    const beforeKeys = new Set(before.map((entry) => entry.path.toLowerCase()));
    const next = addRepoEntries(before, adds, cwd);
    saveRepoRegistry(registryFile, next);
    for (const add of adds) {
      const abs = canonicalRepoPath(add.path, cwd);
      const verb = beforeKeys.has(abs.toLowerCase()) ? 'Updated' : 'Added';
      log(`${verb} ${add.kind}  ${abs}`);
    }
    log(`Wrote ${displayPath(registryFile)}`);
    return;
  }

  if (sub === 'remove') {
    const paths = parseRepoRemoveArgs(rest);
    const before = loadRepoRegistry(registryFile);
    const result = removeRepoEntries(before, paths, cwd);
    if (result.missing.length > 0) {
      throw new ReposError(`No registry entry for ${result.missing.join(', ')}`);
    }
    saveRepoRegistry(registryFile, result.entries);
    for (const removed of result.removed) log(`Removed ${removed}`);
    log(`Wrote ${displayPath(registryFile)}`);
    log('Index databases were left on disk.');
    return;
  }

  if (sub !== undefined) throw new ReposError(`Unknown repos command: ${sub}`);

  const isTTY = deps.isTTY?.() ?? Boolean(process.stdin.isTTY);
  if (!isTTY) {
    throw new ReposError(
      'No terminal for the repos page. Use `repos list`, `repos add --kind <kind> --path <path>`, or `repos remove --path <path>`.',
    );
  }
  await runRepoDashboard(deps);
}
