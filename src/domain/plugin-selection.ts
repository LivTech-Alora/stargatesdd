/**
 * Which plugins are enabled on this machine (ADR-0058).
 *
 * Precedence: `STARGATE_PLUGINS` (comma list; empty or `none` = no plugins) →
 * `~/.stargate/plugins.json` `{ "enabled": [...] }` → `DEFAULT_PLUGINS`.
 * MCP entries carry no env (ADR-0057), so the file is the operator switch.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PLUGINS: readonly string[] = ['alora'];
export const STARGATE_HOME_DIR = '.stargate';
export const PLUGINS_FILE = 'plugins.json';

export type PluginSelectionSource = 'env' | 'file' | 'default';

export type PluginSelection = {
  enabled: string[];
  source: PluginSelectionSource;
  file: string;
  /** Set when the file exists but cannot be used (defaults apply). */
  error?: string;
};

export type PluginSelectionDeps = {
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
  readFileSync?: (p: string, encoding: BufferEncoding) => string;
  existsSync?: (p: string) => boolean;
};

export function pluginSelectionPath(homedir: () => string = os.homedir): string {
  return path.join(homedir(), STARGATE_HOME_DIR, PLUGINS_FILE);
}

function parseIdList(raw: string): string[] {
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return ids.length === 1 && ids[0]!.toLowerCase() === 'none' ? [] : ids;
}

export function readPluginSelection(deps: PluginSelectionDeps = {}): PluginSelection {
  const env = deps.env ?? process.env;
  const file = pluginSelectionPath(deps.homedir);
  if (env.STARGATE_PLUGINS !== undefined) {
    return { enabled: parseIdList(env.STARGATE_PLUGINS), source: 'env', file };
  }
  const existsSync = deps.existsSync ?? fs.existsSync;
  if (!existsSync(file)) return { enabled: [...DEFAULT_PLUGINS], source: 'default', file };
  try {
    const raw = JSON.parse((deps.readFileSync ?? fs.readFileSync)(file, 'utf8')) as { enabled?: unknown };
    if (!Array.isArray(raw.enabled) || !raw.enabled.every((v) => typeof v === 'string')) {
      throw new Error('"enabled" must be an array of plugin ids');
    }
    return { enabled: [...new Set(raw.enabled.map((v) => v.trim()).filter(Boolean))], source: 'file', file };
  } catch (e) {
    return {
      enabled: [...DEFAULT_PLUGINS],
      source: 'default',
      file,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export function writePluginSelection(
  enabled: readonly string[],
  deps: {
    homedir?: () => string;
    mkdirSync?: (p: string, opts: { recursive: boolean }) => void;
    writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
  } = {},
): string {
  const file = pluginSelectionPath(deps.homedir);
  (deps.mkdirSync ?? ((p, o) => fs.mkdirSync(p, o)))(path.dirname(file), { recursive: true });
  (deps.writeFileSync ?? ((p, d, e) => fs.writeFileSync(p, d, e)))(
    file,
    `${JSON.stringify({ enabled: [...new Set(enabled)].sort() }, null, 2)}\n`,
    'utf8',
  );
  return file;
}
