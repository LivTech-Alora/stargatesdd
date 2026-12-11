import { z } from 'zod';
import { DEFAULT_PLUGINS, readPluginSelection } from './plugin-selection.js';

export const StarGateConfigSchema = z.object({
  /**
   * Code specialist: languages / enrichers / profile (ADR-0011). An explicit
   * profile / list applies to every repo; otherwise the profile is resolved per
   * repo (ADR-0057).
   */
  code: z
    .object({
      /** Named preset from an enabled plugin → languages + enrichers sugar. */
      profile: z.string().optional(),
      /** Enabled language ids; omit to use profile or JS/TS/TSX defaults. */
      languages: z.array(z.string()).optional(),
      /** Enricher ids (core or enabled plugins); omit to use profile or none. */
      enrichers: z.array(z.string()).optional(),
    })
    .default({}),
  /** Enabled plugin ids (ADR-0058); see `domain/plugin-selection.ts` for sources. */
  plugins: z.array(z.string()).default([...DEFAULT_PLUGINS]),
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
      provider: z.enum(['ollama']).default('ollama'),
      model: z.string().default('nomic-embed-text'),
      ollamaBaseUrl: z.string().default('http://127.0.0.1:11434'),
      concurrency: z.number().default(4),
      maxAttempts: z.number().default(5),
      batchSize: z.number().default(32),
    })
    .default({}),
  /**
   * Dormant generic LLM port (ADR-0060). Version 2 supplies a provider-agnostic
   * HTTP client. messIA is permanently deprecated. The product cut does not call this.
   */
  generation: z
    .object({
      provider: z.enum(['generic']).default('generic'),
      /**
       * Dormant until version 2. Filled from STARGATE_LLM_BASE_URL when set.
       * GenericLlmGenerationPort does not call this URL.
       */
      llmBaseUrl: z.string().default(''),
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

/** Parse STARGATE_WATCH — default enabled when unset. */
export function parseWatchEnabledEnv(raw: string | undefined): boolean {
  if (raw === undefined || raw.trim() === '') return true;
  const v = raw.trim().toLowerCase();
  if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
  if (v === '1' || v === 'true' || v === 'on' || v === 'yes') return true;
  return true;
}

export function parseWatchDebounceMsEnv(raw: string | undefined, fallback = 1500): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

export function loadConfig(overrides: Partial<StarGateConfig> = {}): StarGateConfig {
  const defaults = StarGateConfigSchema.parse({});
  const envOverrides: Partial<StarGateConfig> = { plugins: readPluginSelection().enabled };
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
  if (process.env.STARGATE_LLM_BASE_URL) {
    envOverrides.generation = {
      ...defaults.generation,
      llmBaseUrl: process.env.STARGATE_LLM_BASE_URL,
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
  if (process.env.STARGATE_WATCH !== undefined || process.env.STARGATE_WATCH_DEBOUNCE_MS !== undefined) {
    envOverrides.watch = {
      ...defaults.watch,
      enabled: parseWatchEnabledEnv(process.env.STARGATE_WATCH),
      debounceMs: parseWatchDebounceMsEnv(process.env.STARGATE_WATCH_DEBOUNCE_MS, defaults.watch.debounceMs),
    };
  }
  return StarGateConfigSchema.parse({ ...defaults, ...envOverrides, ...overrides });
}

export const INDEX_DIR = '.StarGate-SDD';
export const INDEX_DB = 'index.sqlite';
export const MANIFEST_FILE = 'manifest.json';
export const TEXT_EXCLUDE_FILE = 'text-exclude.json';
export const INDEX_JOB_FILE = 'index-job.json';
export const INDEX_JOB_LOCK = 'index-job.lock';
export const TELEMETRY_DB = 'telemetry.sqlite';

/**
 * ADR-0063 Phase 1: `STARGATE_INDEX_DIR` moves a unit's index out of the repo
 * folder (e.g. a read-only clone). Single-unit override; default unchanged.
 */
export function indexDirForRepo(repoPath: string): string {
  const override = process.env.STARGATE_INDEX_DIR;
  if (override) return override.replace(/\\/g, '/');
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

export function indexJobPath(repoPath: string): string {
  return `${indexDirForRepo(repoPath)}/${INDEX_JOB_FILE}`;
}

export function indexJobLockPath(repoPath: string): string {
  return `${indexDirForRepo(repoPath)}/${INDEX_JOB_LOCK}`;
}

export function telemetryDbPath(workspaceRoot: string): string {
  return `${workspaceRoot.replace(/\\/g, '/')}/.StarGate-SDD/${TELEMETRY_DB}`;
}

