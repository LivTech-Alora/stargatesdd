import { describe, it, expect } from 'vitest';
import {
  TEXT_LEXICAL_RANKING,
  applyTextLexicalRanking,
} from '../../src/domain/text-lexical-ranking.js';

const STAR_GATE_TEXT_EXCLUDES = ['docs/Archive'];

describe('TEXT_LEXICAL_RANKING', () => {
  it('documents archive penalty multiplier (0.4x)', () => {
    const bm25 = 10;
    const archive = applyTextLexicalRanking(
      'docs/Archive/adr/0001-one-db-per-repo.md',
      'continuity session handoff',
      bm25,
      STAR_GATE_TEXT_EXCLUDES,
    );
    expect(archive).toBe(bm25 * TEXT_LEXICAL_RANKING.archivePenaltyMultiplier);
  });

  it('documents path-token boost multiplier (1.35x)', () => {
    const bm25 = 10;
    const boosted = applyTextLexicalRanking(
      'docs/guides/zero-to-operator-test.md',
      'zero-to-operator-test VS Code first',
      bm25,
    );
    expect(boosted).toBe(bm25 * TEXT_LEXICAL_RANKING.pathTokenBoostMultiplier);
  });

  it('documents repo-root README boost multiplier (1.2x)', () => {
    const bm25 = 8;
    const boosted = applyTextLexicalRanking('README.md', 'token-first hybrid retrieval', bm25);
    expect(boosted).toBe(bm25 * TEXT_LEXICAL_RANKING.rootReadmeBoostMultiplier);
  });
});

describe('applyTextLexicalRanking', () => {
  it('deprioritizes excluded text paths', () => {
    const live = applyTextLexicalRanking('docs/CONTINUITY.md', 'continuity session handoff', 10);
    const archive = applyTextLexicalRanking(
      'docs/Archive/adr/0001-one-db-per-repo.md',
      'continuity session handoff',
      10,
      STAR_GATE_TEXT_EXCLUDES,
    );
    expect(live).toBeGreaterThan(archive);
  });

  it('boosts paths containing a substantive query token', () => {
    const guide = applyTextLexicalRanking(
      'docs/guides/zero-to-operator-test.md',
      'zero-to-operator-test VS Code first',
      10,
    );
    const index = applyTextLexicalRanking('docs/guides/README.md', 'zero-to-operator-test VS Code first', 10);
    expect(guide).toBeGreaterThan(index);
  });

  it('slightly boosts repo-root README', () => {
    const root = applyTextLexicalRanking('README.md', 'token-first hybrid retrieval', 8);
    const nested = applyTextLexicalRanking('docs/guides/README.md', 'token-first hybrid retrieval', 8);
    expect(root).toBeGreaterThan(nested);
  });
});
