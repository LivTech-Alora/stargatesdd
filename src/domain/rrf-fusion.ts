import type { RankedHit, SpecialistId } from './types.js';

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

/** Standard RRF constant (Cormack et al.). */
export const RRF_K = 60;

/** Lower number = higher priority for tie-break and path-collapse primary. */
export const SPECIALIST_PRIORITY: Record<SpecialistId, number> = {
  code: 0,
  text: 1,
  db: 2,
};

export type SpecialistHitList = {
  specialist: SpecialistId;
  hits: RankedHit[];
};

export type FuseRankedHitsOptions = {
  /** RRF k (default {@link RRF_K}). */
  k?: number;
  /**
   * Collapse hits that share the same path across specialists (default true).
   * Path key = POSIX, case-insensitive.
   */
  dedupePaths?: boolean;
};

function pathKey(path: string): string {
  return toPosix(path).toLowerCase();
}

function hitIdentityKey(hit: RankedHit, dedupePaths: boolean): string {
  if (dedupePaths) return pathKey(hit.path);
  return `${hit.specialist}:${hit.id}`;
}

function specialistRank(id: SpecialistId): number {
  return SPECIALIST_PRIORITY[id] ?? 99;
}

function compareFused(a: RankedHit, b: RankedHit): number {
  if (b.score !== a.score) return b.score - a.score;
  const pa = specialistRank(a.specialist);
  const pb = specialistRank(b.specialist);
  if (pa !== pb) return pa - pb;
  const pathCmp = pathKey(a.path).localeCompare(pathKey(b.path));
  if (pathCmp !== 0) return pathCmp;
  return String(a.id).localeCompare(String(b.id));
}

/**
 * Reciprocal Rank Fusion over per-specialist ranked lists.
 * Output hits use `rankChannel: "fused"` and `score` = RRF sum (not raw BM25).
 */
export function fuseRankedHits(
  lists: SpecialistHitList[],
  limit: number,
  options?: FuseRankedHitsOptions,
): RankedHit[] {
  if (limit <= 0) return [];
  const k = options?.k ?? RRF_K;
  const dedupePaths = options?.dedupePaths !== false;

  type Acc = {
    score: number;
    primary: RankedHit;
    specialists: Set<SpecialistId>;
  };

  const byKey = new Map<string, Acc>();

  for (const list of lists) {
    const hits = list.hits ?? [];
    for (let rank = 0; rank < hits.length; rank++) {
      const hit = hits[rank]!;
      const contrib = 1 / (k + rank + 1);
      const key = hitIdentityKey(hit, dedupePaths);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          score: contrib,
          primary: hit,
          specialists: new Set([hit.specialist]),
        });
        continue;
      }
      existing.score += contrib;
      existing.specialists.add(hit.specialist);
      if (specialistRank(hit.specialist) < specialistRank(existing.primary.specialist)) {
        existing.primary = hit;
      }
    }
  }

  const fused: RankedHit[] = [];
  for (const acc of byKey.values()) {
    const specialists = [...acc.specialists].sort(
      (a, b) => specialistRank(a) - specialistRank(b),
    );
    const metadata: Record<string, unknown> = {
      ...(acc.primary.metadata ?? {}),
      fusionScore: acc.score,
      fusedSpecialists: specialists,
    };
    fused.push({
      ...acc.primary,
      score: acc.score,
      rankChannel: 'fused',
      metadata,
    });
  }

  fused.sort(compareFused);
  return fused.slice(0, limit);
}

const VALID_SPECIALISTS = new Set<SpecialistId>(['code', 'text', 'db']);

/**
 * Resolve opt-in fuse specialist list from request flags.
 * `fuseSpecialists` wins when present; `fuse: true` → `["code","text"]` (db never defaulted).
 */
export function resolveFuseSpecialists(input: {
  fuse?: boolean;
  fuseSpecialists?: SpecialistId[];
}): SpecialistId[] | null {
  if (input.fuseSpecialists && input.fuseSpecialists.length > 0) {
    const unique: SpecialistId[] = [];
    for (const id of input.fuseSpecialists) {
      if (!VALID_SPECIALISTS.has(id)) {
        throw new Error(`Unknown fuse specialist: ${id}`);
      }
      if (!unique.includes(id)) unique.push(id);
    }
    if (unique.length < 2 || unique.length > 3) {
      throw new Error('fuseSpecialists requires 2 or 3 distinct specialists (code|text|db).');
    }
    return unique;
  }
  if (input.fuse === true) {
    return ['code', 'text'];
  }
  return null;
}
