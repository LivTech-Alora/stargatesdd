import fs from 'node:fs';
import path from 'node:path';
import { resolveCodeWorkspaceFolders } from '../../domain/code-workspace.js';

export type DetectExtraRootsDeps = {
  existsSync?: (p: string) => boolean;
  readdirSync?: (p: string) => string[];
  statSync?: (p: string) => { isDirectory(): boolean };
};

function normalizeRoot(p: string): string {
  return path.resolve(p).replace(/\\/g, '/');
}

function sameRoot(a: string, b: string): boolean {
  return normalizeRoot(a).toLowerCase() === normalizeRoot(b).toLowerCase();
}

/**
 * Soft lookup for a `.code-workspace` file (unlike `findWorkspaceFile`, does not throw).
 * When multiple files exist in a directory, prefer a single unambiguous match:
 * basename matching the folder name, else the first sorted name.
 */
export function tryFindCodeWorkspaceFile(
  arg: string,
  deps: DetectExtraRootsDeps = {},
): string | undefined {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readdirSync = deps.readdirSync ?? ((p) => fs.readdirSync(p));
  const statSync = deps.statSync ?? ((p) => fs.statSync(p));
  const abs = path.resolve(arg);

  if (abs.toLowerCase().endsWith('.code-workspace')) {
    return existsSync(abs) ? abs : undefined;
  }
  if (!existsSync(abs)) {
    return undefined;
  }
  try {
    if (!statSync(abs).isDirectory()) {
      return undefined;
    }
  } catch {
    return undefined;
  }

  const matches = readdirSync(abs)
    .filter((f) => f.toLowerCase().endsWith('.code-workspace'))
    .sort((a, b) => a.localeCompare(b));
  if (matches.length === 0) {
    return undefined;
  }
  if (matches.length === 1) {
    return path.join(abs, matches[0]!);
  }
  const folderName = path.basename(abs).toLowerCase();
  const preferred = matches.find((f) => f.toLowerCase().startsWith(folderName));
  return path.join(abs, preferred ?? matches[0]!);
}

/**
 * Resolve sticky companion roots for `init` / `setup` MCP env.
 *
 * Precedence: explicit `--extra-roots` CSV > folders from `--workspace` /
 * auto-detected `.code-workspace`. Always excludes the primary `target`.
 *
 * When resolving from a `.code-workspace`, also excludes the workspace file's
 * directory (ticket `"."` folder) by default — use `includeWorkspaceDir` to keep it.
 */
export function resolveCompanionExtraRoots(
  opts: {
    target: string;
    explicitExtraRoots?: string[];
    workspaceFile?: string;
    /** Keep the `.code-workspace` parent dir in EXTRA_ROOTS (default: exclude). */
    includeWorkspaceDir?: boolean;
  },
  deps: DetectExtraRootsDeps = {},
): string[] {
  const primary = normalizeRoot(opts.target);
  let candidates: string[];
  let workspaceDir: string | undefined;

  if (opts.explicitExtraRoots && opts.explicitExtraRoots.length > 0) {
    candidates = opts.explicitExtraRoots.map(normalizeRoot);
  } else {
    const wsFile = opts.workspaceFile
      ? path.resolve(opts.workspaceFile)
      : tryFindCodeWorkspaceFile(opts.target, deps);
    if (!wsFile) {
      return [];
    }
    const existsSync = deps.existsSync ?? fs.existsSync;
    if (!existsSync(wsFile)) {
      return [];
    }
    workspaceDir = normalizeRoot(path.dirname(wsFile));
    candidates = resolveCodeWorkspaceFolders(wsFile).map(normalizeRoot);
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of candidates) {
    const key = candidate.toLowerCase();
    if (sameRoot(candidate, primary) || seen.has(key)) {
      continue;
    }
    if (
      !opts.includeWorkspaceDir &&
      workspaceDir &&
      sameRoot(candidate, workspaceDir)
    ) {
      continue;
    }
    seen.add(key);
    out.push(candidate);
  }
  return out;
}

/**
 * Resolve `STARGATE_CODE_PROFILE` for MCP env.
 * Explicit `--code-profile` wins; otherwise auto `alora` when target is `alora-plus`.
 */
export function resolveCodeProfileForTarget(
  target: string,
  explicit?: string,
): string | undefined {
  if (explicit !== undefined) {
    const trimmed = explicit.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  const base = path.basename(path.resolve(target)).toLowerCase();
  if (base === 'alora-plus') {
    return 'alora';
  }
  return undefined;
}
