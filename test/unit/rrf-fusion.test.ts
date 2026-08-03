import { describe, it, expect } from 'vitest';
import type { RankedHit, SpecialistId } from '../../src/domain/types.js';
import {
  RRF_K,
  fuseRankedHits,
  resolveFuseSpecialists,
  SPECIALIST_PRIORITY,
} from '../../src/domain/rrf-fusion.js';

function hit(
  partial: Partial<RankedHit> & Pick<RankedHit, 'id' | 'specialist' | 'path' | 'score'>,
): RankedHit {
  return {
    repoPath: 'C:/Repo/x',
    name: partial.name ?? partial.id,
    type: partial.type ?? 'symbol',
    ...partial,
  };
}

describe('resolveFuseSpecialists', () => {
  it('returns null when fuse is off', () => {
    expect(resolveFuseSpecialists({})).toBeNull();
    expect(resolveFuseSpecialists({ fuse: false })).toBeNull();
  });

  it('maps fuse:true to code+text (never db)', () => {
    expect(resolveFuseSpecialists({ fuse: true })).toEqual(['code', 'text']);
  });

  it('prefers explicit fuseSpecialists and dedupes', () => {
    expect(
      resolveFuseSpecialists({
        fuse: true,
        fuseSpecialists: ['text', 'code', 'text'],
      }),
    ).toEqual(['text', 'code']);
  });

  it('rejects fewer than 2 specialists', () => {
    expect(() => resolveFuseSpecialists({ fuseSpecialists: ['code'] })).toThrow(/2 or 3/);
  });
});

describe('fuseRankedHits', () => {
  it('uses default RRF k=60', () => {
    expect(RRF_K).toBe(60);
  });

  it('ranks by RRF sum and is deterministic', () => {
    const code = [
      hit({ id: '1', specialist: 'code', path: 'src/a.ts', score: 99, name: 'A' }),
      hit({ id: '2', specialist: 'code', path: 'src/b.ts', score: 50, name: 'B' }),
    ];
    const text = [
      hit({ id: '10', specialist: 'text', path: 'docs/a.md', score: 20, name: 'DocA' }),
      hit({ id: '11', specialist: 'text', path: 'src/b.ts', score: 18, name: 'Bdoc' }),
    ];
    const once = fuseRankedHits(
      [
        { specialist: 'code', hits: code },
        { specialist: 'text', hits: text },
      ],
      10,
    );
    const twice = fuseRankedHits(
      [
        { specialist: 'code', hits: code },
        { specialist: 'text', hits: text },
      ],
      10,
    );
    expect(once.map((h) => h.id)).toEqual(twice.map((h) => h.id));
    expect(once.every((h) => h.rankChannel === 'fused')).toBe(true);
    // src/b.ts appears in both lists → higher RRF than single-list docs/a.md at rank1
    const b = once.find((h) => h.path === 'src/b.ts')!;
    const doc = once.find((h) => h.path === 'docs/a.md')!;
    expect(b.score).toBeGreaterThan(doc.score);
    expect(b.specialist).toBe('code'); // priority over text
    expect(b.metadata?.fusedSpecialists).toEqual(['code', 'text']);
  });

  it('collapses duplicate paths across specialists', () => {
    const fused = fuseRankedHits(
      [
        {
          specialist: 'code',
          hits: [hit({ id: 'c1', specialist: 'code', path: 'Foo/Bar.ts', score: 1 })],
        },
        {
          specialist: 'text',
          hits: [hit({ id: 't1', specialist: 'text', path: 'foo\\bar.ts', score: 1 })],
        },
      ],
      5,
    );
    expect(fused).toHaveLength(1);
    expect(fused[0]!.specialist).toBe('code');
    expect(fused[0]!.metadata?.fusedSpecialists).toEqual(['code', 'text']);
  });

  it('handles empty lists', () => {
    expect(fuseRankedHits([], 5)).toEqual([]);
    expect(
      fuseRankedHits(
        [
          { specialist: 'code', hits: [] },
          { specialist: 'text', hits: [] },
        ],
        5,
      ),
    ).toEqual([]);
    const onlyCode = fuseRankedHits(
      [
        {
          specialist: 'code',
          hits: [hit({ id: '1', specialist: 'code', path: 'a.ts', score: 1 })],
        },
        { specialist: 'text', hits: [] },
      ],
      5,
    );
    expect(onlyCode).toHaveLength(1);
    expect(onlyCode[0]!.rankChannel).toBe('fused');
  });

  it('tie-breaks by specialist priority then path then id', () => {
    // Same rank in each list → same RRF contrib; priority code > text
    const fused = fuseRankedHits(
      [
        {
          specialist: 'code',
          hits: [hit({ id: 'c', specialist: 'code', path: 'z.ts', score: 1 })],
        },
        {
          specialist: 'text',
          hits: [hit({ id: 't', specialist: 'text', path: 'a.md', score: 1 })],
        },
      ],
      5,
    );
    expect(fused[0]!.specialist).toBe('code');
    expect(SPECIALIST_PRIORITY.code).toBeLessThan(SPECIALIST_PRIORITY.text);
  });

  it('respects limit', () => {
    const hits = Array.from({ length: 5 }, (_, i) =>
      hit({ id: String(i), specialist: 'code', path: `p${i}.ts`, score: 10 - i }),
    );
    const fused = fuseRankedHits(
      [
        { specialist: 'code', hits },
        { specialist: 'text', hits: [] },
      ],
      2,
    );
    expect(fused).toHaveLength(2);
  });
});
