import type { StarGateConfig } from '../../domain/config.js';
import type { GenerationProvider, GenerationRequest, GenerationResult } from '../../domain/ports.js';
import { ProviderUnavailableError } from '../../domain/errors.js';

export class MessiaGenerationProvider implements GenerationProvider {
  readonly name = 'messia';

  constructor(private cfg: StarGateConfig['generation']) {}

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    const start = Date.now();
    const url = `${this.cfg.messiaBaseUrl.replace(/\/$/, '')}/api/process`;
    const prompt = req.context
      ? `Context:\n${req.context}\n\nQuestion:\n${req.text}`
      : req.text;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(req.correlationId ? { 'X-Correlation-Id': req.correlationId } : {}),
      },
      body: JSON.stringify({
        text: prompt,
        task: req.task ?? this.cfg.defaultTask,
        options: req.options ?? {},
      }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      throw new ProviderUnavailableError('messia', `HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      success?: boolean;
      result?: string;
      metadata?: { provider?: string; model?: string; stats?: { latencyMs?: number; usage?: Record<string, number> } };
    };

    const latencyMs = Date.now() - start;
    return {
      success: data.success !== false,
      result: data.result ?? '',
      metadata: {
        provider: data.metadata?.provider ?? 'messia',
        model: data.metadata?.model ?? 'default',
        stats: {
          latencyMs: data.metadata?.stats?.latencyMs ?? latencyMs,
          usage: data.metadata?.stats?.usage,
        },
      },
    };
  }

  async healthCheck(): Promise<{ available: boolean; model?: string; error?: string }> {
    try {
      const url = `${this.cfg.messiaBaseUrl.replace(/\/$/, '')}/api/status`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return { available: false, error: `HTTP ${res.status}` };
      const data = (await res.json()) as { model?: string; activeProvider?: string };
      return { available: true, model: data.model ?? data.activeProvider };
    } catch (e) {
      return { available: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
