import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  loadWorkspaceConfig,
  workspaceConfigPath,
  writeUserAutoIndexPolicy,
  writeWorkspaceAutoIndexPolicy,
} from '../../src/domain/auto-index-policy.js';
import { createTestContext, tempDir } from '../helpers.js';

describe('workspace enable (ADR-0019 Phase 5)', () => {
  it('writes workspace .stargate-sdd.json next to code-workspace', () => {
    const root = tempDir('ws-enable-');
    const wsFile = path.join(root, 'demo.code-workspace');
    fs.writeFileSync(
      wsFile,
      JSON.stringify({ folders: [{ path: '.' }] }),
      'utf8',
    );

    const ctx = createTestContext({ workspaceRoot: root, embeddingsEnabled: false });
    const result = ctx.workspaceEnable.execute('missing-text', wsFile);

    expect(result.scope).toBe('workspace');
    expect(result.policy).toBe('missing-text');
    expect(result.path).toBe(workspaceConfigPath(root));
    expect(loadWorkspaceConfig(result.path)?.autoIndex).toBe('missing-text');
    expect(result.resolved.policy).toBe('missing-text');
    expect(result.resolved.source).toBe('workspace');
  });

  it('writes user config when --user and merges existing keys', () => {
    const root = tempDir('ws-enable-user-');
    const userFile = path.join(root, 'user-config.json');
    fs.writeFileSync(userFile, JSON.stringify({ autoIndex: 'off' }), 'utf8');

    const ctx = createTestContext({ workspaceRoot: root, embeddingsEnabled: false });
    const result = ctx.workspaceEnable.execute('ask', root, {
      user: true,
      userConfigFile: userFile,
    });

    expect(result.scope).toBe('user');
    expect(result.path).toBe(userFile);
    const raw = JSON.parse(fs.readFileSync(userFile, 'utf8')) as { autoIndex: string };
    expect(raw.autoIndex).toBe('ask');
  });

  it('merges workspace config without dropping other fields', () => {
    const root = tempDir('ws-enable-merge-');
    const cfg = workspaceConfigPath(root);
    fs.writeFileSync(cfg, JSON.stringify({ autoIndex: 'off', note: 'keep' }), 'utf8');

    writeWorkspaceAutoIndexPolicy(root, 'ask');
    const raw = JSON.parse(fs.readFileSync(cfg, 'utf8')) as Record<string, unknown>;
    expect(raw.autoIndex).toBe('ask');
    expect(raw.note).toBe('keep');
  });

  it('writeUserAutoIndexPolicy creates parent dir', () => {
    const root = tempDir('ws-enable-userdir-');
    const userFile = path.join(root, 'nested', 'config.json');
    writeUserAutoIndexPolicy('missing-text', userFile);
    expect(fs.existsSync(userFile)).toBe(true);
    expect(JSON.parse(fs.readFileSync(userFile, 'utf8')).autoIndex).toBe('missing-text');
  });
});
