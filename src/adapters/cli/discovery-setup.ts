/**
 * Derive setup artifacts from a resolved `discovery.json` (ADR-0053 Phase 4).
 *
 * When the contract is present, Alora hardcoded tables are not consulted.
 * Re-running with an unchanged `inputHash` is a no-op for MCP / mounts / exclude seeds.
 */
import fs from 'node:fs';
import path from 'node:path';
import { INDEX_DIR, mountsConfigPath, textExcludeConfigPath } from '../../domain/config.js';
import {
  DISCOVERY_HASH_ENV,
  type DiscoveryConfig,
  type DiscoveryUnit,
} from '../../domain/discovery-config.js';
import type { AutoIndexPolicy } from '../../domain/auto-index-policy.js';
import {
  MCP_SERVER_KEY,
  readMcpJson,
  type InitDeps,
} from './init.js';
import { projectMcpConfigPath, serversBagKey, type McpClientId } from './mcp-clients.js';
import type {
  AloraMountSelection,
  AloraTemplateSelection,
  ResolvedTemplatePath,
} from './alora-product-template.js';

export type DiscoverySetupDeps = InitDeps & {
  existsSync?: (p: string) => boolean;
  mkdirSync?: (p: string, opts?: { recursive?: boolean }) => void;
  writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
  readFileSync?: (p: string, encoding: BufferEncoding) => string;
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

export function extraRootsFromDiscovery(
  config: DiscoveryConfig,
  primaryPath: string,
): string[] {
  const primaryKey = pathKey(primaryPath);
  return config.units
    .filter((u) => pathKey(u.path) !== primaryKey)
    .map((u) => path.resolve(u.path));
}

export function codeProfileFromDiscovery(
  config: DiscoveryConfig,
  primaryPath: string,
): string | undefined {
  const primary = pickPrimaryUnit(config, primaryPath);
  return primary.codeProfile;
}

function readJsonFile(
  filePath: string,
  deps: DiscoverySetupDeps,
): Record<string, unknown> | null {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readFileSync = deps.readFileSync ?? ((p, enc) => fs.readFileSync(p, enc));
  if (!existsSync(filePath)) return null;
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return raw as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function readProjectDiscoveryHash(
  configRoot: string,
  client: McpClientId,
  deps: DiscoverySetupDeps = {},
): string | undefined {
  const filePath = projectMcpConfigPath(configRoot, client);
  const doc = readMcpJson(filePath, deps);
  if (!doc) return undefined;
  const bag = doc[serversBagKey(client)];
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return undefined;
  const entry = (bag as Record<string, unknown>)[MCP_SERVER_KEY];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return undefined;
  const env = (entry as { env?: Record<string, string> }).env;
  return env?.[DISCOVERY_HASH_ENV]?.trim();
}

/**
 * True when derived MCP / mounts / exclude already record this `inputHash`.
 */
export function discoveryDerivedArtifactsMatchHash(
  config: DiscoveryConfig,
  opts: {
    mcpWriteRoots: string[];
    clients: McpClientId[];
    deps?: DiscoverySetupDeps;
  },
): boolean {
  const deps = opts.deps ?? {};
  const expected = config.inputHash;
  let sawMcpStamp = false;
  for (const root of opts.mcpWriteRoots) {
    for (const client of opts.clients) {
      const stamp = readProjectDiscoveryHash(root, client, deps);
      if (!stamp) continue;
      sawMcpStamp = true;
      if (stamp !== expected) return false;
    }
  }
  if (!sawMcpStamp) return false;

  for (const unit of config.units) {
    if (unit.mounts && unit.mounts.length > 0) {
      const filePath = mountsConfigPath(unit.path);
      const raw = readJsonFile(filePath, deps);
      if (!raw || raw.sourceHash !== expected) return false;
    }
    if (unit.excludePathPrefixes && unit.excludePathPrefixes.length > 0) {
      const filePath = textExcludeConfigPath(unit.path);
      const raw = readJsonFile(filePath, deps);
      if (!raw || raw.sourceHash !== expected) return false;
    }
  }
  return true;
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
