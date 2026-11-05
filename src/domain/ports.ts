import type {

  ArtifactRecord,

  CollectResult,

  EdgeRecord,

  NeighborHit,

  NormalizedQuery,

  RankedHit,

  RepoDescriptor,

  SearchMode,

  SpecialistId,

  TelemetryEvent,

} from './types.js';



export interface SpecialistCapabilities {

  lexical: boolean;

  semantic: boolean;

  graph: boolean;

}



export interface SpecialistDetectContext {

  repoPath: string;

  files: string[];

  extensions: Map<string, number>;

  markers: string[];

}



export interface SearchRankedInput {

  repoPath: string;

  query: string;

  lexicalQueries: string[];

  embedText: string;

  mode: SearchMode;

  limit: number;

}



/** Vertical search output — hits plus optional lean hybrid signals. */

export interface SearchRankedResult {

  hits: RankedHit[];

  /** Hybrid: semantic list empty / unused. */

  semanticSkipped?: boolean;

  /** Hybrid: artifacts-with-embeddings / artifactCount (0..1). */

  embeddingsCoverage?: number;

}



export interface Specialist {

  readonly id: SpecialistId;

  readonly capabilities: SpecialistCapabilities;

  detect(ctx: SpecialistDetectContext): { score: number; reasons: string[] };

  collect(repoPath: string, options?: CollectOptions): Promise<CollectResult>;

  searchRankedResult(input: SearchRankedInput): Promise<SearchRankedResult>;

  /**
   * Optional id of what `collect` extracts for a repo (ADR-0058). When it differs
   * from the value stored in the index, the next run re-parses every file.
   */
  parseFingerprint?(repoPath: string): string;

}



export interface CollectOptions {

  changedPaths?: string[];

  full?: boolean;

}





export interface EmbeddingResult {

  embeddings: number[][];

  model: string;

  dim: number;

  provider: string;

}



export interface EmbeddingProvider {

  readonly name: string;

  embedDocuments(texts: string[]): Promise<EmbeddingResult>;

  embedQuery(text: string): Promise<EmbeddingResult>;

  healthCheck(): Promise<{ available: boolean; model?: string; error?: string }>;

}



export interface GenerationRequest {

  text: string;

  task: 'synthesize' | 'correct' | 'translate';

  context?: string;

  correlationId?: string;

  options?: {

    stream?: boolean;

    provider?: string;

    model?: string;

  };

}



export interface GenerationResult {

  success: boolean;

  result: string;

  metadata: {

    provider: string;

    model: string;

    stats: { latencyMs: number; usage?: Record<string, number> };

  };

}



export interface GenerationProvider {

  readonly name: string;

  generate(req: GenerationRequest): Promise<GenerationResult>;

  healthCheck(): Promise<{ available: boolean; model?: string; error?: string }>;

}



export interface TranslateRequest {

  text: string;

  targetLanguage?: string;

}



export interface TranslateResult {

  text: string;

  model: string;

  cached: boolean;

}



export interface TranslateProvider {

  readonly name: string;

  translate(req: TranslateRequest): Promise<TranslateResult>;

}



export interface QueryNormalizer {

  normalize(query: string, opts?: { applyTranslation?: boolean }): Promise<NormalizedQuery>;

}



export interface RetrievalOptions {

  limit?: number;

  offset?: number;

  /** @deprecated Prefer SearchMode via specialist search. */

  semantic?: 'off' | 'auto' | 'force' | 'fusion';

  specialist?: SpecialistId;

  repos?: string[];

  mode?: SearchMode;

}



export interface RetrievalEngine {

  search(repoPaths: string[], query: string, options?: RetrievalOptions): Promise<RankedHit[]>;

  grep(repoPaths: string[], query: string, options?: RetrievalOptions): Promise<RankedHit[]>;

  neighbors(
    repoPath: string,
    artifactId: string,
    options?: {
      limit?: number;
      relation?: string;
      /** Default `out` (callees). `in` = callers; `both` = out then in. */
      direction?: 'out' | 'in' | 'both';
      /**
       * Max graph distance from the seed (ADR-0028). Default 1; hard-capped at 3.
       * Multi-hop only follows edges with a resolved neighbor id.
       */
      hops?: number;
      /**
       * Companion index units for ADR-0035 cross-repo SQL name join (explicit only;
       * no silent fan-out). Used to resolve dangling calls-sql* against source=db.
       */
      companionRepos?: string[];
    },
  ): Promise<NeighborHit[]>;

  lexicalSearch(repo: string, query: string, limit: number, specialist?: SpecialistId): RankedHit[];

  textFtsSearch(repo: string, query: string, limit: number): RankedHit[];

  semanticSearch(repo: string, query: string, limit: number): Promise<RankedHit[]>;

  /** Fraction of artifacts with an embedding row (0..1). */

  embeddingsCoverage?(repo: string): number;

}



export interface ArtifactStore {

  open(repoPath: string): void;

  close(repoPath: string): void;

  writeBatch(

    repoPath: string,

    batch: { artifacts: ArtifactRecord[]; edges: EdgeRecord[]; textSnippets?: CollectResult['textSnippets'] },

    options?: { enqueueEmbeddings?: boolean },

  ): { artifactIds: number[]; dirtyIds: number[] };

  getMeta(repoPath: string, key: string): string | undefined;

  setMeta(repoPath: string, key: string, value: string): void;

  getIndexVersion(repoPath: string): string;

  getFileStates?(
    repoPath: string,
  ): Map<string, { contentHash: string; specialist: string; mtime: number; size: number | null }>;

  setFileState?(
    repoPath: string,
    path: string,
    contentHash: string,
    specialist: string,
    mtime?: number,
    size?: number,
  ): void;

  setFileStatesBatch?(
    repoPath: string,
    states: Array<{
      path: string;
      contentHash: string;
      specialist: string;
      mtime: number;
      size: number | null;
    }>,
  ): void;

  /** Remove artifacts / text / file_state for deleted disk paths. */
  removeByPaths?(repoPath: string, paths: string[]): number;

}



export interface TelemetrySink {

  record(event: TelemetryEvent): void;

  flush?(): Promise<void>;

}



export type DiscoverOptions = {

  /** ADR-0053: skip nested `.git` expansion when `discovery.json` is the unit set. */

  skipNestedGit?: boolean;

};



export interface RepoDiscovery {

  discover(workspaceRoot: string, extraRoots?: string[], options?: DiscoverOptions): RepoDescriptor[];

}


