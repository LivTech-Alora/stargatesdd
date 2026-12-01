/**
 * ADR-0066: per-repo exclusion edits made on the setup page or by setup flags.
 * Pure functions over repo-relative prefixes; the adapter supplies the disk probe.
 * The file format does not change: `.StarGate-SDD/text-exclude.json` `pathPrefixes`.
 */
import { parseSimpleGitignorePrefixes } from './gitignore-simple-dirs.js';
import { isTextExcludedPath } from './text-exclude-config.js';

/** Folders the setup tree lists on first load (deeper levels load on expand). */
export const TREE_FIRST_LEVELS = 2;

/**
 * What a repo-relative path is on disk, as the index walk sees it:
 * `dir` a folder the walk enters, `file` a file, `ignored` under a folder the
 * walk skips, `missing` not on disk.
 */
export type PathProbe = 'dir' | 'file' | 'ignored' | 'missing';

/** Why the tree cannot show a saved entry. */
export type HiddenReason = 'deep' | 'file' | 'ignored' | 'missing';

export interface HiddenPrefix {
  readonly path: string;
  readonly reason: HiddenReason;
}

export interface SavedPrefixSplit {
  /** Folders within the first tree levels: shown unchecked in the tree. */
  readonly inTree: readonly string[];
  /** Entries the built-in segments already cover. */
  readonly builtinDuplicates: readonly string[];
  /** Entries the tree cannot show; kept unless removed on purpose. */
  readonly hidden: readonly HiddenPrefix[];
}

export function normalizeExcludePrefix(prefix: string): string {
  let posix = prefix.trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  while (posix.startsWith('/')) posix = posix.slice(1);
  while (posix.endsWith('/')) posix = posix.slice(0, -1);
  return posix;
}

function prefixKey(prefix: string): string {
  return normalizeExcludePrefix(prefix).toLowerCase();
}

/** True when the built-in segments already exclude everything under `prefix`. */
export function isBuiltinCovered(prefix: string): boolean {
  const norm = normalizeExcludePrefix(prefix);
  return norm !== '' && isTextExcludedPath(norm, []);
}

function depthOf(prefix: string): number {
  return normalizeExcludePrefix(prefix).split('/').length;
}

/** Normalized, case-insensitively deduplicated (first spelling wins), sorted. */
export function sortExcludePrefixes(prefixes: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of prefixes) {
    const norm = normalizeExcludePrefix(raw);
    const key = norm.toLowerCase();
    if (!norm || seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out.sort((a, b) => {
    const ka = a.toLowerCase();
    const kb = b.toLowerCase();
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

/** Splits the saved `pathPrefixes` of one repo for the setup page (ADR-0066 Phase 1). */
export function splitSavedPrefixes(
  saved: readonly string[],
  probe: (prefix: string) => PathProbe,
  firstLevels: number = TREE_FIRST_LEVELS,
): SavedPrefixSplit {
  const inTree: string[] = [];
  const builtinDuplicates: string[] = [];
  const hidden: HiddenPrefix[] = [];
  const seen = new Set<string>();
  for (const raw of saved) {
    const norm = normalizeExcludePrefix(raw);
    const key = norm.toLowerCase();
    if (!norm || seen.has(key)) continue;
    seen.add(key);
    if (isBuiltinCovered(norm)) {
      builtinDuplicates.push(norm);
      continue;
    }
    const kind = probe(norm);
    if (kind === 'dir') {
      if (depthOf(norm) <= firstLevels) inTree.push(norm);
      else hidden.push({ path: norm, reason: 'deep' });
    } else {
      hidden.push({ path: norm, reason: kind });
    }
  }
  return { inTree, builtinDuplicates, hidden };
}

export interface ExclusionWriteDiff {
  /** New entries. */
  readonly excluded: number;
  /** Removed entries that are folders the walk enters (checked again in the tree). */
  readonly reIncluded: number;
  /** Removed entries the tree could not show (files, missing, ignored). */
  readonly removed: number;
  /** Removed entries the built-in segments already cover. */
  readonly duplicatesDropped: number;
}

export interface ExclusionWritePlan {
  /** What the file will hold, sorted and deduplicated. */
  readonly pathPrefixes: readonly string[];
  /** False when the set of entries does not change: the file is not written. */
  readonly changed: boolean;
  readonly diff: ExclusionWriteDiff;
}

/** Compares the saved entries with the wanted ones and classifies every removal. */
export function planExclusionWrite(
  saved: readonly string[],
  wanted: readonly string[],
  probe: (prefix: string) => PathProbe,
): ExclusionWritePlan {
  const pathPrefixes = sortExcludePrefixes(wanted);
  const before = new Set(sortExcludePrefixes(saved).map(prefixKey));
  const after = new Set(pathPrefixes.map(prefixKey));
  let excluded = 0;
  for (const key of after) if (!before.has(key)) excluded++;
  let reIncluded = 0;
  let removed = 0;
  let duplicatesDropped = 0;
  for (const prefix of sortExcludePrefixes(saved)) {
    if (after.has(prefixKey(prefix))) continue;
    if (isBuiltinCovered(prefix)) duplicatesDropped++;
    else if (probe(prefix) === 'dir') reIncluded++;
    else removed++;
  }
  const changed = excluded + reIncluded + removed + duplicatesDropped > 0;
  return { pathPrefixes, changed, diff: { excluded, reIncluded, removed, duplicatesDropped } };
}

/** One line per changed file: `+N excluded, N re-included, N entries removed, N duplicates dropped`. */
export function describeExclusionDiff(diff: ExclusionWriteDiff): string {
  const parts: string[] = [];
  if (diff.excluded) parts.push(`+${diff.excluded} excluded`);
  if (diff.reIncluded) parts.push(`${diff.reIncluded} re-included`);
  if (diff.removed) parts.push(`${diff.removed} entries removed`);
  if (diff.duplicatesDropped) parts.push(`${diff.duplicatesDropped} duplicates dropped`);
  return parts.length ? parts.join(', ') : 'unchanged';
}

export interface GitignoreImportReport {
  readonly added: readonly string[];
  readonly skipped: {
    readonly builtIn: readonly string[];
    readonly alreadyExcluded: readonly string[];
    readonly notOnDisk: readonly string[];
  };
}

/** True when `prefix` or one of its parent folders is in `excluded`. */
export function isCoveredByPrefixes(prefix: string, excluded: readonly string[]): boolean {
  const key = prefixKey(prefix);
  return excluded.some((raw) => {
    const e = prefixKey(raw);
    return e !== '' && (key === e || key.startsWith(`${e}/`));
  });
}

/** Import from `.gitignore` (ADR-0043 simple-folder rule) with what was skipped and why. */
export function planGitignoreImport(
  gitignore: string,
  excluded: readonly string[],
  exists: (prefix: string) => boolean,
): GitignoreImportReport {
  const added: string[] = [];
  const builtIn: string[] = [];
  const alreadyExcluded: string[] = [];
  const notOnDisk: string[] = [];
  for (const entry of parseSimpleGitignorePrefixes(gitignore)) {
    if (entry.builtIn || isBuiltinCovered(entry.path)) builtIn.push(entry.path);
    else if (isCoveredByPrefixes(entry.path, [...excluded, ...added])) alreadyExcluded.push(entry.path);
    else if (!exists(entry.path)) notOnDisk.push(entry.path);
    else added.push(normalizeExcludePrefix(entry.path));
  }
  return { added, skipped: { builtIn, alreadyExcluded, notOnDisk } };
}
