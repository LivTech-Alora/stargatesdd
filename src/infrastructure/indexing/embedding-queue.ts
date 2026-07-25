import type { StarGateConfig } from '../../domain/config.js';
import type { EmbeddingProvider, TelemetrySink } from '../../domain/ports.js';
import { SqliteArtifactStore } from '../sqlite/artifact-store.js';
import { vectorToBlob } from '../utils.js';
import { EmbeddingSpaceMismatchError, ProviderUnavailableError } from '../../domain/errors.js';
import { shortRepoName } from './embedding-text.js';

export class EmbeddingQueueProcessor {
  private running = false;

  constructor(
    private store: SqliteArtifactStore,
    private embedder: EmbeddingProvider,
    private config: StarGateConfig,
    private telemetry: TelemetrySink,
  ) {}

  async drain(repoPath: string): Promise<{ done: number; failed: number; pending: number }> {
    if (!this.config.embeddings.enabled) {
      return { done: 0, failed: 0, pending: 0 };
    }

    this.store.open(repoPath);
    const repo = shortRepoName(repoPath);
    let done = 0;
    let failed = 0;

    while (true) {
      const batch = this.store.getPendingEmbeddings(repoPath, this.config.embeddings.batchSize);
      if (!batch.length) break;

      // body already includes header when indexed; fall back for older rows
      const texts = batch.map((b) => {
        if (b.body.includes(' | ') && b.body.includes(b.name)) {
          return b.body.slice(0, 4000);
        }
        return `${repo} | ${b.path} | ${b.type} | ${b.name}\n${(b.description ?? '').trim()}\n${b.body}`.slice(
          0,
          4000,
        );
      });

      try {
        const result = await this.embedder.embedDocuments(texts);
        for (let i = 0; i < batch.length; i++) {
          const item = batch[i]!;
          const vec = result.embeddings[i];
          if (!vec) continue;
          try {
            this.store.upsertEmbedding(
              repoPath,
              item.artifactId,
              result.provider,
              result.model,
              result.dim,
              vectorToBlob(vec),
            );
            done++;
          } catch (e) {
            if (e instanceof EmbeddingSpaceMismatchError) throw e;
            this.store.markEmbeddingFailed(
              repoPath,
              item.artifactId,
              e instanceof Error ? e.message : String(e),
              this.config.embeddings.maxAttempts,
            );
            failed++;
          }
        }
        this.telemetry.record({
          type: 'provider_call',
          ts: new Date().toISOString(),
          payload: { provider: result.provider, kind: 'embed', count: batch.length, success: true },
        });
      } catch (e) {
        if (e instanceof EmbeddingSpaceMismatchError) throw e;
        const msg = e instanceof ProviderUnavailableError ? e.message : String(e);
        for (const item of batch) {
          this.store.markEmbeddingFailed(
            repoPath,
            item.artifactId,
            msg,
            this.config.embeddings.maxAttempts,
          );
          failed++;
        }
        this.telemetry.record({
          type: 'provider_call',
          ts: new Date().toISOString(),
          payload: { provider: this.embedder.name, kind: 'embed', success: false, error: msg },
        });
        break; // provider down — leave remaining pending
      }
    }

    const stats = this.store.getQueueStats(repoPath);
    return { done, failed, pending: stats.pending };
  }

  async resumeAll(repoPaths: string[]): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const p of repoPaths) {
        await this.drain(p);
      }
    } finally {
      this.running = false;
    }
  }
}
