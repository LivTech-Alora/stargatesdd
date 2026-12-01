/**
 * Alora product template for `init` (ADR-0048, ADR-0062).
 *
 * Confirms/remaps a filled product shape (CORE + default companions + optional
 * APIs + Connect another). Does **not** map the epic/ticket folder.
 * Interactive runtime is the one-shot localhost page. `--yes` stays flags.
 * Never an HTML UI inside MCP.
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolveCodeWorkspaceFolders } from '../../../domain/code-workspace.js';
import type { AutoIndexPolicy } from '../../../domain/auto-index-policy.js';
import type { InitPageConfig, InitPageModel, InitPageRowModel } from '../../../adapters/cli/setup-page.js';
import type { IndexNowUnit } from '../../../adapters/cli/init-template.js';

export const ALORA_PRODUCT_TEMPLATE_ID = 'alora-product-v1';

export const ALORA_PRIMARY_KEY = 'alora-plus';

export type AloraTemplateCompanionRole = {
  key: string;
  pathPlaceholder: string;
  /** Sticky by default when path resolves (classic defaults false). */
  defaultSticky: boolean;
  optional?: boolean;
  roleLabel?: string;
};

export const ALORA_PRODUCT_TEMPLATE: {
  templateId: string;
  primary: AloraTemplateCompanionRole;
  companions: AloraTemplateCompanionRole[];
  optionalCompanions: AloraTemplateCompanionRole[];
} = {
  templateId: ALORA_PRODUCT_TEMPLATE_ID,
  primary: {
    key: ALORA_PRIMARY_KEY,
    pathPlaceholder: 'C:\\Repo\\alora-plus',
    defaultSticky: true,
  },
  companions: [
    {
      key: 'aloradatabase',
      pathPlaceholder: 'C:\\Repo\\aloradatabase',
      defaultSticky: true,
    },
    {
      key: 'alora-plus-ui',
      pathPlaceholder: 'C:\\Repo\\alora-plus-ui',
      defaultSticky: true,
    },
    {
      key: 'alora-central-documentation',
      pathPlaceholder: 'C:\\Repo\\alora-central-documentation',
      defaultSticky: true,
    },
    {
      key: 'aloraclassic',
      pathPlaceholder: 'C:\\Repo\\aloraclassic',
      defaultSticky: false,
    },
  ],
  optionalCompanions: [
    {
      key: 'webservice2',
      pathPlaceholder: '<map local path>',
      defaultSticky: false,
      optional: true,
      roleLabel: '.NET Web Services API',
    },
    {
      key: 'alora-gateway',
      pathPlaceholder: '<map local path>',
      defaultSticky: false,
      optional: true,
      roleLabel: 'Gateway / Integration',
    },
    {
      key: 'alora-ai-orchestrator-api',
      pathPlaceholder: '<map local path>',
      defaultSticky: false,
      optional: true,
      roleLabel: 'AI API',
    },
    {
      key: 'oasiscalculator',
      pathPlaceholder: '<map local path>',
      defaultSticky: false,
      optional: true,
      roleLabel: 'OASIS calculations',
    },
  ],
};

export type ResolvedTemplatePath = {
  key: string;
  path: string | undefined;
  /** Path came from workspace / explicit roots (not placeholder). */
  fromDisk: boolean;
  sticky: boolean;
  enabled: boolean;
  optional: boolean;
  roleLabel?: string;
};

export type ConnectAnotherSelection = {
  enabled: boolean;
  path?: string;
  label?: string;
};

export type AloraTemplateSelection = {
  templateId: string;
  /** False when operator escaped to the generic (non-Alora) init flow. */
  usedTemplate: boolean;
  primaryPath: string;
  /** Sticky companion roots (excludes primary; never includes epic folder). */
  stickyExtras: string[];
  includeDb: boolean;
  indexNow: boolean;
  /** Attach policy — ADR-0019 levels (+ ask default). */
  autoIndex: AutoIndexPolicy;
  /** Watcher opt-in (informational; disable via STARGATE_WATCH=0). */
  watchEnabled: boolean;
  connectAnother: ConnectAnotherSelection;
  /** Directories added on the init page. Omitted on the flag path. */
  extraDirectories?: string[];
  /** Rows after remap (for summary / tests). */
  rows: ResolvedTemplatePath[];
};

export interface AloraTemplateFlowOpts {
  /** Primary / --target path (may be remapped). */
  readonly target: string;
  readonly workspaceFile?: string;
  readonly explicitExtraRoots?: string[];
  /** Non-interactive flags. The page path ignores this. */
  readonly yes?: boolean;
  readonly includeDb?: boolean;
  readonly indexNow?: boolean;
  readonly enableOptional?: string[];
  readonly connectRepo?: string;
  readonly connectLabel?: string;
  readonly autoIndex?: AutoIndexPolicy;
  readonly watchEnabled?: boolean;
  /** Ticket page POST (ADR-0062). When set, this is the interactive result. */
  readonly page?: InitPageConfig;
  readonly log?: (message: string) => void;
  readonly existsSync?: (p: string) => boolean;
  readonly readdirSync?: (p: string) => string[];
}

function normalizePath(p: string): string {
  return path.resolve(p).replace(/\\/g, '/');
}

function basenameKey(p: string): string {
  return path.basename(path.resolve(p)).toLowerCase();
}

/** Detect .sqlproj or dbo-style layout for Include db default. */
export function detectAloraDbLayout(
  rootPath: string,
  deps: {
    existsSync?: (p: string) => boolean;
    readdirSync?: (p: string) => string[];
  } = {},
): boolean {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readdirSync = deps.readdirSync ?? ((p) => fs.readdirSync(p));
  const root = path.resolve(rootPath);
  if (!existsSync(root)) return false;
  try {
    const entries = readdirSync(root);
    if (entries.some((e) => e.toLowerCase().endsWith('.sqlproj'))) return true;
    if (entries.some((e) => e.toLowerCase() === 'dbo')) return true;
    // Common Alora layout: nested sqlproj under "Alora Databases"
    for (const e of entries) {
      const child = path.join(root, e);
      if (!existsSync(child)) continue;
      try {
        const nested = readdirSync(child);
        if (nested.some((n) => n.toLowerCase().endsWith('.sqlproj'))) return true;
        if (nested.some((n) => n.toLowerCase() === 'dbo')) return true;
      } catch {
        // skip non-dirs
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Whether init should offer the Alora product template.
 * ON when target basename is alora-plus or the workspace lists alora-plus
 * (`init --template` / `--no-template` override this in the core).
 */
export function shouldOfferAloraTemplate(opts: {
  target: string;
  workspaceFile?: string;
  existsSync?: (p: string) => boolean;
}): boolean {
  if (basenameKey(opts.target) === ALORA_PRIMARY_KEY) return true;
  if (opts.workspaceFile) {
    const existsSync = opts.existsSync ?? fs.existsSync;
    const abs = path.resolve(opts.workspaceFile);
    if (!existsSync(abs)) return false;
    try {
      const folders = resolveCodeWorkspaceFolders(abs);
      return folders.some((f) => basenameKey(f) === ALORA_PRIMARY_KEY);
    } catch {
      return false;
    }
  }
  return false;
}

/** Collect candidate paths by basename from workspace + explicit extras + target. */
export function collectPathsByBasename(
  opts: {
    target: string;
    workspaceFile?: string;
    explicitExtraRoots?: string[];
  },
  deps: { existsSync?: (p: string) => boolean } = {},
): Map<string, string> {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const byBase = new Map<string, string>();
  const add = (p: string | undefined) => {
    if (!p) return;
    const abs = path.resolve(p);
    byBase.set(basenameKey(abs), abs);
  };
  add(opts.target);
  if (opts.explicitExtraRoots) {
    for (const r of opts.explicitExtraRoots) add(r);
  }
  if (opts.workspaceFile) {
    const abs = path.resolve(opts.workspaceFile);
    if (existsSync(abs)) {
      try {
        for (const folder of resolveCodeWorkspaceFolders(abs)) {
          add(folder);
        }
      } catch {
        // ignore invalid workspace
      }
    }
  }
  return byBase;
}

function initialRows(byBase: Map<string, string>): ResolvedTemplatePath[] {
  const rows: ResolvedTemplatePath[] = [];
  const primaryHit = byBase.get(ALORA_PRIMARY_KEY);
  rows.push({
    key: ALORA_PRIMARY_KEY,
    path: primaryHit,
    fromDisk: Boolean(primaryHit),
    sticky: true,
    enabled: true,
    optional: false,
  });

  for (const c of ALORA_PRODUCT_TEMPLATE.companions) {
    const hit = byBase.get(c.key);
    const sticky = c.defaultSticky && Boolean(hit);
    rows.push({
      key: c.key,
      path: hit,
      fromDisk: Boolean(hit),
      sticky,
      enabled: sticky || Boolean(hit && c.defaultSticky),
      optional: false,
    });
    // Default companions with a resolved path are sticky. Classic stays optional.
    if (hit && c.key !== 'aloraclassic') {
      const last = rows[rows.length - 1]!;
      last.sticky = true;
      last.enabled = true;
    }
    if (hit && c.key === 'aloraclassic') {
      const last = rows[rows.length - 1]!;
      last.enabled = true;
      last.sticky = false;
    }
  }

  for (const o of ALORA_PRODUCT_TEMPLATE.optionalCompanions) {
    const hit = byBase.get(o.key);
    rows.push({
      key: o.key,
      path: hit,
      fromDisk: Boolean(hit),
      sticky: false,
      enabled: false,
      optional: true,
      roleLabel: o.roleLabel,
    });
  }
  return rows;
}

function displayPath(row: ResolvedTemplatePath): string {
  if (row.path) return row.path.replace(/\\/g, '/');
  const ph =
    ALORA_PRODUCT_TEMPLATE.companions.find((c) => c.key === row.key)?.pathPlaceholder ??
    ALORA_PRODUCT_TEMPLATE.optionalCompanions.find((c) => c.key === row.key)?.pathPlaceholder ??
    ALORA_PRODUCT_TEMPLATE.primary.pathPlaceholder;
  return ph;
}

/** Screen B summary lines (English). */
export function formatTemplateSummary(rows: ResolvedTemplatePath[]): string[] {
  const primary = rows.find((r) => r.key === ALORA_PRIMARY_KEY);
  const defaults = rows.filter((r) => !r.optional && r.key !== ALORA_PRIMARY_KEY);
  const stickyDefaults = defaults.filter((r) => r.sticky && r.path).map((r) => r.key);
  const classic = defaults.find((r) => r.key === 'aloraclassic');
  const lines = [
    'Alora product template — review defaults (edit paths on next screen)',
    '',
    `  Primary:  ${displayPath(primary ?? { key: ALORA_PRIMARY_KEY, path: undefined, fromDisk: false, sticky: true, enabled: true, optional: false })}                   code+text, profile=alora`,
    `  Extras:   ${stickyDefaults.filter((k) => k !== 'aloraclassic').join(', ') || '(none resolved yet)'}`,
    `            aloraclassic (companion; sticky ${classic?.sticky ? 'Y' : 'optional/N'})`,
    '  Optional: (none checked) webservice2, alora-gateway,',
    '            alora-ai-orchestrator-api, oasiscalculator',
    '            + Connect another repo…',
    '  Clients:  VS Code + Claude Code (default; detection is only a suggestion)',
    '  UI note:  alora-plus-ui indexes as code+text (no dedicated ui specialist yet)',
    '',
    '  Paths may be placeholders — remap what differs on this machine.',
    '  Epic/ticket folder is NOT remapped here (it is the --workspace epic root).',
    '  Exclude a companion from sticky extras with "-" on the remap screen.',
  ];
  return lines;
}

export function buildStickyExtrasFromRows(
  rows: ResolvedTemplatePath[],
  connect: ConnectAnotherSelection,
  extraDirectories: readonly string[] = [],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.key === ALORA_PRIMARY_KEY) {
      if (row.path) seen.add(normalizePath(row.path).toLowerCase());
      continue;
    }
    if (!row.sticky || !row.enabled || !row.path) continue;
    const key = normalizePath(row.path).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(path.resolve(row.path));
  }
  if (connect.enabled && connect.path) {
    const key = normalizePath(connect.path).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(path.resolve(connect.path));
    }
  }
  for (const extra of extraDirectories) {
    if (!extra.trim()) continue;
    const key = normalizePath(extra).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(path.resolve(extra));
  }
  return out;
}

export function buildIndexNowUnits(selection: AloraTemplateSelection): IndexNowUnit[] {
  const units: IndexNowUnit[] = [];
  units.push({
    path: selection.primaryPath,
    key: ALORA_PRIMARY_KEY,
    codeProfile: 'alora',
  });

  for (const row of selection.rows) {
    if (row.key === ALORA_PRIMARY_KEY) continue;
    if (!row.sticky || !row.enabled || !row.path) continue;
    if (row.key === 'aloradatabase') {
      units.push({
        path: row.path,
        key: row.key,
        specialistIds: selection.includeDb ? ['code', 'text', 'db'] : undefined,
        note: selection.includeDb
          ? 'include db'
          : 'db not included — db search will be empty until re-index with --specialistIds code,text,db',
      });
      continue;
    }
    if (row.key === 'alora-plus-ui') {
      units.push({
        path: row.path,
        key: row.key,
        note: 'code+text (no dedicated ui specialist — omit specialistIds)',
      });
      continue;
    }
    units.push({ path: row.path, key: row.key });
  }

  if (selection.connectAnother.enabled && selection.connectAnother.path) {
    units.push({
      path: selection.connectAnother.path,
      key: selection.connectAnother.label || path.basename(selection.connectAnother.path),
    });
  }
  appendDirectoryUnits(units, selection.extraDirectories ?? []);
  return units;
}

/** Append page extra directories. Skips blanks and paths already in `units`. */
function appendDirectoryUnits(units: IndexNowUnit[], directories: readonly string[]): void {
  const seenPaths = new Set(units.map((unit) => normalizePath(unit.path).toLowerCase()));
  const seenKeys = new Set(units.map((unit) => unit.key.toLowerCase()));
  for (const dir of directories) {
    if (!dir.trim()) continue;
    const abs = path.resolve(dir);
    const pathKey = normalizePath(abs).toLowerCase();
    if (seenPaths.has(pathKey)) continue;
    const base = path.basename(abs).trim() || 'extra';
    let key = base;
    if (seenKeys.has(key.toLowerCase())) {
      let n = 2;
      while (seenKeys.has(`${base}-${n}`.toLowerCase())) n += 1;
      key = `${base}-${n}`;
    }
    seenPaths.add(pathKey);
    seenKeys.add(key.toLowerCase());
    units.push({ path: abs, key });
  }
}

export function formatIndexNowPlan(units: IndexNowUnit[]): string[] {
  const lines = ['Index now?', '', '  Units to index:'];
  for (const u of units) {
    let specs: string;
    if (u.specialistIds?.length) {
      specs = `specialistIds: ${u.specialistIds.join(',')}`;
    } else if (u.key === 'alora-plus-ui') {
      specs = 'specialistIds: code+text (default omit; no ui specialist)';
    } else {
      specs = 'specialistIds: (default = code+text via omit)';
    }
    const profile = u.codeProfile ? `  profile=${u.codeProfile}` : '';
    lines.push(`    - ${u.key.padEnd(28)} ${specs}${profile}`);
    if (u.note) lines.push(`      ${u.note}`);
  }
  return lines;
}

export interface AloraTemplateDraft {
  readonly rows: ResolvedTemplatePath[];
  readonly connect: ConnectAnotherSelection;
  readonly dbDetected: boolean;
}

function placeholderFor(key: string): string {
  if (key === ALORA_PRIMARY_KEY) return ALORA_PRODUCT_TEMPLATE.primary.pathPlaceholder;
  return (
    ALORA_PRODUCT_TEMPLATE.companions.find((c) => c.key === key)?.pathPlaceholder ??
    ALORA_PRODUCT_TEMPLATE.optionalCompanions.find((c) => c.key === key)?.pathPlaceholder ??
    ''
  );
}

/** Filled rows, flag-enabled optionals, and connect-another before yes-mode or the page. */
export function prepareAloraTemplateDraft(opts: AloraTemplateFlowOpts): AloraTemplateDraft {
  const existsSync = opts.existsSync ?? fs.existsSync;
  const byBase = collectPathsByBasename(
    {
      target: opts.target,
      workspaceFile: opts.workspaceFile,
      explicitExtraRoots: opts.explicitExtraRoots,
    },
    { existsSync },
  );
  if (basenameKey(opts.target) === ALORA_PRIMARY_KEY) {
    byBase.set(ALORA_PRIMARY_KEY, path.resolve(opts.target));
  }

  let rows = initialRows(byBase);
  if (opts.enableOptional && opts.enableOptional.length > 0) {
    const enable = new Set(opts.enableOptional.map((k) => k.toLowerCase()));
    rows = rows.map((r) => {
      if (!r.optional || !enable.has(r.key)) return r;
      if (!r.path || !existsSync(r.path)) return r;
      return { ...r, enabled: true, sticky: true };
    });
  }

  const primary = rows.find((r) => r.key === ALORA_PRIMARY_KEY);
  if (primary && !primary.path) {
    primary.path = path.resolve(opts.target);
    primary.fromDisk = existsSync(primary.path);
  }

  let connect: ConnectAnotherSelection = { enabled: false };
  if (opts.connectRepo) {
    const resolved = path.resolve(opts.connectRepo);
    if (existsSync(resolved)) {
      connect = { enabled: true, path: resolved, label: opts.connectLabel };
    }
  }

  const dbRow = rows.find((r) => r.key === 'aloradatabase');
  const dbPath = dbRow?.path && existsSync(dbRow.path) ? path.resolve(dbRow.path) : undefined;
  const dbDetected = dbPath
    ? detectAloraDbLayout(dbPath, { existsSync, readdirSync: opts.readdirSync })
    : false;
  return { rows, connect, dbDetected };
}

/** Page model for interactive init. Defaults match `--yes` plus the same flags. */
export function buildAloraInitPageModel(opts: AloraTemplateFlowOpts): InitPageModel {
  const existsSync = opts.existsSync ?? fs.existsSync;
  const draft = prepareAloraTemplateDraft(opts);
  const rows: InitPageRowModel[] = draft.rows.map((r) => ({
    key: r.key,
    path: r.path ? r.path.replace(/\\/g, '/') : '',
    placeholder: placeholderFor(r.key),
    group: r.key === ALORA_PRIMARY_KEY ? 'core' : r.optional ? 'optional' : 'companion',
    enabled: r.optional ? r.enabled : Boolean(r.path && existsSync(r.path)),
    required: r.key === ALORA_PRIMARY_KEY,
    ...(r.roleLabel ? { roleLabel: r.roleLabel } : {}),
    ...(r.key === 'aloraclassic' ? { stickyControl: true as const } : {}),
  }));
  const db = draft.rows.find((r) => r.key === 'aloradatabase');
  const dbUsable = Boolean(db?.path && existsSync(db.path));
  let includeDb = false;
  if (dbUsable) {
    if (opts.includeDb === true) includeDb = true;
    else if (opts.includeDb === false) includeDb = false;
    else includeDb = draft.dbDetected;
  }
  return {
    templateOffered: true,
    rows,
    includeDb,
    includeDbDetected: draft.dbDetected,
    indexNow: opts.indexNow === true,
    autoIndex: opts.autoIndex ?? 'ask',
    connectEnabled: draft.connect.enabled,
    connectPath: draft.connect.path ? draft.connect.path.replace(/\\/g, '/') : '',
    connectLabel: draft.connect.label ?? '',
    classicSticky: false,
  };
}

/**
 * Map one page POST onto the template selection. An untouched POST matches `--yes`.
 * Classic sticky is page-only and defaults off.
 */
export function selectionFromInitPage(
  draft: AloraTemplateDraft,
  config: InitPageConfig,
  deps: { existsSync?: (p: string) => boolean; watchEnabled?: boolean } = {},
): AloraTemplateSelection {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const posted = new Map(config.rows.map((r) => [r.key, r]));
  const rows = draft.rows.map((r) => ({ ...r }));

  for (const row of rows) {
    const edit = posted.get(row.key);
    const raw = (edit?.path ?? '').trim();
    const exclude = edit?.exclude === true || raw === '-';

    if (row.key === ALORA_PRIMARY_KEY) {
      if (exclude || !raw) {
        throw new Error('alora-plus (CORE) is required in Alora template mode; cannot exclude.');
      }
      const abs = path.resolve(raw);
      if (!existsSync(abs)) {
        throw new Error(`alora-plus path is required and must exist (got ${abs}).`);
      }
      row.path = abs;
      row.fromDisk = true;
      row.sticky = true;
      row.enabled = true;
      continue;
    }

    if (row.optional) {
      const enabled = edit?.enabled === true && !exclude;
      if (!enabled) {
        row.enabled = false;
        row.sticky = false;
        continue;
      }
      if (!raw) throw new Error(`Optional ${row.key} is enabled but has no path.`);
      const abs = path.resolve(raw);
      if (!existsSync(abs)) throw new Error(`Optional ${row.key} path does not exist: ${abs}`);
      row.path = abs;
      row.fromDisk = true;
      row.enabled = true;
      row.sticky = true;
      continue;
    }

    if (exclude || !raw) {
      row.sticky = false;
      row.enabled = false;
      continue;
    }
    const abs = path.resolve(raw);
    row.path = abs;
    row.fromDisk = true;
    if (!existsSync(abs)) {
      row.sticky = false;
      row.enabled = false;
      continue;
    }
    if (row.key === 'aloraclassic') {
      row.enabled = true;
      row.sticky = config.classicSticky;
    } else {
      row.enabled = true;
      row.sticky = true;
    }
  }

  let connect: ConnectAnotherSelection = { enabled: false };
  if (config.connectEnabled) {
    const raw = config.connectPath.trim();
    if (!raw) throw new Error('Connect another repo needs a path.');
    const abs = path.resolve(raw);
    if (!existsSync(abs)) throw new Error(`Connect another path does not exist: ${abs}`);
    const label = config.connectLabel.trim();
    connect = { enabled: true, path: abs, label: label || undefined };
  }

  const extraDirectories: string[] = [];
  for (const raw of config.extraPaths ?? []) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const abs = path.resolve(trimmed);
    if (!existsSync(abs)) throw new Error(`Extra directory does not exist: ${abs}`);
    extraDirectories.push(abs);
  }

  const primaryRow = rows.find((r) => r.key === ALORA_PRIMARY_KEY);
  if (!primaryRow?.path) throw new Error('alora-plus path is required and must exist.');
  const dbRow = rows.find((r) => r.key === 'aloradatabase');
  const dbOk = Boolean(dbRow?.path && dbRow.sticky && dbRow.enabled && existsSync(dbRow.path));

  return {
    templateId: ALORA_PRODUCT_TEMPLATE_ID,
    usedTemplate: true,
    primaryPath: path.resolve(primaryRow.path),
    stickyExtras: buildStickyExtrasFromRows(rows, connect, extraDirectories),
    includeDb: dbOk && config.includeDb,
    indexNow: config.indexNow,
    autoIndex: config.autoIndex,
    watchEnabled: deps.watchEnabled !== false,
    connectAnother: connect,
    extraDirectories,
    rows,
  };
}

function selectionFromYesFlags(
  draft: AloraTemplateDraft,
  opts: AloraTemplateFlowOpts,
  existsSync: (p: string) => boolean,
): AloraTemplateSelection {
  let rows = draft.rows.map((r) => ({ ...r }));
  const primary = rows.find((r) => r.key === ALORA_PRIMARY_KEY);
  if (!primary?.path || !existsSync(primary.path)) {
    throw new Error(`Alora template --yes requires an existing alora-plus path (target=${opts.target}).`);
  }
  rows = rows.map((r) => {
    if (r.key === ALORA_PRIMARY_KEY) return { ...r, sticky: true, enabled: true };
    if (r.optional) return r;
    if (r.key === 'aloraclassic') {
      return { ...r, sticky: false, enabled: Boolean(r.path && existsSync(r.path)) };
    }
    if (r.path && existsSync(r.path)) return { ...r, sticky: true, enabled: true };
    return { ...r, sticky: false, enabled: false };
  });

  const dbRow = rows.find((r) => r.key === 'aloradatabase');
  const dbPath = dbRow?.path && dbRow.sticky && existsSync(dbRow.path) ? path.resolve(dbRow.path) : undefined;
  let includeDb = false;
  if (dbPath) {
    if (opts.includeDb === true) includeDb = true;
    else if (opts.includeDb === false) includeDb = false;
    else includeDb = draft.dbDetected;
  }

  return {
    templateId: ALORA_PRODUCT_TEMPLATE_ID,
    usedTemplate: true,
    primaryPath: path.resolve(primary.path),
    stickyExtras: buildStickyExtrasFromRows(rows, draft.connect),
    includeDb,
    indexNow: opts.indexNow === true,
    autoIndex: opts.autoIndex ?? 'ask',
    watchEnabled: opts.watchEnabled !== false,
    connectAnother: draft.connect,
    rows,
  };
}

/**
 * Run the Alora product template.
 * `--yes` uses flags. A page POST is the interactive path. There is no TTY prompt.
 */
export async function runAloraProductTemplateFlow(
  opts: AloraTemplateFlowOpts,
): Promise<AloraTemplateSelection> {
  const existsSync = opts.existsSync ?? fs.existsSync;
  const draft = prepareAloraTemplateDraft(opts);
  if (opts.page && !opts.page.useTemplate) {
    return {
      templateId: ALORA_PRODUCT_TEMPLATE_ID,
      usedTemplate: false,
      primaryPath: path.resolve(opts.target),
      stickyExtras: [],
      includeDb: false,
      indexNow: opts.page.indexNow,
      autoIndex: opts.page.autoIndex,
      watchEnabled: opts.watchEnabled !== false,
      connectAnother: { enabled: false },
      rows: draft.rows.map((r) => ({ ...r })),
    };
  }
  if (opts.page) {
    return selectionFromInitPage(draft, opts.page, {
      existsSync,
      watchEnabled: opts.watchEnabled !== false,
    });
  }
  if (opts.yes !== true) {
    throw new Error(
      'Interactive Alora init uses the one-shot localhost page. Re-run stargate-sdd init in a terminal, or pass --yes.',
    );
  }
  return selectionFromYesFlags(draft, opts, existsSync);
}
