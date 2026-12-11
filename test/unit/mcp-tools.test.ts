import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  listMcpToolDefinitions,
  OPERATOR_MCP_TOOLS,
  UNLISTED_MCP_TOOLS,
  unknownToolMessage,
} from '../../src/adapters/mcp/tool-definitions.js';

describe('MCP tool surface', () => {
  it('defines six listed stargate tools (answer unlisted after ADR-0025)', () => {
    const expected = [
      'stargate_discover',
      'stargate_index',
      'stargate_search',
      'stargate_grep',
      'stargate_neighbors',
      'stargate_status',
    ];
    expect(OPERATOR_MCP_TOOLS.map((t) => t.name)).toEqual(expected);
    expect(listMcpToolDefinitions()).toHaveLength(6);
    expect(listMcpToolDefinitions().map((t) => t.name)).not.toContain('stargate_answer');
    expect(UNLISTED_MCP_TOOLS.map((t) => t.name)).toContain('stargate_answer');
    expect(listMcpToolDefinitions({ all: true }).map((t) => t.name)).toContain('stargate_answer');
  });

  it('stargate_search requires query; specialist required unless fuse', () => {
    const SearchArgs = z
      .object({
        query: z.string().min(1),
        specialist: z.enum(['code', 'text', 'db']).optional(),
        fuse: z.boolean().optional(),
        fuseSpecialists: z.array(z.enum(['code', 'text', 'db'])).min(2).max(3).optional(),
        repo: z.string().optional(),
        mode: z.enum(['lexical']).optional(),
        limit: z.number().int().min(1).max(100).optional(),
        runLabel: z.string().max(200).optional(),
        goldenId: z.string().max(200).optional(),
        expectedPath: z.string().max(500).optional(),
        operatorNote: z.string().max(200).optional(),
      })
      .superRefine((val, ctx) => {
        const hasFuse =
          val.fuse === true ||
          (Array.isArray(val.fuseSpecialists) && val.fuseSpecialists.length >= 2);
        if (!hasFuse && !val.specialist) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'specialist is required unless fuse or fuseSpecialists is set',
            path: ['specialist'],
          });
        }
      });
    expect(() => SearchArgs.parse({ query: 'x' })).toThrow();
    expect(SearchArgs.parse({ query: 'x', specialist: 'code' }).specialist).toBe('code');
    expect(SearchArgs.parse({ query: 'x', specialist: 'db' }).specialist).toBe('db');
    expect(SearchArgs.parse({ query: 'x', fuse: true }).fuse).toBe(true);
    expect(
      SearchArgs.parse({ query: 'x', fuseSpecialists: ['code', 'text'] }).fuseSpecialists,
    ).toEqual(['code', 'text']);
    expect(SearchArgs.parse({ query: 'x', specialist: 'code', mode: 'lexical' }).mode).toBe(
      'lexical',
    );
    expect(() =>
      SearchArgs.parse({ query: 'x', specialist: 'code', mode: 'hybrid' }),
    ).toThrow();
    expect(() =>
      SearchArgs.parse({ query: 'x', specialist: 'code', mode: 'semantic' }),
    ).toThrow();
    expect(
      SearchArgs.parse({
        query: 'x',
        specialist: 'code',
        runLabel: 'before',
        goldenId: 'C1',
      }).runLabel,
    ).toBe('before');
  });

  it('lists fuse / fuseSpecialists on stargate_search schema (ADR-0039)', () => {
    const search = OPERATOR_MCP_TOOLS.find((t) => t.name === 'stargate_search')!;
    expect(search.inputSchema.required).toEqual(['query']);
    expect(search.inputSchema.properties).toHaveProperty('fuse');
    expect(search.inputSchema.properties).toHaveProperty('fuseSpecialists');
  });

  it('stargate_search accepts detail lean|full and defaults to undefined (lean at handler)', () => {
    const DetailArg = z.enum(['lean', 'full']).optional();
    const SearchArgs = z.object({
      query: z.string().min(1),
      specialist: z.enum(['code', 'text', 'db']),
      detail: DetailArg,
    });
    expect(SearchArgs.parse({ query: 'x', specialist: 'code' }).detail).toBeUndefined();
    expect(SearchArgs.parse({ query: 'x', specialist: 'code', detail: 'lean' }).detail).toBe('lean');
    expect(SearchArgs.parse({ query: 'x', specialist: 'code', detail: 'full' }).detail).toBe('full');
    expect(() => SearchArgs.parse({ query: 'x', specialist: 'code', detail: 'other' })).toThrow();
  });

  it('stargate_grep and stargate_neighbors also accept detail', () => {
    const DetailArg = z.enum(['lean', 'full']).optional();
    const GrepArgs = z.object({ query: z.string(), detail: DetailArg });
    const NeighborsArgs = z.object({
      repoPath: z.string(),
      artifactId: z.string(),
      detail: DetailArg,
      direction: z.enum(['out', 'in', 'both']).optional(),
      hops: z.number().int().min(1).max(3).optional(),
    });
    expect(GrepArgs.parse({ query: 'q', detail: 'full' }).detail).toBe('full');
    expect(NeighborsArgs.parse({ repoPath: '/r', artifactId: '1', detail: 'lean' }).detail).toBe(
      'lean',
    );
    expect(
      NeighborsArgs.parse({ repoPath: '/r', artifactId: '1', direction: 'in' }).direction,
    ).toBe('in');
    expect(NeighborsArgs.parse({ repoPath: '/r', artifactId: '1', hops: 2 }).hops).toBe(2);
    expect(NeighborsArgs.parse({ repoPath: '/r', artifactId: '1' }).hops).toBeUndefined();
    expect(() =>
      NeighborsArgs.parse({ repoPath: '/r', artifactId: '1', direction: 'sideways' }),
    ).toThrow();
    expect(() => NeighborsArgs.parse({ repoPath: '/r', artifactId: '1', hops: 4 })).toThrow();
    expect(() => NeighborsArgs.parse({ repoPath: '/r', artifactId: '1', hops: 0 })).toThrow();
  });

  it('stargate_answer args schema remains for the dormant generic LLM port but the tool is unlisted', () => {
    const AnswerArgs = z.object({
      query: z.string().min(1),
      specialist: z.enum(['code', 'text', 'db']),
      repo: z.string().optional(),
      mode: z.enum(['lexical', 'semantic', 'hybrid']).optional(),
      limit: z.number().int().min(1).max(100).optional(),
      task: z.enum(['synthesize', 'correct', 'translate']).optional(),
    });
    expect(() => AnswerArgs.parse({ query: 'x' })).toThrow();
    expect(AnswerArgs.parse({ query: 'x', specialist: 'code' }).specialist).toBe('code');
  });

  it('stargate_index specialistIds accepts db (ADR-0035 Phase 5)', () => {
    const IndexArgs = z.object({
      specialistIds: z.array(z.enum(['code', 'text', 'db'])).optional(),
    });
    expect(IndexArgs.parse({ specialistIds: ['db'] }).specialistIds).toEqual(['db']);
    expect(IndexArgs.parse({ specialistIds: ['code', 'text', 'db'] }).specialistIds).toContain(
      'db',
    );
    expect(() => IndexArgs.parse({ specialistIds: ['ui'] })).toThrow();
  });

  it('every listed tool carries a title plus the four MCP hint keys (ADR-0054 Phase 1)', () => {
    for (const tool of OPERATOR_MCP_TOOLS) {
      expect(typeof tool.annotations.title).toBe('string');
      expect(tool.annotations.title.length).toBeGreaterThan(0);
      expect(typeof tool.annotations.readOnlyHint).toBe('boolean');
      expect(typeof tool.annotations.destructiveHint).toBe('boolean');
      expect(typeof tool.annotations.idempotentHint).toBe('boolean');
      expect(typeof tool.annotations.openWorldHint).toBe('boolean');
    }
  });

  it('stargate_index is the only non-read-only, non-idempotent tool (ADR-0054 Phase 1)', () => {
    for (const tool of OPERATOR_MCP_TOOLS) {
      const expectReadOnly = tool.name !== 'stargate_index';
      expect(tool.annotations.readOnlyHint).toBe(expectReadOnly);
      expect(tool.annotations.idempotentHint).toBe(expectReadOnly);
    }
    const index = OPERATOR_MCP_TOOLS.find((t) => t.name === 'stargate_index')!;
    expect(index.annotations.openWorldHint).toBe(true);
  });

  it('stargate_index description never implies embeddings are required (ADR-0054 Phase 2)', () => {
    const index = OPERATOR_MCP_TOOLS.find((t) => t.name === 'stargate_index')!;
    expect(index.description).not.toMatch(/embedding/i);
  });

  it('each listed tool description names the next tool to use instead (ADR-0054 Phase 2)', () => {
    const expectedCue: Record<string, RegExp> = {
      stargate_discover: /stargate_search.*stargate_neighbors|stargate_neighbors.*stargate_search/i,
      stargate_index: /stargate_search/i,
      stargate_search: /stargate_grep/i,
      stargate_grep: /stargate_search/i,
      stargate_neighbors: /stargate_search/i,
      stargate_status: /doctor/i,
    };
    for (const tool of OPERATOR_MCP_TOOLS) {
      expect(tool.description).toMatch(expectedCue[tool.name]);
    }
  });

  it('unknown-tool error names the existing six and never stargate_answer (ADR-0054 Phase 3)', () => {
    const message = unknownToolMessage('stargate_bogus');
    expect(message).toContain('stargate_bogus');
    for (const tool of OPERATOR_MCP_TOOLS) {
      expect(message).toContain(tool.name);
    }
    expect(message).not.toMatch(/stargate_answer/);
  });
});
