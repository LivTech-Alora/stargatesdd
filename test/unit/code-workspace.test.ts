import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  parseCodeWorkspaceJsonc,
  resolveCodeWorkspaceFolders,
  stripJsonc,
} from '../../src/domain/code-workspace.js';
import { tempDir } from '../helpers.js';

describe('code-workspace JSONC (ADR-0019 Phase 2)', () => {
  it('strips line and block comments outside strings', () => {
    const raw = `{
  // primary folders
  "folders": [
    { "path": "repo-a" }, /* sibling */
    { "path": "repo-b" }
  ]
  // trailing
}`;
    expect(() => JSON.parse(stripJsonc(raw))).not.toThrow();
    const parsed = parseCodeWorkspaceJsonc(raw);
    expect(parsed.folders.map((f) => f.path)).toEqual(['repo-a', 'repo-b']);
  });

  it('accepts leading // comments before folders (Alora ticket workspace shape)', () => {
    // Remote repro: ALORAMVC-*.code-workspace often starts with // comments then "folders".
    // tools/fresh-start.ps1 Strip-Jsonc mirrors this helper for ConvertFrom-Json.
    const raw = `// Ticket multi-root
// Keep paths relative to this file
{
  "folders": [
    { "path": "." },
    { "path": "../alora-plus" }
  ]
}
`;
    const parsed = parseCodeWorkspaceJsonc(raw);
    expect(parsed.folders.map((f) => f.path)).toEqual(['.', '../alora-plus']);
  });

  it('preserves // inside string values', () => {
    const raw = `{
  "folders": [
    { "path": "https://example.com/not-a-comment" }
  ]
}`;
    const parsed = parseCodeWorkspaceJsonc(raw);
    expect(parsed.folders[0]?.path).toBe('https://example.com/not-a-comment');
  });

  it('resolves relative and absolute folder paths', () => {
    const root = tempDir('code-ws-');
    const repoA = path.join(root, 'repo-a');
    const repoB = path.join(root, 'other', 'repo-b');
    fs.mkdirSync(repoA, { recursive: true });
    fs.mkdirSync(repoB, { recursive: true });

    const wsFile = path.join(root, 'demo.code-workspace');
    fs.writeFileSync(
      wsFile,
      `{
  // multi-root
  "folders": [
    { "path": "repo-a", "name": "A" },
    { "path": "./other/repo-b" },
    { "path": ${JSON.stringify(repoA)} }
  ]
}
`,
      'utf8',
    );

    const resolved = resolveCodeWorkspaceFolders(wsFile);
    expect(resolved).toHaveLength(3);
    expect(resolved[0]).toBe(path.resolve(repoA));
    expect(resolved[1]).toBe(path.resolve(repoB));
    expect(resolved[2]).toBe(path.resolve(repoA));
  });

  it('rejects workspace files without folders', () => {
    expect(() => parseCodeWorkspaceJsonc('{ "settings": {} }')).toThrow(/Invalid/);
  });
});
