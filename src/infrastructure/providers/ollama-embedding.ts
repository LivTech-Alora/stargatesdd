import type { StarGateConfig } from '../../domain/config.js';
import type { EmbeddingProvider, EmbeddingResult } from '../../domain/ports.js';
import { ProviderUnavailableError } from '../../domain/errors.js';

export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'ollama';

  constructor(private cfg: StarGateConfig['embeddings']) {}

  async embedDocuments(texts: string[]): Promise<EmbeddingResult> {
    return this.embed(texts, 'document');
  }

  async embedQuery(text: string): Promise<EmbeddingResult> {
    const r = await this.embed([text], 'query');
    return r;
  }

  private async embed(texts: string[], kind: 'document' | 'query'): Promise<EmbeddingResult> {
    const model = this.cfg.model;
    const url = `${this.cfg.ollamaBaseUrl.replace(/\/$/, '')}/api/embeddings`;
    const vectors: number[][] = [];

    for (const text of texts) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt: text }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        throw new ProviderUnavailableError('ollama', `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { embedding?: number[] };
      if (!data.embedding?.length) {
        throw new ProviderUnavailableError('ollama', 'empty embedding');
      }
      vectors.push(data.embedding);
    }

    return {
      embeddings: vectors,
      model,
      dim: vectors[0]!.length,
      provider: this.name,
    };
  }

  async healthCheck(): Promise<{ available: boolean; model?: string; error?: string }> {
    try {
      const url = `${this.cfg.ollamaBaseUrl.replace(/\/$/, '')}/api/tags`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return { available: false, error: `HTTP ${res.status}` };
      return { available: true, model: this.cfg.model };
    } catch (e) {
      return { available: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

/**
 * Unwired leftover. Fails closed and does not call a provider.
 * messIA is permanently deprecated (ADR-0060). This is not the version-2
 * generic LLM port. Embeddings stay deferred; composition builds OllamaEmbeddingProvider.
 */
export class DormantRemoteEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'dormant-remote-embedding';

  constructor(private cfg: StarGateConfig['embeddings']) {}

  async embedDocuments(_texts: string[]): Promise<EmbeddingResult> {
    return this.unavailable();
  }

  async embedQuery(_text: string): Promise<EmbeddingResult> {
    return this.unavailable();
  }

  private unavailable(): Promise<EmbeddingResult> {
    throw new ProviderUnavailableError(
      this.name,
      `dormant (ADR-0060). Remote embeddings are permanently deprecated. Configured embeddings provider is "${this.cfg.provider}".`,
    );
  }

  async healthCheck(): Promise<{ available: boolean; model?: string; error?: string }> {
    return {
      available: false,
      error: `Remote embeddings are dormant (ADR-0060). Configured embeddings provider is "${this.cfg.provider}".`,
    };
  }
}
