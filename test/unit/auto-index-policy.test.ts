import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_AUTO_INDEX_POLICY,
  loadUserConfig,
  loadWorkspaceConfig,
  resolveAutoIndexPolicy,
  workspaceConfigPath,
} from '../../src/domain/auto-index-policy.js';
import { tempDir } from '../helpers.js';

describe('auto-index policy (ADR-0019 Phase 1)', () => {
  it('defaults to missing-code when no config files exist', () => {
    const root = tempDir('policy-empty-');
    const userFile = path.join(root, 'user-config.json');
    const resolved = resolveAutoIndexPolicy({
      workspaceRoot: root,
      userConfigFile: userFile,
    });
    expect(resolved.policy).toBe(DEFAULT_AUTO_INDEX_POLICY);
    expect(resolved.policy).toBe('missing-code');
    expect(resolved.source).toBe('default');
  });

  it('prefers workspace over user', () => {
    const root = tempDir('policy-ws-');
    const userFile = path.join(root, 'user-config.json');
    const wsFile = workspaceConfigPath(root);
    fs.writeFileSync(userFile, JSON.stringify({ autoIndex: 'missing-text' }), 'utf8');
    fs.writeFileSync(wsFile, JSON.stringify({ autoIndex: 'ask' }), 'utf8');

    const resolved = resolveAutoIndexPolicy({
      workspaceRoot: root,
      userConfigFile: userFile,
    });
    expect(resolved.policy).toBe('ask');
    expect(resolved.source).toBe('workspace');
  });

  it('uses user when workspace omits autoIndex', () => {
    const root = tempDir('policy-user-');
    const userFile = path.join(root, 'user-config.json');
    fs.writeFileSync(userFile, JSON.stringify({ autoIndex: 'missing-text' }), 'utf8');
    fs.writeFileSync(workspaceConfigPath(root), JSON.stringify({}), 'utf8');

    const resolved = resolveAutoIndexPolicy({
      workspaceRoot: root,
      userConfigFile: userFile,
    });
    expect(resolved.policy).toBe('missing-text');
    expect(resolved.source).toBe('user');
  });

  it('ignores invalid JSON and falls through', () => {
    const root = tempDir('policy-bad-');
    const userFile = path.join(root, 'user-config.json');
    fs.writeFileSync(workspaceConfigPath(root), '{ not json', 'utf8');
    fs.writeFileSync(userFile, JSON.stringify({ autoIndex: 'ask' }), 'utf8');

    const resolved = resolveAutoIndexPolicy({
      workspaceRoot: root,
      userConfigFile: userFile,
    });
    expect(resolved.policy).toBe('ask');
    expect(resolved.source).toBe('user');
  });

  it('rejects unknown policy values in loaders', () => {
    const root = tempDir('policy-unknown-');
    const wsFile = workspaceConfigPath(root);
    fs.writeFileSync(wsFile, JSON.stringify({ autoIndex: 'silent-all' }), 'utf8');
    expect(loadWorkspaceConfig(wsFile)).toBeNull();

    const userFile = path.join(root, 'user.json');
    fs.writeFileSync(userFile, JSON.stringify({ autoIndex: 'silent-all' }), 'utf8');
    expect(loadUserConfig(userFile)).toBeNull();
  });
});
