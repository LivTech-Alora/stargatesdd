/**
 * `stargate-sdd plugins list|enable <id>|disable <id>` (ADR-0058). Writes the
 * machine selection file `~/.stargate/plugins.json`; MCP clients pick it up on
 * their next start, and the next index re-parses repos whose enrichers changed.
 */
import {
  readPluginSelection,
  writePluginSelection,
  type PluginSelectionDeps,
} from '../../domain/plugin-selection.js';
import { availablePluginIds, createPluginRegistry } from '../../plugins/registry.js';
import type { PluginLoader } from '../../plugins/types.js';

export class PluginsCliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PluginsCliError';
  }
}

export type PluginsCliDeps = PluginSelectionDeps & {
  catalog?: Readonly<Record<string, PluginLoader>>;
  log?: (message: string) => void;
  writeSelection?: (enabled: readonly string[]) => string;
};

const USAGE = 'Usage: stargate-sdd plugins list | enable <id> | disable <id>';

export function runPlugins(argv: string[], deps: PluginsCliDeps = {}): void {
  const log = deps.log ?? console.log;
  const [action = 'list', id] = argv;
  const available = availablePluginIds(deps.catalog);
  const selection = readPluginSelection(deps);

  if (action === 'list') {
    const registry = createPluginRegistry(selection.enabled, { catalog: deps.catalog, warn: () => undefined });
    const where = { env: 'STARGATE_PLUGINS', file: selection.file.replace(/\\/g, '/'), default: 'built-in default' };
    log(`Plugins (selection: ${where[selection.source]})`);
    if (selection.error) log(`  ! ${selection.file} ignored: ${selection.error}`);
    for (const pluginId of available) {
      const plugin = registry.enabled.find((p) => p.id === pluginId);
      log(`  [${plugin ? 'on ' : 'off'}] ${pluginId}${plugin ? `  ${plugin.description}` : ''}`);
    }
    for (const issue of registry.issues) log(`  [err] ${issue.id}  ${issue.reason}`);
    return;
  }

  if (action !== 'enable' && action !== 'disable') throw new PluginsCliError(USAGE);
  if (!id) throw new PluginsCliError(`Missing plugin id. ${USAGE}`);
  if (!available.includes(id)) {
    throw new PluginsCliError(`Unknown plugin '${id}'. Available: ${available.join(', ') || 'none'}.`);
  }
  if (selection.source === 'env') {
    log('Note: STARGATE_PLUGINS is set in this shell and overrides the file.');
  }
  const next = new Set(selection.enabled);
  if (action === 'enable') next.add(id);
  else next.delete(id);
  const file = (deps.writeSelection ?? ((enabled) => writePluginSelection(enabled, deps)))([...next]);
  log(`${action === 'enable' ? 'Enabled' : 'Disabled'} ${id} → ${file.replace(/\\/g, '/')}`);
  log('Restart your MCP client. The next index re-parses repos whose code enrichers changed.');
}
