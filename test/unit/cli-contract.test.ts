import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runContractCommand, versionInfo } from '../../src/adapters/cli/contract.js';
import {
  readSavedSetupConfig,
  savedSetupConfigPath,
  writeSavedSetupConfig,
} from '../../src/adapters/cli/setup-config.js';

const homes: string[] = [];
function tempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-contract-'));
  homes.push(dir);
  return dir;
}
afterEach(() => {
  for (const h of homes.splice(0)) fs.rmSync(h, { recursive: true, force: true });
});

describe('installer contract (ADR-0059)', () => {
  it('saves and reads back setup choices', () => {
    const home = tempHome();
    const config = { clients: ['cursor' as const], hooks: false, autoIndex: 'off' as const, removeProjectEntries: false };
    writeSavedSetupConfig(home, config);
    expect(fs.existsSync(savedSetupConfigPath(home))).toBe(true);
    expect(readSavedSetupConfig(home)).toEqual(config);
  });

  it('ignores an invalid saved config', () => {
    const home = tempHome();
    fs.mkdirSync(path.join(home, '.stargate'), { recursive: true });
    fs.writeFileSync(savedSetupConfigPath(home), '{"config":{"clients":[]}}');
    expect(readSavedSetupConfig(home)).toBeUndefined();
  });

  it('reports not installed for an empty home', () => {
    const info = versionInfo(() => tempHome());
    expect(info.tool).toBe('stargate-sdd');
    expect(info.installed).toBe(false);
    expect(info.configured).toBe(false);
  });

  it('prints settings-schema as JSON', () => {
    let out = '';
    expect(runContractCommand('settings-schema', [], (s) => (out = s))).toBe(0);
    const schema = JSON.parse(out) as { tool: string; settings: { key: string; required: boolean }[] };
    expect(schema.tool).toBe('stargate-sdd');
    expect(schema.settings.every((s) => s.required === false)).toBe(true);
    const keys = schema.settings.map((s) => s.key);
    expect(keys).toEqual(
      expect.arrayContaining(['clients', 'hooks', 'autoIndex', 'workspaceAutoIndex', 'removeProjectEntries', 'repos', 'textExcludes', 'plugins']),
    );
  });

  it('returns -1 for commands outside the contract', () => {
    expect(runContractCommand('index', [], () => undefined)).toBe(-1);
  });
});
