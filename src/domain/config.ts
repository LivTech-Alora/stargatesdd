import { z } from 'zod';
import { parseExtraRootsEnv } from './extra-roots-env.js';

export const StarGateConfigSchema = z.object({
  workspaceRoot: z.string().optional(),
  /** Sticky companion roots from `STARGATE_EXTRA_ROOTS` (CSV or JSON array). */
  extraRoots: z.array(z.string()).default([]),
  /** Code specialist: languages / enrichers / profile (ADR-0011). */
  code: z
    .object({
      /** Named preset (e.g. `alora`) → languages + enrichers sugar. */
      profile: z.string().optional(),
      /** Enabled language ids; omit to use profile or JS/TS/TSX defaults. */
      languages: z.array(z.string()).optional(),
      /** Optional domain enrichers (e.g. `alora`); omit to use profile or none. */
      enrichers: z.array(z.string()).optional(),
    })
    .default({}),
  indexing: z
    .object({
      maxFileSize: z.number().default(2 * 1024 * 1024),
      workerThreads: z.number().default(2),
      batchSize: z.number().default(50),
      ignoreDirs: z.array(z.string()).default([
        'node_modules',
        'packages', // NuGet restore tree (ADR-0042)
        '.git',
        'dist',
        'build',
        'bin',
        'obj',
        '.worktrees',
        '.StarGate-SDD',
      ]),
    })
    .default({}),
  /**
   * MCP FS watcher auto-reindex (ADR-0040). CLI does not start a watcher.
   * Default enabled; set STARGATE_WATCH=0 to disable.
   */
  watch: z
    .object({
      enabled: z.boolean().default(true),
      debounceMs: z.number().int().min(0).default(1500),
    })
    .default({}),
  embeddings: z
    .object({
      /** Product cut default off (DEFER); set true / STARGATE_EMBEDDINGS_ENABLED=1 to opt in. */
      enabled: z.boolean().default(false),
      provider: z.enum(['ollama', 'messia']).default('ollama'),
      model: z.string().default('nomic-embed-text'),
      ollamaBaseUrl: z.string().default('http://127.0.0.1:11434'),
      messiaBaseUrl: z.string().default('http://127.0.0.1:3000'),
      concurrency: z.number().default(4),
      maxAttempts: z.number().default(5),
      batchSize: z.number().default(32),
    })
    .default({}),
  generation: z
    .object({
      provider: z.enum(['messia']).default('messia'),
      messiaBaseUrl: z.string().default('http://127.0.0.1:3000'),
      defaultTask: z.enum(['synthesize', 'correct', 'translate']).default('synthesize'),
    })
    .default({}),
  retrieval: z
    .object({
      defaultLimit: z.number().default(20),
      maxLimit: z.number().default(100),
      defaultSemanticMode: z.enum(['off', 'auto', 'force', 'fusion']).default('auto'),
      defaultSearchMode: z.enum(['lexical', 'semantic', 'hybrid']).default('hybrid'),
      rrfK: z.number().default(60),
      cacheTtlMs: z.number().default(300_000),
    })
    .default({}),
  search: z
    .object({
      translateQuery: z
        .object({
          enabled: z.boolean().default(false),
          model: z.string().default('translategemma'),
          ollamaBaseUrl: z.string().default('http://127.0.0.1:11434'),
          applyTo: z.array(z.enum(['search'])).default(['search']),
          skipGrep: z.boolean().default(true),
          sourceLanguages: z.array(z.string()).default(['spanish']),
        })
        .default({}),
    })
    .default({}),
  telemetry: z
    .object({
      enabled: z.boolean().default(true),
      retentionDays: z.number().default(90),
      flushIntervalMs: z.number().default(2000),
      flushBatchSize: z.number().default(50),
    })
    .default({}),
});

export type StarGateConfig = z.infer<typeof StarGateConfigSchema>;

export function loadConfig(overrides: Partial<StarGateConfig> = {}): StarGateConfig {
  const defaults = StarGateConfigSchema.parse({});
  const envOverrides: Partial<StarGateConfig> = {};
  if (process.env.STARGATE_WORKSPACE_ROOT) {
    envOverrides.workspaceRoot = process.env.STARGATE_WORKSPACE_ROOT;
  }
  if (process.env.STARGATE_EXTRA_ROOTS) {
    envOverrides.extraRoots = parseExtraRootsEnv(process.env.STARGATE_EXTRA_ROOTS);
  }
  if (process.env.STARGATE_EMBEDDINGS_ENABLED !== undefined) {
    const raw = process.env.STARGATE_EMBEDDINGS_ENABLED.trim().toLowerCase();
    const on = raw === '1' || raw === 'true' || raw === 'yes';
    const off = raw === '0' || raw === 'false' || raw === 'no';
    if (on || off) {
      envOverrides.embeddings = {
        ...defaults.embeddings,
        ...(envOverrides.embeddings ?? {}),
        enabled: on,
      };
    }
  }
  if (process.env.OLLAMA_BASE_URL) {
    envOverrides.embeddings = {
      ...defaults.embeddings,
      ...(envOverrides.embeddings ?? {}),
      ollamaBaseUrl: process.env.OLLAMA_BASE_URL,
    };
    envOverrides.search = {
      ...defaults.search,
      translateQuery: {
        ...defaults.search.translateQuery,
        ollamaBaseUrl: process.env.OLLAMA_BASE_URL,
      },
    };
  }
  if (process.env.MESSIA_BASE_URL) {
    const base = process.env.MESSIA_BASE_URL;
    envOverrides.embeddings = {
      ...(envOverrides.embeddings ?? defaults.embeddings),
      messiaBaseUrl: base,
    };
    envOverrides.generation = {
      ...defaults.generation,
      messiaBaseUrl: base,
    };
  }
  if (process.env.STARGATE_CODE_PROFILE) {
    envOverrides.code = {
      ...(envOverrides.code ?? defaults.code),
      profile: process.env.STARGATE_CODE_PROFILE,
    };
  }
  if (process.env.STARGATE_CODE_LANGUAGES) {
    envOverrides.code = {
      ...(envOverrides.code ?? defaults.code),
      languages: process.env.STARGATE_CODE_LANGUAGES.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };
  }
  if (process.env.STARGATE_CODE_ENRICHERS) {
    envOverrides.code = {
      ...(envOverrides.code ?? defaults.code),
      enrichers: process.env.STARGATE_CODE_ENRICHERS.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };
  }
  if (process.env.STARGATE_WATCH !== undefined) {
    const raw = process.env.STARGATE_WATCH.trim().toLowerCase();
    const off = raw === '0' || raw === 'false' || raw === 'off' || raw === 'no';
    const on = raw === '1' || raw === 'true' || raw === 'on' || raw === 'yes' || raw === '';
    if (off || on) {
      envOverrides.watch = {
        ...defaults.watch,
        ...(envOverrides.watch ?? {}),
        enabled: !off,
      };
    }
  }
  if (process.env.STARGATE_WATCH_DEBOUNCE_MS !== undefined) {
    const n = Number.parseInt(process.env.STARGATE_WATCH_DEBOUNCE_MS.trim(), 10);
    if (Number.isFinite(n) && n >= 0) {
      envOverrides.watch = {
        ...defaults.watch,
        ...(envOverrides.watch ?? {}),
        debounceMs: n,
      };
    }
  }
  return StarGateConfigSchema.parse({ ...defaults, ...envOverrides, ...overrides });
}

export const INDEX_DIR = '.StarGate-SDD';
export const INDEX_DB = 'index.sqlite';
export const MANIFEST_FILE = 'manifest.json';
export const TEXT_EXCLUDE_FILE = 'text-exclude.json';
/** Parent-owned satellite walk roots (ADR-0032). Not sibling index units. */
export const MOUNTS_FILE = 'mounts.json';
export const INDEX_JOB_FILE = 'index-job.json';
export const INDEX_JOB_LOCK = 'index-job.lock';
export const TELEMETRY_DB = 'telemetry.sqlite';

export function indexDirForRepo(repoPath: string): string {
  return `${repoPath.replace(/\\/g, '/')}/.StarGate-SDD`;
}

export function indexDbPath(repoPath: string): string {
  return `${indexDirForRepo(repoPath)}/${INDEX_DB}`;
}

export function manifestPath(repoPath: string): string {
  return `${indexDirForRepo(repoPath)}/${MANIFEST_FILE}`;
}

export function textExcludeConfigPath(repoPath: string): string {
  return `${indexDirForRepo(repoPath)}/${TEXT_EXCLUDE_FILE}`;
}

export function mountsConfigPath(repoPath: string): string {
  return `${indexDirForRepo(repoPath)}/${MOUNTS_FILE}`;
}

export function indexJobPath(repoPath: string): string {
  return `${indexDirForRepo(repoPath)}/${INDEX_JOB_FILE}`;
}

export function indexJobLockPath(repoPath: string): string {
  return `${indexDirForRepo(repoPath)}/${INDEX_JOB_LOCK}`;
}

export function telemetryDbPath(workspaceRoot: string): string {
  return `${workspaceRoot.replace(/\\/g, '/')}/.StarGate-SDD/${TELEMETRY_DB}`;
}

