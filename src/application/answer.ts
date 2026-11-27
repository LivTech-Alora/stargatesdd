import { randomUUID } from 'node:crypto';
import type { StarGateConfig } from '../domain/config.js';
import type {
  GenerationProvider,
  QueryNormalizer,
  RepoDiscovery,
  Specialist,
  TelemetrySink,
} from '../domain/ports.js';
import type { RepoRequiredError, SearchMode, SpecialistId } from '../domain/types.js';
import { resolveSearchRepo } from './resolve-repo.js';

export interface AnswerRequest {
  workspaceRoot: string;
  /** Additional index-unit roots (ADR-0016 MCP / tool extraRoots). */
  extraRoots?: string[];
  query: string;
  specialist: SpecialistId;
  repo?: string;
  mode?: SearchMode;
  limit?: number;
  task?: 'synthesize' | 'correct' | 'translate';
}

/**
 * Retrieval plus the dormant generic LLM port (ADR-0060). Same vertical contract
 * as search: specialist + single repo + QueryNormalizer (no multi-repo fan-out).
 * The product cut does not call this use case. The port fails closed.
 */
export class AnswerUseCase {
  constructor(
    private specialists: Specialist[],
    private discovery: RepoDiscovery,
    private normalizer: QueryNormalizer,
    private generator: GenerationProvider,
    private telemetry: TelemetrySink,
    private config: StarGateConfig,
    private defaultMode: SearchMode = 'hybrid',
    private defaultLimit = 10,
  ) {}

  async execute(req: AnswerRequest) {
    const correlationId = randomUUID();
    const discovered = this.discovery.discover(req.workspaceRoot, req.extraRoots);
    const resolved = resolveSearchRepo(discovered, req.repo);
    if (!resolved.ok) return resolved satisfies RepoRequiredError;

    const specialist = this.specialists.find((s) => s.id === req.specialist);
    if (!specialist) {
      throw new Error(`Unknown specialist: ${req.specialist}`);
    }

    const mode = req.mode ?? this.defaultMode;
    const limit = Math.min(req.limit ?? this.defaultLimit, 15);
    const normalized = await this.normalizer.normalize(req.query, { applyTranslation: true });

    const retrievalStart = Date.now();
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
    const hits = ranked.hits;
    const retrievalLatencyMs = Date.now() - retrievalStart;

    const context = hits
      .slice(0, 10)
      .map((h, i) => `[${i + 1}] ${h.path} — ${h.name}\n${h.snippet ?? h.type}`)
      .join('\n\n');

    const genStart = Date.now();
    const answer = await this.generator.generate({
      text: normalized.translatedText ?? normalized.original,
      task: req.task ?? this.config.generation.defaultTask,
      context,
      correlationId,
    });
    const totalLatencyMs = Date.now() - genStart + retrievalLatencyMs;

    this.telemetry.record({
      type: 'answer',
      ts: new Date().toISOString(),
      durationMs: totalLatencyMs,
      repo: resolved.repoPath,
      specialist: req.specialist,
      payload: {
        query: normalized.original,
        originalQuery: normalized.original,
        translatedQuery: normalized.translatedText,
        translated: Boolean(normalized.translated),
        mode,
        hitCount: hits.length,
        answerText: answer.result.slice(0, 2000),
        generationProvider: answer.metadata.provider,
        generationModel: answer.metadata.model,
        retrievalLatencyMs,
        totalLatencyMs,
        correlationId,
      },
    });

    return {
      ok: true as const,
      query: normalized.translatedText ?? normalized.original,
      originalQuery: normalized.original,
      translatedQuery: normalized.translatedText,
      specialist: req.specialist,
      repo: resolved.repoPath,
      mode,
      answer: answer.result,
      hits: hits.slice(0, 10),
      metadata: {
        correlationId,
        retrievalLatencyMs,
        totalLatencyMs,
        generation: answer.metadata,
      },
    };
  }
}
