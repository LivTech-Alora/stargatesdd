export type SpecialistId = 'code' | 'text' | 'db';

export type SearchMode = 'lexical' | 'semantic' | 'hybrid';

export interface ArtifactRecord {
  name: string;
  type: string;
  source: SpecialistId;
  path: string;
  description?: string;
  tags?: string[];
  body: string;
  metadata?: Record<string, unknown>;
  contentHash: string;
}

/** Ranked hit returned by specialist vertical search. */
export interface RankedHit {
  id: string;
  repoPath: string;
  specialist: SpecialistId;
  name: string;
  type: string;
  path: string;
  score: number;
  snippet?: string;
  line?: number;
  matchedBy?: string;
  /** Lean ranking channel for hybrid explain (token-first). */
  rankChannel?: 'lexical' | 'semantic' | 'fused';
  metadata?: Record<string, unknown>;
}

export interface NormalizedQuery {
  original: string;
  lexicalQueries: string[];
  embedText: string;
  translated?: boolean;
  detectedLanguage?: string;
  translatedText?: string;
}

/** Structured repo resolution failure for vertical search (and answer when re-enabled). */
export interface RepoRequiredError {
  ok: false;
  /**
   * `repo_required` = omit/ambiguous;
   * `repo_unknown` = explicit path not a discovered unit and not an existing absolute unit root;
   * `index_not_found` = resolved unit has no `.StarGate-SDD/index.sqlite` yet.
   */
  error: 'repo_required' | 'repo_unknown' | 'index_not_found';
  message: string;
  repos: Array<{ path: string; name: string; hasIndex: boolean }>;
}

export interface EdgeRecord {
  sourcePath: string;
  sourceName: string;
  targetPath?: string;
  targetName: string;
  relation: string;
}

export interface CollectResult {
  artifacts: ArtifactRecord[];
  edges: EdgeRecord[];
  textSnippets?: TextSnippetRecord[];
}

export interface TextSnippetRecord {
  path: string;
  content: string;
  mtime: number;
  size: number;
}

/** @deprecated Prefer RankedHit; kept as alias for grep/answer paths. */
export type SearchHit = RankedHit;

export type NeighborDirection = 'out' | 'in';

export interface NeighborHit {
  /** Queried artifact id (graph anchor). */
  sourceId: string;
  /** Neighbor artifact id (callee for out, caller for in). */
  targetId?: string;
  /** Neighbor symbol name. */
  targetName: string;
  relation: string;
  path?: string;
  /**
   * Index unit that owns the neighbor artifact (ADR-0035 cross-repo SQL join).
   * Omitted when the neighbor lives in the same repo as the seed.
   */
  repoPath?: string;
  /** Edge traversal direction relative to the queried artifact. Default out when omitted (legacy). */
  direction?: NeighborDirection;
  /**
   * Distance from the seed artifact (ADR-0028).
   * Omitted when `hops` is 1 (default) so single-hop payloads stay bit-compatible.
   */
  hop?: number;
}

/** Satellite walk root included in the parent index (ADR-0032). Not a sibling DB. */
export interface MountDescriptor {
  id: string;
  path: string;
}

export interface RepoDescriptor {
  path: string;
  name: string;
  indexPath?: string;
  manifestPath?: string;
  hasIndex: boolean;
  specialists: SpecialistScore[];
  /** Parent-owned mounts from `mounts.json` (extraWalkRoots → this unit's sqlite). */
  mounts?: MountDescriptor[];
}

export interface SpecialistScore {
  id: SpecialistId;
  score: number;
  reasons: string[];
}

export interface IndexProgress {
  repoPath: string;
  batchId: string;
  filesTotal: number;
  filesParsed: number;
  artifactsWritten: number;
  /** Paths present in file_state but missing on disk (ADR-0008). */
  filesDeleted?: number;
  /** Rows removed from artifacts / file_state for deleted paths. */
  pathsRemoved?: number;
  embeddingsPending: number;
  embeddingsDone: number;
  embeddingsFailed: number;
  status: 'idle' | 'running' | 'completed' | 'failed';
}

export interface PaginationMeta {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

export interface SearchResponse {
  ok: true;
  query: string;
  originalQuery?: string;
  translatedQuery?: string;
  mode: string;
  specialist?: SpecialistId;
  /** ADR-0039: true when results were fused via RRF across specialists. */
  fused?: boolean;
  /** ADR-0039: specialists included in the fuse (when fused). */
  fuseSpecialists?: SpecialistId[];
  repo?: string;
  results: RankedHit[];
  pagination: PaginationMeta;
  usage?: Record<string, unknown>;
  /** Hybrid: true when semantic list was empty (no embeddings / soft-fail). */
  semanticSkipped?: boolean;
  /** Hybrid: fraction of artifacts that have embeddings (0..1). */
  embeddingsCoverage?: number;
}

export interface GrepHit {
  path: string;
  line: number;
  snippet: string;
  score: number;
}

export interface StatusReport {
  workspaceRoot: string;
  repos: RepoStatus[];
  /**
   * ADR-0057: which index units were chosen and why (location-derived).
   */
  roots?: StatusRootResolution;
  /**
   * DEFER — omitted from product-cut status (no Ollama/messIA health probes).
   * Type retained for a future DEFER re-enable.
   */
  providers?: ProviderHealth[];
  telemetry?: TelemetryStatus;
}

export interface StatusRootResolution {
  /** `discovery_config` | `mcp_roots` | `tool` | `cwd_git` | `cwd`. */
  tier: string;
  /** Directory the resolution started from. */
  anchor: string;
  /** `discovery.json` that supplied the unit set, when one resolved. */
  discoveryPath?: string;
  /** One-line human explanation. */
  reason: string;
}

export interface RepoStatus {
  path: string;
  indexVersion?: string;
  lastIndexed?: string;
  specialists: SpecialistId[];
  fileCount: number;
  artifactCount: number;
  /** DEFER — omitted from product-cut status. */
  embeddingQueue?: { pending: number; done: number; failed: number };
  lexicalReady: boolean;
  /** DEFER — omitted from product-cut status. */
  semanticReady?: boolean;
  /** Parent-owned satellite mounts (ADR-0032); same sqlite as this unit. */
  mounts?: MountDescriptor[];
  /** Durable index job (ADR-0020). */
  indexJob?: {
    jobId: string;
    state: 'running' | 'interrupted' | 'completed' | 'failed';
    startedAt: string;
    updatedAt: string;
    finishedAt?: string;
    filesTotal?: number;
    filesParsed?: number;
    error?: string;
    /** Present for known recoverable failures (e.g. SQLite lock / multi-MCP). */
    hint?: string;
  };
}

export interface ProviderHealth {
  name: string;
  available: boolean;
  model?: string;
  latencyMs?: number;
  error?: string;
}

export interface TelemetryStatus {
  eventCount: number;
  pendingBuffer: number;
  lastFlush?: string;
  failedProviderRate?: number;
}

export type TelemetryEventType =
  | 'mcp_tool'
  | 'retrieval'
  | 'index_run'
  | 'provider_call'
  | 'answer';

export interface TelemetryEvent {
  type: TelemetryEventType;
  ts: string;
  sessionId?: string;
  tool?: string;
  repo?: string;
  specialist?: SpecialistId;
  durationMs?: number;
  payload?: Record<string, unknown>;
}
