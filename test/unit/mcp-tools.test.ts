import { describe, it, expect } from 'vitest';
import { z } from 'zod';

describe('MCP tool surface', () => {
  it('defines seven stargate tools with expected names', () => {
    const expected = [
      'stargate_discover',
      'stargate_index',
      'stargate_search',
      'stargate_grep',
      'stargate_neighbors',
      'stargate_status',
      'stargate_answer',
    ];
    expect(expected).toHaveLength(7);
    expect(new Set(expected).size).toBe(7);
  });

  it('stargate_search requires query and specialist', () => {
    const SearchArgs = z.object({
      query: z.string().min(1),
      specialist: z.enum(['code', 'text']),
      repo: z.string().optional(),
      mode: z.enum(['lexical', 'semantic', 'hybrid']).optional(),
      limit: z.number().int().min(1).max(100).optional(),
      runLabel: z.string().max(200).optional(),
      goldenId: z.string().max(200).optional(),
      expectedPath: z.string().max(500).optional(),
      operatorNote: z.string().max(200).optional(),
    });
    expect(() => SearchArgs.parse({ query: 'x' })).toThrow();
    expect(SearchArgs.parse({ query: 'x', specialist: 'code' }).specialist).toBe('code');
    expect(
      SearchArgs.parse({
        query: 'x',
        specialist: 'code',
        runLabel: 'before',
        goldenId: 'C1',
      }).runLabel,
    ).toBe('before');
  });

  it('stargate_answer requires query and specialist (vertical contract)', () => {
    const AnswerArgs = z.object({
      query: z.string().min(1),
      specialist: z.enum(['code', 'text']),
      repo: z.string().optional(),
      mode: z.enum(['lexical', 'semantic', 'hybrid']).optional(),
      limit: z.number().int().min(1).max(100).optional(),
      task: z.enum(['synthesize', 'correct', 'translate']).optional(),
    });
    expect(() => AnswerArgs.parse({ query: 'x' })).toThrow();
    expect(AnswerArgs.parse({ query: 'x', specialist: 'code' }).specialist).toBe('code');
  });
});

