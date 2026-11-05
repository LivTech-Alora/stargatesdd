/**
 * StarGate plugin contract (ADR-0058). A plugin adds domain knowledge on top of
 * the generic core: code enrichers, code profiles, folder → profile hints, and
 * an optional `init` template. The core never imports a plugin directly; the
 * builtin catalog (`builtin.ts`) is the only wiring point.
 */
import type { CodeCatalogContribution } from '../specialists/code/catalog.js';
import type { InitTemplate } from '../adapters/cli/init-template.js';

export interface StarGatePlugin extends CodeCatalogContribution {
  readonly id: string;
  /** One line for `stargate-sdd plugins list`. */
  readonly description: string;
  /** Folder basename (lowercase) → profile id, used when no discovery unit declares one. */
  readonly folderProfiles?: Readonly<Record<string, string>>;
  readonly init?: InitTemplate;
}

/** Lazy loader: a throwing loader disables only that plugin. */
export type PluginLoader = () => StarGatePlugin;
