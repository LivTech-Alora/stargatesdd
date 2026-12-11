/**
 * `stargate-sdd base build|list|remove` (ADR-0063 Phase 2): a release-SHA
 * index cache under `~/.stargate/base-index/<repo>/<sha>/`, so a new ticket
 * clone of the same repo can seed from it (Phase 3) instead of indexing cold.
 */
import path from 'node:path';
import { loadConfig } from '../../domain/config.js';
import type { BaseCacheDeps } from '../../domain/base-cache.js';
import { createStarGateContext } from '../../infrastructure/composition.js';
import { buildBase, listBases, removeBase } from '../../infrastructure/basecache/base-cache-store.js';
import { shortRepoName } from '../../infrastructure/indexing/embedding-text.js';

export class BaseCliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BaseCliError';
  }
}

const USAGE =
  'Usage: stargate-sdd base build <repoPath> --sha <sha> [--repo-name <name>] | ' +
  'base list <repoName> | base remove <repoName> <sha>';

export type BaseCliDeps = BaseCacheDeps & {
  log?: (message: string) => void;
  cwd?: () => string;
};

function takeFlag(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  if (i === -1) return undefined;
  const value = argv[i + 1];
  if (!value || value.startsWith('-')) throw new BaseCliError(`Missing value after ${flag}. ${USAGE}`);
  return value;
}

export async function runBase(argv: string[], deps: BaseCliDeps = {}): Promise<void> {
  const log = deps.log ?? console.log;
  const [action, ...args] = argv;

  if (action === 'build') {
    const repoArg = args.find((a) => !a.startsWith('-'));
    if (!repoArg) throw new BaseCliError(`Missing repo path. ${USAGE}`);
    const repoPath = path.resolve((deps.cwd ?? process.cwd)(), repoArg);
    const sha = takeFlag(args, '--sha');
    if (!sha) throw new BaseCliError(`Missing --sha. ${USAGE}`);
    const repoName = takeFlag(args, '--repo-name') ?? shortRepoName(repoPath);

    const ctx = createStarGateContext(loadConfig());
    ctx.store.open(repoPath);
    try {
      const manifest = buildBase(
        { repoPath, sha, repoName, store: ctx.store, specialistIds: ctx.specialists.map((s) => s.id) },
        deps,
      );
      log(`Built base ${manifest.repoName}/${manifest.sha} from ${repoPath.replace(/\\/g, '/')}`);
    } finally {
      ctx.store.close(repoPath);
    }
    return;
  }

  if (action === 'list') {
    const repoName = args[0];
    if (!repoName) throw new BaseCliError(`Missing repoName. ${USAGE}`);
    const bases = listBases(repoName, deps);
    if (bases.length === 0) {
      log(`No cached bases for ${repoName}.`);
      return;
    }
    for (const b of bases) {
      log(
        `${b.sha}  index_version=${b.indexVersion}  text_decoder=${b.textDecoder}  ` +
          `built=${b.createdAt}  from=${b.sourceFolderName}`,
      );
    }
    return;
  }

  if (action === 'remove') {
    const [repoName, sha] = args;
    if (!repoName || !sha) throw new BaseCliError(`Missing repoName or sha. ${USAGE}`);
    const removed = removeBase(repoName, sha, deps);
    log(removed ? `Removed ${repoName}/${sha}.` : `No cached base at ${repoName}/${sha}.`);
    return;
  }

  throw new BaseCliError(USAGE);
}
