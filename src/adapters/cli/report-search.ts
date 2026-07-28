import type { StarGateContext } from '../../infrastructure/composition.js';
import {
  formatSearchReport,
  reportSearch,
  type ReportSearchFormat,
  type ReportSearchOptions,
} from '../../application/report-search.js';

export type ReportSearchCliArgs = {
  format: ReportSearchFormat;
  workspace?: string;
  since?: string;
  mode?: string;
  specialist?: string;
  runLabel?: string;
  limit?: number;
};

/**
 * Parse `stargate-sdd report search` flags (argv after `report search`).
 */
export function parseReportSearchArgs(argv: string[]): ReportSearchCliArgs {
  let format: ReportSearchFormat = 'json';
  let workspace: string | undefined;
  let since: string | undefined;
  let mode: string | undefined;
  let specialist: string | undefined;
  let runLabel: string | undefined;
  let limit: number | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--format') {
      const value = argv[++i];
      if (value !== 'json' && value !== 'md') {
        throw new Error(`Invalid --format (expected json|md): ${value ?? '(missing)'}`);
      }
      format = value;
      continue;
    }
    if (arg === '--workspace') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --workspace');
      workspace = value;
      continue;
    }
    if (arg === '--since') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --since');
      since = value;
      continue;
    }
    if (arg === '--mode') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --mode');
      mode = value;
      continue;
    }
    if (arg === '--specialist') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --specialist');
      specialist = value;
      continue;
    }
    if (arg === '--run-label') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --run-label');
      runLabel = value;
      continue;
    }
    if (arg === '--limit') {
      const value = argv[++i];
      const n = Number(value);
      if (!value || !Number.isInteger(n) || n < 1) {
        throw new Error(`Invalid --limit: ${value ?? '(missing)'}`);
      }
      limit = n;
      continue;
    }
    throw new Error(`Unknown report search flag: ${arg}`);
  }

  return { format, workspace, since, mode, specialist, runLabel, limit };
}

export async function runReportSearch(
  argv: string[],
  ctx: StarGateContext,
  defaultWorkspace: string,
): Promise<void> {
  const args = parseReportSearchArgs(argv);
  const workspaceRoot = args.workspace ?? ctx.config.workspaceRoot ?? defaultWorkspace;
  const options: ReportSearchOptions = {
    workspaceRoot,
    format: args.format,
    since: args.since,
    mode: args.mode,
    specialist: args.specialist,
    runLabel: args.runLabel,
    limit: args.limit,
  };
  const result = await reportSearch(options, ctx.telemetry);
  process.stdout.write(formatSearchReport(result, args.format));
  if (args.format === 'json') process.stdout.write('\n');
}
