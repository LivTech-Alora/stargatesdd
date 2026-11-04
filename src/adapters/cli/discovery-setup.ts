/**
 * Derive setup artifacts from a resolved `discovery.json` (ADR-0053 Phase 4).
 *
 * When the contract is present, Alora hardcoded tables are not consulted.
 * `init` also generates the contract (relative paths, ADR-0057) when it knows
 * the companions of an epic.
 */
import fs from 'node:fs';
import path from 'node:path';
import { INDEX_DIR, mountsConfigPath, textExcludeConfigPath } from '../../domain/config.js';
import {
  computeDiscoveryInputHash,
  discoveryConfigPath,
  type DiscoveryConfig,
  type DiscoverySpecialist,
  type DiscoveryUnit,
} from '../../domain/discovery-config.js';
import type { AutoIndexPolicy } from '../../domain/auto-index-policy.js';
import type {
  AloraMountSelection,
  AloraTemplateSelection,
  ResolvedTemplatePath,
} from './alora-product-template.js';

export type DiscoverySetupDeps = {
  existsSync?: (p: string) => boolean;
  readFileSync?: (p: string, encoding: BufferEncoding) => string;
  writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
  mkdirSync?: (p: string, opts: { recursive: boolean }) => void;
};

function pathKey(p: string): string {
  return path.resolve(p).replace(/\\/g, '/').toLowerCase();
}

function pickPrimaryUnit(config: DiscoveryConfig, target?: string): DiscoveryUnit {
  if (target) {
    const key = pathKey(target);
    const hit = config.units.find((u) => pathKey(u.path) === key);
    if (hit) return hit;
  }
  const profiled = config.units.find((u) => u.codeProfile);
  return profiled ?? config.units[0]!;
}

/** Map a resolved contract onto the setup selection shape without the Alora table. */
export function selectionFromDiscoveryConfig(
  config: DiscoveryConfig,
  opts: {
    target?: string;
    includeDb?: boolean;
    indexNow?: boolean;
    autoIndex?: AutoIndexPolicy;
    watchEnabled?: boolean;
  } = {},
): AloraTemplateSelection {
  const primary = pickPrimaryUnit(config, opts.target);
  const rows: ResolvedTemplatePath[] = config.units.map((unit) => ({
    key: unit.id,
    path: unit.path,
    fromDisk: true,
    sticky: true,
    enabled: true,
    optional: Boolean(unit.optional),
  }));
  const stickyExtras = config.units
    .filter((u) => pathKey(u.path) !== pathKey(primary.path))
    .map((u) => path.resolve(u.path));
  const mountsOnPrimary = primary.mounts ?? [];
  const mounts: AloraMountSelection = {
    enabled: mountsOnPrimary.length > 0,
    aloraBp: mountsOnPrimary.find((m) => m.id.toLowerCase() === 'alorabp')?.path,
    aloraDl: mountsOnPrimary.find((m) => m.id.toLowerCase() === 'aloradl')?.path,
  };
  const includeDb =
    opts.includeDb ?? config.units.some((u) => u.specialists.includes('db'));
  return {
    templateId: 'discovery-config-v1',
    usedTemplate: true,
    primaryPath: path.resolve(primary.path),
    stickyExtras,
    includeDb,
    mounts,
    indexNow: opts.indexNow === true,
    autoIndex: opts.autoIndex ?? 'ask',
    watchEnabled: opts.watchEnabled !== false,
    connectAnother: { enabled: false },
    rows,
  };
}

export function writeDiscoveryMountsJson(
  config: DiscoveryConfig,
  deps: DiscoverySetupDeps = {},
): string[] {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const mkdirSync = deps.mkdirSync ?? ((p, o) => fs.mkdirSync(p, o));
  const writeFileSync =
    deps.writeFileSync ?? ((p, data, encoding) => fs.writeFileSync(p, data, encoding));
  const written: string[] = [];

  for (const unit of config.units) {
    const mounts = unit.mounts ?? [];
    if (mounts.length === 0) continue;
    const filePath = mountsConfigPath(unit.path).replace(/\//g, path.sep);
    const dir = path.dirname(filePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    const walkRoots = mounts.map((m) => {
      const row: {
        id: string;
        path: string;
        excludePathPrefixes?: string[];
      } = {
        id: m.id,
        path: m.path,
      };
      if (m.excludePathPrefixes?.length) {
        row.excludePathPrefixes = [...m.excludePathPrefixes];
      }
      return row;
    });
    const body = `${JSON.stringify({ walkRoots, sourceHash: config.inputHash }, null, 2)}\n`;
    writeFileSync(filePath, body, 'utf8');
    written.push(filePath);
  }
  return written;
}

export type SeedDiscoveryExcludeResult = {
  root: string;
  unit: string;
  action: 'seeded' | 'skipped-exists' | 'skipped-none';
  file?: string;
};

export function seedDiscoveryExcludePrefixes(
  config: DiscoveryConfig,
  opts: { force?: boolean; log?: (message: string) => void } = {},
  deps: DiscoverySetupDeps = {},
): SeedDiscoveryExcludeResult[] {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const mkdirSync = deps.mkdirSync ?? ((p, o) => fs.mkdirSync(p, o));
  const writeFileSync =
    deps.writeFileSync ?? ((p, data, encoding) => fs.writeFileSync(p, data, encoding));
  const results: SeedDiscoveryExcludeResult[] = [];

  for (const unit of config.units) {
    const prefixes = [...(unit.excludePathPrefixes ?? [])];
    for (const mount of unit.mounts ?? []) {
      if (mount.excludePathPrefixes) prefixes.push(...mount.excludePathPrefixes);
    }
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const p of prefixes) {
      const key = p.replace(/\\/g, '/').toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      unique.push(p);
    }
    if (unique.length === 0) {
      results.push({ root: unit.path, unit: unit.id, action: 'skipped-none' });
      continue;
    }
    const filePath = textExcludeConfigPath(unit.path).replace(/\//g, path.sep);
    if (existsSync(filePath) && !opts.force) {
      opts.log?.(
        `Skipped text-exclude for ${unit.id} (already exists): ${filePath.replace(/\\/g, '/')}`,
      );
      results.push({
        root: unit.path,
        unit: unit.id,
        action: 'skipped-exists',
        file: filePath,
      });
      continue;
    }
    const indexDir = path.join(path.resolve(unit.path), INDEX_DIR);
    if (!existsSync(indexDir)) {
      mkdirSync(indexDir, { recursive: true });
    }
    const body = `${JSON.stringify(
      { pathPrefixes: unique, sourceHash: config.inputHash },
      null,
      2,
    )}\n`;
    writeFileSync(filePath, body, 'utf8');
    opts.log?.(`Seeded text-exclude for ${unit.id} → ${filePath.replace(/\\/g, '/')}`);
    results.push({
      root: unit.path,
      unit: unit.id,
      action: 'seeded',
      file: filePath,
    });
  }
  return results;
}

export type GeneratedDiscoveryUnit = {
  id: string;
  path: string;
  specialists: DiscoverySpecialist[];
  codeProfile?: string;
};

/**
 * Path as written into discovery.json: relative to the epic (forward slashes)
 * so a cloned epic resolves its own siblings; absolute only across drives.
 */
export function discoveryRelativePath(epicRoot: string, unitPath: string): string {
  const rel = path.relative(path.resolve(epicRoot), path.resolve(unitPath));
  if (!rel) return '.';
  if (path.isAbsolute(rel)) return path.resolve(unitPath).replace(/\\/g, '/');
  return rel.replace(/\\/g, '/');
}

/** Raw discovery.json document for an epic (relative unit paths). */
export function buildDiscoveryDocument(
  epicRoot: string,
  units: GeneratedDiscoveryUnit[],
): Record<string, unknown> {
  const rows = units.map((u) => {
    const row: Record<string, unknown> = {
      id: u.id,
      path: discoveryRelativePath(epicRoot, u.path),
      specialists: [...u.specialists],
    };
    if (u.codeProfile) row.codeProfile = u.codeProfile;
    return row;
  });
  return {
    schemaVersion: 1,
    inputHash: computeDiscoveryInputHash({ generator: 'stargate-sdd init', units: rows }),
    units: rows,
  };
}

/** Write `<epic>/.StarGate-SDD/discovery.json`; returns the file path. */
export function writeDiscoveryDocument(
  epicRoot: string,
  units: GeneratedDiscoveryUnit[],
  deps: DiscoverySetupDeps = {},
): string {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const mkdirSync = deps.mkdirSync ?? ((p, o) => fs.mkdirSync(p, o));
  const writeFileSync =
    deps.writeFileSync ?? ((p, data, encoding) => fs.writeFileSync(p, data, encoding));
  const filePath = discoveryConfigPath(epicRoot).replace(/\//g, path.sep);
  const dir = path.dirname(filePath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const doc = buildDiscoveryDocument(epicRoot, units);
  writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return filePath;
}
