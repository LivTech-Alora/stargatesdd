import fs from 'node:fs';
import type { SearchResponse, SearchMode, SpecialistId, RepoRequiredError } from '../domain/types.js';
import type {
  QueryNormalizer,
  RepoDiscovery,
  Specialist,
  TelemetrySink,
} from '../domain/ports.js';
import { indexDbPath } from '../domain/config.js';
import {
  buildRetrievalPayload,
  type RetrievalTrainingTags,
} from '../infrastructure/telemetry/retrieval-payload.js';
import { repoName, toPosix } from '../infrastructure/utils.js';
import { resolveSearchRepo } from './resolve-repo.js';

export interface SearchRequest {
  workspaceRoot: string;
  /** Additional index-unit roots (ADR-0016 MCP / tool extraRoots). */
  extraRoots?: string[];
  query: string;
  specialist: SpecialistId;
  repo?: string;
  mode?: SearchMode;
  limit?: number;
  runLabel?: string;
  goldenId?: string;
  expectedPath?: string;
  operatorNote?: string;
}

export class SearchUseCase {
  constructor(
    private specialists: Specialist[],
    private discovery: RepoDiscovery,
    private normalizer: QueryNormalizer,
    private telemetry: TelemetrySink,
    private defaultMode: SearchMode = 'hybrid',
    private defaultLimit = 20,
  ) {}

  async execute(req: SearchRequest): Promise<SearchResponse | RepoRequiredError> {
    const start = Date.now();
    const discovered = this.discovery.discover(req.workspaceRoot, req.extraRoots);
    const resolved = resolveSearchRepo(discovered, req.repo);
    if (!resolved.ok) return resolved;

    if (!fs.existsSync(indexDbPath(resolved.repoPath))) {
      return {
        ok: false,
        error: 'index_not_found',
        message:
          `No index found for ${toPosix(resolved.repoPath)}. Run: npm run cli -- index "${resolved.repoPath}"`,
        repos: discovered.map((d) => ({
          path: toPosix(d.path),
          name: d.name ?? repoName(d.path),
          hasIndex: d.hasIndex,
        })),
      };
    }

    const specialist = this.specialists.find((s) => s.id === req.specialist);
    if (!specialist) {
      throw new Error(`Unknown specialist: ${req.specialist}`);
    }

    const mode = req.mode ?? this.defaultMode;
    const limit = req.limit ?? this.defaultLimit;
    const normalized = await this.normalizer.normalize(req.query, { applyTranslation: true });

    const ranked = await specialist.searchRankedResult({
      repoPath: resolved.repoPath,
      query: normalized.original,
      lexicalQueries: normalized.lexicalQueries.length
        ? normalized.lexicalQueries
        : [normalized.original],
      embedText: normalized.embedText || normalized.original,
      mode,
      limit,
    });
    const results = ranked.hits;

    const tags: RetrievalTrainingTags = {
      runLabel: req.runLabel,
      goldenId: req.goldenId,
      expectedPath: req.expectedPath,
      operatorNote: req.operatorNote,
    };

    this.telemetry.record({
      type: 'retrieval',
      ts: new Date().toISOString(),
      durationMs: Date.now() - start,
      repo: resolved.repoPath,
      specialist: req.specialist,
      payload: buildRetrievalPayload({
        ok: true,
        mode,
        limit,
        hits: results,
        query: normalized.original,
        originalQuery: normalized.original,
        translatedQuery: normalized.translatedText,
        translated: Boolean(normalized.translated),
        detectedLanguage: normalized.detectedLanguage,
        semanticSkipped: ranked.semanticSkipped,
        embeddingsCoverage: ranked.embeddingsCoverage,
        tags,
      }),
    });

    return {
      ok: true,
      query: normalized.translatedText ?? normalized.original,
      originalQuery: normalized.original,
      translatedQuery: normalized.translatedText,
      mode,
      specialist: req.specialist,
      repo: resolved.repoPath,
      results,
      pagination: {
        limit,
        offset: 0,
        total: results.length,
        hasMore: results.length >= limit,
      },
      ...(mode === 'hybrid'
        ? {
            semanticSkipped: ranked.semanticSkipped ?? false,
            embeddingsCoverage: ranked.embeddingsCoverage,
          }
        : {}),
    };
  }
}
