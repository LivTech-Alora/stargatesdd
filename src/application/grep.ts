import type { SearchResponse } from '../domain/types.js';
import type { RetrievalEngine, RetrievalOptions, TelemetrySink } from '../domain/ports.js';

export class GrepUseCase {
  constructor(
    private retrieval: RetrievalEngine,
    private telemetry: TelemetrySink,
  ) {}

  async execute(
    repoPaths: string[],
    query: string,
    options: RetrievalOptions = {},
  ): Promise<SearchResponse> {
    const start = Date.now();
    const limit = options.limit ?? 20;
    const results = await this.retrieval.grep(repoPaths, query, options);

    this.telemetry.record({
      type: 'retrieval',
      ts: new Date().toISOString(),
      durationMs: Date.now() - start,
      payload: { stage: 'grep', resultCount: results.length, query },
    });

    return {
      ok: true,
      query,
      mode: 'grep',
      results,
      pagination: {
        limit,
        offset: options.offset ?? 0,
        total: results.length,
        hasMore: results.length >= limit,
      },
    };
  }
}
