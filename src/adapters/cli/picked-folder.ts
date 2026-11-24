/**
 * Resolve a browser folder pick to an absolute path on this machine.
 * The repos window does not use this module. A loopback page still can.
 * A normal browser does not expose `C:\...`; `File.path` exists only in Electron.
 * The page posts the top folder name and a few relative file names (never file bodies).
 * Search stays under `C:\Repo` and the user profile, with a depth cap. It does not scan `C:\`.
 * This path does not open a native folder dialog.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Levels below a search root that may be the picked folder. Root children are level 1. */
export const PICKED_FOLDER_MAX_DEPTH = 6;

/** Relative paths sent from the browser. Names only. */
export const PICKED_FOLDER_SAMPLE_LIMIT = 5;

const MAX_DIRECTORIES = 40_000;

/**
 * Heavy or VCS directories. AppData alone would walk most of the user profile.
 * A clone root is not stored inside these.
 */
const SKIP_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'appdata',
  'application data',
  '.npm',
  '.cache',
  '.pnpm',
  '.pnpm-store',
  'bower_components',
]);

const INVALID_FOLDER_NAME = /[\\/:*?"<>|\u0000-\u001f]/;

export interface PickedFolderQuery {
  readonly folderName: string;
  readonly samples: readonly string[];
}

export interface ResolvePickedFolderOptions {
  readonly roots: readonly string[];
  readonly maxDepth?: number;
  readonly maxDirectories?: number;
}

export type ResolvePickedFolder = (
  query: PickedFolderQuery,
) => Promise<{ readonly matches: readonly string[] }>;

/**
 * Absolute directory of the folder the operator picked, when `File.path` is set.
 * `webkitRelativePath` is `folder/sub/file`. Stripping the path under that folder
 * yields the picked directory, including when the file is not at the folder root.
 * Returns an empty string when `filePath` is empty.
 */
export function absoluteDirectoryFromPickedFile(filePath: string, relativePath: string): string {
  const abs = String(filePath ?? '').trim();
  if (!abs) return '';
  const rel = String(relativePath ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = rel.split('/').filter((part) => part.length > 0 && part !== '.');
  if (parts.some((part) => part === '..')) return '';
  const under = parts.slice(1);
  if (under.length === 0) {
    const slash = Math.max(abs.lastIndexOf('/'), abs.lastIndexOf('\\'));
    return slash > 0 ? abs.slice(0, slash) : '';
  }
  const suffix = under.join('/');
  const norm = abs.replace(/\\/g, '/');
  const needle = '/' + suffix;
  const at = norm.toLowerCase().lastIndexOf(needle.toLowerCase());
  if (at >= 0 && at + needle.length === norm.length) return abs.slice(0, at);
  const slash = Math.max(abs.lastIndexOf('/'), abs.lastIndexOf('\\'));
  return slash > 0 ? abs.slice(0, slash) : '';
}

/**
 * Top folder name plus up to `limit` relative paths under it.
 * Shorter paths are kept first so the lookup can tell two clones apart without uploading files.
 * The literal cap is inside the function so the repo page can embed `toString()` in the browser
 * without a module binding.
 */
export function pickedFolderHint(
  relativePaths: readonly string[],
  limit?: number,
): { folderName: string; samples: string[] } | null {
  const sampleLimit = 5;
  const cap = typeof limit === 'number' && limit > 0 ? Math.min(limit, sampleLimit) : sampleLimit;
  let folderName = '';
  const samples: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < relativePaths.length; i++) {
    const rel = String(relativePaths[i] ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = rel.split('/').filter((part) => part.length > 0 && part !== '.');
    if (parts.length < 2) continue;
    if (parts.some((part) => part === '..')) continue;
    const name = parts[0];
    if (!name) continue;
    if (!folderName) folderName = name;
    if (name.toLowerCase() !== folderName.toLowerCase()) continue;
    const sample = parts.slice(1).join('/');
    const key = sample.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    samples.push(sample);
  }
  if (!folderName || samples.length === 0) return null;
  samples.sort((a, b) => {
    const depth = a.split('/').length - b.split('/').length;
    if (depth !== 0) return depth;
    if (a.length !== b.length) return a.length - b.length;
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });
  return { folderName, samples: samples.slice(0, cap) };
}

/** Accept a lookup body. Drops traversal, absolute samples, and anything past the sample cap. */
export function parsePickedFolderRequest(raw: unknown): PickedFolderQuery {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid folder lookup.');
  const body = raw as { folderName?: unknown; samples?: unknown };
  if (typeof body.folderName !== 'string') throw new Error('Invalid folder name.');
  const folderName = body.folderName.trim();
  if (
    !folderName ||
    folderName === '.' ||
    folderName === '..' ||
    folderName.length > 255 ||
    INVALID_FOLDER_NAME.test(folderName)
  ) {
    throw new Error('Invalid folder name.');
  }
  if (!Array.isArray(body.samples)) throw new Error('Invalid folder samples.');
  const samples: string[] = [];
  const seen = new Set<string>();
  for (const item of body.samples) {
    if (samples.length >= PICKED_FOLDER_SAMPLE_LIMIT) break;
    if (typeof item !== 'string') continue;
    const normalized = item.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.length > 512) continue;
    if (/^[a-zA-Z]:/.test(normalized) || normalized.startsWith('//')) continue;
    const parts = normalized.split('/');
    if (parts.some((part) => part.length === 0 || part === '.' || part === '..')) continue;
    const sample = parts.join('/');
    const key = sample.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    samples.push(sample);
  }
  if (samples.length === 0) throw new Error('The selected folder has no files to identify it.');
  return { folderName, samples };
}

/** `C:\Repo` when it exists, then the user profile. Missing roots are skipped. */
export function defaultPickedFolderRoots(): string[] {
  const candidates = [path.resolve('C:\\Repo'), path.resolve(os.homedir())];
  const roots: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (!fs.statSync(candidate).isDirectory()) continue;
    } catch {
      continue;
    }
    roots.push(candidate);
  }
  return roots;
}

function namesEqual(left: string, right: string): boolean {
  if (process.platform === 'win32') return left.toLowerCase() === right.toLowerCase();
  return left === right;
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Metadata only. Does not read file bytes. */
function sampleFileExists(dir: string, sample: string): boolean {
  const parts = sample.split('/').filter((part) => part.length > 0);
  if (parts.length === 0 || parts.some((part) => part === '..' || part === '.')) return false;
  const root = path.resolve(dir);
  const full = path.resolve(root, ...parts);
  if (!isInside(root, full)) return false;
  try {
    return fs.statSync(full).isFile();
  } catch {
    return false;
  }
}

/**
 * Directories under `roots` whose name equals `folderName` and that contain every sample file.
 * Zero, one, or several matches. Several is the two-clone case (same folder name, different parents).
 */
export async function resolvePickedFolder(
  query: PickedFolderQuery,
  options: ResolvePickedFolderOptions,
): Promise<string[]> {
  const folderName = query.folderName.trim();
  const samples = query.samples.slice(0, PICKED_FOLDER_SAMPLE_LIMIT).filter((sample) => sample.length > 0);
  if (!folderName || samples.length === 0) return [];
  const maxDepth = options.maxDepth ?? PICKED_FOLDER_MAX_DEPTH;
  const maxDirectories = options.maxDirectories ?? MAX_DIRECTORIES;
  const matches: string[] = [];
  const seen = new Set<string>();
  let visited = 0;
  let stopped = false;

  const remember = (dir: string): void => {
    const abs = path.resolve(dir);
    const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
    if (seen.has(key)) return;
    seen.add(key);
    matches.push(abs);
  };

  const visit = async (dir: string, depth: number, root: string): Promise<void> => {
    if (stopped) return;
    if (
      depth > 0 &&
      depth <= maxDepth &&
      namesEqual(path.basename(dir), folderName) &&
      isInside(root, dir) &&
      samples.every((sample) => sampleFileExists(dir, sample))
    ) {
      remember(dir);
    }
    if (depth >= maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (stopped) return;
      if (entry.isSymbolicLink()) continue;
      if (!entry.isDirectory()) continue;
      if (SKIP_DIR_NAMES.has(entry.name.toLowerCase())) continue;
      visited += 1;
      if (visited > maxDirectories) {
        stopped = true;
        return;
      }
      await visit(path.join(dir, entry.name), depth + 1, root);
    }
  };

  for (const root of options.roots) {
    if (stopped) break;
    const absRoot = path.resolve(root);
    try {
      if (!fs.statSync(absRoot).isDirectory()) continue;
    } catch {
      continue;
    }
    await visit(absRoot, 0, absRoot);
  }

  matches.sort((a, b) => a.localeCompare(b, 'en'));
  return matches;
}

/** Production lookup for the repo page. Tests pass their own roots and never call this. */
export async function resolvePickedFolderOnMachine(
  query: PickedFolderQuery,
): Promise<{ matches: readonly string[] }> {
  const matches = await resolvePickedFolder(query, { roots: defaultPickedFolderRoots() });
  return { matches };
}
