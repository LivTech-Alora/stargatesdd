import { describe, it, expect } from 'vitest';
import {
  CODE_LEXICAL_RANKING,
  CODE_TYPE_ARTIFACT_TYPES,
  applyCodeLexicalRanking,
} from '../../src/domain/code-lexical-ranking.js';

describe('CODE_LEXICAL_RANKING', () => {
  it('documents vendor path penalty multiplier (0.35x)', () => {
    const bm25 = 20;
    const vendor = applyCodeLexicalRanking(
      'packages/Ninject.3.2.2.0/lib/net45/Ninject.xml',
      'Ninject interface binding',
      bm25,
    );
    expect(vendor).toBe(bm25 * CODE_LEXICAL_RANKING.vendorPathPenaltyMultiplier);
  });

  it('documents path-token boost multiplier (1.35x)', () => {
    const bm25 = 12;
    const boosted = applyCodeLexicalRanking(
      'AloraWebApp.Services/Abstract/IECRService.cs',
      'controller bypass service save business data',
      bm25,
    );
    expect(boosted).toBe(bm25 * CODE_LEXICAL_RANKING.pathTokenBoostMultiplier);
  });

  it('documents exact-name base and type boost for G3', () => {
    expect(CODE_LEXICAL_RANKING.exactNameBaseScore).toBe(24);
    expect(CODE_LEXICAL_RANKING.exactTypeNameBoostMultiplier).toBe(1.75);
    expect(CODE_LEXICAL_RANKING.exactNameTokenMinLength).toBe(10);
    expect(CODE_TYPE_ARTIFACT_TYPES.has('interface')).toBe(true);
  });
});

describe('applyCodeLexicalRanking', () => {
  it('deprioritizes NuGet packages/ paths over product code', () => {
    const product = applyCodeLexicalRanking(
      'AloraWebApp.WebUI/Infrastructure/DI/NinjectDependencyResolver.cs',
      'Ninject interface binding WebUI',
      15,
    );
    const vendor = applyCodeLexicalRanking(
      'packages/Ninject.3.2.2.0/lib/net45/Ninject.xml',
      'Ninject interface binding WebUI',
      27,
    );
    expect(product).toBeGreaterThan(vendor);
  });

  it('boosts paths containing a substantive query token', () => {
    const services = applyCodeLexicalRanking(
      'AloraWebApp.Services/Abstract/IECRService.cs',
      'controller bypass service save business data',
      12,
    );
    const scripts = applyCodeLexicalRanking(
      'AloraWebApp.WebUI/Scripts/site.js',
      'controller bypass service save business data',
      13,
    );
    expect(services).toBeGreaterThan(scripts);
  });

  it('applies configured exclusion prefix penalty', () => {
    const live = applyCodeLexicalRanking('src/application/search.ts', 'search use case', 10);
    const excluded = applyCodeLexicalRanking(
      'docs/Archive/adr/0001-one-db-per-repo.md',
      'search use case',
      10,
      ['docs/Archive'],
    );
    expect(live).toBeGreaterThan(excluded);
  });

  it('boosts exact-name type artifacts over same-file methods (G3 IOasisEService)', () => {
    const path = 'AloraWebApp.Services/Abstract/IOasisEService.cs';
    const query = 'IOasisEService';
    const methodBm25 = 11.61;
    const method = applyCodeLexicalRanking(path, query, methodBm25, [], {
      name: 'GetOasisEByOANum',
      type: 'method',
    });
    const iface = applyCodeLexicalRanking(
      path,
      query,
      CODE_LEXICAL_RANKING.exactNameBaseScore,
      [],
      { name: 'IOasisEService', type: 'interface' },
    );
    expect(iface).toBeGreaterThan(method);
    expect(iface).toBe(
      CODE_LEXICAL_RANKING.exactNameBaseScore *
        CODE_LEXICAL_RANKING.pathTokenBoostMultiplier *
        CODE_LEXICAL_RANKING.exactTypeNameBoostMultiplier,
    );
  });

  it('does not apply type boost to exact-name methods', () => {
    const scored = applyCodeLexicalRanking(
      'src/Foo.cs',
      'Save',
      CODE_LEXICAL_RANKING.exactNameBaseScore,
      [],
      { name: 'Save', type: 'method' },
    );
    expect(scored).toBe(CODE_LEXICAL_RANKING.exactNameBaseScore);
  });
});
