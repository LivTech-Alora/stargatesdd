/**
 * Offline FK catalog ingest (ADR-0035 Phase 6).
 * Reads `<repo>/.StarGate-SDD/db-catalog.json` — no live SQL Server / Invoke-Sqlcmd.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { ArtifactRecord, EdgeRecord } from '../../domain/types.js';
import { indexDirForRepo } from '../../domain/config.js';
import { hashContent, resolveRepoPath, toPosix } from '../../infrastructure/utils.js';
import { DB_RELATIONS } from './relations.js';
import { stripSqlBrackets } from './sql-object-parse.js';

export const DB_CATALOG_FILENAME = 'db-catalog.json';

export interface DbCatalogEdge {
  fromTable: string;
  fromColumn?: string;
  toTable: string;
  toColumn?: string;
}

export interface DbCatalogDocument {
  nodes?: string[];
  edges?: DbCatalogEdge[];
}

export function dbCatalogPath(repoPath: string): string {
  return path.join(indexDirForRepo(resolveRepoPath(repoPath)), DB_CATALOG_FILENAME);
}

export function loadDbCatalog(repoPath: string): DbCatalogDocument | null {
  const file = dbCatalogPath(repoPath);
  if (!fs.existsSync(file)) return null;
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as DbCatalogDocument;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Map catalog JSON into table artifacts + references-table edges.
 * Overlapping DDL collect artifacts dedupe later by (path,name,source) uniqueness.
 */
export function catalogToCollectResult(
  catalog: DbCatalogDocument,
  catalogRelPath = `.StarGate-SDD/${DB_CATALOG_FILENAME}`,
): { artifacts: ArtifactRecord[]; edges: EdgeRecord[] } {
  const artifacts: ArtifactRecord[] = [];
  const edges: EdgeRecord[] = [];
  const seenTables = new Set<string>();
  const seenEdges = new Set<string>();

  const ensureTable = (rawName: string) => {
    const name = stripSqlBrackets(rawName);
    if (!name || seenTables.has(name.toLowerCase())) return name;
    seenTables.add(name.toLowerCase());
    const body = `catalog table ${name}`;
    artifacts.push({
      name,
      type: 'table',
      source: 'db',
      path: toPosix(catalogRelPath),
      body,
      description: 'table SQL object (catalog)',
      contentHash: hashContent(`catalog\0${name}\0table`),
      metadata: { catalog: true },
    });
    return name;
  };

  for (const node of catalog.nodes ?? []) {
    ensureTable(node);
  }

  for (const edge of catalog.edges ?? []) {
    const fromTable = ensureTable(edge.fromTable);
    const toTable = ensureTable(edge.toTable);
    if (!fromTable || !toTable) continue;
    const key = `${fromTable}\0${toTable}\0${edge.fromColumn ?? ''}\0${edge.toColumn ?? ''}`;
    if (seenEdges.has(key.toLowerCase())) continue;
    seenEdges.add(key.toLowerCase());
    edges.push({
      sourcePath: toPosix(catalogRelPath),
      sourceName: fromTable,
      targetName: toTable,
      relation: DB_RELATIONS.referencesTable,
    });
  }

  return { artifacts, edges };
}
