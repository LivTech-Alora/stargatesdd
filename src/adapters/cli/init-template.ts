/**
 * `init` template seam (ADR-0058). A plugin can contribute a product template
 * that turns a folder layout into discovery units, index-now units, and its own
 * per-repo artifacts. The core `init` flow stays generic.
 */
import { z } from 'zod';
import { AutoIndexPolicySchema, type AutoIndexPolicy } from '../../domain/auto-index-policy.js';
import type { GeneratedDiscoveryUnit } from './discovery-setup.js';

export interface InitPageRowModel {
  readonly key: string;
  readonly path: string;
  readonly placeholder: string;
  readonly group: 'core' | 'companion' | 'optional';
  readonly enabled: boolean;
  readonly required: boolean;
  readonly roleLabel?: string;
  /** Classic companion: sticky opt-in, default off. */
  readonly stickyControl?: boolean;
}

export interface InitPageModel {
  readonly templateOffered: boolean;
  readonly notice?: string;
  readonly rows: readonly InitPageRowModel[];
  readonly includeDb: boolean;
  readonly includeDbDetected: boolean;
  readonly indexNow: boolean;
  readonly autoIndex: AutoIndexPolicy;
  readonly connectEnabled: boolean;
  readonly connectPath: string;
  readonly connectLabel: string;
  readonly classicSticky: boolean;
}

export interface InitPageRowConfig {
  readonly key: string;
  readonly path: string;
  readonly enabled: boolean;
  readonly exclude: boolean;
}

export interface InitPageConfig {
  readonly useTemplate: boolean;
  readonly rows: readonly InitPageRowConfig[];
  readonly classicSticky: boolean;
  readonly connectEnabled: boolean;
  readonly connectPath: string;
  readonly connectLabel: string;
  readonly extraPaths: readonly string[];
  readonly includeDb: boolean;
  readonly indexNow: boolean;
  readonly autoIndex: AutoIndexPolicy;
}

const InitPageConfigSchema = z
  .object({
    useTemplate: z.boolean(),
    rows: z.array(
      z
        .object({
          key: z.string().min(1),
          path: z.string(),
          enabled: z.boolean(),
          exclude: z.boolean(),
        })
        .strict(),
    ),
    classicSticky: z.boolean(),
    connectEnabled: z.boolean(),
    connectPath: z.string(),
    connectLabel: z.string(),
    extraPaths: z.array(z.string()).default(() => []),
    includeDb: z.boolean(),
    indexNow: z.boolean(),
    autoIndex: AutoIndexPolicySchema,
  })
  .strict();

export class InitPageConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InitPageConfigError';
  }
}

export function parseInitPageConfig(raw: unknown): InitPageConfig {
  const parsed = InitPageConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
    throw new InitPageConfigError(`Invalid init config — ${issues.join('; ')}`);
  }
  return parsed.data;
}

export function defaultInitPageConfig(model: InitPageModel): InitPageConfig {
  return {
    useTemplate: model.templateOffered,
    rows: model.rows.map((row) => ({
      key: row.key,
      path: row.path,
      enabled: row.group === 'optional' ? row.enabled : true,
      exclude: false,
    })),
    classicSticky: model.classicSticky,
    connectEnabled: model.connectEnabled,
    connectPath: model.connectPath,
    connectLabel: model.connectLabel,
    extraPaths: [],
    includeDb: model.includeDb,
    indexNow: model.indexNow,
    autoIndex: model.autoIndex,
  };
}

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
