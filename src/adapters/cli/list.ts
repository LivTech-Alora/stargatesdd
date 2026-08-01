import fs from 'node:fs';
import { indexDbPath } from '../../domain/config.js';
import type { StarGateContext } from '../../infrastructure/composition.js';
import { resolveRepoPath, toPosix } from '../../infrastructure/utils.js';
import { resolveSearchRepo } from '../../application/resolve-repo.js';

export class CliListError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'CliListError';
  }
}

export type ListKind = 'files' | 'artifacts' | 'text';

export type CliListArgs = {
  repoPath?: string;
  kind: ListKind;
  limit: number;
  offset: number;
  prefix?: string;
  json: boolean;
};

export const LIST_DEFAULT_LIMIT = 100;
export const LIST_HARD_CAP = 5000;

/**
 * Parse `stargate-sdd list [repoPath]` flags.
 */
export function parseCliListArgs(argv: string[]): CliListArgs {
  let repoPath: string | undefined;
  let kind: ListKind = 'files';
  let limit = LIST_DEFAULT_LIMIT;
  let offset = 0;
  let prefix: string | undefined;
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--kind') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliListError('Missing value after --kind (files|artifacts|text).');
      }
      if (value !== 'files' && value !== 'artifacts' && value !== 'text') {
        throw new CliListError(`Unknown --kind: ${value}. Use files, artifacts, or text.`);
      }
      kind = value;
      continue;
    }
    if (arg === '--limit') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliListError('Missing value after --limit.');
      }
      const n = Number(value);
      if (!Number.isFinite(n) || n < 1) {
        throw new CliListError(`Invalid --limit: ${value}`);
      }
      limit = Math.min(Math.floor(n), LIST_HARD_CAP);
      continue;
    }
    if (arg === '--offset') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliListError('Missing value after --offset.');
      }
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0) {
        throw new CliListError(`Invalid --offset: ${value}`);
      }
      offset = Math.floor(n);
      continue;
    }
    if (arg === '--prefix') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliListError('Missing value after --prefix.');
      }
      prefix = value;
      continue;
    }
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new CliListError(`Unknown list flag: ${arg}`);
    }
    if (!repoPath) {
      repoPath = arg;
      continue;
    }
    throw new CliListError(`Unexpected argument: ${arg}`);
  }

  return { repoPath, kind, limit, offset, prefix, json };
}

export type ListResult = {
  repo: string;
  kind: ListKind;
  total: number;
  offset: number;
  limit: number;
  prefix?: string;
  items: Array<Record<string, string | number | null>>;
};

export function formatListText(result: ListResult): string {
  const { total, offset, limit, items, repo, kind } = result;
  if (total === 0) {
    const lines = [
      `Indexed ${kind} in ${toPosix(repo)} (showing 0 of 0)`,
      '(empty)',
    ];
    return lines.join('\n');
  }
  const from = offset + 1;
  const to = Math.min(offset + items.length, total);
  const header = `Indexed ${kind} in ${toPosix(repo)} (showing ${from}–${to} of ${total})`;
  const body = items.map((row) => {
    if (kind === 'artifacts') {
      return `  ${row.path}\t${row.name}\t${row.type}\t${row.source}`;
    }
    if (kind === 'text') {
      return `  ${row.path}\t${row.size ?? ''}`;
    }
    return `  ${row.path}\t${row.specialist ?? ''}`;
  });
  return [header, ...body].join('\n');
}

/**
 * Resolve which repo to list: explicit path, else first discover unit.
 */
export function resolveListRepoPath(
  discovered: Array<{ path: string; hasIndex: boolean }>,
  repoPath?: string,
): { ok: true; repoPath: string; hasIndex: boolean } | { ok: false; message: string } {
  if (repoPath) {
    const resolved = resolveSearchRepo(discovered, repoPath);
    if (!resolved.ok) {
      // Allow a direct path when sqlite already exists (operator pasted absolute root).
      const abs = resolveRepoPath(repoPath);
      if (fs.existsSync(indexDbPath(abs))) {
        return { ok: true, repoPath: abs, hasIndex: true };
      }
      return { ok: false, message: resolved.message };
    }
    const match = discovered.find(
      (d) => resolveRepoPath(d.path).toLowerCase() === resolved.repoPath.toLowerCase(),
    );
    return {
      ok: true,
      repoPath: resolved.repoPath,
      hasIndex: match?.hasIndex ?? fs.existsSync(indexDbPath(resolved.repoPath)),
    };
  }

  if (discovered.length === 0) {
    return {
      ok: false,
      message:
        'No repositories discovered. Pass a repo path or set STARGATE_WORKSPACE_ROOT / open a workspace root.',
    };
  }

  const first = discovered[0]!;
  return {
    ok: true,
    repoPath: resolveRepoPath(first.path),
    hasIndex: first.hasIndex,
  };
}

export function runCliList(
  argv: string[],
  ctx: StarGateContext,
  workspaceRoot: string,
  extraRoots: string[] = [],
  deps: { log?: (msg: string) => void; error?: (msg: string) => void } = {},
): ListResult {
  const log = deps.log ?? ((m) => console.log(m));
  const args = parseCliListArgs(argv);
  const discovered = ctx.discover.execute(workspaceRoot, extraRoots);
  const resolved = resolveListRepoPath(discovered, args.repoPath);
  if (!resolved.ok) {
    throw new CliListError(resolved.message);
  }

  if (!resolved.hasIndex) {
    throw new CliListError(
      `No index found for ${toPosix(resolved.repoPath)}. Run: npm run cli -- index "${resolved.repoPath}"`,
    );
  }

  ctx.store.open(resolved.repoPath);
  const { total, items } = ctx.store.listIndexed(resolved.repoPath, {
    kind: args.kind,
    limit: args.limit,
    offset: args.offset,
    prefix: args.prefix,
  });

  const result: ListResult = {
    repo: toPosix(resolved.repoPath),
    kind: args.kind,
    total,
    offset: args.offset,
    limit: args.limit,
    ...(args.prefix !== undefined ? { prefix: toPosix(args.prefix) } : {}),
    items,
  };

  if (args.json) {
    log(JSON.stringify(result, null, 2));
  } else {
    log(formatListText(result));
  }
  return result;
}
