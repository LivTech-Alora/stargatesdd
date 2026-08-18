import type { StarGateContext } from '../../infrastructure/composition.js';
import type { SpecialistId } from '../../domain/types.js';

export class CliSearchError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'CliSearchError';
  }
}

export type CliSearchArgs = {
  query: string;
  specialist?: SpecialistId;
  fuse?: boolean;
  fuseSpecialists?: SpecialistId[];
  repo?: string;
  limit?: number;
  mode?: 'lexical' | 'hybrid' | 'semantic';
};

function parseSpecialistList(raw: string): SpecialistId[] {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const out: SpecialistId[] = [];
  for (const value of parts) {
    if (value !== 'code' && value !== 'text' && value !== 'db') {
      throw new CliSearchError(`Unknown fuse specialist: ${value}. Use code, text, or db.`);
    }
    if (!out.includes(value)) out.push(value);
  }
  if (out.length < 2 || out.length > 3) {
    throw new CliSearchError('--fuse-specialists requires 2 or 3 distinct specialists (code|text|db).');
  }
  return out;
}

/**
 * Parse `stargate-sdd search` flags (thin smoke wrapper around SearchUseCase).
 */
export function parseCliSearchArgs(argv: string[]): CliSearchArgs {
  let query: string | undefined;
  let specialist: SpecialistId | undefined;
  let fuse: boolean | undefined;
  let fuseSpecialists: SpecialistId[] | undefined;
  let repo: string | undefined;
  let limit: number | undefined;
  let mode: CliSearchArgs['mode'] = 'lexical';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--query' || arg === '-q') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliSearchError('Missing value after --query.');
      }
      query = value;
      continue;
    }
    if (arg === '--specialist' || arg === '-s') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliSearchError('Missing value after --specialist (code|text|db).');
      }
      if (value !== 'code' && value !== 'text' && value !== 'db') {
        throw new CliSearchError(`Unknown specialist: ${value}. Use code, text, or db.`);
      }
      specialist = value;
      continue;
    }
    if (arg === '--fuse') {
      fuse = true;
      continue;
    }
    if (arg === '--fuse-specialists') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliSearchError('Missing value after --fuse-specialists (e.g. code,text).');
      }
      fuseSpecialists = parseSpecialistList(value);
      continue;
    }
    if (arg === '--repo' || arg === '-r') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliSearchError('Missing value after --repo.');
      }
      repo = value;
      continue;
    }
    if (arg === '--limit') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliSearchError('Missing value after --limit.');
      }
      const n = Number(value);
      if (!Number.isFinite(n) || n < 1) {
        throw new CliSearchError(`Invalid --limit: ${value}`);
      }
      limit = Math.floor(n);
      continue;
    }
    if (arg === '--mode') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new CliSearchError('Missing value after --mode (lexical|hybrid|semantic).');
      }
      if (value !== 'lexical' && value !== 'hybrid' && value !== 'semantic') {
        throw new CliSearchError(`Unknown mode: ${value}. Use lexical, hybrid, or semantic.`);
      }
      mode = value;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new CliSearchError(`Unknown search flag: ${arg}`);
    }
    // Positional query when --query omitted.
    if (!query) {
      query = arg;
      continue;
    }
    throw new CliSearchError(`Unexpected argument: ${arg}`);
  }

  if (!query) {
    throw new CliSearchError(
      'Usage: stargate-sdd search [--specialist code|text|db | --fuse | --fuse-specialists code,text[,db]] [--repo <path>] [--limit n] [--mode lexical] <query>\n' +
        '   or: stargate-sdd search --query <query> --specialist code --repo <path>',
    );
  }

  const hasFuse = fuse === true || (fuseSpecialists && fuseSpecialists.length >= 2);
  if (!hasFuse && !specialist) {
    specialist = 'code';
  }

  return { query, specialist, fuse, fuseSpecialists, repo, limit, mode };
}

export async function runCliSearch(
  argv: string[],
  ctx: StarGateContext,
  workspaceRoot: string,
  extraRoots: string[] = [],
  options: { skipNestedGit?: boolean } = {},
): Promise<void> {
  const args = parseCliSearchArgs(argv);
  const result = await ctx.search.execute({
    workspaceRoot,
    extraRoots,
    skipNestedGit: options.skipNestedGit,
    query: args.query,
    specialist: args.specialist,
    fuse: args.fuse,
    fuseSpecialists: args.fuseSpecialists,
    repo: args.repo,
    mode: args.mode,
    limit: args.limit,
  });
  console.log(JSON.stringify(result, null, 2));
  if (!('ok' in result) || result.ok !== true) {
    process.exitCode = 1;
  }
}
