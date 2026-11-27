import fs from 'node:fs';
import path from 'node:path';

/**
 * Body of `<root>/.StarGate-SDD/.gitignore`. The folder ignores itself (that
 * file included), so the repo's tracked `.gitignore` is never edited and the
 * clone stays clean.
 */
export const INDEX_DIR_GITIGNORE = '*\n';

export interface IndexDirFs {
  existsSync: (p: string) => boolean;
  mkdirSync: (p: string, opts: { recursive: boolean }) => void;
  writeFileSync: (p: string, data: string, encoding: 'utf8') => void;
}

/** Creates the index folder when missing and writes its `.gitignore` when missing. */
export function ensureIndexDir(dir: string, deps: Partial<IndexDirFs> = {}): void {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const mkdirSync = deps.mkdirSync ?? ((p, o) => fs.mkdirSync(p, o));
  const writeFileSync = deps.writeFileSync ?? ((p, data, encoding) => fs.writeFileSync(p, data, encoding));
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const ignore = path.join(dir, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, INDEX_DIR_GITIGNORE, 'utf8');
}
