/**
 * Hop-1 inbound seed expansion for concrete classes (ADR-0026 graph shape).
 *
 * DI `depends-on` edges target I* interfaces, not the implementing class.
 * Seeding ReportRepository therefore yields 0 inbound even when Services inject
 * IReportRepository. Expand at query time:
 *
 *   seed class --outbound implements--> interface artifact(s)
 *     --> inbound of those interfaces
 *     --> union with direct inbound of the seed
 *
 * Not a hops=2 rewrite: only the original seed is expanded. Later BFS hops stay
 * direct inbound. No new edge types, no Roslyn FindImplementations.
 *
 * Relation filter: expansion uses `implements` only to discover extra seeds.
 * If the caller asked for `relation: "calls"` (or any filter other than unset /
 * `depends-on`), skip expansion so DI callers are not mixed into that filter.
 * Unfiltered inbound: union is OK. `depends-on`: expansion is the DI answer.
 *
 * Polyglot-safe: no `implements` edges → result equals direct inbound.
 */

import type Database from 'better-sqlite3';
import type { NeighborHit } from '../../domain/types.js';

/** Cap on interfaces followed from one class seed (typically one or two). */
export const INBOUND_IMPLEMENTS_EXPANSION_CAP = 8;

/** Index-time heritage relation from class → interface (tree-sitter / C# I-prefix). */
export const IMPLEMENTS_RELATION = 'implements';

export function shouldExpandInboundViaImplements(relation?: string): boolean {
  return relation == null || relation === '' || relation === 'depends-on';
}

export function neighborDedupeKey(hit: NeighborHit): string {
  return `${hit.targetId ?? ''}::${hit.targetName}::${hit.relation}::${hit.direction ?? 'in'}`;
}

export function dedupeNeighborHits(hits: NeighborHit[]): NeighborHit[] {
  const seen = new Set<string>();
  const out: NeighborHit[] = [];
  for (const hit of hits) {
    const key = neighborDedupeKey(hit);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
  }
  return out;
}

/**
 * Resolved artifact ids of interfaces the seed implements (outbound + dangling name).
 */
export function queryImplementedInterfaceIds(
  db: Database.Database,
  seedId: number,
  cap: number = INBOUND_IMPLEMENTS_EXPANSION_CAP,
): number[] {
  const rows = db
    .prepare(
      `
      SELECT DISTINCT iface.id as ifaceId
      FROM edges e
      JOIN artifacts iface ON (
        iface.id = e.target_id
        OR (
          e.target_id IS NULL
          AND iface.name = e.target_name
        )
      )
      WHERE e.source_id = ?
        AND e.relation = ?
        AND iface.id != ?
      LIMIT ?
    `,
    )
    .all(seedId, IMPLEMENTS_RELATION, seedId, cap) as Array<{ ifaceId: number }>;
  return rows.map((r) => r.ifaceId);
}

/**
 * Union direct inbound with inbound of implemented interfaces.
 * `queryInbound` must keep sourceId = original seed (graph anchor).
 */
export function unionInboundViaImplements(
  db: Database.Database,
  seedId: number,
  limit: number,
  relation: string | undefined,
  direct: NeighborHit[],
  queryInbound: (ifaceId: number, remaining: number) => NeighborHit[],
): NeighborHit[] {
  if (!shouldExpandInboundViaImplements(relation)) {
    return direct.slice(0, limit);
  }

  const seedKey = String(seedId);
  const merged = dedupeNeighborHits(direct).filter((h) => h.targetId !== seedKey);
  if (merged.length >= limit) {
    return merged.slice(0, limit);
  }

  const ifaceIds = queryImplementedInterfaceIds(db, seedId);
  for (const ifaceId of ifaceIds) {
    if (merged.length >= limit) break;
    const extra = queryInbound(ifaceId, limit - merged.length);
    for (const hit of extra) {
      if (hit.targetId === seedKey) continue;
      merged.push(hit);
    }
  }

  return dedupeNeighborHits(merged).slice(0, limit);
}
