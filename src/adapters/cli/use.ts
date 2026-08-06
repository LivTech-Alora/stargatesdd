import { parseExtraRootsEnv } from '../../domain/extra-roots-env.js';
import {
  readActiveContext,
  resolveActiveContextPath,
  writeActiveContext,
  type ActiveContext,
} from '../../domain/active-context.js';

export class UseError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'UseError';
  }
}

export type UseArgs = {
  show: boolean;
  epicRoot?: string;
  primaryRoot?: string;
  extraRoots: string[];
  codeProfile?: string;
  source: string;
};

function takeValue(argv: string[], i: number, flag: string): { value: string; next: number } {
  const cur = argv[i]!;
  if (cur.startsWith(`${flag}=`)) {
    return { value: cur.slice(flag.length + 1), next: i };
  }
  const next = argv[i + 1];
  if (!next || next.startsWith('-')) {
    throw new UseError(`Missing value for ${flag}`);
  }
  return { value: next, next: i + 1 };
}

export function parseUseArgs(argv: string[]): UseArgs {
  let show = false;
  let epicRoot: string | undefined;
  let primaryRoot: string | undefined;
  let extraRoots: string[] = [];
  let codeProfile: string | undefined;
  let source = 'cli-use';

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--show' || a === '-s') {
      show = true;
      continue;
    }
    if (a === '--epic' || a.startsWith('--epic=')) {
      const t = takeValue(argv, i, '--epic');
      epicRoot = t.value;
      i = t.next;
      continue;
    }
    if (a === '--primary' || a.startsWith('--primary=')) {
      const t = takeValue(argv, i, '--primary');
      primaryRoot = t.value;
      i = t.next;
      continue;
    }
    if (a === '--extra-roots' || a.startsWith('--extra-roots=')) {
      const t = takeValue(argv, i, '--extra-roots');
      extraRoots = parseExtraRootsEnv(t.value);
      i = t.next;
      continue;
    }
    if (a === '--code-profile' || a.startsWith('--code-profile=')) {
      const t = takeValue(argv, i, '--code-profile');
      codeProfile = t.value;
      i = t.next;
      continue;
    }
    if (a === '--source' || a.startsWith('--source=')) {
      const t = takeValue(argv, i, '--source');
      source = t.value;
      i = t.next;
      continue;
    }
    if (a === '--help' || a === '-h') {
      throw new UseError(
        `Usage: stargate-sdd use|activate [--show]
  stargate-sdd use --epic <path> --primary <path> [--extra-roots <csv>] [--code-profile alora]
                   [--source <label>]

Writes %USERPROFILE%\\.stargate\\active-context.json (ADR-0041).
Override path with STARGATE_ACTIVE_CONTEXT.`,
        0,
      );
    }
    throw new UseError(`Unknown argument: ${a}`);
  }

  return { show, epicRoot, primaryRoot, extraRoots, codeProfile, source };
}

/**
 * Activate (write) or show the machine-local active workspace context (ADR-0041).
 */
export function runUse(argv: string[]): ActiveContext | null {
  const args = parseUseArgs(argv);
  const filePath = resolveActiveContextPath();

  if (args.show) {
    const ctx = readActiveContext(filePath);
    if (!ctx) {
      console.log(JSON.stringify({ ok: false, error: 'no_active_context', path: filePath }, null, 2));
      return null;
    }
    console.log(JSON.stringify({ ok: true, path: filePath, context: ctx }, null, 2));
    return ctx;
  }

  if (!args.epicRoot || !args.primaryRoot) {
    throw new UseError(
      'use/activate requires --epic and --primary (or pass --show).\n' +
        'Example: stargate-sdd use --epic C:/Repo/workspaces/ALORAMVC-NNNN --primary C:/Repo/alora-plus --extra-roots C:/Repo/aloradatabase,C:/Repo/alora-plus-ui --code-profile alora',
    );
  }

  const ctx = writeActiveContext(
    {
      epicRoot: args.epicRoot,
      primaryRoot: args.primaryRoot,
      extraRoots: args.extraRoots,
      codeProfile: args.codeProfile,
      source: args.source,
    },
    filePath,
  );
  console.log(JSON.stringify({ ok: true, path: filePath, context: ctx }, null, 2));
  return ctx;
}
