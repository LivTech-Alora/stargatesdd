import type { StarGateConfig } from '../../domain/config.js';
import type { GenerationProvider, GenerationRequest, GenerationResult } from '../../domain/ports.js';
import { ProviderUnavailableError } from '../../domain/errors.js';

/**
 * Dormant generic LLM generation port (ADR-0060).
 * Wired from composition into AnswerUseCase. The product cut never calls it
 * (`stargate_answer` stays unlisted and rejected). Version 2 implements a
 * provider-agnostic HTTP client (any provider). This class does not call one.
 * `llmBaseUrl` (STARGATE_LLM_BASE_URL) is stored on config and is not read here.
 * messIA is permanently deprecated and is not a target of this port.
 */
export class GenericLlmGenerationPort implements GenerationProvider {
  readonly name = 'generic-llm';

  constructor(private readonly cfg: StarGateConfig['generation']) {}

  async generate(_req: GenerationRequest): Promise<GenerationResult> {
    throw new ProviderUnavailableError(
      this.name,
      `dormant until version 2 (ADR-0060). Provider "${this.cfg.provider}" is not called.`,
    );
  }

  async healthCheck(): Promise<{ available: boolean; model?: string; error?: string }> {
    return {
      available: false,
      error: `Generic LLM generation port is dormant until version 2 (ADR-0060). Provider "${this.cfg.provider}" is not called.`,
    };
  }
}
