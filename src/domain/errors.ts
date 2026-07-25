export class StarGateError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'StarGateError';
    this.code = code;
  }
}

export class EmbeddingSpaceMismatchError extends StarGateError {
  readonly expected: { provider: string; model: string; dim: number };
  readonly actual: { provider: string; model: string; dim: number };

  constructor(
    expected: { provider: string; model: string; dim: number },
    actual: { provider: string; model: string; dim: number },
  ) {
    super(
      'EMBEDDING_SPACE_MISMATCH',
      `Embedding space mismatch: expected ${expected.provider}/${expected.model} dim=${expected.dim}, got ${actual.provider}/${actual.model} dim=${actual.dim}`,
    );
    this.name = 'EmbeddingSpaceMismatchError';
    this.expected = expected;
    this.actual = actual;
  }
}

export class ProviderUnavailableError extends StarGateError {
  constructor(provider: string, reason: string) {
    super('PROVIDER_UNAVAILABLE', `${provider} unavailable: ${reason}`);
    this.name = 'ProviderUnavailableError';
  }
}

export class IndexNotFoundError extends StarGateError {
  constructor(repoPath: string) {
    super('INDEX_NOT_FOUND', `No index found for repository: ${repoPath}`);
    this.name = 'IndexNotFoundError';
  }
}
