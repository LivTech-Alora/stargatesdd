import {
  applyCodeLexicalRanking,
  CODE_LEXICAL_RANKING,
} from '../../domain/code-lexical-ranking.js';
import {
  applyDbLexicalRanking,
  DB_LEXICAL_RANKING,
} from '../../domain/db-lexical-ranking.js';
import { applyTextLexicalRanking, TEXT_LEXICAL_RANKING } from '../../domain/text-lexical-ranking.js';
import { loadTextExcludePrefixes } from '../../domain/text-exclude-config.js';
import {
  buildSkeletonSnippet,
  FAT_FILE_SIZE_BYTES,
  isFatArtifactBody,
  parseLineRange,
  type SkeletonChildCandidate,
} from '../../domain/code-skeleton.js';
import { buildPathString } from '../../domain/neighbor-path-string.js';
import { isIdentifierLikeQuery } from '../../domain/identifier-query.js';
import {
  applyGraphNeighborBoost,
  GRAPH_EXPANSION_BASE_SCORE,
  GRAPH_EXPANSION_CAP,
  GRAPH_EXPANSION_RELATIONS,
  graphRelationWeight,
} from '../../domain/graph-lexical-boost.js';
import type { NeighborHit, RankedHit, SpecialistId } from '../../domain/types.js';
import type { StarGateConfig } from '../../domain/config.js';
import type { EmbeddingProvider, RetrievalOptions } from '../../domain/ports.js';
import { clampNeighborsHops } from '../../domain/neighbors-hops.js';
import { SqliteArtifactStore } from '../sqlite/artifact-store.js';
import { blobToVector, cosineSimilarity, resolveRepoPath, toPosix } from '../utils.js';
import { fuseRankings } from './fusion.js';
import { queryHop1RankingNeighbors } from './hop1-ranking-neighbors.js';
import { unionInboundViaImplements } from './inbound-implements-expansion.js';
import Database from 'better-sqlite3';
import { indexDbPath } from '../../domain/config.js';
import fs from 'node:fs';
import path from 'node:path';

export class SqliteRetrievalEngine {
  private queryCache = new Map<string, { hits: RankedHit[]; at: number }>();

  constructor(
    private store: SqliteArtifactStore,
    private embedder: EmbeddingProvider,
    private config: StarGateConfig['retrieval'],
  ) {}

  async search(repoPaths: string[], query: string, options: RetrievalOptions = {}): Promise<RankedHit[]> {
    const limit = Math.min(options.limit ?? this.config.defaultLimit, this.config.maxLimit);
    const offset = options.offset ?? 0;
    const mode = options.semantic ?? this.config.defaultSemanticMode;

    const cacheKey = `${query}|${repoPaths.join(',')}|${mode}|${limit}|${offset}`;
    const cached = this.queryCache.get(cacheKey);
    if (cached && Date.now() - cached.at < this.config.cacheTtlMs) {
      return cached.hits;
    }

    const lexical: RankedHit[] = [];
    for (const repo of repoPaths) {
      lexical.push(...this.lexicalSearch(repo, query, limit * 2, options.specialist));
    }

    let hits: RankedHit[];
    if (mode === 'off' || lexical.length >= limit) {
      hits = lexical.sort((a, b) => b.score - a.score).slice(offset, offset + limit);
    } else if (mode === 'force' || mode === 'fusion' || (mode === 'auto' && lexical.length < 3)) {
      const semantic: RankedHit[] = [];
      for (const repo of repoPaths) {
        if (options.specialist !== 'text') {
          semantic.push(...(await this.semanticSearch(repo, query, limit * 2)));
        }
      }
      if (mode === 'fusion' && semantic.length) {
        hits = fuseRankings(
          [
            { name: 'lexical', results: lexical },
            { name: 'semantic', results: semantic },
          ],
          { k: this.config.rrfK },
        ).slice(offset, offset + limit);
      } else {
        hits = [...semantic, ...lexical]
          .sort((a, b) => b.score - a.score)
          .slice(offset, offset + limit);
      }
    } else {
      hits = lexical.sort((a, b) => b.score - a.score).slice(offset, offset + limit);
    }

    this.queryCache.set(cacheKey, { hits, at: Date.now() });
    return hits;
  }

  async grep(repoPaths: string[], query: string, options: RetrievalOptions = {}): Promise<RankedHit[]> {
    const limit = Math.min(options.limit ?? this.config.defaultLimit, this.config.maxLimit);
    const hits: RankedHit[] = [];
    for (const repo of repoPaths) {
      hits.push(...this.textFtsSearch(repo, query, limit));
      hits.push(...this.lexicalSearch(repo, query, limit, 'code'));
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  async neighbors(
    repoPath: string,
    artifactId: string,
    options: {
      limit?: number;
      relation?: string;
      direction?: 'out' | 'in' | 'both';
      hops?: number;
      companionRepos?: string[];
    } = {},
  ) {
    const root = resolveRepoPath(repoPath);
    this.store.open(root);
    const db = new Database(indexDbPath(root), { readonly: true });
    const id = parseInt(artifactId, 10);
    const limit = options.limit ?? 20;
    const direction = options.direction ?? 'out';
    const hops = clampNeighborsHops(options.hops);
    const companions = (options.companionRepos ?? [])
      .map((p) => resolveRepoPath(p))
      .filter((p) => p.toLowerCase() !== root.toLowerCase());

    try {
      if (hops === 1) {
        if (direction === 'out') {
          return this.enrichCrossRepoSqlNeighbors(
            this.queryOutboundNeighbors(db, artifactId, id, limit, options.relation),
            companions,
          );
        }
        if (direction === 'in') {
          return this.queryInboundNeighborsExpanded(db, artifactId, id, limit, options.relation);
        }
        const outLimit = Math.ceil(limit / 2);
        const inLimit = Math.max(limit - outLimit, 0);
        const out = this.enrichCrossRepoSqlNeighbors(
          this.queryOutboundNeighbors(db, artifactId, id, outLimit, options.relation),
          companions,
        );
        const inbound = this.queryInboundNeighborsExpanded(
          db,
          artifactId,
          id,
          inLimit,
          options.relation,
        );
        return [...out, ...inbound].slice(0, limit);
      }

      // Multi-hop (ADR-0028): BFS over resolved neighbor ids only (same-repo).
      // Cross-repo SQL fill is hop-1 only (remote ids are not BFS seeds).
      if (direction === 'out') {
        const hopsOut = this.bfsNeighbors(db, artifactId, id, limit, hops, 'out', options.relation);
        return this.enrichCrossRepoSqlNeighbors(hopsOut, companions);
      }
      if (direction === 'in') {
        return this.bfsNeighbors(db, artifactId, id, limit, hops, 'in', options.relation);
      }
      const outLimit = Math.ceil(limit / 2);
      const inLimit = Math.max(limit - outLimit, 0);
      const out = this.enrichCrossRepoSqlNeighbors(
        this.bfsNeighbors(db, artifactId, id, outLimit, hops, 'out', options.relation),
        companions,
      );
      const inbound = this.bfsNeighbors(db, artifactId, id, inLimit, hops, 'in', options.relation);
      return [...out, ...inbound].slice(0, limit);
    } finally {
      db.close();
    }
  }

  /**
   * ADR-0035 / ADR-0036: fill dangling SQL / table neighbors from companion db indexes by name.
   * Does not write target_id into the seed repo (one sqlite per repo / ADR-0001).
   */
  private enrichCrossRepoSqlNeighbors(
    hits: NeighborHit[],
    companionRepos: string[],
  ): NeighborHit[] {
    if (!companionRepos.length) return hits;
    const crossRelations = new Set(['calls-sql', 'calls-sql-strong', 'maps-to-table']);
    return hits.map((hit) => {
      if (hit.targetId || hit.path) return hit;
      if (!crossRelations.has(hit.relation)) return hit;
      for (const companion of companionRepos) {
        const found = this.store.findUnambiguousDbArtifactByName(companion, hit.targetName);
        if (!found) continue;
        return {
          ...hit,
          // Prefix keeps BFS from treating remote ids as local expansion seeds.
          targetId: `xref:${toPosix(companion)}:${found.id}`,
          path: found.path,
          repoPath: toPosix(companion),
        };
      }
      return hit;
    });
  }

  /**
   * Multi-hop BFS. Only expands nodes with a resolved neighbor id.
   * Hop-1 inbound dangling-name matches are not used as expansion seeds.
   * Implements seed expansion runs only for the original seed (not later hops).
   */
  private bfsNeighbors(
    db: Database.Database,
    seedArtifactId: string,
    seedId: number,
    limit: number,
    hops: number,
    dir: 'out' | 'in',
    relation?: string,
  ): NeighborHit[] {
    const results: NeighborHit[] = [];
    const visited = new Set<number>([seedId]);
    let frontier: number[] = [seedId];
    // ADR-0055 Phase 3: names seen so far, to build pathString on hop >= 2.
    const seedRow = db.prepare('SELECT name FROM artifacts WHERE id = ?').get(seedId) as
      | { name: string }
      | undefined;
    const nameById = new Map<number, string>([[seedId, seedRow?.name ?? '']]);

    for (let hop = 1; hop <= hops && results.length < limit && frontier.length > 0; hop++) {
      const nextFrontier: number[] = [];
      for (const nodeId of frontier) {
        if (results.length >= limit) break;
        const remaining = limit - results.length;
        const expandSeed = dir === 'in' && nodeId === seedId;
        const edges =
          dir === 'out'
            ? this.queryOutboundNeighbors(db, seedArtifactId, nodeId, remaining, relation)
            : expandSeed
              ? this.queryInboundNeighborsExpanded(
                  db,
                  seedArtifactId,
                  nodeId,
                  remaining,
                  relation,
                )
              : this.queryInboundNeighbors(db, seedArtifactId, nodeId, remaining, relation);

        for (const edge of edges) {
          if (results.length >= limit) break;
          const pathString =
            hop >= 2
              ? buildPathString(nameById.get(nodeId) ?? '', edge.relation, edge.targetName, dir)
              : undefined;
          results.push(pathString ? { ...edge, hop, pathString } : { ...edge, hop });
          const nextId = edge.targetId ? parseInt(edge.targetId, 10) : NaN;
          if (!Number.isFinite(nextId) || visited.has(nextId)) continue;
          visited.add(nextId);
          nameById.set(nextId, edge.targetName);
          nextFrontier.push(nextId);
        }
      }
      frontier = nextFrontier;
    }

    return results;
  }

  /** Callees / outbound: edges where the queried artifact is the source. */
  private queryOutboundNeighbors(
    db: Database.Database,
    artifactId: string,
    id: number,
    limit: number,
    relation?: string,
  ) {
    let sql = `
      SELECT e.relation, e.target_name as targetName, t.id as targetId, t.path
      FROM edges e
      LEFT JOIN artifacts t ON t.id = e.target_id
      WHERE e.source_id = ?
    `;
    const params: unknown[] = [id];
    if (relation) {
      sql += ' AND e.relation = ?';
      params.push(relation);
    }
    sql += ' LIMIT ?';
    params.push(limit);
    const rows = db.prepare(sql).all(...params) as Array<{
      relation: string;
      targetName: string;
      targetId: number | null;
      path: string | null;
    }>;
    return rows.map((r) => ({
      sourceId: artifactId,
      targetId: r.targetId?.toString(),
      targetName: r.targetName,
      relation: r.relation,
      path: r.path ?? undefined,
      direction: 'out' as const,
    }));
  }

  /**
   * Hop-1 inbound with implements seed expansion (class → I* → DI callers).
   * Does not change hops>1 walk except at the original seed. See inbound-implements-expansion.ts.
   */
  private queryInboundNeighborsExpanded(
    db: Database.Database,
    artifactId: string,
    id: number,
    limit: number,
    relation?: string,
  ) {
    const direct = this.queryInboundNeighbors(db, artifactId, id, limit, relation);
    return unionInboundViaImplements(db, id, limit, relation, direct, (ifaceId, remaining) =>
      this.queryInboundNeighbors(db, artifactId, ifaceId, remaining, relation),
    );
  }

  /**
   * Callers / inbound: edges pointing at the queried artifact.
   * Prefer target_id; also match dangling edges by target_name (pre-resolution indexes).
   * Neighbor fields describe the *caller* (edge source).
   */
  private queryInboundNeighbors(
    db: Database.Database,
    artifactId: string,
    id: number,
    limit: number,
    relation?: string,
  ) {
    let sql = `
      SELECT e.relation,
             s.id as neighborId,
             s.name as neighborName,
             s.path as neighborPath
      FROM edges e
      JOIN artifacts s ON s.id = e.source_id
      WHERE (
        e.target_id = ?
        OR (
          e.target_id IS NULL
          AND e.target_name = (SELECT name FROM artifacts WHERE id = ?)
        )
      )
    `;
    const params: unknown[] = [id, id];
    if (relation) {
      sql += ' AND e.relation = ?';
      params.push(relation);
    }
    sql += ' LIMIT ?';
    params.push(limit);
    const rows = db.prepare(sql).all(...params) as Array<{
      relation: string;
      neighborId: number;
      neighborName: string;
      neighborPath: string | null;
    }>;
    return rows.map((r) => ({
      sourceId: artifactId,
      targetId: r.neighborId.toString(),
      targetName: r.neighborName,
      relation: r.relation,
      path: r.neighborPath ?? undefined,
      direction: 'in' as const,
    }));
  }

  private openDb(repo: string): Database.Database {
    const root = resolveRepoPath(repo);
    this.store.open(root);
    return new Database(indexDbPath(root), { readonly: true });
  }

  lexicalSearch(repo: string, query: string, limit: number, specialist?: string): RankedHit[] {
    const db = this.openDb(repo);
    const root = resolveRepoPath(repo);
    const isCode = specialist === 'code';
    const isDb = specialist === 'db';
    const fetchLimit =
      isCode || isDb
        ? Math.max(limit * TEXT_LEXICAL_RANKING.ftsFetchWindowMultiplier, limit)
        : limit;
    const textExcludePrefixes = isCode ? loadTextExcludePrefixes(repo) : [];
    try {
      const ftsQuery = this.ftsQuery(query);
      let sql = `
        SELECT a.id, a.name, a.type, a.path, a.source, a.body, a.metadata, bm25(artifacts_fts) as rank
        FROM artifacts_fts
        JOIN artifacts a ON a.id = artifacts_fts.rowid
        WHERE artifacts_fts MATCH ?
      `;
      const params: unknown[] = [ftsQuery || query];
      if (specialist) {
        sql += ' AND a.source = ?';
        params.push(specialist);
      }
      sql += ' ORDER BY rank LIMIT ?';
      params.push(fetchLimit);

      const rows = db.prepare(sql).all(...params) as Array<{
        id: number;
        name: string;
        type: string;
        path: string;
        source: string;
        body: string;
        metadata: string | null;
        rank: number;
      }>;

      // Exact name boost (full query + long identifier tokens — ADR-0034 / ADR-0035).
      const nameCandidates = new Set<string>();
      const trimmed = query.trim();
      if (trimmed) nameCandidates.add(trimmed);
      if (isCode) {
        for (const token of trimmed.split(/[^a-zA-Z0-9_-]+/)) {
          if (token.length >= CODE_LEXICAL_RANKING.exactNameTokenMinLength) {
            nameCandidates.add(token);
          }
        }
      } else if (isDb) {
        for (const token of trimmed.split(/[^a-zA-Z0-9_-]+/)) {
          if (token.length >= DB_LEXICAL_RANKING.exactNameTokenMinLength) {
            nameCandidates.add(token);
          }
        }
      }
      const exactStmt = db.prepare(
        `SELECT id, name, type, path, source, body, metadata FROM artifacts WHERE lower(name) = lower(?) LIMIT ?`,
      );
      const exactRows: typeof rows = [];
      for (const candidate of nameCandidates) {
        exactRows.push(...(exactStmt.all(candidate, 5) as typeof rows));
      }

      const byId = new Map<number, RankedHit>();
      const codeRowById = new Map<number, { path: string; body: string; metadata: string | null }>();
      for (const r of rows) {
        let score = Math.abs(r.rank);
        if (isCode) {
          score = applyCodeLexicalRanking(r.path, query, score, textExcludePrefixes, {
            name: r.name,
            type: r.type,
          });
          codeRowById.set(r.id, { path: r.path, body: r.body, metadata: r.metadata });
        } else if (isDb) {
          score = applyDbLexicalRanking(query, score, { name: r.name, type: r.type });
        }
        byId.set(r.id, this.toHit(root, r, score, 'lexical'));
      }
      // Exact-name injection: large type files can rank poorly on BM25 (dogfood G3 / ADR-0035).
      for (const r of exactRows) {
        if (specialist && r.source !== specialist) continue;
        let score = isCode
          ? CODE_LEXICAL_RANKING.exactNameBaseScore
          : isDb
            ? DB_LEXICAL_RANKING.exactNameBaseScore
            : 10;
        if (isCode) {
          score = applyCodeLexicalRanking(r.path, query, score, textExcludePrefixes, {
            name: r.name,
            type: r.type,
          });
          codeRowById.set(r.id, { path: r.path, body: r.body, metadata: r.metadata });
        } else if (isDb) {
          score = applyDbLexicalRanking(query, score, { name: r.name, type: r.type });
        }
        const existing = byId.get(r.id);
        if (existing) {
          if (score > existing.score) {
            existing.score = score;
            existing.matchedBy = 'exact-name';
          }
        } else {
          byId.set(r.id, this.toHit(root, r, score, 'exact-name'));
        }
      }
      if (isCode) {
        this.attachCodeSkeletonSnippets(db, root, byId, codeRowById);
      }
      if (isCode && isIdentifierLikeQuery(query)) {
        try {
          this.applyIdentifierGraphRanking(db, query, byId, root, textExcludePrefixes);
        } catch {
          // Keep lexical hits if graph join fails.
        }
      }
      const hits = [...byId.values()];
      if (isCode || isDb) {
        hits.sort((a, b) => b.score - a.score);
        return hits.slice(0, limit);
      }
      return hits;
    } catch {
      return [];
    } finally {
      db.close();
    }
  }

  private ftsQuery(query: string): string {
    const tokens = query.split(/[^a-zA-Z0-9_]+/).filter((t) => t.length > 1);
    if (!tokens.length) return query;
    return tokens.map((t) => `"${t}"`).join(' OR ');
  }

  textFtsSearch(repo: string, query: string, limit: number): RankedHit[] {
    const db = this.openDb(repo);
    const root = resolveRepoPath(repo);
    try {
      const ftsQ = this.ftsQuery(query);
      const fetchLimit = Math.max(limit * TEXT_LEXICAL_RANKING.ftsFetchWindowMultiplier, limit);
      const rows = db
        .prepare(`
          SELECT path, snippet(text_fts, 1, '<b>', '</b>', '…', 32) as snippet, bm25(text_fts) as rank
          FROM text_fts WHERE text_fts MATCH ? ORDER BY rank LIMIT ?
        `)
        .all(ftsQ, fetchLimit) as Array<{ path: string; snippet: string; rank: number }>;
      const textExcludePrefixes = loadTextExcludePrefixes(repo);
      const scored = rows.map((r) => ({
        ...r,
        score: applyTextLexicalRanking(r.path, query, Math.abs(r.rank), textExcludePrefixes),
      }));
      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, limit).map((r, i) => ({
        id: `text:${r.path}:${i}`,
        repoPath: root,
        specialist: 'text' as const,
        name: r.path.split('/').pop() ?? r.path,
        type: 'file',
        path: r.path,
        score: r.score,
        snippet: r.snippet,
        matchedBy: 'text-fts',
      }));
    } catch {
      return [];
    } finally {
      db.close();
    }
  }

  async semanticSearch(repo: string, query: string, limit: number): Promise<RankedHit[]> {
    try {
      const q = await this.embedder.embedQuery(query);
      const db = this.openDb(repo);
      const root = resolveRepoPath(repo);
      try {
        const rows = db
          .prepare(`
            SELECT a.id, a.name, a.type, a.path, a.source, e.vector, e.dim
            FROM embeddings e
            JOIN artifacts a ON a.id = e.artifact_id
          `)
          .all() as Array<{
          id: number;
          name: string;
          type: string;
          path: string;
          source: string;
          vector: Buffer;
          dim: number;
        }>;

        const qVec = q.embeddings[0]!;
        const scored = rows.map((r) => {
          const vec = blobToVector(r.vector, r.dim);
          return {
            hit: this.toHit(root, r, cosineSimilarity(qVec, vec), 'semantic'),
            score: cosineSimilarity(qVec, vec),
          };
        });
        return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.hit);
      } finally {
        db.close();
      }
    } catch {
      return [];
    }
  }

  /** Fraction of artifacts that have an embedding row (0..1). */
  embeddingsCoverage(repo: string): number {
    const db = this.openDb(repo);
    try {
      const artifacts = (db.prepare('SELECT COUNT(*) as n FROM artifacts').get() as { n: number }).n;
      if (!artifacts) return 0;
      const embeddings = (db.prepare('SELECT COUNT(*) as n FROM embeddings').get() as { n: number }).n;
      return embeddings / artifacts;
    } catch {
      return 0;
    } finally {
      db.close();
    }
  }

  /**
   * Secondary hop-1 graph boost for identifier-like code queries (ADR-0052).
   * Re-ranks hits already in the FTS/exact-name set; optionally injects up to
   * GRAPH_EXPANSION_CAP missing depends-on/implements neighbors.
   */
  private applyIdentifierGraphRanking(
    db: Database.Database,
    query: string,
    byId: Map<number, RankedHit>,
    root: string,
    textExcludePrefixes: readonly string[],
  ): void {
    const needle = query.trim().toLowerCase();
    const seedIds = [...byId.entries()]
      .filter(([, hit]) => hit.name.toLowerCase() === needle)
      .map(([id]) => id);
    if (seedIds.length === 0) return;

    const seedSet = new Set(seedIds);
    const best = new Map<number, { relation: string; direction: 'in' | 'out' }>();
    for (const seedId of seedIds) {
      for (const neighbor of queryHop1RankingNeighbors(db, seedId)) {
        if (seedSet.has(neighbor.artifactId)) continue;
        const prev = best.get(neighbor.artifactId);
        if (
          !prev ||
          graphRelationWeight(neighbor.relation) > graphRelationWeight(prev.relation)
        ) {
          best.set(neighbor.artifactId, {
            relation: neighbor.relation,
            direction: neighbor.direction,
          });
        }
      }
    }
    if (best.size === 0) return;

    for (const [id, edge] of best) {
      const existing = byId.get(id);
      if (!existing) continue;
      existing.score = applyGraphNeighborBoost(existing.score, edge.relation);
      existing.metadata = {
        ...existing.metadata,
        graphBoost: edge.relation,
        graphDirection: edge.direction,
      };
    }

    const missing = [...best.entries()].filter(
      ([id, edge]) => !byId.has(id) && GRAPH_EXPANSION_RELATIONS.has(edge.relation),
    );
    missing.sort(
      (a, b) => graphRelationWeight(b[1].relation) - graphRelationWeight(a[1].relation),
    );
    const toFetch = missing.slice(0, GRAPH_EXPANSION_CAP).map(([id]) => id);
    if (toFetch.length === 0) return;

    const placeholders = toFetch.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT id, name, type, path, source FROM artifacts WHERE id IN (${placeholders}) AND source = 'code'`,
      )
      .all(...toFetch) as Array<{
      id: number;
      name: string;
      type: string;
      path: string;
      source: string;
    }>;
    for (const row of rows) {
      if (byId.has(row.id)) continue;
      const edge = best.get(row.id);
      if (!edge) continue;
      let score = applyGraphNeighborBoost(GRAPH_EXPANSION_BASE_SCORE, edge.relation);
      score = applyCodeLexicalRanking(row.path, query, score, textExcludePrefixes, {
        name: row.name,
        type: row.type,
      });
      byId.set(row.id, {
        ...this.toHit(root, row, score, 'graph-neighbor'),
        metadata: {
          graphBoost: edge.relation,
          graphDirection: edge.direction,
        },
      });
    }
  }

  private toHit(
    repoPath: string,
    r: { id: number; name: string; type: string; path: string; source: string },
    score: number,
    matchedBy: string,
  ): RankedHit {
    return {
      id: String(r.id),
      repoPath,
      specialist: r.source as SpecialistId,
      name: r.name,
      type: r.type,
      path: r.path,
      score,
      matchedBy,
    };
  }

  /**
   * ADR-0055 Phase 2: for a fat code artifact (source file >= 32 KiB or stored
   * body >= 2 KiB), set `snippet` to a skeleton (signature + up to 8 child
   * names) instead of leaving it unset. Small files/bodies are untouched.
   */
  private attachCodeSkeletonSnippets(
    db: Database.Database,
    repoRoot: string,
    byId: Map<number, RankedHit>,
    codeRowById: Map<number, { path: string; body: string; metadata: string | null }>,
  ): void {
    const siblingsStmt = db.prepare(
      `SELECT name, metadata FROM artifacts WHERE path = ? AND source = 'code' AND id != ?`,
    );
    for (const [id, row] of codeRowById) {
      const hit = byId.get(id);
      if (!hit) continue;
      const fat = isFatArtifactBody(row.body) || this.isFatFile(repoRoot, row.path);
      if (!fat) continue;
      const range = parseLineRange(row.metadata);
      const siblings = range
        ? (siblingsStmt.all(row.path, id) as Array<{ name: string; metadata: string | null }>)
            .map((s): SkeletonChildCandidate | null => {
              const r = parseLineRange(s.metadata);
              return r ? { name: s.name, startLine: r.startLine, endLine: r.endLine } : null;
            })
            .filter((s): s is SkeletonChildCandidate => s !== null)
        : [];
      hit.snippet = buildSkeletonSnippet(row.body, range, siblings);
    }
  }

  private isFatFile(repoRoot: string, relPath: string): boolean {
    try {
      return fs.statSync(path.join(repoRoot, relPath)).size >= FAT_FILE_SIZE_BYTES;
    } catch {
      return false;
    }
  }

  invalidateCache(): void {
    this.queryCache.clear();
  }
}
