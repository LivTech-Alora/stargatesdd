import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { resolveSearchRepo } from '../../src/application/resolve-repo.js';
import type { RepoDescriptor } from '../../src/domain/types.js';
import { tempDir } from '../helpers.js';

function desc(repoPath: string, name?: string): RepoDescriptor {
  return {
    path: repoPath,
    name: name ?? path.basename(repoPath),
    indexPath: `${repoPath}/.StarGate-SDD/index.sqlite`,
    manifestPath: `${repoPath}/.StarGate-SDD/manifest.json`,
    hasIndex: true,
    specialists: [],
  };
}

describe('resolveSearchRepo', () => {
  const alora = 'C:/Repo/alora-plus';
  const stargate = 'C:/Repo/StarGate-SDD';
  const units = [desc(stargate), desc(alora)];

  it('returns matched unit for explicit repo (case-insensitive on win)', () => {
    const res = resolveSearchRepo(units, 'c:/Repo/alora-plus');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.repoPath.toLowerCase()).toBe(path.resolve(alora).toLowerCase());
    }
  });

  it('returns repo_unknown for invented nested companion path', () => {
    const res = resolveSearchRepo(units, 'C:/Repo/StarGate-SDD/alora-plus');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('repo_unknown');
      expect(res.message).toMatch(/Unknown repo/i);
      expect(res.message).toMatch(/stargate_discover/i);
      expect(res.repos.map((r) => r.name).sort()).toEqual(['StarGate-SDD', 'alora-plus'].sort());
    }
  });

  it('rejects nested path under discovered unit even when the directory exists', () => {
    const ws = tempDir('stargate-resolve-nested-');
    const nested = path.join(ws, 'fake-companion');
    fs.mkdirSync(nested, { recursive: true });
    const res = resolveSearchRepo([desc(ws)], nested);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('repo_unknown');
    }
  });

  it('accepts absolute existing directory not in discover set', () => {
    const ws = tempDir('stargate-resolve-ws-');
    const companion = tempDir('stargate-resolve-companion-');
    const res = resolveSearchRepo([desc(ws)], companion);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.repoPath.toLowerCase()).toBe(path.resolve(companion).toLowerCase());
    }
  });

  it('returns repo_unknown for absolute path that does not exist', () => {
    const ws = tempDir('stargate-resolve-missing-ws-');
    const missing = path.join(ws, 'no-such-unit');
    const res = resolveSearchRepo([desc(ws)], missing);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('repo_unknown');
    }
  });

  it('returns repo_required when multi-unit and repo omitted, naming stargate_discover (ADR-0054 Phase 3)', () => {
    const res = resolveSearchRepo(units);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('repo_required');
      expect(res.repos.length).toBe(2);
      expect(res.message).toMatch(/stargate_discover/i);
    }
  });

  it('returns repo_required when no units are discovered, naming stargate_discover (ADR-0054 Phase 3)', () => {
    const res = resolveSearchRepo([]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('repo_required');
      expect(res.message).toMatch(/stargate_discover/i);
    }
  });

  it('uses sole discovered unit when repo omitted', () => {
    const res = resolveSearchRepo([desc(alora)]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.repoPath.toLowerCase()).toContain('alora-plus');
    }
  });
});
