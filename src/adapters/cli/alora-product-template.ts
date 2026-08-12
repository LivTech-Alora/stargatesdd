/**
 * Alora product template for interactive `setup` / `bootstrap` (ADR-0048).
 *
 * Confirms/remaps a filled product shape (CORE + default companions + optional
 * APIs + Connect another). Does **not** map the epic/ticket folder.
 * Runtime is CLI TTY + `--yes` — never HTML UI in MCP.
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolveCodeWorkspaceFolders } from '../../domain/code-workspace.js';
import { mountsConfigPath } from '../../domain/config.js';

export const ALORA_PRODUCT_TEMPLATE_ID = 'alora-product-v1';

export const ALORA_PRIMARY_KEY = 'alora-plus';

/** Default sticky companions (classic prefer-mounts — sticky optional). */
export const ALORA_DEFAULT_COMPANION_KEYS = [
  'aloradatabase',
  'alora-plus-ui',
  'alora-central-documentation',
  'aloraclassic',
] as const;

export const ALORA_OPTIONAL_API_KEYS = [
  'webservice2',
  'alora-gateway',
  'alora-ai-orchestrator-api',
  'oasiscalculator',
] as const;

export type AloraDefaultCompanionKey = (typeof ALORA_DEFAULT_COMPANION_KEYS)[number];
export type AloraOptionalApiKey = (typeof ALORA_OPTIONAL_API_KEYS)[number];

export type AloraTemplateCompanionRole = {
  key: string;
  pathPlaceholder: string;
  /** Sticky by default when path resolves (classic defaults false). */
  defaultSticky: boolean;
  preferMounts?: boolean;
  optional?: boolean;
  roleLabel?: string;
};

export const ALORA_PRODUCT_TEMPLATE: {
  templateId: string;
  primary: AloraTemplateCompanionRole;
  companions: AloraTemplateCompanionRole[];
  optionalCompanions: AloraTemplateCompanionRole[];
  mountsOnPrimary: ReadonlyArray<{ name: string; relativeHint: string }>;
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
      preferMounts: true,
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
  mountsOnPrimary: [
    { name: 'AloraBP', relativeHint: 'AloraBP' },
    { name: 'AloraDL', relativeHint: 'AloraDL' },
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
  preferMounts?: boolean;
  roleLabel?: string;
};

export type ConnectAnotherSelection = {
  enabled: boolean;
  path?: string;
  label?: string;
};

export type AloraMountSelection = {
  enabled: boolean;
  aloraBp?: string;
  aloraDl?: string;
};

export type AloraIndexNowUnit = {
  path: string;
  key: string;
  /** Omit for default code+text; set when db included. */
  specialistIds?: string[];
  codeProfile?: string;
  note?: string;
};

export type AloraTemplateSelection = {
  templateId: string;
  /** False when operator escaped to generic ADR-0018 setup. */
  usedTemplate: boolean;
  primaryPath: string;
  /** Sticky companion roots (excludes primary; never includes epic folder). */
  stickyExtras: string[];
  /** Classic root when known (even if not sticky) — for mounts recipe. */
  classicPath?: string;
  includeDb: boolean;
  mounts: AloraMountSelection;
  indexNow: boolean;
  /** Attach policy — ADR-0019 levels (+ ask default). */
  autoIndex: 'off' | 'ask' | 'missing-text';
  /** Watcher opt-in (informational; disable via STARGATE_WATCH=0). */
  watchEnabled: boolean;
  connectAnother: ConnectAnotherSelection;
  /** Rows after remap (for summary / tests). */
  rows: ResolvedTemplatePath[];
};

export type AloraTemplateAsk = (prompt: string) => Promise<string>;

export type AloraTemplateFlowOpts = {
  /** Primary / --target path (may be remapped). */
  target: string;
  workspaceFile?: string;
  explicitExtraRoots?: string[];
  /** Non-interactive. */
  yes?: boolean;
  includeDb?: boolean;
  indexNow?: boolean;
  mounts?: boolean;
  classicSticky?: boolean;
  enableOptional?: string[];
  connectRepo?: string;
  connectLabel?: string;
  autoIndex?: 'off' | 'ask' | 'missing-text';
  watchEnabled?: boolean;
  ask?: AloraTemplateAsk;
  log?: (message: string) => void;
  existsSync?: (p: string) => boolean;
  readdirSync?: (p: string) => string[];
};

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
 * Whether setup should offer the Alora product template.
 * ON when target basename is alora-plus, workspace lists alora-plus, or forced.
 */
export function shouldOfferAloraTemplate(opts: {
  target: string;
  workspaceFile?: string;
  /** Explicit --alora-template / --no-alora-template */
  force?: boolean;
  existsSync?: (p: string) => boolean;
}): boolean {
  if (opts.force === false) return false;
  if (opts.force === true) return true;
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

function initialRows(
  byBase: Map<string, string>,
  classicStickyDefault: boolean,
): ResolvedTemplatePath[] {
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
    const sticky =
      c.key === 'aloraclassic' ? classicStickyDefault && Boolean(hit) : c.defaultSticky && Boolean(hit);
    rows.push({
      key: c.key,
      path: hit,
      fromDisk: Boolean(hit),
      sticky,
      enabled: sticky || Boolean(hit && c.defaultSticky),
      optional: false,
      preferMounts: c.preferMounts,
    });
    // Default companions with path: sticky unless classic prefer-mounts
    if (hit && c.key !== 'aloraclassic') {
      const last = rows[rows.length - 1]!;
      last.sticky = true;
      last.enabled = true;
    }
    if (hit && c.key === 'aloraclassic') {
      const last = rows[rows.length - 1]!;
      last.enabled = true;
      last.sticky = classicStickyDefault;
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

function parseYesNo(raw: string, defaultYes: boolean): boolean {
  const t = raw.trim().toLowerCase();
  if (!t) return defaultYes;
  if (/^(y|yes)$/.test(t)) return true;
  if (/^(n|no)$/.test(t)) return false;
  return defaultYes;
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
    `            aloraclassic (prefer mounts; sticky ${classic?.sticky ? 'Y' : 'optional/N'})`,
    '  Optional: (none checked) webservice2, alora-gateway,',
    '            alora-ai-orchestrator-api, oasiscalculator',
    '            + Connect another repo…',
    '  Mounts:   AloraBP + AloraDL under alora-plus',
    '  Clients:  VS Code + Claude Code (default; detection is only a suggestion)',
    '  UI note:  alora-plus-ui indexes as code+text (no dedicated ui specialist yet)',
    '',
    '  Paths may be placeholders — remap what differs on this machine.',
    '  Epic/ticket folder is NOT remapped here (bootstrap/--workspace MCP home).',
    '  Exclude a companion from sticky extras with "-" on the remap screen.',
  ];
  return lines;
}

/**
 * Suggest AloraBP / AloraDL under a classic root when present on disk.
 * Never suggests aloradatabase / dbo.
 */
export function suggestClassicMountPaths(
  classicRoot: string | undefined,
  deps: { existsSync?: (p: string) => boolean } = {},
): { aloraBp?: string; aloraDl?: string } {
  const existsSync = deps.existsSync ?? fs.existsSync;
  if (!classicRoot) return {};
  const root = path.resolve(classicRoot);
  const bp = path.join(root, 'AloraBP');
  const dl = path.join(root, 'AloraDL');
  return {
    aloraBp: existsSync(bp) ? bp : undefined,
    aloraDl: existsSync(dl) ? dl : undefined,
  };
}

/** Reject mount paths that look like database / dbo under plus. */
export function isForbiddenPlusMountPath(mountPath: string): boolean {
  const base = basenameKey(mountPath);
  if (base === 'aloradatabase' || base === 'dbo') return true;
  const norm = normalizePath(mountPath).toLowerCase();
  if (norm.includes('/aloradatabase/') || norm.endsWith('/aloradatabase')) return true;
  if (/(^|\/)dbo(\/|$)/.test(norm) && norm.includes('aloradatabase')) return true;
  return false;
}

export function buildStickyExtrasFromRows(
  rows: ResolvedTemplatePath[],
  connect: ConnectAnotherSelection,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.key === ALORA_PRIMARY_KEY) continue;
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
  return out;
}

export function buildIndexNowUnits(selection: AloraTemplateSelection): AloraIndexNowUnit[] {
  const units: AloraIndexNowUnit[] = [];
  units.push({
    path: selection.primaryPath,
    key: ALORA_PRIMARY_KEY,
    codeProfile: 'alora',
    note:
      selection.mounts.enabled && (selection.mounts.aloraBp || selection.mounts.aloraDl)
        ? 'mounts: AloraBP/AloraDL (if configured)'
        : undefined,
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
  return units;
}

export function formatIndexNowPlan(units: AloraIndexNowUnit[]): string[] {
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

export function formatPasteableIndexCommands(units: AloraIndexNowUnit[]): string[] {
  return units.map((u) => {
    const spec = u.specialistIds?.length
      ? ` --specialistIds ${u.specialistIds.join(',')}`
      : '';
    const profile =
      u.codeProfile === 'alora'
        ? ` (set STARGATE_CODE_PROFILE=alora for alora-plus)`
        : '';
    return `  npm run cli -- index "${u.path.replace(/\\/g, '/')}"${spec}${profile}`;
  });
}

async function remapInteractive(
  rows: ResolvedTemplatePath[],
  ask: AloraTemplateAsk,
  log: (m: string) => void,
  existsSync: (p: string) => boolean,
): Promise<ResolvedTemplatePath[]> {
  log('');
  log('Remap local paths (Enter = keep; "-" = exclude from sticky extras)');
  log('');
  log('  CORE');
  const out = rows.map((r) => ({ ...r }));

  for (let i = 0; i < out.length; i++) {
    const row = out[i]!;
    if (i === 0) {
      // primary
    } else if (!row.optional && out[i - 1] && !out[i - 1]!.optional && out[i - 1]!.key === ALORA_PRIMARY_KEY) {
      log('');
      log('  DEFAULT COMPANIONS');
    } else if (row.optional && !(out[i - 1]?.optional)) {
      log('');
      log('  OPTIONAL / MORE APIs (unchecked by default)');
    }

    const n = i + 1;
    if (row.optional) {
      const label = row.roleLabel ?? row.key;
      const en = await ask(
        `  ${String(n).padStart(2)}. ${row.key.padEnd(30)} [${label}]  enable? [y/N] `,
      );
      if (!parseYesNo(en, false)) {
        row.enabled = false;
        row.sticky = false;
        continue;
      }
      row.enabled = true;
      const pathAns = await ask(
        `       path [${row.path?.replace(/\\/g, '/') ?? '<map local path>'}]: `,
      );
      const trimmed = pathAns.trim();
      if (trimmed === '-') {
        row.enabled = false;
        row.sticky = false;
        row.path = undefined;
        continue;
      }
      if (trimmed) row.path = path.resolve(trimmed);
      if (!row.path || !existsSync(row.path)) {
        log(`       WARN: path missing or unset — optional skipped (${row.key})`);
        row.enabled = false;
        row.sticky = false;
        continue;
      }
      if (basenameKey(row.path) !== row.key) {
        log(
          `       WARN: basename "${path.basename(row.path)}" ≠ expected "${row.key}" (override allowed)`,
        );
      }
      row.sticky = true;
      row.fromDisk = true;
      continue;
    }

    const req = row.key === ALORA_PRIMARY_KEY ? '  required' : '';
    const stickyHint =
      row.key === 'aloraclassic'
        ? '  (sticky? default N — prefer mounts)'
        : row.key === 'alora-plus-ui'
          ? '  (code+text; "-" = exclude companion — no ui specialist)'
          : '';
    const pathAns = await ask(
      `  ${String(n).padStart(2)}. ${row.key.padEnd(30)} [${displayPath(row)}]${req}${stickyHint}: `,
    );
    const trimmed = pathAns.trim();
    if (trimmed === '-') {
      if (row.key === ALORA_PRIMARY_KEY) {
        throw new Error('alora-plus (CORE) is required in Alora template mode; cannot exclude.');
      }
      row.sticky = false;
      row.enabled = false;
      continue;
    }
    if (trimmed) {
      row.path = path.resolve(trimmed);
      row.fromDisk = true;
    }
    if (row.key === ALORA_PRIMARY_KEY) {
      if (!row.path || !existsSync(row.path)) {
        throw new Error(
          `alora-plus path is required and must exist (got ${row.path ?? '(empty)'}).`,
        );
      }
      if (basenameKey(row.path) !== ALORA_PRIMARY_KEY) {
        log(
          `       WARN: basename "${path.basename(row.path)}" ≠ "alora-plus" (override allowed)`,
        );
      }
      row.sticky = true;
      row.enabled = true;
      continue;
    }

    if (row.path && !existsSync(row.path)) {
      log(`       WARN: path does not exist: ${row.path} — excluded from sticky`);
      row.sticky = false;
      row.enabled = false;
      continue;
    }
    if (row.path && basenameKey(row.path) !== row.key) {
      log(
        `       WARN: basename "${path.basename(row.path)}" ≠ expected "${row.key}" (override allowed)`,
      );
    }

    if (row.key === 'aloraclassic' && row.path) {
      const stickyAns = await ask('       sticky companion (index whole classic)? [y/N] ');
      row.sticky = parseYesNo(stickyAns, false);
      row.enabled = true;
    } else if (row.path) {
      row.sticky = true;
      row.enabled = true;
    } else {
      row.sticky = false;
      row.enabled = false;
    }
  }

  return out;
}

/**
 * Run Alora product template flow (Screens B–H core decisions).
 * Returns selection used to drive sticky extras, mounts, specialists, index-now.
 */
export async function runAloraProductTemplateFlow(
  opts: AloraTemplateFlowOpts,
): Promise<AloraTemplateSelection> {
  const log = opts.log ?? (() => undefined);
  const existsSync = opts.existsSync ?? fs.existsSync;
  const ask = opts.ask;
  const yes = opts.yes === true;

  const byBase = collectPathsByBasename(
    {
      target: opts.target,
      workspaceFile: opts.workspaceFile,
      explicitExtraRoots: opts.explicitExtraRoots,
    },
    { existsSync },
  );

  // Prefer target as primary when basename matches; else workspace alora-plus.
  if (basenameKey(opts.target) === ALORA_PRIMARY_KEY) {
    byBase.set(ALORA_PRIMARY_KEY, path.resolve(opts.target));
  }

  const classicStickyDefault = opts.classicSticky === true;
  let rows = initialRows(byBase, classicStickyDefault);

  // Enable optionals from --yes flags
  if (opts.enableOptional && opts.enableOptional.length > 0) {
    const enable = new Set(opts.enableOptional.map((k) => k.toLowerCase()));
    rows = rows.map((r) => {
      if (!r.optional || !enable.has(r.key)) return r;
      if (!r.path || !existsSync(r.path)) return r;
      return { ...r, enabled: true, sticky: true };
    });
  }

  let connect: ConnectAnotherSelection = {
    enabled: false,
  };
  if (opts.connectRepo) {
    const p = path.resolve(opts.connectRepo);
    if (existsSync(p)) {
      connect = { enabled: true, path: p, label: opts.connectLabel };
    }
  }

  if (!yes && ask) {
    for (const line of formatTemplateSummary(rows)) log(line);
    const cont = await ask('  Continue with Alora product template? [Y/n] (n = custom/non-Alora) ');
    if (!parseYesNo(cont, true)) {
      return {
        templateId: ALORA_PRODUCT_TEMPLATE_ID,
        usedTemplate: false,
        primaryPath: path.resolve(opts.target),
        stickyExtras: [],
        includeDb: false,
        mounts: { enabled: false },
        indexNow: false,
        autoIndex: opts.autoIndex ?? 'ask',
        watchEnabled: opts.watchEnabled !== false,
        connectAnother: { enabled: false },
        rows,
      };
    }

    rows = await remapInteractive(rows, ask, log, existsSync);

    const connectEnable = await ask('  Connect another repo…? [y/N] ');
    if (parseYesNo(connectEnable, false)) {
      const pAns = await ask('       path: ');
      const p = pAns.trim();
      if (!p) {
        log('       WARN: Connect another skipped (empty path)');
      } else {
        const abs = path.resolve(p);
        if (!existsSync(abs)) {
          log(`       WARN: path missing — Connect another skipped (${abs})`);
        } else {
          const labelAns = await ask('       optional label: ');
          connect = {
            enabled: true,
            path: abs,
            label: labelAns.trim() || undefined,
          };
        }
      }
    }
  } else {
    // Non-interactive: require primary
    const primary = rows.find((r) => r.key === ALORA_PRIMARY_KEY);
    if (!primary?.path) {
      primary!.path = path.resolve(opts.target);
      primary!.fromDisk = existsSync(primary!.path);
    }
    if (!primary?.path || !existsSync(primary.path)) {
      throw new Error(
        `Alora template --yes requires an existing alora-plus path (target=${opts.target}).`,
      );
    }
    // Ensure default companions with resolved paths are sticky (classic N unless flag)
    rows = rows.map((r) => {
      if (r.key === ALORA_PRIMARY_KEY) {
        return { ...r, sticky: true, enabled: true };
      }
      if (r.optional) return r;
      if (r.key === 'aloraclassic') {
        return {
          ...r,
          sticky: classicStickyDefault && Boolean(r.path && existsSync(r.path)),
          enabled: Boolean(r.path && existsSync(r.path)),
        };
      }
      if (r.path && existsSync(r.path)) {
        return { ...r, sticky: true, enabled: true };
      }
      return { ...r, sticky: false, enabled: false };
    });
  }

  const primaryRow = rows.find((r) => r.key === ALORA_PRIMARY_KEY)!;
  const primaryPath = path.resolve(primaryRow.path!);
  const classicRow = rows.find((r) => r.key === 'aloraclassic');
  const classicPath =
    classicRow?.path && existsSync(classicRow.path) ? path.resolve(classicRow.path) : undefined;
  const dbRow = rows.find((r) => r.key === 'aloradatabase');
  const dbPath = dbRow?.path && existsSync(dbRow.path) ? path.resolve(dbRow.path) : undefined;

  // Screen D — Include db
  let includeDb = false;
  if (dbPath && dbRow?.sticky) {
    const detected = detectAloraDbLayout(dbPath, {
      existsSync,
      readdirSync: opts.readdirSync,
    });
    if (yes) {
      if (opts.includeDb === true) includeDb = true;
      else if (opts.includeDb === false) includeDb = false;
      else includeDb = detected; // default Y when layout detected, else N
    } else if (ask) {
      log('');
      log('Specialists');
      log('  alora-plus: code profile=alora (auto); text ON (default path)');
      log(
        '  alora-plus-ui: indexed as code+text (no dedicated ui specialist yet — exclude companion with "-" on remap)',
      );
      log('  aloradatabase: Include db adds specialistIds code,text,db on index (needed for SQL search)');
      const ans = await ask(
        `  aloradatabase: Include db specialist? [${detected ? 'Y/n' : 'y/N'}] `,
      );
      includeDb = parseYesNo(ans, detected);
    }
  }

  // Screen E — Mounts
  let mounts: AloraMountSelection = { enabled: false };
  const suggested = suggestClassicMountPaths(classicPath, { existsSync });
  if (yes) {
    if (opts.mounts === false) {
      mounts = { enabled: false };
    } else if (opts.mounts === true || (opts.mounts !== false && (suggested.aloraBp || suggested.aloraDl))) {
      mounts = {
        enabled: Boolean(suggested.aloraBp || suggested.aloraDl),
        aloraBp: suggested.aloraBp,
        aloraDl: suggested.aloraDl,
      };
    }
  } else if (ask) {
    log('');
    const defY = Boolean(suggested.aloraBp || suggested.aloraDl);
    const mountAns = await ask(`Classic mounts on alora-plus? [${defY ? 'Y/n' : 'y/N'}] `);
    if (parseYesNo(mountAns, defY)) {
      const bpAns = await ask(
        `  AloraBP path: [${suggested.aloraBp?.replace(/\\/g, '/') ?? '<map local path>'}]: `,
      );
      const dlAns = await ask(
        `  AloraDL path: [${suggested.aloraDl?.replace(/\\/g, '/') ?? '<map local path>'}]: `,
      );
      const bp = bpAns.trim() ? path.resolve(bpAns.trim()) : suggested.aloraBp;
      const dl = dlAns.trim() ? path.resolve(dlAns.trim()) : suggested.aloraDl;
      if (bp && isForbiddenPlusMountPath(bp)) {
        log('  REJECT: never mount aloradatabase/dbo under plus — AloraBP skipped');
      }
      if (dl && isForbiddenPlusMountPath(dl)) {
        log('  REJECT: never mount aloradatabase/dbo under plus — AloraDL skipped');
      }
      const safeBp = bp && !isForbiddenPlusMountPath(bp) && existsSync(bp) ? bp : undefined;
      const safeDl = dl && !isForbiddenPlusMountPath(dl) && existsSync(dl) ? dl : undefined;
      mounts = {
        enabled: Boolean(safeBp || safeDl),
        aloraBp: safeBp,
        aloraDl: safeDl,
      };
      log(`  Writes: ${mountsConfigPath(primaryPath).replace(/\\/g, '/')}`);
      log('  Prefer mounts over sticky-indexing whole aloraclassic.');
    }
  }

  // Screen F — Index now (default N — no silent dump-all)
  let indexNow = false;
  if (yes) {
    indexNow = opts.indexNow === true;
  } else if (ask) {
    log('');
    const draft: AloraTemplateSelection = {
      templateId: ALORA_PRODUCT_TEMPLATE_ID,
      usedTemplate: true,
      primaryPath,
      stickyExtras: buildStickyExtrasFromRows(rows, connect),
      classicPath,
      includeDb,
      mounts,
      indexNow: false,
      autoIndex: 'ask',
      watchEnabled: true,
      connectAnother: connect,
      rows,
    };
    for (const line of formatIndexNowPlan(buildIndexNowUnits(draft))) log(line);
    const idxAns = await ask('  Proceed? [y/N] ');
    indexNow = parseYesNo(idxAns, false);
    if (!indexNow) {
      log('');
      log('Pasteable index commands (run later):');
      for (const line of formatPasteableIndexCommands(buildIndexNowUnits(draft))) {
        log(line);
      }
    }
  }

  // Screen G — Attach policy
  let autoIndex: 'off' | 'ask' | 'missing-text' = opts.autoIndex ?? 'ask';
  if (!yes && ask && opts.autoIndex === undefined) {
    log('');
    log('When a unit is attached / activated later:');
    log('  ( ) off');
    log('  (•) ask          ← default recommended');
    log('  ( ) missing-text');
    log('  (missing-index omitted — use ask; never silent full index of unscoped roots)');
    const pol = await ask('  Policy [ask]: ');
    const t = pol.trim().toLowerCase();
    if (t === 'off' || t === 'missing-text' || t === 'ask') {
      autoIndex = t;
    }
  }

  // Screen H — Watcher
  let watchEnabled = opts.watchEnabled !== false;
  if (!yes && ask && opts.watchEnabled === undefined) {
    log('');
    log('File watcher: ON for resolved index-unit roots while MCP runs.');
    log('  - Not day-based sleep (REJECT)');
    log('  - Unit dropped from roots/active-context → watcher removed');
    log('  Disable: STARGATE_WATCH=0');
    const w = await ask('  Continue with watcher enabled? [Y/n] ');
    watchEnabled = parseYesNo(w, true);
  }

  const stickyExtras = buildStickyExtrasFromRows(rows, connect);

  return {
    templateId: ALORA_PRODUCT_TEMPLATE_ID,
    usedTemplate: true,
    primaryPath,
    stickyExtras,
    classicPath,
    includeDb,
    mounts,
    indexNow,
    autoIndex,
    watchEnabled,
    connectAnother: connect,
    rows,
  };
}

/** Write classic BP/DL mounts under plus. Never writes dbo/aloradatabase. */
export function writeAloraClassicMountsJson(
  primaryPath: string,
  mounts: AloraMountSelection,
  deps: {
    existsSync?: (p: string) => boolean;
    mkdirSync?: (p: string, opts?: { recursive?: boolean }) => void;
    writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
  } = {},
): string | undefined {
  if (!mounts.enabled) return undefined;
  const existsSync = deps.existsSync ?? fs.existsSync;
  const mkdirSync = deps.mkdirSync ?? ((p, o) => fs.mkdirSync(p, o));
  const writeFileSync =
    deps.writeFileSync ?? ((p, data, encoding) => fs.writeFileSync(p, data, encoding));

  const walkRoots: Array<{ id: string; path: string; excludePathPrefixes: string[] }> = [];
  const push = (id: string, p: string | undefined) => {
    if (!p) return;
    if (isForbiddenPlusMountPath(p)) return;
    if (!existsSync(p)) return;
    walkRoots.push({
      id,
      path: path.resolve(p).replace(/\\/g, '/'),
      excludePathPrefixes: ['Deploy', 'Alora'],
    });
  };
  push('AloraBP', mounts.aloraBp);
  push('AloraDL', mounts.aloraDl);
  if (walkRoots.length === 0) return undefined;

  const filePath = mountsConfigPath(primaryPath);
  const dir = path.dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const body = `${JSON.stringify({ walkRoots }, null, 2)}\n`;
  writeFileSync(filePath, body, 'utf8');
  return filePath;
}
