/**
 * Known Alora companion unit defaults for `init` seeding.
 *
 * Match by folder basename (case-insensitive). Seed `text-exclude.json` only when
 * a clear default exists — never invent mounts.json; discovery.json already makes
 * separate index units. Never overwrite without `force`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { INDEX_DIR, textExcludeConfigPath } from '../../domain/config.js';

export type AloraUnitDefaults = {
  /** Folder basename (lowercase). */
  name: string;
  /**
   * When set, seed `<repo>/.StarGate-SDD/text-exclude.json` with these prefixes
   * if the file is missing (or when force is true).
   */
  textExcludePrefixes?: readonly string[];
};

/**
 * Small table of known Alora workspace unit basenames.
 * Entries without `textExcludePrefixes` are recognized but skipped (no useful stub).
 */
export const ALORA_UNIT_DEFAULTS: readonly AloraUnitDefaults[] = [
  { name: 'alora-plus' }, // code profile resolved per repo (domain/code-profile); no file seed
  { name: 'alora-plus-ui' },
  { name: 'alora-central-documentation' },
  {
    name: 'aloradatabase',
    textExcludePrefixes: [
      'Alora Databases/Scripts',
      'Alora Databases/Snapshots',
      'AloraDictionary/AloraDictionary/Scripts',
      'WebGlobal/Scripts',
    ],
  },
  {
    name: 'aloraclassic',
    textExcludePrefixes: ['Alora', 'Deploy'],
  },
  // Optional API companions (ADR-0048) — recognized for basename sync; no text-exclude stubs.
  { name: 'webservice2' },
  { name: 'alora-gateway' },
  { name: 'alora-ai-orchestrator-api' },
  { name: 'oasiscalculator' },
];

const BY_NAME = new Map(ALORA_UNIT_DEFAULTS.map((u) => [u.name, u]));

/** Resolve known-unit defaults from a root path (basename, case-insensitive). */
export function lookupAloraUnitDefaults(rootPath: string): AloraUnitDefaults | undefined {
  const base = path.basename(path.resolve(rootPath)).toLowerCase();
  return BY_NAME.get(base);
}

export type SeedAloraDefaultsAction =
  | 'seeded'
  | 'overwritten'
  | 'skipped-exists'
  | 'skipped-no-defaults'
  | 'skipped-unknown';

export type SeedAloraDefaultsResult = {
  root: string;
  unit: string;
  action: SeedAloraDefaultsAction;
  file?: string;
};

export type SeedAloraDefaultsDeps = {
  existsSync?: (p: string) => boolean;
  mkdirSync?: (p: string, opts?: { recursive?: boolean }) => void;
  writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
};

export type SeedAloraDefaultsOpts = {
  /** Overwrite existing text-exclude.json (default: never overwrite). */
  force?: boolean;
  log?: (message: string) => void;
};

/**
 * For each root whose basename matches a known Alora unit with text-exclude
 * defaults: ensure `.StarGate-SDD/` exists and write `text-exclude.json` only
 * when missing (unless `force`).
 */
export function seedAloraDefaultsForRoots(
  roots: readonly string[],
  opts: SeedAloraDefaultsOpts = {},
  deps: SeedAloraDefaultsDeps = {},
): SeedAloraDefaultsResult[] {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const mkdirSync = deps.mkdirSync ?? ((p, o) => fs.mkdirSync(p, o));
  const writeFileSync =
    deps.writeFileSync ?? ((p, data, encoding) => fs.writeFileSync(p, data, encoding));
  const log = opts.log;
  const force = opts.force === true;
  const results: SeedAloraDefaultsResult[] = [];
  const seen = new Set<string>();

  for (const raw of roots) {
    const root = path.resolve(raw);
    const key = root.replace(/\\/g, '/').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const unit = lookupAloraUnitDefaults(root);
    if (!unit) {
      results.push({
        root,
        unit: path.basename(root),
        action: 'skipped-unknown',
      });
      continue;
    }

    if (!unit.textExcludePrefixes || unit.textExcludePrefixes.length === 0) {
      results.push({ root, unit: unit.name, action: 'skipped-no-defaults' });
      continue;
    }

    const filePath = textExcludeConfigPath(root).replace(/\//g, path.sep);
    const indexDir = path.join(root, INDEX_DIR);
    const existed = existsSync(filePath);

    if (existed && !force) {
      log?.(
        `Skipped text-exclude for ${unit.name} (already exists): ${filePath.replace(/\\/g, '/')}`,
      );
      results.push({
        root,
        unit: unit.name,
        action: 'skipped-exists',
        file: filePath,
      });
      continue;
    }

    if (!existsSync(indexDir)) {
      mkdirSync(indexDir, { recursive: true });
    }

    const body = `${JSON.stringify({ pathPrefixes: [...unit.textExcludePrefixes] }, null, 2)}\n`;
    writeFileSync(filePath, body, 'utf8');
    const action: SeedAloraDefaultsAction = existed ? 'overwritten' : 'seeded';
    const display = filePath.replace(/\\/g, '/');
    log?.(
      existed
        ? `Overwrote text-exclude for ${unit.name} → ${display}`
        : `Seeded text-exclude for ${unit.name} → ${display}`,
    );
    results.push({ root, unit: unit.name, action, file: filePath });
  }

  return results;
}

/**
 * Whether init should seed known Alora defaults by default.
 * ON when `--workspace` or `--extra-roots` is present; otherwise OFF unless
 * `--seed-defaults` is passed.
 */
export function shouldSeedAloraDefaults(opts: {
  seedDefaults?: boolean;
  workspaceFile?: string;
  extraRoots?: string[];
}): boolean {
  if (opts.seedDefaults === false) return false;
  if (opts.seedDefaults === true) return true;
  if (opts.workspaceFile) return true;
  if (opts.extraRoots && opts.extraRoots.length > 0) return true;
  return false;
}
