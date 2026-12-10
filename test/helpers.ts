import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/domain/config.js';
import { createStarGateContext } from '../src/infrastructure/composition.js';
import type { StarGateContext } from '../src/infrastructure/composition.js';
import type {
  EmbeddingProvider,
  EmbeddingResult,
  GenerationProvider,
  GenerationRequest,
  GenerationResult,
  TelemetrySink,
  TranslateProvider,
  TranslateRequest,
  TranslateResult,
} from '../src/domain/ports.js';
import type { TelemetryEvent } from '../src/domain/types.js';
import { hashContent } from '../src/infrastructure/utils.js';
import { DefaultQueryNormalizer } from '../src/infrastructure/query/query-normalizer.js';
import { SqliteTranslateCache } from '../src/infrastructure/sqlite/translate-cache.js';

export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'mock';
  failNext = false;
  dim = 8;

  async embedDocuments(texts: string[]): Promise<EmbeddingResult> {
    if (this.failNext) throw new Error('provider down');
    return {
      embeddings: texts.map((t) => this.fakeVec(t)),
      model: 'mock-model',
      dim: this.dim,
      provider: 'mock',
    };
  }

  async embedQuery(text: string): Promise<EmbeddingResult> {
    return this.embedDocuments([text]);
  }

  async healthCheck() {
    return { available: !this.failNext, model: 'mock-model' };
  }

  private fakeVec(text: string): number[] {
    const v = new Array(this.dim).fill(0);
    for (let i = 0; i < text.length; i++) {
      v[i % this.dim]! += text.charCodeAt(i) / 1000;
    }
    return v;
  }
}

export class MockGenerationProvider implements GenerationProvider {
  readonly name = 'mock-generation';
  lastRequest: GenerationRequest | null = null;

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    this.lastRequest = req;
    return {
      success: true,
      result: `mock-answer:${req.text.slice(0, 40)}`,
      metadata: {
        provider: 'mock',
        model: 'mock',
        stats: { latencyMs: 1 },
      },
    };
  }

  async healthCheck() {
    return { available: true, model: 'mock' };
  }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function fixturePath(...parts: string[]): string {
  return path.join(__dirname, 'fixtures', ...parts);
}

export function tempDir(prefix = 'stargate-test-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function createTestContext(overrides: {
  workspaceRoot?: string;
  embedder?: EmbeddingProvider;
  generator?: GenerationProvider;
  embeddingsEnabled?: boolean;
  translator?: TranslateProvider;
  translateEnabled?: boolean;
  translateCache?: SqliteTranslateCache | null;
  /** Fixed code profile for every repo (default: resolved per repo from location). */
  codeProfile?: string;
  /** Enabled plugin ids (default: the pinned test selection, see vitest.config.ts). */
  plugins?: string[];
} = {}): StarGateContext {
  const translateEnabled = overrides.translateEnabled ?? false;
  const workspaceRoot = overrides.workspaceRoot ?? fixturePath('sample-repo');
  const translateCache =
    overrides.translateCache === null
      ? null
      : (overrides.translateCache ?? new SqliteTranslateCache(workspaceRoot));
  const translator =
    overrides.translator ?? new MockTranslateProvider(translateCache ?? undefined);

  const config = loadConfig({
    ...(overrides.codeProfile ? { code: { profile: overrides.codeProfile } } : {}),
    ...(overrides.plugins ? { plugins: overrides.plugins } : {}),
    embeddings: {
      enabled: overrides.embeddingsEnabled ?? true,
      provider: 'ollama',
      model: 'mock',
      ollamaBaseUrl: 'http://127.0.0.1:11434',
      concurrency: 2,
      maxAttempts: 3,
      batchSize: 16,
    },
    search: {
      translateQuery: {
        enabled: translateEnabled,
        model: 'translategemma',
        ollamaBaseUrl: 'http://127.0.0.1:11434',
        applyTo: ['search'],
        skipGrep: true,
        sourceLanguages: ['spanish'],
      },
    },
    telemetry: {
      enabled: false,
      retentionDays: 90,
      flushIntervalMs: 5000,
      flushBatchSize: 50,
    },
  });

  return createStarGateContext(config, {
    embedder: overrides.embedder,
    generator: overrides.generator ?? new MockGenerationProvider(),
    translator,
    translateCache,
    normalizer: new DefaultQueryNormalizer(config.search.translateQuery, translator),
    home: workspaceRoot,
  });
}

export async function indexFixture(ctx: StarGateContext, repo: string): Promise<void> {
  await ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: true });
}

/**
 * A fresh copy of `fixtures/sample-repo` (src/, package.json, README.md — not the
 * checked-in `.StarGate-SDD/` output) in its own temp dir. Tests that index must call
 * this instead of indexing `fixturePath('sample-repo')` directly: several test files
 * run in parallel vitest workers, and writing the same `.StarGate-SDD/index.sqlite`
 * from more than one process at once gives `EPERM` / `IndexJobBusyError` on a loaded
 * machine.
 */
export function isolatedSampleRepo(prefix = 'stargate-sample-'): string {
  const isolated = tempDir(prefix);
  fs.cpSync(fixturePath('sample-repo', 'src'), path.join(isolated, 'src'), { recursive: true });
  fs.writeFileSync(path.join(isolated, 'package.json'), fs.readFileSync(fixturePath('sample-repo', 'package.json')));
  fs.writeFileSync(path.join(isolated, 'README.md'), fs.readFileSync(fixturePath('sample-repo', 'README.md')));
  return isolated;
}

/** Records telemetry events in memory. */
export class InMemoryTelemetrySink implements TelemetrySink {
  events: TelemetryEvent[] = [];
  record(event: TelemetryEvent): void {
    this.events.push(event);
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
