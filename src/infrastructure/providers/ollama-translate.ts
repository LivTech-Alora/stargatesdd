import type { StarGateConfig } from '../../domain/config.js';
import type { TranslateProvider, TranslateRequest, TranslateResult } from '../../domain/ports.js';
import { hashContent } from '../utils.js';
import type { SqliteTranslateCache } from '../sqlite/translate-cache.js';

/**
 * Ollama TranslateGemma adapter for ES→EN query translation.
 * Uses optional persistent SQLite cache (ADR-0009) plus in-memory L1.
 */
export class OllamaTranslateProvider implements TranslateProvider {
  readonly name = 'ollama-translategemma';
  private memory = new Map<string, string>();

  constructor(
    private cfg: StarGateConfig['search']['translateQuery'],
    private persistent?: SqliteTranslateCache,
  ) {}

  async translate(req: TranslateRequest): Promise<TranslateResult> {
    const text = req.text.trim();
    const key = hashContent(text.toLowerCase());

    const mem = this.memory.get(key);
    if (mem) {
      return { text: mem, model: this.cfg.model, cached: true };
    }

    const disk = this.persistent?.get(key);
    if (disk) {
      this.memory.set(key, disk.text);
      return { text: disk.text, model: disk.model || this.cfg.model, cached: true };
    }

    const url = `${this.cfg.ollamaBaseUrl.replace(/\/$/, '')}/api/generate`;
    const prompt =
      `Translate the following text to English. Return ONLY the translated text, nothing else.\n\n${text}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.cfg.model,
        prompt,
        stream: false,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!res.ok) {
      throw new Error(`TranslateGemma HTTP ${res.status}`);
    }

    const data = (await res.json()) as { response?: string };
    const translated = (data.response ?? '').trim() || text;
    this.memory.set(key, translated);
    this.persistent?.set(key, text, translated, this.cfg.model);
    return { text: translated, model: this.cfg.model, cached: false };
  }

  /** Test helper — seed cache without calling Ollama. */
  seedCache(query: string, english: string): void {
    const key = hashContent(query.trim().toLowerCase());
    this.memory.set(key, english);
    this.persistent?.set(key, query.trim(), english, this.cfg.model);
  }

  clearCache(): void {
    this.memory.clear();
  }
}

/** Deterministic mock for unit tests (supports optional persistent cache). */
export class MockTranslateProvider implements TranslateProvider {
  readonly name = 'mock-translate';
  private memory = new Map<string, string>();
  calls = 0;
  map = new Map<string, string>();

  constructor(private persistent?: SqliteTranslateCache) {}

  async translate(req: TranslateRequest): Promise<TranslateResult> {
    const text = req.text.trim();
    const key = hashContent(text.toLowerCase());

    const mem = this.memory.get(key);
    if (mem) {
      return { text: mem, model: 'mock', cached: true };
    }

    const disk = this.persistent?.get(key);
    if (disk) {
      this.memory.set(key, disk.text);
      return { text: disk.text, model: 'mock', cached: true };
    }

    this.calls += 1;
    const translated = this.map.get(text) ?? this.map.get(text.toLowerCase()) ?? `EN:${text}`;
    this.memory.set(key, translated);
    this.persistent?.set(key, text, translated, 'mock');
    return { text: translated, model: 'mock', cached: false };
  }

  seed(query: string, english: string): void {
    this.map.set(query, english);
    this.map.set(query.toLowerCase(), english);
  }

  clearMemory(): void {
    this.memory.clear();
  }
}
