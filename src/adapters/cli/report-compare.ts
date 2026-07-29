import fs from 'node:fs';
import {
  asReportSearchResult,
  compareSearchReports,
  formatCompareSearch,
  type CompareSearchFormat,
} from '../../application/compare-search-reports.js';

export type ReportCompareCliArgs = {
  format: CompareSearchFormat;
  before: string;
  after: string;
};

/**
 * Parse `stargate-sdd report compare` flags (argv after `report compare`).
 */
export function parseReportCompareArgs(argv: string[]): ReportCompareCliArgs {
  let format: CompareSearchFormat = 'json';
  let before: string | undefined;
  let after: string | undefined;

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
    if (arg === '--before') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --before');
      before = value;
      continue;
    }
    if (arg === '--after') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --after');
      after = value;
      continue;
    }
    throw new Error(`Unknown report compare flag: ${arg}`);
  }

  if (!before) throw new Error('Missing required --before <path>');
  if (!after) throw new Error('Missing required --after <path>');
  return { format, before, after };
}

function loadReportJson(path: string) {
  if (!fs.existsSync(path)) {
    throw new Error(`Report file not found: ${path}`);
  }
  let parsed: unknown;
  try {
    const raw = fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new Error(
      `Invalid JSON in ${path}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  return asReportSearchResult(parsed);
}

export function runReportCompare(argv: string[]): void {
  const args = parseReportCompareArgs(argv);
  const before = loadReportJson(args.before);
  const after = loadReportJson(args.after);
  const result = compareSearchReports(before, after);
  process.stdout.write(formatCompareSearch(result, args.format));
  if (args.format === 'json') process.stdout.write('\n');
}
