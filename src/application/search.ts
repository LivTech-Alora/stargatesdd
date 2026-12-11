import fs from 'node:fs';
import type { SearchResponse, SearchMode, SpecialistId, RepoRequiredError } from '../domain/types.js';
import type {
  QueryNormalizer,
  RepoDiscovery,
  Specialist,
  TelemetrySink,
} from '../domain/ports.js';
import { indexDbPath } from '../domain/config.js';
import { fuseRankedHits, resolveFuseSpecialists } from '../domain/rrf-fusion.js';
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
  /** ADR-0053: skip nested `.git` expansion when the contract is the unit set. */
  skipNestedGit?: boolean;
  query: string;
  /** Required unless fuse / fuseSpecialists is set (ADR-0039). */
  specialist?: SpecialistId;
  /**
   * Opt-in lexical fusion (ADR-0039). When true and fuseSpecialists omitted,
   * fuses `code`+`text` (db never defaulted).
   */
  fuse?: boolean;
  /** Explicit specialists to fuse (min 2, max 3). Wins over `fuse: true`. */
  fuseSpecialists?: SpecialistId[];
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
    const discovered = this.discovery.discover(req.workspaceRoot, req.extraRoots, {
      skipNestedGit: req.skipNestedGit,
    });
    const resolved = resolveSearchRepo(discovered, req.repo);
    if (!resolved.ok) return resolved;

    if (!fs.existsSync(indexDbPath(resolved.repoPath))) {
      return {
        ok: false,
        error: 'index_not_found',
        message:
          `No index found for ${toPosix(resolved.repoPath)}. Call stargate_index (CLI: npm run cli -- index "${resolved.repoPath}").`,
        repos: discovered.map((d) => ({
          path: toPosix(d.path),
          name: d.name ?? repoName(d.path),
          hasIndex: d.hasIndex,
        })),
      };
    }

    const fuseIds = resolveFuseSpecialists({
      fuse: req.fuse,
      fuseSpecialists: req.fuseSpecialists,
    });
    if (!fuseIds && !req.specialist) {
      throw new Error('specialist is required unless fuse or fuseSpecialists is set');
    }

    const mode = req.mode ?? this.defaultMode;
    const limit = req.limit ?? this.defaultLimit;
    const normalized = await this.normalizer.normalize(req.query, { applyTranslation: true });
    const lexicalQueries = normalized.lexicalQueries.length
      ? normalized.lexicalQueries
      : [normalized.original];
    const embedText = normalized.embedText || normalized.original;

    const tags: RetrievalTrainingTags = {
      runLabel: req.runLabel,
      goldenId: req.goldenId,
      expectedPath: req.expectedPath,
      operatorNote: req.operatorNote,
    };

    if (fuseIds) {
      // ADR-0039: force lexical leaf searches; fuse via RRF (scores not comparable across specialists).
      const leafMode: SearchMode = 'lexical';
      const lists = [];
      for (const id of fuseIds) {
        const specialist = this.specialists.find((s) => s.id === id);
        if (!specialist) {
          throw new Error(`Unknown specialist: ${id}`);
        }
        const ranked = await specialist.searchRankedResult({
          repoPath: resolved.repoPath,
          query: normalized.original,
          lexicalQueries,
          embedText,
          mode: leafMode,
          limit,
        });
        lists.push({ specialist: id, hits: ranked.hits });
      }
      const results = fuseRankedHits(lists, limit);

      this.telemetry.record({
        type: 'retrieval',
        ts: new Date().toISOString(),
        durationMs: Date.now() - start,
        repo: resolved.repoPath,
        specialist: fuseIds[0],
        payload: buildRetrievalPayload({
          ok: true,
          mode: leafMode,
          limit,
          hits: results,
          query: normalized.original,
          originalQuery: normalized.original,
          translatedQuery: normalized.translatedText,
          translated: Boolean(normalized.translated),
          detectedLanguage: normalized.detectedLanguage,
          tags,
        }),
      });

      return {
        ok: true,
        query: normalized.translatedText ?? normalized.original,
        originalQuery: normalized.original,
        translatedQuery: normalized.translatedText,
        mode: leafMode,
        fused: true,
        fuseSpecialists: fuseIds,
        repo: resolved.repoPath,
        results,
        pagination: {
          limit,
          offset: 0,
          total: results.length,
          hasMore: results.length >= limit,
        },
      };
    }

    const specialistId = req.specialist!;
    const specialist = this.specialists.find((s) => s.id === specialistId);
    if (!specialist) {
      throw new Error(`Unknown specialist: ${specialistId}`);
    }

    const ranked = await specialist.searchRankedResult({
      repoPath: resolved.repoPath,
      query: normalized.original,
      lexicalQueries,
      embedText,
      mode,
      limit,
    });
    const results = ranked.hits;

    this.telemetry.record({
      type: 'retrieval',
      ts: new Date().toISOString(),
      durationMs: Date.now() - start,
      repo: resolved.repoPath,
      specialist: specialistId,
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
      specialist: specialistId,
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
