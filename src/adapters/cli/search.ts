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
  specialist: SpecialistId;
  repo?: string;
  limit?: number;
  mode?: 'lexical' | 'hybrid' | 'semantic';
};

/**
 * Parse `stargate-sdd search` flags (thin smoke wrapper around SearchUseCase).
 */
export function parseCliSearchArgs(argv: string[]): CliSearchArgs {
  let query: string | undefined;
  let specialist: SpecialistId = 'code';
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
      'Usage: stargate-sdd search [--specialist code|text|db] [--repo <path>] [--limit n] [--mode lexical] <query>\n' +
        '   or: stargate-sdd search --query <query> --specialist code --repo <path>',
    );
  }

  return { query, specialist, repo, limit, mode };
}

export async function runCliSearch(
  argv: string[],
  ctx: StarGateContext,
  workspaceRoot: string,
  extraRoots: string[] = [],
): Promise<void> {
  const args = parseCliSearchArgs(argv);
  const result = await ctx.search.execute({
    workspaceRoot,
    extraRoots,
    query: args.query,
    specialist: args.specialist,
    repo: args.repo,
    mode: args.mode,
    limit: args.limit,
  });
  console.log(JSON.stringify(result, null, 2));
  if (!('ok' in result) || result.ok !== true) {
    process.exitCode = 1;
  }
}
