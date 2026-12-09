/**
 * Machine registry of clones and folders to index.
 *
 * Stored at `~/.stargate-sdd/repos.json`, next to the user auto-index file
 * `~/.stargate-sdd/config.json`. Paths are absolute. This is not a ticket
 * `discovery.json`. One path is one index database
 * (`<path>/.StarGate-SDD/index.sqlite`). The same kind may appear more than once.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { DiscoverySpecialist } from './discovery-config.js';
import { userConfigDir } from './auto-index-policy.js';

export const REPO_REGISTRY_FILE = 'repos.json';

export const REPO_KINDS = [
  'alora-plus',
  'aloradatabase',
  'alora-plus-ui',
  'other-code',
  'plain-text',
] as const;

export type RepoKind = (typeof REPO_KINDS)[number];

/** Rows shown before the operator adds anything. */
export const PREDEFINED_REPO_KINDS = ['alora-plus', 'aloradatabase', 'alora-plus-ui'] as const;

/**
 * Paths filled in when `repos.json` does not exist yet.
 * After a save, the page shows the stored list instead of these defaults.
 */
export const DEFAULT_REPO_PATHS: Readonly<Record<(typeof PREDEFINED_REPO_KINDS)[number], string>> = {
  'alora-plus': 'C:\\Repo\\alora-plus',
  aloradatabase: 'C:\\Repo\\aloradatabase',
  'alora-plus-ui': 'C:\\Repo\\alora-plus-ui',
};

export const REPO_KIND_LABELS: Readonly<Record<RepoKind, string>> = {
  'alora-plus': 'alora-plus',
  aloradatabase: 'aloradatabase',
  'alora-plus-ui': 'alora-plus-ui',
  'other-code': 'other code',
  'plain-text': 'plain text',
};

const KIND_BY_TOKEN: Readonly<Record<string, RepoKind>> = {
  'alora-plus': 'alora-plus',
  aloradatabase: 'aloradatabase',
  'alora-plus-ui': 'alora-plus-ui',
  'other-code': 'other-code',
  'other code': 'other-code',
  'plain-text': 'plain-text',
  'plain text': 'plain-text',
};

export class RepoRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RepoRegistryError';
  }
}

export interface RepoSelection {
  readonly specialists: readonly DiscoverySpecialist[];
  readonly codeProfile?: string;
}

export interface RepoRegistryEntry {
  readonly kind: RepoKind;
  readonly path: string;
  readonly specialists: readonly DiscoverySpecialist[];
  readonly codeProfile?: string;
}

export interface RepoPageRow {
  readonly kind: RepoKind;
  readonly path: string;
  /** True for the three rows the dashboard always starts with. */
  readonly predefined: boolean;
}

/** Specialists for a kind. No new specialist names. */
export function selectionForKind(kind: RepoKind): RepoSelection {
  switch (kind) {
    case 'alora-plus':
      return { specialists: ['code', 'text'], codeProfile: 'alora' };
    case 'aloradatabase':
      return { specialists: ['code', 'text', 'db'] };
    case 'alora-plus-ui':
      return { specialists: ['code', 'text'] };
    case 'other-code':
      return { specialists: ['code', 'text'] };
    case 'plain-text':
      return { specialists: ['text'] };
    default: {
      const neverKind: never = kind;
      throw new RepoRegistryError(`Unknown repo kind: ${String(neverKind)}`);
    }
  }
}

export function parseRepoKind(raw: string): RepoKind {
  const kind = KIND_BY_TOKEN[raw.trim().toLowerCase()];
  if (!kind) {
    throw new RepoRegistryError(
      `Unknown repo kind '${raw}'. Use ${REPO_KINDS.join(', ')}.`,
    );
  }
  return kind;
}

export function repoRegistryPath(dir: string = userConfigDir()): string {
  return path.join(dir, REPO_REGISTRY_FILE);
}

/** Absolute forward-slash path. Relative inputs resolve from `cwd`. */
export function canonicalRepoPath(raw: string, cwd: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new RepoRegistryError('Repo path is empty.');
  const abs = path.resolve(cwd, trimmed);
  let slashed = abs.replace(/\\/g, '/');
  const drive = /^([A-Za-z]):\//.exec(slashed);
  if (drive?.[1]) slashed = `${drive[1].toUpperCase()}:${slashed.slice(2)}`;
  if (slashed.length > 3) slashed = slashed.replace(/\/+$/, '');
  return slashed;
}

const SPECIALIST_ORDER: readonly DiscoverySpecialist[] = ['code', 'text', 'db'];

export function entryFor(
  kind: RepoKind,
  absolutePath: string,
  overrides?: { specialists?: readonly DiscoverySpecialist[]; codeProfile?: string | null },
): RepoRegistryEntry {
  const selection = selectionForKind(kind);
  const requestedSpecs = overrides?.specialists?.length
    ? SPECIALIST_ORDER.filter((s) => overrides.specialists!.includes(s))
    : [];
  const specialists: readonly DiscoverySpecialist[] =
    requestedSpecs.length > 0 ? requestedSpecs : selection.specialists;

  let codeProfile: string | undefined;
  if (specialists.includes('code')) {
    if (overrides && overrides.codeProfile !== undefined) {
      codeProfile = overrides.codeProfile ? overrides.codeProfile.trim() || undefined : undefined;
    } else if (!overrides?.specialists?.length) {
      codeProfile = selection.codeProfile;
    }
  }

  return {
    kind,
    path: absolutePath,
    specialists,
    ...(codeProfile ? { codeProfile } : {}),
  };
}

const RepoEntrySchema = z
  .object({
    kind: z.enum(REPO_KINDS),
    path: z.string().min(1),
    specialists: z.array(z.enum(['code', 'text', 'db'])).min(1),
    codeProfile: z.string().min(1).optional(),
  })
  .strict();

const RepoRegistrySchema = z
  .object({
    schemaVersion: z.literal(1),
    repos: z.array(RepoEntrySchema),
  })
  .strict();

function pathKey(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase();
}

/** Last row for a path wins, preserving explicit specialist/codeProfile overrides. */
export function dedupeRepoEntries(entries: readonly RepoRegistryEntry[]): RepoRegistryEntry[] {
  const byPath = new Map<string, RepoRegistryEntry>();
  for (const entry of entries) {
    byPath.set(
      pathKey(entry.path),
      entryFor(entry.kind, entry.path, {
        specialists: entry.specialists,
        codeProfile: entry.codeProfile ?? null,
      }),
    );
  }
  return [...byPath.values()];
}

export function loadRepoRegistry(filePath: string): RepoRegistryEntry[] {
  if (!fs.existsSync(filePath)) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
  } catch (e) {
    throw new RepoRegistryError(
      `Malformed repo registry (${filePath}): ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  const parsed = RepoRegistrySchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
    throw new RepoRegistryError(`Invalid repo registry (${filePath}) — ${issues.join('; ')}`);
  }
  return dedupeRepoEntries(
    parsed.data.repos.map((row) =>
      entryFor(row.kind, row.path.replace(/\\/g, '/'), {
        specialists: row.specialists,
        codeProfile: row.codeProfile ?? null,
      }),
    ),
  );
}

/** Write the registry only. Does not delete index databases or write MCP config. */
export function saveRepoRegistry(filePath: string, entries: readonly RepoRegistryEntry[]): void {
  const repos = dedupeRepoEntries(entries).map((entry) => {
    const row: Record<string, unknown> = {
      kind: entry.kind,
      path: entry.path,
      specialists: [...entry.specialists],
    };
    if (entry.codeProfile) row.codeProfile = entry.codeProfile;
    return row;
  });
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(
    filePath,
    `${JSON.stringify({ schemaVersion: 1, repos }, null, 2)}\n`,
    'utf8',
  );
}

export function addRepoEntries(
  existing: readonly RepoRegistryEntry[],
  adds: readonly { kind: RepoKind; path: string }[],
  cwd: string,
): RepoRegistryEntry[] {
  const next = existing.map((entry) =>
    entryFor(entry.kind, entry.path, {
      specialists: entry.specialists,
      codeProfile: entry.codeProfile ?? null,
    }),
  );
  for (const add of adds) {
    const abs = canonicalRepoPath(add.path, cwd);
    const key = pathKey(abs);
    const index = next.findIndex((entry) => pathKey(entry.path) === key);
    const row = entryFor(add.kind, abs);
    if (index >= 0) next[index] = row;
    else next.push(row);
  }
  return next;
}

export function removeRepoEntries(
  existing: readonly RepoRegistryEntry[],
  paths: readonly string[],
  cwd: string,
): { entries: RepoRegistryEntry[]; removed: string[]; missing: string[] } {
  const wanted = paths.map((p) => pathKey(canonicalRepoPath(p, cwd)));
  const missing: string[] = [];
  const removed: string[] = [];
  const drop = new Set<string>();
  for (const [i, key] of wanted.entries()) {
    const hit = existing.find((entry) => pathKey(entry.path) === key);
    if (!hit) missing.push(paths[i] ?? key);
    else {
      drop.add(key);
      removed.push(hit.path);
    }
  }
  return {
    entries: existing.filter((entry) => !drop.has(pathKey(entry.path))),
    removed,
    missing,
  };
}

/** Three fixed rows, then any further saved clones (including a second of the same kind). */
export function repoPageRows(saved: readonly RepoRegistryEntry[]): RepoPageRow[] {
  const pool = saved.map((entry) => ({ kind: entry.kind, path: entry.path }));
  const rows: RepoPageRow[] = [];
  for (const kind of PREDEFINED_REPO_KINDS) {
    const index = pool.findIndex((row) => row.kind === kind);
    if (index >= 0) {
      const hit = pool.splice(index, 1)[0];
      rows.push({ kind, path: hit?.path ?? '', predefined: true });
    } else {
      rows.push({ kind, path: '', predefined: true });
    }
  }
  for (const extra of pool) {
    rows.push({ kind: extra.kind, path: extra.path, predefined: false });
  }
  return rows;
}

/** Append one dashboard row. The combo defaults to alora-plus. */
export function appendRepoRow(rows: readonly RepoPageRow[], kind: RepoKind = 'alora-plus'): RepoPageRow[] {
  return [...rows, { kind, path: '', predefined: false }];
}

/**
 * Directory identity for the repos page.
 * Slash direction and a trailing slash do not count.
 * Windows compares without case. The page script uses the same steps.
 */
export function normalizeRepoDirKey(raw: string, platform: NodeJS.Platform = process.platform): string {
  let value = raw.trim().replace(/\\/g, '/');
  while (value.length > 1 && value.endsWith('/')) value = value.slice(0, -1);
  if (platform === 'win32') value = value.toLowerCase();
  return value;
}

const REPO_PATH_FORBIDDEN = /[\u0000-\u001F\u007F<>"|?*]/;

/** Empty text is skipped, not rejected. Control characters and `<>"|?*` are rejected. */
export function repoPathRejection(raw: string): string | undefined {
  if (!raw.trim()) return undefined;
  if (REPO_PATH_FORBIDDEN.test(raw)) return 'Path contains a character that is not allowed.';
  return undefined;
}

/** First repeated directory, after `normalizeRepoDirKey`. Empty rows are ignored. */
export function duplicateRepoPathMessage(
  paths: readonly string[],
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const seen = new Set<string>();
  for (const raw of paths) {
    if (!raw.trim()) continue;
    const key = normalizeRepoDirKey(raw, platform);
    if (seen.has(key)) return 'That directory is already in the list.';
    seen.add(key);
  }
  return undefined;
}

/** Page Save check: forbidden characters, then a repeated directory. */
export function validateRepoPagePaths(
  paths: readonly string[],
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  for (const raw of paths) {
    const rejected = repoPathRejection(raw);
    if (rejected) return rejected;
  }
  return duplicateRepoPathMessage(paths, platform);
}

/**
 * Empty registry: the three default paths.
 * Any saved row: that list, in file order. Not padded back to three slots.
 */
export function initialRepoPageRows(saved: readonly RepoRegistryEntry[]): RepoPageRow[] {
  if (saved.length === 0) {
    return PREDEFINED_REPO_KINDS.map((kind) => ({
      kind,
      path: DEFAULT_REPO_PATHS[kind],
      predefined: true,
    }));
  }
  return saved.map((entry) => ({ kind: entry.kind, path: entry.path, predefined: false }));
}

/**
 * Validate, drop empty paths, and write the registry.
 * A repeated directory throws. It is not collapsed into one row.
 */
export function commitRepoPageRows(
  rows: readonly { kind: string; path: string; specialists?: readonly DiscoverySpecialist[]; codeProfile?: string }[],
  cwd: string,
  registryFile: string,
  platform: NodeJS.Platform = process.platform,
): RepoRegistryEntry[] {
  const problem = validateRepoPagePaths(
    rows.map((row) => row.path),
    platform,
  );
  if (problem) throw new RepoRegistryError(problem);
  const entries = rowsFromPage(rows, cwd);
  saveRepoRegistry(registryFile, entries);
  return entries;
}

/** Drop empty paths. The same path is stored once (last kind wins). */
export function rowsFromPage(
  rows: readonly { kind: string; path: string; specialists?: readonly DiscoverySpecialist[]; codeProfile?: string }[],
  cwd: string,
): RepoRegistryEntry[] {
  const next: RepoRegistryEntry[] = [];
  for (const row of rows) {
    if (!row.path.trim()) continue;
    const kind = parseRepoKind(row.kind);
    const abs = canonicalRepoPath(row.path, cwd);
    const key = pathKey(abs);
    const index = next.findIndex((entry) => pathKey(entry.path) === key);
    const built = entryFor(kind, abs, {
      ...(row.specialists ? { specialists: row.specialists } : {}),
      ...(row.codeProfile !== undefined ? { codeProfile: row.codeProfile } : {}),
    });
    if (index >= 0) next[index] = built;
    else next.push(built);
  }
  return next;
}

export function formatRepoListLine(entry: RepoRegistryEntry): string {
  const specs = entry.specialists.join(',');
  return entry.codeProfile
    ? `${entry.kind}\t${entry.path}\t${specs}\t${entry.codeProfile}`
    : `${entry.kind}\t${entry.path}\t${specs}`;
}
