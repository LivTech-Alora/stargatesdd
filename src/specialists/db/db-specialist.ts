import fs from 'node:fs';
import path from 'node:path';
import type { ArtifactRecord, CollectResult, EdgeRecord, RankedHit } from '../../domain/types.js';
import type {
  CollectOptions,
  RetrievalEngine,
  SearchRankedInput,
  SearchRankedResult,
  Specialist,
  SpecialistDetectContext,
} from '../../domain/ports.js';
import { isTextExcludedPath, loadTextExcludePrefixes } from '../../domain/text-exclude-config.js';
import { scoreDbSpecialist } from '../../infrastructure/discovery/repo-discovery.js';
import {
  decodeText,
  hashContent,
  isIgnoredDir,
  resolveRepoPath,
} from '../../infrastructure/utils.js';
import { catalogToCollectResult, loadDbCatalog } from './db-catalog-ingest.js';
import { DB_RELATIONS } from './relations.js';
import {
  parseForeignKeys,
  parseSqlScript,
  resolveSqlObjectType,
  shouldIndexSqlArtifact,
} from './sql-object-parse.js';

const DEFAULT_MAX = 2 * 1024 * 1024;
const SQL_EXT = '.sql';

/**
 * Database specialist (ADR-0035): lexical artifacts from `.sql` scripts.
 * Opt-in via index `specialistIds` including `db`. No live SQL Server connection.
 */
export class DbSpecialist implements Specialist {
  readonly id = 'db' as const;
  readonly capabilities = { lexical: true, semantic: false, graph: true };

  constructor(
    private ignoreDirs: string[],
    private maxFileSize = DEFAULT_MAX,
    private retrieval?: RetrievalEngine,
  ) {}

  setRetrieval(retrieval: RetrievalEngine): void {
    this.retrieval = retrieval;
  }

  detect(ctx: SpecialistDetectContext) {
    return scoreDbSpecialist(ctx);
  }

  async searchRankedResult(input: SearchRankedInput): Promise<SearchRankedResult> {
    if (!this.retrieval) return { hits: [] };
    const { repoPath, lexicalQueries, limit } = input;
    const fetchLimit = Math.max(limit * 2, limit);
    const hits: RankedHit[] = [];
    for (const q of lexicalQueries) {
      hits.push(...this.retrieval.lexicalSearch(repoPath, q, fetchLimit, 'db'));
    }
    const byId = new Map<string, RankedHit>();
    for (const h of hits) {
      const existing = byId.get(h.id);
      if (!existing || h.score > existing.score) {
        byId.set(h.id, {
          ...h,
          matchedBy: h.matchedBy ?? 'lexical',
          rankChannel: 'lexical',
        });
      }
    }
    return {
      hits: [...byId.values()].sort((a, b) => b.score - a.score).slice(0, limit),
    };
  }

  async collect(repoPath: string, options: CollectOptions = {}): Promise<CollectResult> {
    const root = resolveRepoPath(repoPath);
    const textExcludePrefixes = loadTextExcludePrefixes(repoPath);
    const skipPath = (storedRel: string) => isTextExcludedPath(storedRel, textExcludePrefixes);
    const artifacts: ArtifactRecord[] = [];
    const edges: EdgeRecord[] = [];
    const files = this.listSqlFiles(root, options.changedPaths);

    for (const abs of files) {
      if (path.extname(abs).toLowerCase() !== SQL_EXT) continue;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      if (stat.size > this.maxFileSize) continue;
      let buf: Buffer;
      try {
        buf = fs.readFileSync(abs);
      } catch {
        continue;
      }
      const decoded = decodeText(buf);
      if (!decoded) continue;
      const content = decoded.text;
      const rel = path.relative(root, abs).replace(/\\/g, '/');
      if (skipPath(rel)) continue;

      const parsed = parseSqlScript(content, path.basename(abs));
      const type = resolveSqlObjectType(parsed, rel);
      // ADR-0035 Types policy: CREATE TYPE only under dbo/Types; skip script-only noise.
      if (!shouldIndexSqlArtifact(type, rel)) continue;
      const description = `${type} SQL object`;
      artifacts.push({
        name: parsed.name,
        type,
        source: 'db',
        path: rel,
        body: parsed.body,
        description,
        contentHash: hashContent(content + '\0' + parsed.name + '\0' + type),
        metadata: {
          fileContentHash: hashContent(content),
          mtime: Math.floor(stat.mtimeMs),
          size: stat.size,
        },
      });

      if (type === 'table') {
        for (const fk of parseForeignKeys(content, parsed.name)) {
          edges.push({
            sourcePath: rel,
            sourceName: fk.fromTable,
            targetName: fk.toTable,
            relation: DB_RELATIONS.referencesTable,
          });
        }
      }
    }

    // ADR-0035 Phase 6: optional offline catalog JSON (same edge shape as DDL FKs).
    const catalog = loadDbCatalog(repoPath);
    if (catalog) {
      const fromCatalog = catalogToCollectResult(catalog);
      artifacts.push(...fromCatalog.artifacts);
      edges.push(...fromCatalog.edges);
    }

    return { artifacts, edges };
  }

  private listSqlFiles(root: string, changedPaths?: string[]): string[] {
    if (changedPaths?.length) {
      return changedPaths
        .map((p) => (path.isAbsolute(p) ? p : path.join(root, p)))
        .filter((abs) => path.extname(abs).toLowerCase() === SQL_EXT);
    }
    const out: string[] = [];
    const walk = (dir: string) => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (isIgnoredDir(e.name, this.ignoreDirs)) continue;
          walk(abs);
        } else if (e.isFile() && path.extname(e.name).toLowerCase() === SQL_EXT) {
          out.push(abs);
        }
      }
    };
    walk(root);
    return out;
  }
}
