/** Plugins that ship inside this package (ADR-0058). The only file that names them. */
import { aloraPlugin } from './alora/index.js';
import type { PluginLoader } from './types.js';

export const BUILTIN_PLUGINS: Readonly<Record<string, PluginLoader>> = {
  alora: () => aloraPlugin,
};
