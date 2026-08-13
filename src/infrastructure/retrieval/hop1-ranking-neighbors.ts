/**
 * Hop-1 neighbor lookup for identifier lexical ranking (ADR-0052).
 * Reuses implements-interface discovery from inbound-implements-expansion;
 * does not duplicate that union into search.
 */

import type Database from 'better-sqlite3';
import { queryImplementedInterfaceIds } from './inbound-implements-expansion.js';

export type Hop1RankingNeighbor = {
  artifactId: number;
  relation: string;
  direction: 'in' | 'out';
};

const RANKING_RELATIONS = [
  'depends-on',
  'implements',
  'extends',
  'interface-binding',
  'calls',
] as const;

const IN_LIST = RANKING_RELATIONS.map(() => '?').join(', ');

/** Cap per seed so `calls` on busy types cannot dump the whole graph into ranking. */
export const HOP1_RANKING_NEIGHBOR_CAP = 64;

function collectInbound(
  db: Database.Database,
  seedId: number,
  cap: number,
): Hop1RankingNeighbor[] {
  const rows = db
    .prepare(
      `
      SELECT e.source_id as artifactId, e.relation
      FROM edges e
      WHERE (
        e.target_id = ?
        OR (
          e.target_id IS NULL
          AND e.target_name = (SELECT name FROM artifacts WHERE id = ?)
        )
      )
        AND e.source_id != ?
        AND e.relation IN (${IN_LIST})
      LIMIT ?
    `,
    )
    .all(seedId, seedId, seedId, ...RANKING_RELATIONS, cap) as Array<{
    artifactId: number;
    relation: string;
  }>;
  return rows.map((r) => ({
    artifactId: r.artifactId,
    relation: r.relation,
    direction: 'in' as const,
  }));
}

function collectOutbound(
  db: Database.Database,
  seedId: number,
  cap: number,
): Hop1RankingNeighbor[] {
  const rows = db
    .prepare(
      `
      SELECT e.target_id as artifactId, e.relation
      FROM edges e
      WHERE e.source_id = ?
        AND e.target_id IS NOT NULL
        AND e.target_id != ?
        AND e.relation IN (${IN_LIST})
      LIMIT ?
    `,
    )
    .all(seedId, seedId, ...RANKING_RELATIONS, cap) as Array<{
    artifactId: number;
    relation: string;
  }>;
  return rows.map((r) => ({
    artifactId: r.artifactId,
    relation: r.relation,
    direction: 'out' as const,
  }));
}

/**
 * Hop-1 neighbors of a seed: outbound + inbound + inbound of implemented interfaces.
 */
export function queryHop1RankingNeighbors(
  db: Database.Database,
  seedId: number,
  cap: number = HOP1_RANKING_NEIGHBOR_CAP,
): Hop1RankingNeighbor[] {
  const out: Hop1RankingNeighbor[] = [
    ...collectOutbound(db, seedId, cap),
    ...collectInbound(db, seedId, cap),
  ];
  const ifaceIds = queryImplementedInterfaceIds(db, seedId);
  for (const ifaceId of ifaceIds) {
    if (out.length >= cap) break;
    out.push(...collectInbound(db, ifaceId, cap - out.length));
  }
  return out.filter((n) => n.artifactId !== seedId).slice(0, cap);
}
