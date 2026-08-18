/**
 * `discovery.json` contract (ADR-0053).
 *
 * Lookup (first hit wins):
 * 1. `STARGATE_DISCOVERY_CONFIG` (absolute file path; missing → absent, no fallthrough)
 * 2. `active-context.json` `epicRoot` + `/.StarGate-SDD/discovery.json`
 * 3. `cwd` and parents for `<dir>/.StarGate-SDD/discovery.json` (same epic only)
 *
 * Missing file → `{ status: 'absent' }`. Present but malformed → throw
 * `DiscoveryConfigError` (no silent infer fallback).
 *
 * `inputHash` is a canonical sha256 of **generator inputs** (normalized paths,
 * sorted keys; no mtimes, no clock). The loader validates presence/format
 * (`sha256:` + 64 hex chars) and does **not** recompute it from `repos.json`.
 * Generators should call `computeDiscoveryInputHash`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  parseActiveContext,
  resolveActiveContextPath,
  type ActiveContext,
} from './active-context.js';
import { indexDirForRepo } from './config.js';

export const DISCOVERY_FILE = 'discovery.json';
export const DISCOVERY_CONFIG_ENV = 'STARGATE_DISCOVERY_CONFIG';
/** Stamp written onto derived project MCP env / mounts / exclude seeds. */
export const DISCOVERY_HASH_ENV = 'STARGATE_DISCOVERY_HASH';

/**
 * Topology env that must not appear on a **global** MCP registration (ADR-0053 §4).
 * `STARGATE_WATCH` is an ops toggle and may remain.
 */
export const GLOBAL_TOPOLOGY_ENV_KEYS = [
  'STARGATE_WORKSPACE_ROOT',
  'STARGATE_EXTRA_ROOTS',
  'STARGATE_CODE_PROFILE',
  DISCOVERY_HASH_ENV,
] as const;

export const DISCOVERY_SPECIALISTS = ['code', 'text', 'db'] as const;
export type DiscoverySpecialist = (typeof DISCOVERY_SPECIALISTS)[number];

const INPUT_HASH_RE = /^sha256:[a-fA-F0-9]{64}$/;

export class DiscoveryConfigError extends Error {
  readonly code = 'discovery_config_invalid' as const;

  constructor(
    message: string,
    readonly filePath?: string,
    readonly issues?: string[],
  ) {
    super(filePath ? `${message} (${filePath})` : message);
    this.name = 'DiscoveryConfigError';
  }
}

const specialistErrorMap: z.ZodErrorMap = (issue, ctx) => {
  if (issue.code === z.ZodIssueCode.invalid_enum_value) {
    const received = String(issue.received);
    return {
      message:
        `Unknown specialist '${received}'. Expected 'code' | 'text' | 'db' ` +
        `(template role 'ui' must be mapped, never passed through).`,
    };
  }
  return { message: ctx.defaultError };
};

const DiscoverySpecialistSchema = z.enum(DISCOVERY_SPECIALISTS, {
  errorMap: specialistErrorMap,
});

const DiscoveryMountSchema = z
  .object({
    id: z.string().min(1),
    path: z.string().min(1),
    excludePathPrefixes: z.array(z.string()).optional(),
  })
  .strict();

const DiscoveryUnitSchema = z
  .object({
    id: z.string().min(1),
    path: z.string().min(1),
    specialists: z.array(DiscoverySpecialistSchema).min(1),
    optional: z.boolean().optional(),
    codeProfile: z.string().min(1).optional(),
    mounts: z.array(DiscoveryMountSchema).optional(),
    excludePathPrefixes: z.array(z.string()).optional(),
  })
  .strict();

export const DiscoveryConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    inputHash: z
      .string()
      .regex(
        INPUT_HASH_RE,
        'inputHash must be sha256:<64 hex chars> (canonical generator-input digest; loader does not recompute it)',
      ),
    units: z.array(DiscoveryUnitSchema).min(1),
    watch: z.array(z.string().min(1)).optional(),
    /** Informational only; not consumed. Any other value is rejected. */
    role: z.literal('x-informational').optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    for (const [i, unit] of data.units.entries()) {
      if (seen.has(unit.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate unit id '${unit.id}'`,
          path: ['units', i, 'id'],
        });
      }
      seen.add(unit.id);
    }
    if (data.watch) {
      for (const [i, watchId] of data.watch.entries()) {
        if (!seen.has(watchId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `watch id '${watchId}' is not a declared unit id`,
            path: ['watch', i],
          });
        }
      }
    }
  });

export type DiscoveryMount = {
  id: string;
  /** Absolute path, slash `/` canonical (Windows `C:/Repo/...`). */
  path: string;
  excludePathPrefixes?: string[];
};

export type DiscoveryUnit = {
  id: string;
  /** Absolute path, slash `/` canonical (Windows `C:/Repo/...`). */
  path: string;
  specialists: DiscoverySpecialist[];
  optional?: boolean;
  codeProfile?: string;
  mounts?: DiscoveryMount[];
  excludePathPrefixes?: string[];
};

export type DiscoveryConfig = {
  schemaVersion: 1;
  inputHash: string;
  units: DiscoveryUnit[];
  watch?: string[];
  role?: 'x-informational';
};

export type DiscoveryConfigSource = 'env' | 'active_context' | 'cwd_walk';

export type DiscoveryConfigLoadResult =
  | { status: 'absent' }
  | {
      status: 'resolved';
      config: DiscoveryConfig;
      source: DiscoveryConfigSource;
      path: string;
    };

export type DiscoveryConfigIo = {
  exists: (p: string) => boolean;
  readFile: (p: string) => string;
};

const defaultIo: DiscoveryConfigIo = {
  exists: (p) => fs.existsSync(p),
  readFile: (p) => fs.readFileSync(p, 'utf8'),
};

export type DiscoveryConfigLoadOptions = {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  /** Override active-context file path (tests / ops). */
  activeContextPath?: string;
  io?: DiscoveryConfigIo;
  /** Injected reader (tests). Default: parse `active-context.json` via `io`. */
  readActiveContext?: (filePath: string) => ActiveContext | null;
};

/** `<epic>/.StarGate-SDD/discovery.json` */
export function discoveryConfigPath(epicRoot: string): string {
  return `${indexDirForRepo(epicRoot)}/${DISCOVERY_FILE}`;
}

/**
 * Canonical absolute path used by the contract (same grain as
 * `normalizeWorkspaceRootEnv`: `path.resolve` + slash `/`).
 * Windows drive letters are uppercased (`C:/Repo/...`).
 */
export function canonicalizeDiscoveryPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new DiscoveryConfigError('Path must be a non-empty absolute string');
  }
  const slashed = trimmed.replace(/\\/g, '/');
  const winAbs = /^([A-Za-z]):\/(.*)$/.exec(slashed);
  if (winAbs) {
    const drive = winAbs[1]!.toUpperCase();
    const rest = winAbs[2]!.replace(/\/+$/, '').replace(/\/{2,}/g, '/');
    return rest ? `${drive}:/${rest}` : `${drive}:/`;
  }
  const fsAbs = slashed.startsWith('//')
    ? slashed
    : path.isAbsolute(slashed) || path.win32.isAbsolute(slashed.replace(/\//g, '\\'));
  if (!fsAbs) {
    throw new DiscoveryConfigError(`Path must be absolute: ${raw}`);
  }
  const resolved = path.resolve(slashed).replace(/\\/g, '/').replace(/\/+$/, '');
  return resolved || slashed;
}

function isAbsoluteDiscoveryPath(raw: string): boolean {
  const slashed = raw.trim().replace(/\\/g, '/');
  if (/^[A-Za-z]:\//.test(slashed)) return true;
  if (slashed.startsWith('//')) return true;
  return path.isAbsolute(slashed) || path.win32.isAbsolute(slashed.replace(/\//g, '\\'));
}

/** Stable JSON stringify: sorted object keys, no whitespace. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/**
 * Canonical sha256 of generator inputs (normalized paths, sorted keys;
 * no mtimes, no clock). Returns `sha256:<64 hex>`.
 *
 * The loader does **not** call this against `repos.json`; generators do.
 */
export function computeDiscoveryInputHash(inputs: unknown): string {
  const digest = crypto.createHash('sha256').update(stableStringify(inputs)).digest('hex');
  return `sha256:${digest}`;
}

export function isDiscoveryInputHash(value: string): boolean {
  return INPUT_HASH_RE.test(value);
}

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const loc = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    if (issue.code === z.ZodIssueCode.unrecognized_keys) {
      const keys = issue.keys;
      if (keys.includes('autoIndex')) {
        return (
          `${loc}: autoIndex is forbidden in discovery.json; ` +
          'ADR-0019 (workspace > user > off) remains SoT for auto-index policy'
        );
      }
      return `${loc}: unknown field(s) ${keys.map((k) => `'${k}'`).join(', ')}`;
    }
    return `${loc}: ${issue.message}`;
  });
}

function canonicalizeUnit(unit: z.infer<typeof DiscoveryUnitSchema>): DiscoveryUnit {
  const mounts = unit.mounts?.map((m) => {
    if (!isAbsoluteDiscoveryPath(m.path)) {
      throw new DiscoveryConfigError(`Mount path must be absolute: ${m.path}`);
    }
    const out: DiscoveryMount = {
      id: m.id,
      path: canonicalizeDiscoveryPath(m.path),
    };
    if (m.excludePathPrefixes) out.excludePathPrefixes = m.excludePathPrefixes;
    return out;
  });
  if (!isAbsoluteDiscoveryPath(unit.path)) {
    throw new DiscoveryConfigError(`Unit path must be absolute: ${unit.path}`);
  }
  const out: DiscoveryUnit = {
    id: unit.id,
    path: canonicalizeDiscoveryPath(unit.path),
    specialists: [...unit.specialists],
  };
  if (unit.optional !== undefined) out.optional = unit.optional;
  if (unit.codeProfile !== undefined) out.codeProfile = unit.codeProfile;
  if (mounts) out.mounts = mounts;
  if (unit.excludePathPrefixes) out.excludePathPrefixes = unit.excludePathPrefixes;
  return out;
}

/**
 * Parse and validate a discovery.json payload. Unknown fields fail closed.
 * Paths are canonicalized to slash-absolute form.
 */
export function parseDiscoveryConfig(raw: unknown): DiscoveryConfig {
  const parsed = DiscoveryConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = formatZodIssues(parsed.error);
    throw new DiscoveryConfigError(issues.join('; '), undefined, issues);
  }
  const data = parsed.data;
  const config: DiscoveryConfig = {
    schemaVersion: 1,
    inputHash: data.inputHash.toLowerCase().startsWith('sha256:')
      ? `sha256:${data.inputHash.slice('sha256:'.length).toLowerCase()}`
      : data.inputHash,
    units: data.units.map(canonicalizeUnit),
  };
  if (data.watch) config.watch = [...data.watch];
  if (data.role) config.role = data.role;
  return config;
}

function defaultReadActiveContext(
  filePath: string,
  io: DiscoveryConfigIo,
): ActiveContext | null {
  if (!io.exists(filePath)) return null;
  try {
    const text = io.readFile(filePath);
    return parseActiveContext(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

function loadResolvedFile(
  filePath: string,
  source: DiscoveryConfigSource,
  io: DiscoveryConfigIo,
): DiscoveryConfigLoadResult {
  const fsPath = path.resolve(filePath);
  if (!io.exists(fsPath)) {
    return { status: 'absent' };
  }
  let text: string;
  try {
    text = io.readFile(fsPath).replace(/^\uFEFF/, '');
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new DiscoveryConfigError(
      `Failed to read discovery.json: ${reason}`,
      fsPath,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new DiscoveryConfigError(
      `Malformed discovery.json: ${reason}`,
      fsPath,
    );
  }
  try {
    const config = parseDiscoveryConfig(raw);
    return {
      status: 'resolved',
      config,
      source,
      path: canonicalizeDiscoveryPath(fsPath),
    };
  } catch (err) {
    if (err instanceof DiscoveryConfigError) {
      throw new DiscoveryConfigError(err.message, fsPath, err.issues);
    }
    throw err;
  }
}

function isFilesystemRoot(dir: string): boolean {
  const resolved = path.resolve(dir);
  return path.dirname(resolved) === resolved;
}

function hasEpicMarker(dir: string, io: DiscoveryConfigIo): boolean {
  return io.exists(path.join(dir, '.claude', 'repos.json'));
}

/**
 * Walk `cwd` and parents looking for `<dir>/.StarGate-SDD/discovery.json`.
 * Does not recurse into children or siblings (no magic walk into another epic).
 * Stops at an epic root (`.claude/repos.json`) when that directory has no
 * discovery file, so a sibling epic or parent-of-epics file is not selected.
 */
function walkCwdParents(cwd: string, io: DiscoveryConfigIo): DiscoveryConfigLoadResult {
  let dir = path.resolve(cwd);
  const seen = new Set<string>();
  for (;;) {
    const key = dir.toLowerCase();
    if (seen.has(key)) break;
    seen.add(key);

    const candidate = path.resolve(discoveryConfigPath(dir));
    if (io.exists(candidate)) {
      return loadResolvedFile(candidate, 'cwd_walk', io);
    }
    if (hasEpicMarker(dir, io)) {
      return { status: 'absent' };
    }
    if (isFilesystemRoot(dir)) {
      return { status: 'absent' };
    }
    dir = path.dirname(dir);
  }
  return { status: 'absent' };
}

/** Case-insensitive resolved path key (Windows-safe). */
export function discoveryPathKey(raw: string): string {
  return path.resolve(raw).replace(/\\/g, '/').toLowerCase();
}

/** Topology env keys present on a global MCP `stargate-sdd` entry. */
export function listedGlobalTopologyEnvKeys(
  env?: Record<string, string> | null,
): string[] {
  if (!env) return [];
  return GLOBAL_TOPOLOGY_ENV_KEYS.filter((key) => Boolean(env[key]?.trim()));
}

/** Strip topology env from a global MCP entry; keep ops toggles such as STARGATE_WATCH. */
export function stripGlobalTopologyEnv(
  env: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = { ...env };
  for (const key of GLOBAL_TOPOLOGY_ENV_KEYS) {
    delete out[key];
  }
  return out;
}

/**
 * Resolve `discovery.json` per ADR-0053 lookup order.
 */
export function loadDiscoveryConfig(
  options: DiscoveryConfigLoadOptions = {},
): DiscoveryConfigLoadResult {
  const env = options.env ?? process.env;
  const io = options.io ?? defaultIo;
  const cwd = options.cwd ?? process.cwd();

  const envOverride = env[DISCOVERY_CONFIG_ENV]?.trim();
  if (envOverride) {
    return loadResolvedFile(envOverride, 'env', io);
  }

  const activePath = options.activeContextPath ?? resolveActiveContextPath(env);
  const ctx = options.readActiveContext
    ? options.readActiveContext(activePath)
    : defaultReadActiveContext(activePath, io);
  if (ctx?.epicRoot) {
    const candidate = discoveryConfigPath(ctx.epicRoot);
    if (io.exists(path.resolve(candidate))) {
      return loadResolvedFile(candidate, 'active_context', io);
    }
  }

  return walkCwdParents(cwd, io);
}
