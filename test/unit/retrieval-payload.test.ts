import { describe, it, expect } from 'vitest';
import type { RankedHit } from '../../src/domain/types.js';
import {
  OPERATOR_NOTE_MAX,
  TOP_HITS_LIMIT,
  buildRetrievalPayload,
  buildTopHits,
  countHitTypes,
  countRankChannels,
  truncateOperatorNote,
} from '../../src/infrastructure/telemetry/retrieval-payload.js';

function hit(partial: Partial<RankedHit> & Pick<RankedHit, 'path' | 'name' | 'type'>): RankedHit {
  return {
    id: partial.id ?? `id-${partial.name}`,
    repoPath: partial.repoPath ?? '/repo',
    specialist: partial.specialist ?? 'code',
    name: partial.name,
    type: partial.type,
    path: partial.path,
    score: partial.score ?? 1,
    rankChannel: partial.rankChannel,
    matchedBy: partial.matchedBy,
    line: partial.line,
  };
}

describe('retrieval-payload', () => {
  it('bounds topHits to 5 and omits bodies', () => {
    const hits = Array.from({ length: 8 }, (_, i) =>
      hit({
        name: `n${i}`,
        type: 'function',
        path: `src/f${i}.ts`,
        score: 10 - i,
        rankChannel: 'lexical',
        matchedBy: 'fts',
        line: i + 1,
      }),
    );
    const top = buildTopHits(hits);
    expect(top).toHaveLength(TOP_HITS_LIMIT);
    expect(top[0]).toEqual({
      path: 'src/f0.ts',
      name: 'n0',
      type: 'function',
      score: 10,
      rankChannel: 'lexical',
      matchedBy: 'fts',
      line: 1,
    });
    expect(JSON.stringify(top)).not.toContain('body');
  });

  it('counts rank channels and hit types across full result set', () => {
    const hits = [
      hit({ name: 'a', type: 'function', path: 'a.ts', rankChannel: 'lexical' }),
      hit({ name: 'b', type: 'function', path: 'b.ts', rankChannel: 'semantic' }),
      hit({ name: 'c', type: 'class', path: 'c.ts', rankChannel: 'fused' }),
      hit({ name: 'd', type: 'class', path: 'd.ts', rankChannel: 'lexical' }),
    ];
    expect(countRankChannels(hits)).toEqual({ lexical: 2, semantic: 1, fused: 1 });
    expect(countHitTypes(hits)).toEqual({ function: 2, class: 2 });
  });

  it('truncates operatorNote to 200 chars', () => {
    const long = 'x'.repeat(OPERATOR_NOTE_MAX + 50);
    expect(truncateOperatorNote(long)?.length).toBe(OPERATOR_NOTE_MAX);
    const payload = buildRetrievalPayload({
      ok: true,
      mode: 'lexical',
      query: 'q',
      limit: 10,
      hits: [],
      tags: { operatorNote: long, runLabel: 'before', goldenId: 'C1', expectedPath: 'src/x' },
    });
    expect((payload.operatorNote as string).length).toBe(OPERATOR_NOTE_MAX);
    expect(payload.runLabel).toBe('before');
    expect(payload.goldenId).toBe('C1');
    expect(payload.expectedPath).toBe('src/x');
    expect(payload.ok).toBe(true);
    expect(payload.topHits).toEqual([]);
  });
});
