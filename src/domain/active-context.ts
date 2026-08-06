import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Machine-local active workspace pointer (ADR-0041).
 * Outside repos — not a second registry; derived from epic repos.json + remaps.
 */

export const ACTIVE_CONTEXT_FILENAME = 'active-context.json';

/** Structured failure when MCP has no usable roots and no active context. */
export class NoActiveContextError extends Error {
  readonly code = 'no_active_context' as const;

  constructor(message?: string) {
    super(
      message ??
        'no_active_context: global StarGate MCP has no MCP roots, tool/env workspace, or active context. ' +
          'Run pipeline /cmd-verify-stargate (or `stargate-sdd use`) to activate the epic map.',
    );
    this.name = 'NoActiveContextError';
  }
}

export interface ActiveContext {
  epicRoot: string;
  primaryRoot: string;
  extraRoots: string[];
  codeProfile?: string;
  activatedAt: string;
  /** Who wrote the pointer (e.g. verify-stargate, cli-use). */
  source?: string;
  /** Short hash of epic+primary+extras for drift hints. */
  hash?: string;
}

export type ActiveContextWriteInput = {
  epicRoot: string;
  primaryRoot: string;
  extraRoots?: string[];
  codeProfile?: string;
  source?: string;
  /** Injected clock for tests. */
  now?: () => Date;
};

export type ActiveContextIo = {
  readFile: (p: string) => string;
  writeFile: (p: string, data: string) => void;
  mkdir: (p: string) => void;
  exists: (p: string) => boolean;
};

const defaultIo: ActiveContextIo = {
  readFile: (p) => fs.readFileSync(p, 'utf8'),
  writeFile: (p, data) => fs.writeFileSync(p, data, 'utf8'),
  mkdir: (p) => fs.mkdirSync(p, { recursive: true }),
  exists: (p) => fs.existsSync(p),
};

/** Directory that holds active-context.json (`%USERPROFILE%\.stargate` / `$HOME/.stargate`). */
export function defaultActiveContextDir(homedir: () => string = () => os.homedir()): string {
  return path.join(homedir(), '.stargate');
}

/**
 * Absolute path to the active-context file.
 * Override with `STARGATE_ACTIVE_CONTEXT` (file path) for tests/ops.
 */
export function resolveActiveContextPath(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.STARGATE_ACTIVE_CONTEXT?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(defaultActiveContextDir(), ACTIVE_CONTEXT_FILENAME);
}

export function computeActiveContextHash(
  epicRoot: string,
  primaryRoot: string,
  extraRoots: string[],
): string {
  const payload = [epicRoot, primaryRoot, ...extraRoots].join('\0');
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

function normalizeRoot(p: string): string {
  return path.resolve(p);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/**
 * Parse and validate active-context JSON. Returns null when missing/invalid
 * (callers treat null as "no context" — MCP then fails loud if no other roots).
 */
export function parseActiveContext(raw: unknown): ActiveContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!isNonEmptyString(o.epicRoot) || !isNonEmptyString(o.primaryRoot)) return null;
  const extraRoots = Array.isArray(o.extraRoots)
    ? o.extraRoots.filter(isNonEmptyString).map(normalizeRoot)
    : [];
  const ctx: ActiveContext = {
    epicRoot: normalizeRoot(o.epicRoot),
    primaryRoot: normalizeRoot(o.primaryRoot),
    extraRoots,
    activatedAt: isNonEmptyString(o.activatedAt) ? o.activatedAt : new Date(0).toISOString(),
  };
  if (isNonEmptyString(o.codeProfile)) ctx.codeProfile = o.codeProfile.trim();
  if (isNonEmptyString(o.source)) ctx.source = o.source.trim();
  if (isNonEmptyString(o.hash)) ctx.hash = o.hash.trim();
  return ctx;
}

export function readActiveContext(
  filePath: string = resolveActiveContextPath(),
  io: ActiveContextIo = defaultIo,
): ActiveContext | null {
  if (!io.exists(filePath)) return null;
  try {
    const text = io.readFile(filePath);
    return parseActiveContext(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

export function writeActiveContext(
  input: ActiveContextWriteInput,
  filePath: string = resolveActiveContextPath(),
  io: ActiveContextIo = defaultIo,
): ActiveContext {
  const epicRoot = normalizeRoot(input.epicRoot);
  const primaryRoot = normalizeRoot(input.primaryRoot);
  const extraRoots = (input.extraRoots ?? []).map(normalizeRoot).filter((r) => {
    return r.toLowerCase() !== primaryRoot.toLowerCase();
  });
  const now = input.now ?? (() => new Date());
  const ctx: ActiveContext = {
    epicRoot,
    primaryRoot,
    extraRoots,
    activatedAt: now().toISOString(),
    hash: computeActiveContextHash(epicRoot, primaryRoot, extraRoots),
  };
  if (input.codeProfile?.trim()) ctx.codeProfile = input.codeProfile.trim();
  if (input.source?.trim()) ctx.source = input.source.trim();

  const dir = path.dirname(filePath);
  io.mkdir(dir);
  io.writeFile(filePath, `${JSON.stringify(ctx, null, 2)}\n`);
  return ctx;
}

/** Lean summary for status / discover (no full extraRoots list when large). */
export function summarizeActiveContext(
  ctx: ActiveContext | null,
  filePath: string = resolveActiveContextPath(),
):
  | {
      epicRoot: string;
      primaryRoot: string;
      extraRootCount: number;
      codeProfile?: string;
      activatedAt: string;
      source?: string;
      path: string;
    }
  | undefined {
  if (!ctx) return undefined;
  return {
    epicRoot: ctx.epicRoot,
    primaryRoot: ctx.primaryRoot,
    extraRootCount: ctx.extraRoots.length,
    ...(ctx.codeProfile ? { codeProfile: ctx.codeProfile } : {}),
    activatedAt: ctx.activatedAt,
    ...(ctx.source ? { source: ctx.source } : {}),
    path: filePath,
  };
}
