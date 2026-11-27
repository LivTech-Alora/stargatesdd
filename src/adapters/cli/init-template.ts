/**
 * `init` template seam (ADR-0058). A plugin can contribute a product template
 * that turns a folder layout into discovery units, index-now units, and its own
 * per-repo artifacts. The core `init` flow stays generic.
 */
import type { AutoIndexPolicy } from '../../domain/auto-index-policy.js';
import type { GeneratedDiscoveryUnit } from './discovery-setup.js';
import type { InitPageConfig, InitPageModel } from './setup-page.js';

/** One unit for the optional index-now step. */
export type IndexNowUnit = {
  path: string;
  key: string;
  /** Omit for the default code+text set. */
  specialistIds?: string[];
  codeProfile?: string;
  note?: string;
};

export type InitTemplateOptions = {
  target: string;
  workspaceFile?: string;
  explicitExtraRoots?: string[];
  /** Non-interactive flags. False when a page POST is supplied. */
  yes: boolean;
  includeDb?: boolean;
  indexNow?: boolean;
  enableOptional?: string[];
  connectRepo?: string;
  connectLabel?: string;
  autoIndex: AutoIndexPolicy;
  /** Ticket page POST (ADR-0062). When set, the template does not prompt. */
  page?: InitPageConfig;
  log: (message: string) => void;
};

export type InitTemplateResult = {
  primaryPath: string;
  units: GeneratedDiscoveryUnit[];
  indexNowUnits: IndexNowUnit[];
  indexNow: boolean;
  autoIndex: AutoIndexPolicy;
  /** Template-owned per-repo artifacts (seeds). Returns the files written. */
  writeArtifacts(ctx: { roots: string[]; forceDefaults?: boolean; log: (message: string) => void }): string[];
};

export interface InitTemplate {
  /** Name used by `init --template <id>`. */
  readonly id: string;
  /** Whether `init` offers this template for the folder without `--template`. */
  shouldOffer(opts: { target: string; workspaceFile?: string }): boolean;
  /** Filled defaults for the ticket init page. */
  pageModel?(opts: InitTemplateOptions): InitPageModel;
  /** Run the template; undefined when the operator chose the generic flow. */
  run(opts: InitTemplateOptions): Promise<InitTemplateResult | undefined>;
  /** Known-unit defaults for the generic flow (`--seed-defaults`). Returns the files written. */
  seedDefaults?(roots: readonly string[], opts: { force?: boolean; log: (message: string) => void }): string[];
}

/** Retry commands an operator can paste after a failed index-now. */
export function formatPasteableIndexCommands(units: IndexNowUnit[]): string[] {
  return units.map((u) => {
    const spec = u.specialistIds?.length ? ` --specialistIds ${u.specialistIds.join(',')}` : '';
    return `  stargate-sdd index "${u.path.replace(/\\/g, '/')}"${spec}`;
  });
}
