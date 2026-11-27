/**
 * One-shot init seed: simple root `.gitignore` dirs → `text-exclude.json`.
 * Additive only — never deletes existing prefixes (plugin seeds / operator edits).
 */
import fs from 'node:fs';
import { ensureIndexDir } from '../../domain/index-dir.js';
import path from 'node:path';
import { INDEX_DIR, textExcludeConfigPath } from '../../domain/config.js';
import { extractSimpleGitignoreDirPrefixes } from '../../domain/gitignore-simple-dirs.js';
import { TextExcludeConfigSchema } from '../../domain/text-exclude-config.js';

export type SeedGitignoreExcludeAction =
  | 'seeded'
  | 'merged'
  | 'skipped-no-gitignore'
  | 'skipped-no-prefixes'
  | 'skipped-unchanged';

export type SeedGitignoreExcludeResult = {
  root: string;
  action: SeedGitignoreExcludeAction;
  file?: string;
  added?: string[];
};

export type SeedGitignoreExcludeDeps = {
  existsSync?: (p: string) => boolean;
  mkdirSync?: (p: string, opts?: { recursive?: boolean }) => void;
  readFileSync?: (p: string, encoding: BufferEncoding) => string;
  writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
};

export type SeedGitignoreExcludeOpts = {
  log?: (message: string) => void;
};

function normalizePrefix(prefix: string): string {
  let posix = prefix.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (posix.startsWith('/')) posix = posix.slice(1);
  if (posix.endsWith('/')) posix = posix.slice(0, -1);
  return posix;
}

function readExistingExclude(
  filePath: string,
  deps: Required<
    Pick<SeedGitignoreExcludeDeps, 'existsSync' | 'readFileSync'>
  >,
): { prefixes: string[]; sourceHash?: string } {
  if (!deps.existsSync(filePath)) return { prefixes: [] };
  try {
    const raw = JSON.parse(
      deps.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''),
    ) as unknown;
    const parsed = TextExcludeConfigSchema.safeParse(raw);
    if (!parsed.success) return { prefixes: [] };
    return {
      prefixes: parsed.data.pathPrefixes.map(normalizePrefix).filter(Boolean),
      sourceHash: parsed.data.sourceHash,
    };
  } catch {
    return { prefixes: [] };
  }
}

/**
 * For each root: if root `.gitignore` yields simple dir prefixes, create or
 * additively merge them into `.StarGate-SDD/text-exclude.json`.
 */
export function seedGitignoreExcludesForRoots(
  roots: readonly string[],
  opts: SeedGitignoreExcludeOpts = {},
  deps: SeedGitignoreExcludeDeps = {},
): SeedGitignoreExcludeResult[] {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const mkdirSync = deps.mkdirSync ?? ((p, o) => fs.mkdirSync(p, o));
  const readFileSync =
    deps.readFileSync ?? ((p, encoding) => fs.readFileSync(p, encoding));
  const writeFileSync =
    deps.writeFileSync ?? ((p, data, encoding) => fs.writeFileSync(p, data, encoding));
  const log = opts.log;
  const results: SeedGitignoreExcludeResult[] = [];
  const seenRoots = new Set<string>();

  for (const raw of roots) {
    const root = path.resolve(raw);
    const rootKey = root.replace(/\\/g, '/').toLowerCase();
    if (seenRoots.has(rootKey)) continue;
    seenRoots.add(rootKey);

    const gitignorePath = path.join(root, '.gitignore');
    if (!existsSync(gitignorePath)) {
      results.push({ root, action: 'skipped-no-gitignore' });
      continue;
    }

    let content: string;
    try {
      content = readFileSync(gitignorePath, 'utf8');
    } catch {
      results.push({ root, action: 'skipped-no-gitignore' });
      continue;
    }

    const fromGit = extractSimpleGitignoreDirPrefixes(content);
    if (fromGit.length === 0) {
      results.push({ root, action: 'skipped-no-prefixes' });
      continue;
    }

    const filePath = textExcludeConfigPath(root).replace(/\//g, path.sep);
    const indexDir = path.join(root, INDEX_DIR);
    const existingFile = readExistingExclude(filePath, { existsSync, readFileSync });
    const existing = existingFile.prefixes;
    const seen = new Set(existing.map((p) => p.toLowerCase()));
    const added: string[] = [];
    for (const p of fromGit) {
      const key = p.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      added.push(p);
    }

    if (added.length === 0) {
      results.push({
        root,
        action: 'skipped-unchanged',
        file: filePath,
      });
      continue;
    }

    ensureIndexDir(indexDir, { existsSync, mkdirSync, writeFileSync });

    const merged = [...existing, ...added];
    const payload: { pathPrefixes: string[]; sourceHash?: string } = {
      pathPrefixes: merged,
    };
    if (existingFile.sourceHash) payload.sourceHash = existingFile.sourceHash;
    const body = `${JSON.stringify(payload, null, 2)}\n`;
    const fileExisted = existsSync(filePath);
    writeFileSync(filePath, body, 'utf8');
    const action: SeedGitignoreExcludeAction = fileExisted ? 'merged' : 'seeded';
    const display = filePath.replace(/\\/g, '/');
    const unit = path.basename(root);
    log?.(
      fileExisted
        ? `Merged ${added.length} gitignore exclude(s) for ${unit} → ${display}`
        : `Seeded ${added.length} gitignore exclude(s) for ${unit} → ${display}`,
    );
    results.push({ root, action, file: filePath, added });
  }

  return results;
}
