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

/** Future drop-in adapter for messIA POST /api/v1/embeddings */
export class MessiaEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'messia';

  constructor(private cfg: StarGateConfig['embeddings']) {}

  async embedDocuments(texts: string[]): Promise<EmbeddingResult> {
    return this.batch(texts, 'document');
  }

  async embedQuery(text: string): Promise<EmbeddingResult> {
    return this.batch([text], 'query');
  }

  private async batch(texts: string[], kind: 'document' | 'query'): Promise<EmbeddingResult> {
    const url = `${this.cfg.messiaBaseUrl.replace(/\/$/, '')}/api/v1/embeddings`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts, kind, model: this.cfg.model }),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status === 503) {
      throw new ProviderUnavailableError('messia', 'provider down');
    }
    if (!res.ok) {
      throw new ProviderUnavailableError('messia', `HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      success: boolean;
      model: string;
      dim: number;
      embeddings: number[][];
    };
    return {
      embeddings: data.embeddings,
      model: data.model,
      dim: data.dim,
      provider: this.name,
    };
  }

  async healthCheck(): Promise<{ available: boolean; model?: string; error?: string }> {
    try {
      const url = `${this.cfg.messiaBaseUrl.replace(/\/$/, '')}/api/status`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return { available: false, error: `HTTP ${res.status}` };
      const data = (await res.json()) as { model?: string };
      return { available: true, model: data.model ?? this.cfg.model };
    } catch (e) {
      return { available: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
