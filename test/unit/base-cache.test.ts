import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildBase,
  isBaseUsable,
  listBases,
  removeBase,
} from '../../src/infrastructure/basecache/base-cache-store.js';
import { baseIndexPath, baseManifestPath } from '../../src/domain/base-cache.js';
import { createTestContext, isolatedSampleRepo, tempDir } from '../helpers.js';

// ADR-0063 Phase 2: build/list/remove a cached release-base index, and refuse
// a base from another INDEX_VERSION, ADR-0064 text decoder, or parser fingerprint.
describe('ADR-0063 Phase 2: base cache', () => {
  it('builds a base, then lists and removes it', async () => {
    const repo = isolatedSampleRepo('sg-base-build-');
    const home = tempDir('sg-base-home-');
    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    await ctx.index.execute(repo, { repos: [repo], resumeEmbeddings: false, full: true });

    const manifest = buildBase(
      {
        repoPath: repo,
        sha: 'deadbeef',
        repoName: 'my-repo',
        store: ctx.store,
        specialistIds: ctx.specialists.map((s) => s.id),
      },
      { homedir: () => home },
    );

    expect(manifest.sha).toBe('deadbeef');
    expect(manifest.repoName).toBe('my-repo');
    expect(manifest.sourceFolderName).toBe(path.basename(repo));
    expect(manifest.indexVersion).toBeTruthy();
    expect(manifest.fingerprints.code).toBeTruthy();
    expect(fs.existsSync(baseIndexPath('my-repo', 'deadbeef', { homedir: () => home }))).toBe(true);
    expect(fs.existsSync(baseManifestPath('my-repo', 'deadbeef', { homedir: () => home }))).toBe(true);

    const listed = listBases('my-repo', { homedir: () => home });
    expect(listed).toHaveLength(1);
    expect(listed[0]?.sha).toBe('deadbeef');

    expect(removeBase('my-repo', 'deadbeef', { homedir: () => home })).toBe(true);
    expect(listBases('my-repo', { homedir: () => home })).toHaveLength(0);
    expect(removeBase('my-repo', 'deadbeef', { homedir: () => home })).toBe(false);
  });

  it('lists nothing for an unknown repo name', () => {
    const home = tempDir('sg-base-home-empty-');
    expect(listBases('never-built', { homedir: () => home })).toEqual([]);
  });

  it('refuses a base built with another INDEX_VERSION', () => {
    const result = isBaseUsable(
      {
        repoName: 'r',
        sha: 's',
        sourceFolderName: 'r',
        indexVersion: '0.9.0',
        textDecoder: '2',
        fingerprints: { code: 'languages=ts' },
        createdAt: new Date().toISOString(),
      },
      { indexVersion: '1.0.0', textDecoder: '2', fingerprints: { code: 'languages=ts' } },
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/index_version/);
  });

  it('refuses a base built with another ADR-0064 text decoder', () => {
    const result = isBaseUsable(
      {
        repoName: 'r',
        sha: 's',
        sourceFolderName: 'r',
        indexVersion: '1.0.0',
        textDecoder: '1',
        fingerprints: {},
        createdAt: new Date().toISOString(),
      },
      { indexVersion: '1.0.0', textDecoder: '2', fingerprints: {} },
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/text_decoder/);
  });

  it('refuses a base whose parser fingerprint differs for an enabled specialist', () => {
    const result = isBaseUsable(
      {
        repoName: 'r',
        sha: 's',
        sourceFolderName: 'r',
        indexVersion: '1.0.0',
        textDecoder: '2',
        fingerprints: { code: 'languages=ts;enrichers=' },
        createdAt: new Date().toISOString(),
      },
      { indexVersion: '1.0.0', textDecoder: '2', fingerprints: { code: 'languages=ts,cs;enrichers=' } },
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/parse_fingerprint:code/);
  });

  it('accepts a base matching on every recorded field, even with an extra unknown specialist', () => {
    const result = isBaseUsable(
      {
        repoName: 'r',
        sha: 's',
        sourceFolderName: 'r',
        indexVersion: '1.0.0',
        textDecoder: '2',
        fingerprints: { code: 'languages=ts;enrichers=' },
        createdAt: new Date().toISOString(),
      },
      { indexVersion: '1.0.0', textDecoder: '2', fingerprints: { code: 'languages=ts;enrichers=', text: 'n/a' } },
    );
    expect(result.valid).toBe(true);
  });
});
