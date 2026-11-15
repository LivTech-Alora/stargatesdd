import type { StarGateConfig } from '../domain/config.js';
import type {
  EmbeddingProvider,
  GenerationProvider,
  QueryNormalizer,
  RetrievalEngine,
  TelemetrySink,
  TranslateProvider,
  Specialist,
} from '../domain/ports.js';
import { FilesystemRepoDiscovery } from './discovery/repo-discovery.js';
import { SqliteArtifactStore } from './sqlite/artifact-store.js';
import { SqliteTranslateCache } from './sqlite/translate-cache.js';
import { CodeSpecialist } from '../specialists/code/code-specialist.js';
import { TextSpecialist } from '../specialists/text/text-specialist.js';
import { DbSpecialist } from '../specialists/db/db-specialist.js';
import { OllamaEmbeddingProvider } from './providers/ollama-embedding.js';
import { GenericLlmGenerationPort } from './providers/generic-llm-generation-port.js';
import { OllamaTranslateProvider } from './providers/ollama-translate.js';
import { DefaultQueryNormalizer } from './query/query-normalizer.js';
import { SqliteRetrievalEngine } from './retrieval/sqlite-retrieval.js';
import { EmbeddingQueueProcessor } from './indexing/embedding-queue.js';
import { IndexOrchestrator } from './indexing/index-orchestrator.js';
import { NullTelemetrySink, SqliteTelemetrySink } from './telemetry/telemetry-sink.js';
import { DiscoverUseCase } from '../application/discover.js';
import { IndexUseCase } from '../application/index.js';
import { SearchUseCase } from '../application/search.js';
import { GrepUseCase } from '../application/grep.js';
import { NeighborsUseCase } from '../application/neighbors.js';
import { StatusUseCase } from '../application/status.js';
import { AnswerUseCase } from '../application/answer.js';
import { WorkspacePlanUseCase } from '../application/workspace-plan.js';
import { WorkspaceSyncUseCase } from '../application/workspace-sync.js';
import { WorkspaceEnableUseCase } from '../application/workspace-enable.js';
import { locationHome } from '../domain/index-unit.js';
import { resolveRepoCodeProfile } from '../domain/code-profile.js';
import { createPluginRegistry, type PluginRegistry } from '../plugins/registry.js';

export interface StarGateContext {
  config: StarGateConfig;
  store: SqliteArtifactStore;
  discovery: FilesystemRepoDiscovery;
  specialists: Specialist[];
  embedder: EmbeddingProvider;
  generator: GenerationProvider;
  translator: TranslateProvider;
  translateCache?: SqliteTranslateCache;
  normalizer: QueryNormalizer;
  retrieval: RetrievalEngine;
  telemetry: TelemetrySink;
  embeddingQueue: EmbeddingQueueProcessor;
  indexOrchestrator: IndexOrchestrator;
  discover: DiscoverUseCase;
  index: IndexUseCase;
  search: SearchUseCase;
  grep: GrepUseCase;
  neighbors: NeighborsUseCase;
  status: StatusUseCase;
  answer: AnswerUseCase;
  workspacePlan: WorkspacePlanUseCase;
  workspaceSync: WorkspaceSyncUseCase;
  workspaceEnable: WorkspaceEnableUseCase;
}

export function createStarGateContext(
  config: StarGateConfig,
  overrides: {
    embedder?: EmbeddingProvider;
    generator?: GenerationProvider;
    translator?: TranslateProvider;
    normalizer?: QueryNormalizer;
    translateCache?: SqliteTranslateCache | null;
    /** Folder for side stores (telemetry, translate cache); default: location of the cwd. */
    home?: string;
    /** Resolved plugins (default: from `config.plugins`). */
    plugins?: PluginRegistry;
  } = {},
): StarGateContext {
  // ADR-0058: a plugin that fails to load is reported and skipped; the server still starts.
  const plugins = overrides.plugins ?? createPluginRegistry(config.plugins);
  const code = new CodeSpecialist({
    ignoreDirs: config.indexing.ignoreDirs,
    profile: config.code.profile,
    languages: config.code.languages,
    enrichers: config.code.enrichers,
    catalog: plugins.code,
    resolveRepoProfile: (repoRoot) =>
      resolveRepoCodeProfile(repoRoot, { folderProfile: (root) => plugins.folderProfile(root) }),
  });
  const text = new TextSpecialist(config.indexing.ignoreDirs, config.indexing.maxFileSize);
  const db = new DbSpecialist(config.indexing.ignoreDirs, config.indexing.maxFileSize);
  const specialists: Specialist[] = [code, text, db];

  const store = new SqliteArtifactStore();
  const discovery = new FilesystemRepoDiscovery(specialists, config.indexing.ignoreDirs);
  const embedder = overrides.embedder ?? new OllamaEmbeddingProvider(config.embeddings);
  // ADR-0060: dormant generic LLM port. The product cut does not call it.
  const generator = overrides.generator ?? new GenericLlmGenerationPort(config.generation);

  const workspaceRoot = overrides.home ?? locationHome();
  const translateCache =
    overrides.translateCache === null
      ? undefined
      : (overrides.translateCache ?? new SqliteTranslateCache(workspaceRoot));

  const translator =
    overrides.translator ??
    new OllamaTranslateProvider(config.search.translateQuery, translateCache);
  const normalizer =
    overrides.normalizer ?? new DefaultQueryNormalizer(config.search.translateQuery, translator);
  const retrieval = new SqliteRetrievalEngine(store, embedder, config.retrieval);

  code.setRetrieval(retrieval, config.retrieval.rrfK);
  text.setRetrieval(retrieval);
  db.setRetrieval(retrieval);

  const telemetry: TelemetrySink = config.telemetry.enabled
    ? new SqliteTelemetrySink(config, workspaceRoot)
    : new NullTelemetrySink();

  const embeddingQueue = new EmbeddingQueueProcessor(store, embedder, config, telemetry);
  const indexOrchestrator = new IndexOrchestrator(
    store,
    specialists,
    embeddingQueue,
    config,
    telemetry,
  );

  const index = new IndexUseCase(indexOrchestrator, discovery);
  const workspacePlan = new WorkspacePlanUseCase(discovery);

  return {
    config,
    store,
    discovery,
    specialists,
    embedder,
    generator,
    translator,
    translateCache,
    normalizer,
    retrieval,
    telemetry,
    embeddingQueue,
    indexOrchestrator,
    discover: new DiscoverUseCase(discovery),
    index,
    search: new SearchUseCase(
      specialists,
      discovery,
      normalizer,
      telemetry,
      config.retrieval.defaultSearchMode,
      config.retrieval.defaultLimit,
    ),
    grep: new GrepUseCase(retrieval, telemetry),
    neighbors: new NeighborsUseCase(retrieval, store, telemetry),
    status: new StatusUseCase(discovery, store, telemetry),
    answer: new AnswerUseCase(
      specialists,
      discovery,
      normalizer,
      generator,
      telemetry,
      config,
      config.retrieval.defaultSearchMode,
      Math.min(config.retrieval.defaultLimit, 10),
    ),
    workspacePlan,
    workspaceSync: new WorkspaceSyncUseCase(workspacePlan, index),
    workspaceEnable: new WorkspaceEnableUseCase(),
  };
}
