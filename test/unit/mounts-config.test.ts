import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { indexDirForRepo } from '../../src/domain/config.js';
import {
  clearMountsCache,
  decodeMountPath,
  encodeMountPath,
  findMountOwner,
  isMountExcludedPath,
  loadMountsConfig,
  toIndexedPath,
} from '../../src/domain/mounts-config.js';
import { tempDir } from '../helpers.js';

describe('mounts-config path identity (ADR-0032)', () => {
  it('encodes and decodes mount paths', () => {
    expect(encodeMountPath('AloraBP', 'ClaimGeneration_AloraPlus.vb')).toBe(
      'mount/AloraBP/ClaimGeneration_AloraPlus.vb',
    );
    expect(decodeMountPath('mount/AloraBP/ClaimGeneration_AloraPlus.vb')).toEqual({
      mountId: 'AloraBP',
      rel: 'ClaimGeneration_AloraPlus.vb',
    });
    expect(decodeMountPath('src/foo.ts')).toBeNull();
  });

  it('maps abs files under mounts to mount-prefixed identity', () => {
    const parent = 'C:\\Repo\\parent';
    const mountRoot = 'D:\\sat\\AloraBP';
    const file = path.join(mountRoot, 'ClaimGeneration_AloraPlus.vb');
    const indexed = toIndexedPath(parent, file, [
      { id: 'AloraBP', path: mountRoot, excludePathPrefixes: [] },
    ]);
    expect(indexed).toBe('mount/AloraBP/ClaimGeneration_AloraPlus.vb');
  });
});

describe('mounts-config load + exclude (ADR-0032)', () => {
  beforeEach(() => {
    clearMountsCache();
  });

  it('loads walkRoots and applies global excludes', () => {
    const parent = tempDir('sg-mounts-cfg-');
    const sat = tempDir('sg-mounts-sat-');
    fs.mkdirSync(path.join(sat, 'Deploy'), { recursive: true });
    fs.writeFileSync(path.join(sat, 'ok.vb'), 'ok');
    fs.writeFileSync(path.join(sat, 'Deploy', 'x.dll'), 'bin');

    const dir = indexDirForRepo(parent);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'mounts.json'),
      JSON.stringify({
        walkRoots: [{ id: 'sat', path: sat }],
        excludePathPrefixes: ['Deploy'],
      }),
    );

    const cfg = loadMountsConfig(parent);
    expect(cfg.walkRoots).toHaveLength(1);
    expect(cfg.walkRoots[0]!.id).toBe('sat');
    expect(isMountExcludedPath('mount/sat/Deploy/x.dll', cfg.walkRoots)).toBe(true);
    expect(isMountExcludedPath('mount/sat/ok.vb', cfg.walkRoots)).toBe(false);
  });

  it('defaults id from basename when omitted', () => {
    const parent = tempDir('sg-mounts-id-');
    const sat = tempDir('sg-mounts-named-AloraBP-');
    // basename of mkdtemp is unpredictable; use a fixed nested folder.
    const named = path.join(sat, 'AloraBP');
    fs.mkdirSync(named, { recursive: true });

    const dir = indexDirForRepo(parent);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'mounts.json'),
      JSON.stringify({ walkRoots: [{ path: named }] }),
    );

    const cfg = loadMountsConfig(parent);
    expect(cfg.walkRoots[0]!.id).toBe('AloraBP');
  });

  it('findMountOwner resolves parent when satellite is mounted', () => {
    const parent = tempDir('sg-mounts-owner-');
    const sat = tempDir('sg-mounts-child-');
    fs.mkdirSync(sat, { recursive: true });
    const dir = indexDirForRepo(parent);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'mounts.json'),
      JSON.stringify({ walkRoots: [{ id: 'child', path: sat }] }),
    );

    const owner = findMountOwner(sat, [parent]);
    expect(owner).toEqual({ parentRepo: path.resolve(parent), mountId: 'child' });
    expect(findMountOwner(parent, [parent])).toBeUndefined();
  });
});
