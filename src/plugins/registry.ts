import path from 'node:path';
import type { InitTemplate } from '../adapters/cli/init-template.js';
import { buildCodeCatalog, type CodeCatalog } from '../specialists/code/catalog.js';
import { BUILTIN_PLUGINS } from './builtin.js';
import type { PluginLoader, StarGatePlugin } from './types.js';

export type PluginIssue = { id: string; reason: string };

/** Enabled plugins resolved for one process (ADR-0058). */
export interface PluginRegistry {
  readonly enabled: readonly StarGatePlugin[];
  /** Requested ids that are unknown or failed to load. */
  readonly issues: readonly PluginIssue[];
  readonly code: CodeCatalog;
  /** Profile implied by the repo folder name, from enabled plugins only. */
  folderProfile(repoRoot: string): string | undefined;
  initTemplates(): InitTemplate[];
}

export type PluginRegistryOptions = {
  catalog?: Readonly<Record<string, PluginLoader>>;
  /** Issue reporter (default: stderr). Never throws: StarGate runs without the plugin. */
  warn?: (message: string) => void;
};

/** Ids of every plugin this install can load. */
export function availablePluginIds(catalog: Readonly<Record<string, PluginLoader>> = BUILTIN_PLUGINS): string[] {
  return Object.keys(catalog).sort();
}

export function createPluginRegistry(
  ids: readonly string[],
  opts: PluginRegistryOptions = {},
): PluginRegistry {
  const catalog = opts.catalog ?? BUILTIN_PLUGINS;
  const warn = opts.warn ?? ((message: string) => console.error(message));
  const enabled: StarGatePlugin[] = [];
  const issues: PluginIssue[] = [];

  for (const id of new Set(ids)) {
    const load = Object.hasOwn(catalog, id) ? catalog[id] : undefined;
    if (!load) {
      issues.push({ id, reason: `unknown plugin (available: ${availablePluginIds(catalog).join(', ') || 'none'})` });
      continue;
    }
    try {
      enabled.push(load());
    } catch (e) {
      issues.push({ id, reason: `failed to load: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  for (const issue of issues) warn(`[StarGate] plugin '${issue.id}' disabled — ${issue.reason}`);

  const code = buildCodeCatalog(enabled);
  const folderProfiles = new Map<string, string>();
  for (const plugin of enabled) {
    for (const [folder, profile] of Object.entries(plugin.folderProfiles ?? {})) {
      folderProfiles.set(folder.toLowerCase(), profile);
    }
  }

  return {
    enabled,
    issues,
    code,
    folderProfile(repoRoot) {
      return folderProfiles.get(path.basename(path.resolve(repoRoot)).toLowerCase());
    },
    initTemplates() {
      return enabled.flatMap((p) => (p.init ? [p.init] : []));
    },
  };
}
