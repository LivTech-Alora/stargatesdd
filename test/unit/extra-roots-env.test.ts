import { afterEach, describe, expect, it } from 'vitest';
import { MCP_SERVER_INSTRUCTIONS } from '../../src/adapters/mcp/instructions.js';
import { loadConfig } from '../../src/domain/config.js';
import { formatExtraRootsCsv, parseExtraRootsEnv } from '../../src/domain/extra-roots-env.js';

describe('parseExtraRootsEnv', () => {
  it('returns empty for missing or blank input', () => {
    expect(parseExtraRootsEnv(undefined)).toEqual([]);
    expect(parseExtraRootsEnv(null)).toEqual([]);
    expect(parseExtraRootsEnv('')).toEqual([]);
    expect(parseExtraRootsEnv('   ')).toEqual([]);
  });

  it('parses CSV of absolute paths', () => {
    expect(parseExtraRootsEnv('c:/Repo/alora-plus')).toEqual(['c:/Repo/alora-plus']);
    expect(parseExtraRootsEnv('c:/Repo/a, c:/Repo/b ,c:/Repo/c')).toEqual([
      'c:/Repo/a',
      'c:/Repo/b',
      'c:/Repo/c',
    ]);
  });

  it('parses JSON array of paths', () => {
    expect(parseExtraRootsEnv('["c:/Repo/a","c:/Repo/b"]')).toEqual([
      'c:/Repo/a',
      'c:/Repo/b',
    ]);
  });

  it('falls back to CSV when JSON is malformed', () => {
    expect(parseExtraRootsEnv('[not-json,c:/Repo/b')).toEqual(['[not-json', 'c:/Repo/b']);
  });
});

describe('formatExtraRootsCsv', () => {
  it('joins paths with forward slashes', () => {
    expect(formatExtraRootsCsv(['C:\\Repo\\a', 'C:/Repo/b'])).toBe('C:/Repo/a,C:/Repo/b');
  });
});

describe('MCP_SERVER_INSTRUCTIONS', () => {
  it('includes lexical playbook reminders', () => {
    expect(MCP_SERVER_INSTRUCTIONS).toMatch(/stargate_discover/i);
    expect(MCP_SERVER_INSTRUCTIONS).toMatch(/stargate_search/i);
    expect(MCP_SERVER_INSTRUCTIONS).toMatch(/stargate_neighbors/i);
    expect(MCP_SERVER_INSTRUCTIONS).toMatch(/pass repo/i);
    expect(MCP_SERVER_INSTRUCTIONS).toMatch(/Never invent file paths/i);
    expect(MCP_SERVER_INSTRUCTIONS).toMatch(/no LLM/i);
    expect(MCP_SERVER_INSTRUCTIONS).not.toMatch(/messIA/i);
  });
});

describe('loadConfig STARGATE_EXTRA_ROOTS', () => {
  const prev = process.env.STARGATE_EXTRA_ROOTS;

  afterEach(() => {
    if (prev === undefined) {
      delete process.env.STARGATE_EXTRA_ROOTS;
    } else {
      process.env.STARGATE_EXTRA_ROOTS = prev;
    }
  });

  it('loads CSV into config.extraRoots', () => {
    process.env.STARGATE_EXTRA_ROOTS = 'c:/Repo/alora-plus,c:/Repo/other';
    const config = loadConfig();
    expect(config.extraRoots).toEqual(['c:/Repo/alora-plus', 'c:/Repo/other']);
  });

  it('loads JSON array into config.extraRoots', () => {
    process.env.STARGATE_EXTRA_ROOTS = '["c:/Repo/alora-plus"]';
    const config = loadConfig();
    expect(config.extraRoots).toEqual(['c:/Repo/alora-plus']);
  });
});

describe('loadConfig embeddings (product cut)', () => {
  const prev = process.env.STARGATE_EMBEDDINGS_ENABLED;

  afterEach(() => {
    if (prev === undefined) {
      delete process.env.STARGATE_EMBEDDINGS_ENABLED;
    } else {
      process.env.STARGATE_EMBEDDINGS_ENABLED = prev;
    }
  });

  it('defaults embeddings.enabled to false', () => {
    delete process.env.STARGATE_EMBEDDINGS_ENABLED;
    expect(loadConfig().embeddings.enabled).toBe(false);
  });

  it('opts in via STARGATE_EMBEDDINGS_ENABLED=1', () => {
    process.env.STARGATE_EMBEDDINGS_ENABLED = '1';
    expect(loadConfig().embeddings.enabled).toBe(true);
  });

  it('opts out via STARGATE_EMBEDDINGS_ENABLED=false', () => {
    process.env.STARGATE_EMBEDDINGS_ENABLED = 'false';
    expect(loadConfig().embeddings.enabled).toBe(false);
  });
});
