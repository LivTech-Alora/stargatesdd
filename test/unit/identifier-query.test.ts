import { describe, it, expect } from 'vitest';
import { isIdentifierLikeQuery, isIdentifierLikeToken } from '../../src/domain/identifier-query.js';

describe('isIdentifierLikeQuery', () => {
  it('accepts PascalCase with two humps, camelCase, and I-prefix', () => {
    expect(isIdentifierLikeQuery('ReportRepository')).toBe(true);
    expect(isIdentifierLikeQuery('IReportRepository')).toBe(true);
    expect(isIdentifierLikeQuery('getReport')).toBe(true);
    expect(isIdentifierLikeQuery('DocService')).toBe(true);
  });

  it('rejects prose and single-hump tokens', () => {
    expect(isIdentifierLikeQuery('how does report generation work')).toBe(false);
    expect(isIdentifierLikeQuery('leftover comment noise')).toBe(false);
    expect(isIdentifierLikeQuery('Save')).toBe(false);
    expect(isIdentifierLikeQuery('')).toBe(false);
  });

  it('allows at most two identifier tokens', () => {
    expect(isIdentifierLikeQuery('IDocService ReportController')).toBe(true);
    expect(isIdentifierLikeQuery('IDocService leftover comments')).toBe(false);
  });
});

describe('isIdentifierLikeToken', () => {
  it('rejects dotted or punctuated tokens', () => {
    expect(isIdentifierLikeToken('Foo.Bar')).toBe(false);
    expect(isIdentifierLikeToken('IDocService')).toBe(true);
  });
});
