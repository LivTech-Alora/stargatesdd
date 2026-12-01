/**
 * ADR-0066: disk side of the setup page exclusion picker and of the setup flags.
 *
 * - `RepoTree` walks a repo once like the indexer does (ignored folder names and
 *   built-in segments skipped, links not followed) and answers folder children and
 *   file counts. Phase 1 data.
 * - `exclusionsApi` serves the page: saved entries split, tree levels, `.gitignore`
 *   import report. Read only.
 * - `applyTextExcludeEdits` writes each changed `.StarGate-SDD/text-exclude.json`
 *   (sorted, deduplicated, `sourceHash` kept). Unchanged repos are not touched.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, textExcludeConfigPath, indexDirForRepo } from '../../domain/config.js';
import { ensureIndexDir } from '../../domain/index-dir.js';
import { BUILTIN_TEXT_EXCLUDE_SEGMENTS, TextExcludeConfigSchema, clearTextExcludeCache } from '../../domain/text-exclude-config.js';
import {
  describeExclusionDiff,
  isBuiltinCovered,
  normalizeExcludePrefix,
  planExclusionWrite,
  planGitignoreImport,
  sortExcludePrefixes,
  splitSavedPrefixes,
  type GitignoreImportReport,
  type PathProbe,
  type SavedPrefixSplit,
} from '../../domain/text-exclude-edit.js';

export class TextExcludeSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TextExcludeSetupError';
  }
}

/** One per-repo edit: the full list the file must hold. */
export interface TextExcludeEdit {
  readonly repo: string;
  readonly pathPrefixes: readonly string[];
}

export interface TextExcludeFile {
  readonly exists: boolean;
  readonly pathPrefixes: readonly string[];
  readonly sourceHash?: string;
}

export function readTextExcludeFile(repo: string): TextExcludeFile {
  const file = textExcludeConfigPath(repo);
  if (!fs.existsSync(file)) return { exists: false, pathPrefixes: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    throw new TextExcludeSetupError(`Malformed ${file}: ${e instanceof Error ? e.message : String(e)}`);
  }
  const parsed = TextExcludeConfigSchema.safeParse(raw);
  if (!parsed.success) throw new TextExcludeSetupError(`Invalid ${file}: pathPrefixes must be a list of strings.`);
  return { exists: true, pathPrefixes: parsed.data.pathPrefixes, sourceHash: parsed.data.sourceHash };
}

function writeTextExcludeFile(repo: string, pathPrefixes: readonly string[], sourceHash: string | undefined): string {
  ensureIndexDir(indexDirForRepo(repo));
  const file = textExcludeConfigPath(repo);
  const payload: { pathPrefixes: string[]; sourceHash?: string } = { pathPrefixes: [...pathPrefixes] };
  if (sourceHash) payload.sourceHash = sourceHash;
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  clearTextExcludeCache();
  return file;
}

function defaultIgnoreDirs(): readonly string[] {
  return loadConfig().indexing.ignoreDirs;
}

/** Folder names the walk never enters: the indexer's ignore list plus built-in segments. */
function skippedNames(ignoreDirs: readonly string[]): Set<string> {
  return new Set([...ignoreDirs, ...BUILTIN_TEXT_EXCLUDE_SEGMENTS].map((n) => n.toLowerCase()));
}

/** What a repo-relative path is for the walk, without walking the whole repo. */
export function probeRepoPath(repo: string, prefix: string, ignoreDirs: readonly string[] = defaultIgnoreDirs()): PathProbe {
  const norm = normalizeExcludePrefix(prefix);
  if (!norm) return 'missing';
  const skipped = skippedNames(ignoreDirs);
  const segments = norm.split('/');
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(path.join(repo, ...segments));
  } catch {
    return 'missing';
  }
  const dirSegments = stat.isDirectory() ? segments : segments.slice(0, -1);
  if (dirSegments.some((s) => skipped.has(s.toLowerCase()))) return 'ignored';
  if (stat.isDirectory()) return 'dir';
  if (stat.isFile()) return 'file';
  return 'ignored';
}

export interface TreeChild {
  readonly name: string;
  readonly path: string;
  /** Files the walk counts under this folder (all levels). 0 for a locked folder. */
  readonly files: number;
  readonly hasChildren: boolean;
  /** Built-in or indexer-ignored folder: shown, never indexed, never written. */
  readonly locked: boolean;
}

interface DirNode {
  files: number;
  readonly children: Map<string, string>;
  readonly locked: Set<string>;
}

/** One walk of a repo, as the indexer walks it. Links are leaves and are not followed. */
export class RepoTree {
  private readonly dirs = new Map<string, DirNode>();
  private readonly files = new Set<string>();

  constructor(readonly repo: string, ignoreDirs: readonly string[] = defaultIgnoreDirs()) {
    const skipped = skippedNames(ignoreDirs);
    const walk = (abs: string, rel: string): number => {
      const node: DirNode = { files: 0, children: new Map(), locked: new Set() };
      this.dirs.set(rel.toLowerCase(), node);
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(abs, { withFileTypes: true });
      } catch {
        return 0;
      }
      let count = 0;
      for (const e of entries) {
        const childRel = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          node.children.set(e.name, childRel);
          if (skipped.has(e.name.toLowerCase())) {
            node.locked.add(e.name);
            continue;
          }
          count += walk(path.join(abs, e.name), childRel);
        } else if (e.isFile()) {
          this.files.add(childRel.toLowerCase());
          count++;
        }
      }
      node.files = count;
      return count;
    };
    walk(repo, '');
  }

  /** Files the indexer would visit before any per-repo exclusion. */
  get total(): number {
    return this.dirs.get('')?.files ?? 0;
  }

  /** Files under `prefix` (a folder), 1 for a walked file, else 0. */
  count(prefix: string): number {
    const key = normalizeExcludePrefix(prefix).toLowerCase();
    const dir = this.dirs.get(key);
    if (dir) return dir.files;
    return this.files.has(key) ? 1 : 0;
  }

  /** Sub-folders of `dir` ('' is the repo root), sorted by name. */
  children(dir: string): TreeChild[] {
    const node = this.dirs.get(normalizeExcludePrefix(dir).toLowerCase());
    if (!node) return [];
    return [...node.children.entries()]
      .sort(([a], [b]) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0))
      .map(([name, rel]) => {
        const locked = node.locked.has(name);
        const child = locked ? undefined : this.dirs.get(rel.toLowerCase());
        return {
          name,
          path: rel,
          files: child ? child.files : 0,
          hasChildren: Boolean(child && child.children.size > 0),
          locked,
        };
      });
  }
}

function requireRepoDir(repo: unknown): string {
  if (typeof repo !== 'string' || !path.isAbsolute(repo)) throw new TextExcludeSetupError('repo must be an absolute path.');
  let stat: fs.Stats;
  try {
    stat = fs.statSync(repo);
  } catch {
    throw new TextExcludeSetupError(`Folder not found: ${repo}`);
  }
  if (!stat.isDirectory()) throw new TextExcludeSetupError(`Not a folder: ${repo}`);
  return path.resolve(repo);
}

export interface SavedExclusions extends SavedPrefixSplit {
  readonly fileExists: boolean;
  /** The saved entries, in file order. */
  readonly saved: readonly string[];
}

export function loadSavedExclusions(repo: string, ignoreDirs?: readonly string[]): SavedExclusions {
  const file = readTextExcludeFile(repo);
  const split = splitSavedPrefixes(file.pathPrefixes, (p) => probeRepoPath(repo, p, ignoreDirs));
  return { ...split, fileExists: file.exists, saved: file.pathPrefixes };
}

/** `.gitignore` import for one repo against the entries the page holds now. */
export function gitignoreImportFor(repo: string, excluded: readonly string[], ignoreDirs?: readonly string[]): GitignoreImportReport {
  const file = path.join(repo, '.gitignore');
  const body = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  return planGitignoreImport(body, excluded, (p) => probeRepoPath(repo, p, ignoreDirs) !== 'missing');
}

/**
 * Read-only page routes (same token as Apply). Walks are cached per repo for the
 * life of the page.
 * - `exclusions` {repo}: saved entries split (Phase 1).
 * - `tree` {repo, dir}: total, sub-folders with counts, and counts of the saved entries.
 * - `gitignore` {repo, excluded}: import report.
 */
export function exclusionsApi(ignoreDirs?: readonly string[]): (route: string, body: Record<string, unknown>) => unknown {
  const trees = new Map<string, RepoTree>();
  const treeFor = (repo: string): RepoTree => {
    const key = repo.toLowerCase();
    let tree = trees.get(key);
    if (!tree) {
      tree = new RepoTree(repo, ignoreDirs);
      trees.set(key, tree);
    }
    return tree;
  };
  return (route, body) => {
    const repo = requireRepoDir(body.repo);
    if (route === 'exclusions') return loadSavedExclusions(repo, ignoreDirs);
    if (route === 'tree') {
      const dir = typeof body.dir === 'string' ? body.dir : '';
      const tree = treeFor(repo);
      const saved = readTextExcludeFile(repo).pathPrefixes;
      const counts: Record<string, number> = {};
      for (const p of saved) counts[normalizeExcludePrefix(p).toLowerCase()] = tree.count(p);
      return { total: tree.total, dir: normalizeExcludePrefix(dir), children: tree.children(dir), counts };
    }
    if (route === 'gitignore') {
      const excluded = Array.isArray(body.excluded) ? body.excluded.filter((x): x is string => typeof x === 'string') : [];
      const report = gitignoreImportFor(repo, excluded, ignoreDirs);
      const tree = treeFor(repo);
      const counts: Record<string, number> = {};
      for (const p of report.added) counts[p.toLowerCase()] = tree.count(p);
      return { ...report, counts };
    }
    throw new TextExcludeSetupError(`Unknown route: ${route}`);
  };
}

function sameDir(a: string, b: string): boolean {
  const norm = (p: string) => path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
}

/**
 * Writes each changed `text-exclude.json`. Only repos in `allowedRepos` (the
 * folders to index) are written; a built-in-covered entry is kept only when the
 * edit keeps it. Returns one log line per repo.
 */
export function applyTextExcludeEdits(
  edits: readonly TextExcludeEdit[],
  allowedRepos: readonly string[],
  ignoreDirs?: readonly string[],
): string[] {
  const lines: string[] = [];
  for (const edit of edits) {
    if (!allowedRepos.some((r) => sameDir(r, edit.repo))) {
      throw new TextExcludeSetupError(`Exclusions for a folder that is not in the folders to index: ${edit.repo}`);
    }
    const repo = requireRepoDir(edit.repo);
    const file = readTextExcludeFile(repo);
    const plan = planExclusionWrite(file.pathPrefixes, edit.pathPrefixes, (p) => probeRepoPath(repo, p, ignoreDirs));
    if (!plan.changed) {
      lines.push(`Text exclusions unchanged: ${repo}`);
      continue;
    }
    const written = writeTextExcludeFile(repo, plan.pathPrefixes, file.sourceHash);
    lines.push(`Text exclusions (${describeExclusionDiff(plan.diff)}): ${written}`);
  }
  return lines;
}

/** `--text-exclude <repo>=<prefix>[,<prefix>...]` (repeatable). */
export function parseTextExcludeFlag(value: string): { repo: string; prefixes: string[] } {
  const at = value.lastIndexOf('=');
  if (at <= 0) throw new TextExcludeSetupError(`--text-exclude expects <repo>=<folder>[,<folder>...], got: ${value}`);
  const repo = value.slice(0, at).trim();
  const prefixes = value
    .slice(at + 1)
    .split(',')
    .map(normalizeExcludePrefix)
    .filter(Boolean);
  if (!repo || prefixes.length === 0) {
    throw new TextExcludeSetupError(`--text-exclude expects <repo>=<folder>[,<folder>...], got: ${value}`);
  }
  return { repo, prefixes };
}

export interface CliExclusionFlags {
  readonly textExclude: readonly { repo: string; prefixes: string[] }[];
  readonly importGitignore: readonly string[];
}

/**
 * Setup flags (ADR-0066 Phase 3). Additive: adds the given folders and the
 * `.gitignore` import to each repo's saved entries; never removes one.
 */
export function applyCliExclusions(
  flags: CliExclusionFlags,
  ctx: { cwd: string; allowedRepos: readonly string[] },
  ignoreDirs?: readonly string[],
): string[] {
  const wanted = new Map<string, { repo: string; adds: string[] }>();
  const entry = (raw: string) => {
    const repo = path.resolve(ctx.cwd, raw);
    const key = process.platform === 'win32' ? repo.toLowerCase() : repo;
    let row = wanted.get(key);
    if (!row) {
      row = { repo, adds: [] };
      wanted.set(key, row);
    }
    return row;
  };
  for (const flag of flags.textExclude) entry(flag.repo).adds.push(...flag.prefixes);
  const lines: string[] = [];
  for (const raw of flags.importGitignore) {
    const row = entry(raw);
    const repo = requireRepoDir(row.repo);
    const saved = readTextExcludeFile(repo).pathPrefixes;
    const report = gitignoreImportFor(repo, [...saved, ...row.adds], ignoreDirs);
    row.adds.push(...report.added);
    lines.push(describeGitignoreImport(repo, report));
  }
  const edits: TextExcludeEdit[] = [...wanted.values()].map((row) => {
    const saved = fs.existsSync(row.repo) ? readTextExcludeFile(row.repo).pathPrefixes : [];
    const adds = row.adds.filter((p) => !isBuiltinCovered(p));
    return { repo: row.repo, pathPrefixes: sortExcludePrefixes([...saved, ...adds]) };
  });
  return [...lines, ...applyTextExcludeEdits(edits, ctx.allowedRepos, ignoreDirs)];
}

export function describeGitignoreImport(repo: string, report: GitignoreImportReport): string {
  const skipped: string[] = [];
  if (report.skipped.builtIn.length) skipped.push(`${report.skipped.builtIn.length} built in`);
  if (report.skipped.alreadyExcluded.length) skipped.push(`${report.skipped.alreadyExcluded.length} already excluded`);
  if (report.skipped.notOnDisk.length) skipped.push(`${report.skipped.notOnDisk.length} not on disk`);
  const added = report.added.length ? report.added.join(', ') : 'nothing';
  return `.gitignore import ${repo}: added ${added}${skipped.length ? `; skipped ${skipped.join(', ')}` : ''}`;
}
