/**
 * CLI: manage per-repo `.StarGate-SDD/text-exclude.json` (list / add / remove).
 * Built-in junk segments stay in code (not editable via this file).
 */
import fs from 'node:fs';
import { ensureIndexDir } from '../../domain/index-dir.js';
import path from 'node:path';
import { INDEX_DIR, textExcludeConfigPath } from '../../domain/config.js';
import {
  BUILTIN_TEXT_EXCLUDE_SEGMENTS,
  TextExcludeConfigSchema,
} from '../../domain/text-exclude-config.js';

export class ExcludeError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'ExcludeError';
  }
}

export type ExcludeArgs =
  | { action: 'list'; repo: string }
  | { action: 'add'; repo: string; prefix: string }
  | { action: 'remove'; repo: string; prefix: string };

function normalizePrefix(prefix: string): string {
  let posix = prefix.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (posix.startsWith('/')) posix = posix.slice(1);
  if (posix.endsWith('/')) posix = posix.slice(0, -1);
  return posix;
}

function takeValue(argv: string[], i: number, flag: string): { value: string; next: number } {
  const cur = argv[i]!;
  if (cur.startsWith(`${flag}=`)) {
    return { value: cur.slice(flag.length + 1), next: i };
  }
  const next = argv[i + 1];
  if (!next || next.startsWith('-')) {
    throw new ExcludeError(`Missing value for ${flag}`);
  }
  return { value: next, next: i + 1 };
}

export function parseExcludeArgs(argv: string[], cwd: string = process.cwd()): ExcludeArgs {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    throw new ExcludeError(
      `Usage: stargate-sdd exclude list [--repo <path>]
  stargate-sdd exclude add <prefix> [--repo <path>]
  stargate-sdd exclude remove <prefix> [--repo <path>]

Edits <repo>/.StarGate-SDD/text-exclude.json only (operator path prefixes).
Built-in junk segments (.git, node_modules, bin, …) are always on and not listed as editable.
Default --repo is cwd. Re-index after changes for walk/purge to apply.`,
      0,
    );
  }

  const actionRaw = argv[0]!;
  if (actionRaw !== 'list' && actionRaw !== 'add' && actionRaw !== 'remove') {
    throw new ExcludeError(`Unknown exclude action: ${actionRaw} (expected list|add|remove)`);
  }

  let repo = cwd;
  let prefix: string | undefined;
  const rest = argv.slice(1);

  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '--repo' || a.startsWith('--repo=')) {
      const t = takeValue(rest, i, '--repo');
      repo = path.resolve(t.value);
      i = t.next;
      continue;
    }
    if (a === '--help' || a === '-h') {
      throw new ExcludeError(
        `Usage: stargate-sdd exclude list|add|remove … (see stargate-sdd exclude --help)`,
        0,
      );
    }
    if (a.startsWith('-')) {
      throw new ExcludeError(`Unknown argument: ${a}`);
    }
    if (actionRaw === 'list') {
      repo = path.resolve(a);
      continue;
    }
    if (prefix === undefined) {
      prefix = a;
      continue;
    }
    // Second positional = repo shorthand
    repo = path.resolve(a);
  }

  if (actionRaw === 'list') {
    return { action: 'list', repo: path.resolve(repo) };
  }
  if (!prefix || !normalizePrefix(prefix)) {
    throw new ExcludeError(`exclude ${actionRaw} requires a non-empty <prefix>`);
  }
  return {
    action: actionRaw,
    repo: path.resolve(repo),
    prefix: normalizePrefix(prefix),
  };
}

function readRepoPrefixes(filePath: string): string[] {
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    const parsed = TextExcludeConfigSchema.safeParse(raw);
    if (!parsed.success) return [];
    return parsed.data.pathPrefixes.map(normalizePrefix).filter(Boolean);
  } catch {
    return [];
  }
}

function writeRepoPrefixes(repo: string, prefixes: string[]): string {
  const indexDir = path.join(repo, INDEX_DIR);
  ensureIndexDir(indexDir);
  const filePath = textExcludeConfigPath(repo).replace(/\//g, path.sep);
  const body = `${JSON.stringify({ pathPrefixes: prefixes }, null, 2)}\n`;
  fs.writeFileSync(filePath, body, 'utf8');
  return filePath;
}

export type ExcludeCommandResult = {
  ok: true;
  action: 'list' | 'add' | 'remove';
  repo: string;
  file: string;
  builtins: readonly string[];
  pathPrefixes: string[];
  added?: string;
  removed?: string;
  unchanged?: boolean;
};

/**
 * List / add / remove operator path prefixes in text-exclude.json.
 * Never mutates built-in segments.
 */
export function runExclude(argv: string[], cwd: string = process.cwd()): ExcludeCommandResult {
  const args = parseExcludeArgs(argv, cwd);
  const filePath = textExcludeConfigPath(args.repo).replace(/\//g, path.sep);
  const existing = readRepoPrefixes(filePath);

  if (args.action === 'list') {
    const result: ExcludeCommandResult = {
      ok: true,
      action: 'list',
      repo: args.repo,
      file: filePath,
      builtins: BUILTIN_TEXT_EXCLUDE_SEGMENTS,
      pathPrefixes: existing,
    };
    console.log(JSON.stringify(result, null, 2));
    return result;
  }

  if (args.action === 'add') {
    const key = args.prefix.toLowerCase();
    if (BUILTIN_TEXT_EXCLUDE_SEGMENTS.some((s) => s.toLowerCase() === key)) {
      throw new ExcludeError(
        `Prefix "${args.prefix}" is a built-in junk segment (always excluded). No file write needed.`,
      );
    }
    const seen = new Set(existing.map((p) => p.toLowerCase()));
    if (seen.has(key)) {
      const result: ExcludeCommandResult = {
        ok: true,
        action: 'add',
        repo: args.repo,
        file: filePath,
        builtins: BUILTIN_TEXT_EXCLUDE_SEGMENTS,
        pathPrefixes: existing,
        added: args.prefix,
        unchanged: true,
      };
      console.log(JSON.stringify(result, null, 2));
      return result;
    }
    const next = [...existing, args.prefix];
    const written = writeRepoPrefixes(args.repo, next);
    const result: ExcludeCommandResult = {
      ok: true,
      action: 'add',
      repo: args.repo,
      file: written,
      builtins: BUILTIN_TEXT_EXCLUDE_SEGMENTS,
      pathPrefixes: next,
      added: args.prefix,
    };
    console.log(JSON.stringify(result, null, 2));
    return result;
  }

  // remove
  const key = args.prefix.toLowerCase();
  if (BUILTIN_TEXT_EXCLUDE_SEGMENTS.some((s) => s.toLowerCase() === key)) {
    throw new ExcludeError(
      `Cannot remove built-in junk segment "${args.prefix}" (not stored in text-exclude.json).`,
    );
  }
  const next = existing.filter((p) => p.toLowerCase() !== key);
  if (next.length === existing.length) {
    const result: ExcludeCommandResult = {
      ok: true,
      action: 'remove',
      repo: args.repo,
      file: filePath,
      builtins: BUILTIN_TEXT_EXCLUDE_SEGMENTS,
      pathPrefixes: existing,
      removed: args.prefix,
      unchanged: true,
    };
    console.log(JSON.stringify(result, null, 2));
    return result;
  }
  const written = writeRepoPrefixes(args.repo, next);
  const result: ExcludeCommandResult = {
    ok: true,
    action: 'remove',
    repo: args.repo,
    file: written,
    builtins: BUILTIN_TEXT_EXCLUDE_SEGMENTS,
    pathPrefixes: next,
    removed: args.prefix,
  };
  console.log(JSON.stringify(result, null, 2));
  return result;
}
