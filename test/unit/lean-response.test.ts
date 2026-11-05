import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SNIPPET_CAP,
  leanNeighborHit,
  leanRankedHit,
  leanSearchLikeResponse,
  mapMcpStructured,
  stringifyMcpContent,
  truncateSnippet,
} from '../../src/adapters/mcp/lean-response.js';

describe('lean-response (ADR-0024)', () => {
  describe('truncateSnippet', () => {
    it('returns short snippets unchanged', () => {
      expect(truncateSnippet('hello', 240)).toBe('hello');
    });

    it('caps at DEFAULT_SNIPPET_CAP with ellipsis', () => {
      const long = 'a'.repeat(300);
      const out = truncateSnippet(long);
      expect(out).toHaveLength(DEFAULT_SNIPPET_CAP);
      expect(out.endsWith('…')).toBe(true);
      expect(out.slice(0, -1)).toBe('a'.repeat(DEFAULT_SNIPPET_CAP - 1));
    });

    it('respects custom max', () => {
      expect(truncateSnippet('abcdefghij', 5)).toBe('abcd…');
    });
  });

  describe('leanRankedHit', () => {
    it('omits empties, drops metadata, caps snippet', () => {
      const hit = leanRankedHit({
        id: '1',
        repoPath: '/repo',
        specialist: 'text',
        name: 'doc.md',
        type: 'file',
        path: 'docs/doc.md',
        score: 1.5,
        snippet: 'x'.repeat(300),
        line: undefined,
        matchedBy: 'text-fts',
        rankChannel: 'lexical',
        metadata: { bulky: true, nested: { a: 1 } },
        translated: '',
      });
      expect(hit.metadata).toBeUndefined();
      expect(hit.line).toBeUndefined();
      expect(hit.translated).toBeUndefined();
      expect(typeof hit.snippet).toBe('string');
      expect((hit.snippet as string).length).toBe(DEFAULT_SNIPPET_CAP);
      expect(hit.matchedBy).toBe('text-fts');
    });
  });

  describe('leanSearchLikeResponse', () => {
    it('drops originalQuery when identical to query and empty translatedQuery', () => {
      const lean = leanSearchLikeResponse({
        ok: true,
        query: 'foo',
        originalQuery: 'foo',
        translatedQuery: '',
        mode: 'lexical',
        specialist: 'text',
        repo: '/repo',
        results: [
          {
            id: '1',
            repoPath: '/repo',
            specialist: 'text',
            name: 'a.md',
            type: 'file',
            path: 'a.md',
            score: 1,
            snippet: 'short',
            metadata: { x: 1 },
          },
        ],
        pagination: { limit: 10, offset: 0, total: 1, hasMore: false },
      });
      expect(lean.originalQuery).toBeUndefined();
      expect(lean.translatedQuery).toBeUndefined();
      expect(Array.isArray(lean.results)).toBe(true);
      const hit = (lean.results as Record<string, unknown>[])[0];
      expect(hit.metadata).toBeUndefined();
      expect(hit.snippet).toBe('short');
    });

    it('keeps originalQuery when it differs from query', () => {
      const lean = leanSearchLikeResponse({
        ok: true,
        query: 'translated',
        originalQuery: 'original',
        mode: 'lexical',
        results: [],
        pagination: { limit: 10, offset: 0, total: 0, hasMore: false },
      });
      expect(lean.originalQuery).toBe('original');
    });
  });

  describe('leanNeighborHit', () => {
    it('omits empty path and targetId', () => {
      const hit = leanNeighborHit({
        sourceId: '1',
        targetId: undefined,
        targetName: 'Foo',
        relation: 'calls',
        path: '',
      });
      expect(hit).toEqual({
        sourceId: '1',
        targetName: 'Foo',
        relation: 'calls',
      });
    });
  });

  describe('mapMcpStructured', () => {
    it('leans search and grep; passes status through', () => {
      const search = mapMcpStructured('stargate_search', {
        ok: true,
        query: 'q',
        originalQuery: 'q',
        mode: 'lexical',
        results: [{ id: '1', name: 'n', type: 't', path: 'p', score: 1, metadata: { a: 1 } }],
        pagination: { limit: 1, offset: 0, total: 1, hasMore: false },
      }) as Record<string, unknown>;
      expect(search.originalQuery).toBeUndefined();
      expect((search.results as Record<string, unknown>[])[0].metadata).toBeUndefined();

      const statusIn = { workspaceRoot: '/w', repos: [{ path: '/r' }] };
      expect(mapMcpStructured('stargate_status', statusIn)).toBe(statusIn);

      expect(mapMcpStructured('stargate_search', searchInFull(), 'full')).toEqual(searchInFull());

      // detail=full on grep also passes through untouched
      const grepIn = { ok: true, query: 'q', mode: 'grep', results: [{ id: '1', metadata: { x: 1 } }], pagination: {} };
      expect(mapMcpStructured('stargate_grep', grepIn, 'full')).toBe(grepIn);

      // detail=full on neighbors passes through untouched
      const nIn = { ok: true, neighbors: [{ sourceId: '1', targetName: 'X', relation: 'calls', path: '' }] };
      expect(mapMcpStructured('stargate_neighbors', nIn, 'full')).toBe(nIn);
    });

    it('leans neighbors', () => {
      const lean = mapMcpStructured('stargate_neighbors', {
        ok: true,
        neighbors: [
          { sourceId: '1', targetName: 'X', relation: 'calls', path: '', hop: 2 },
        ],
      }) as Record<string, unknown>;
      expect((lean.neighbors as Record<string, unknown>[])[0].path).toBeUndefined();
      expect((lean.neighbors as Record<string, unknown>[])[0].hop).toBe(2);
      expect(lean.count).toBe(1);
    });

    it('keeps empty neighbors visible (does not omit [] )', () => {
      const lean = mapMcpStructured(
        'stargate_neighbors',
        { ok: true, neighbors: [] },
        'lean',
      ) as Record<string, unknown>;
      expect(lean.ok).toBe(true);
      expect(lean.neighbors).toEqual([]);
      expect(lean.count).toBe(0);
    });
  });

  describe('stringifyMcpContent', () => {
    it('minifies by default and pretty-prints when asked', () => {
      const obj = { ok: true, a: 1 };
      expect(stringifyMcpContent(obj)).toBe('{"ok":true,"a":1}');
      expect(stringifyMcpContent(obj, true)).toBe('{\n  "ok": true,\n  "a": 1\n}');
    });
  });
});

function searchInFull() {
  return {
    ok: true,
    query: 'q',
    originalQuery: 'q',
    mode: 'lexical',
    results: [{ id: '1', name: 'n', type: 't', path: 'p', score: 1, metadata: { a: 1 } }],
    pagination: { limit: 1, offset: 0, total: 1, hasMore: false },
  };
}
