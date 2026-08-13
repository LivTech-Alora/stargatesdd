import { describe, it, expect } from 'vitest';
import {
  applyGraphNeighborBoost,
  GRAPH_EXPANSION_BASE_SCORE,
  GRAPH_RANKING_MAX_BONUS,
  graphRelationWeight,
} from '../../src/domain/graph-lexical-boost.js';
import { CODE_LEXICAL_RANKING } from '../../src/domain/code-lexical-ranking.js';

describe('graph lexical boost', () => {
  it('keeps the bonus below the exact-name floor', () => {
    const boosted = applyGraphNeighborBoost(GRAPH_EXPANSION_BASE_SCORE, 'depends-on');
    expect(boosted).toBeLessThan(CODE_LEXICAL_RANKING.exactNameBaseScore);
    expect(graphRelationWeight('depends-on')).toBeLessThanOrEqual(GRAPH_RANKING_MAX_BONUS);
  });

  it('does not boost unknown relations', () => {
    expect(applyGraphNeighborBoost(12, 'maps-to-table')).toBe(12);
  });

  it('ranks depends-on above calls', () => {
    expect(applyGraphNeighborBoost(10, 'depends-on')).toBeGreaterThan(
      applyGraphNeighborBoost(10, 'calls'),
    );
  });
});
