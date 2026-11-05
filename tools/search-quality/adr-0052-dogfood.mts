/**
 * Read-only ADR-0052 dogfood against live ALORAMVC-35629 indexes.
 * Does not reindex. Prints top-K search hits + inbound neighbors.
 *
 * Usage (from StarGate worktree):
 *   node --import tsx tools/search-quality/adr-0052-dogfood.mts
 */
import Database from 'better-sqlite3';
import { loadConfig, indexDbPath } from '../../src/domain/config.js';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { SqliteRetrievalEngine } from '../../src/infrastructure/retrieval/sqlite-retrieval.js';
import { isIdentifierLikeQuery } from '../../src/domain/identifier-query.js';
import type { EmbeddingProvider, EmbeddingResult } from '../../src/domain/ports.js';

class NoopEmbedder implements EmbeddingProvider {
  readonly name = 'noop';
  async embedDocuments(): Promise<EmbeddingResult> {
    return { embeddings: [], model: 'noop', dim: 0, provider: 'noop' };
  }
  async embedQuery(): Promise<EmbeddingResult> {
    return this.embedDocuments();
  }
  async healthCheck() {
    return { available: false, model: 'noop' };
  }
}

function summarizeHits(
  hits: Array<{
    id: string;
    name: string;
    type: string;
    path: string;
    score: number;
    matchedBy?: string;
    metadata?: Record<string, unknown>;
  }>,
) {
  return hits.map((h, i) => ({
    rank: i + 1,
    id: h.id,
    name: h.name,
    type: h.type,
    score: Number(h.score.toFixed(3)),
    matchedBy: h.matchedBy,
    graphBoost: h.metadata?.graphBoost ?? null,
    graphDirection: h.metadata?.graphDirection ?? null,
    path: h.path,
  }));
}

async function dogfoodRepo(
  retrieval: SqliteRetrievalEngine,
  repo: string,
  queries: Array<{ query: string; limit?: number; specialist?: 'code' | 'db' }>,
) {
  console.log(`\n=== ${repo} ===`);
  console.log(`index: ${indexDbPath(repo)}`);

  for (const { query, limit = 12, specialist = 'code' } of queries) {
    const identifier = isIdentifierLikeQuery(query);
    const hits = retrieval.lexicalSearch(repo, query, limit, specialist);
    const boosted = hits.filter((h) => h.metadata?.graphBoost).length;
    console.log(
      `\nsearch query=${JSON.stringify(query)} identifierLike=${identifier} graphBoostedHits=${boosted}`,
    );
    console.log(JSON.stringify(summarizeHits(hits), null, 2));
  }
}

async function dogfoodNeighbors(repo: string, className: string, direction: 'in' | 'out') {
  const db = new Database(indexDbPath(repo), { readonly: true });
  try {
    const row = db
      .prepare(
        `SELECT id, name, type, path FROM artifacts WHERE name = ? AND type = 'class' AND source = 'code' LIMIT 1`,
      )
      .get(className) as { id: number; name: string; type: string; path: string } | undefined;
    if (!row) {
      console.log(`\nneighbors: no class named ${className}`);
      return;
    }
    console.log(
      `\nneighbors seed class ${row.name} id=${row.id} type=${row.type} path=${row.path} direction=${direction}`,
    );
  } finally {
    db.close();
  }

  const store = new SqliteArtifactStore();
  const cfg = loadConfig({ embeddingsEnabled: false });
  const retrieval = new SqliteRetrievalEngine(store, new NoopEmbedder(), cfg.retrieval);
  const db2 = new Database(indexDbPath(repo), { readonly: true });
  const seed = db2
    .prepare(
      `SELECT id FROM artifacts WHERE name = ? AND type = 'class' AND source = 'code' LIMIT 1`,
    )
    .get(className) as { id: number };
  db2.close();
  const neighbors = await retrieval.neighbors(repo, String(seed.id), {
    direction,
    limit: 15,
  });
  console.log(
    JSON.stringify(
      {
        count: neighbors.length,
        neighbors: neighbors.map((n) => ({
          targetId: n.targetId,
          targetName: n.targetName,
          relation: n.relation,
          direction: n.direction,
          path: n.path,
        })),
      },
      null,
      2,
    ),
  );
  store.close(repo);
}

const PLUS = 'C:/Repo/alora-plus';
const DB = 'C:/Repo/aloradatabase';
const UI = 'C:/Repo/alora-plus-ui';

const cfg = loadConfig({ embeddingsEnabled: false });
const store = new SqliteArtifactStore();
const retrieval = new SqliteRetrievalEngine(store, new NoopEmbedder(), cfg.retrieval);

await dogfoodRepo(retrieval, PLUS, [
  { query: 'ReportRepository' },
  { query: 'IReportRepository' },
  { query: 'leftover comment noise' },
  { query: 'controller bypass service save business data' },
]);
await dogfoodNeighbors(PLUS, 'ReportRepository', 'in');

for (const [repo, query, specialist] of [
  [DB, 'RPT_VISIT_NOTE_STATUS', 'db'],
  [UI, 'PatientChart', 'code'],
] as const) {
  try {
    await dogfoodRepo(retrieval, repo, [{ query, limit: 8, specialist }]);
  } catch (err) {
    console.log(`\n=== ${repo} ===`);
    console.log(`error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

store.close(PLUS);
try {
  store.close(DB);
} catch {
  /* optional */
}
try {
  store.close(UI);
} catch {
  /* optional */
}
