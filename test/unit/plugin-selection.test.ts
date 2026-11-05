import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLUGINS,
  pluginSelectionPath,
  readPluginSelection,
  writePluginSelection,
} from '../../src/domain/plugin-selection.js';
import { PluginsCliError, runPlugins } from '../../src/adapters/cli/plugins.js';
import { tempDir } from '../helpers.js';

describe('plugin selection (ADR-0058)', () => {
  it('uses env, then ~/.stargate/plugins.json, then defaults', () => {
    const home = tempDir('stargate-plugins-home-');
    const homedir = () => home;
    expect(readPluginSelection({ env: {}, homedir })).toMatchObject({
      enabled: [...DEFAULT_PLUGINS],
      source: 'default',
    });

    writePluginSelection([], { homedir });
    expect(readPluginSelection({ env: {}, homedir })).toMatchObject({ enabled: [], source: 'file' });

    expect(readPluginSelection({ env: { STARGATE_PLUGINS: 'none' }, homedir }).enabled).toEqual([]);
    expect(readPluginSelection({ env: { STARGATE_PLUGINS: ' alora , x ' }, homedir })).toMatchObject({
      enabled: ['alora', 'x'],
      source: 'env',
    });
  });

  it('falls back to defaults and reports a malformed file', () => {
    const home = tempDir('stargate-plugins-bad-');
    const file = pluginSelectionPath(() => home);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"enabled": "alora"}');
    const selection = readPluginSelection({ env: {}, homedir: () => home });
    expect(selection.enabled).toEqual([...DEFAULT_PLUGINS]);
    expect(selection.error).toMatch(/array of plugin ids/);
  });
});

describe('stargate-sdd plugins', () => {
  it('enables, disables and lists plugins in the user file', () => {
    const home = tempDir('stargate-plugins-cli-');
    const deps = { env: {}, homedir: () => home, log: (m: string) => lines.push(m) };
    const lines: string[] = [];

    runPlugins(['disable', 'alora'], deps);
    expect(JSON.parse(fs.readFileSync(pluginSelectionPath(() => home), 'utf8'))).toEqual({ enabled: [] });
    runPlugins(['list'], deps);
    expect(lines).toContain('  [off] alora');

    runPlugins(['enable', 'alora'], deps);
    expect(JSON.parse(fs.readFileSync(pluginSelectionPath(() => home), 'utf8'))).toEqual({ enabled: ['alora'] });
  });

  it('rejects unknown plugins and actions', () => {
    const deps = { env: {}, homedir: () => tempDir('stargate-plugins-err-'), log: () => undefined };
    expect(() => runPlugins(['enable', 'nope'], deps)).toThrow(PluginsCliError);
    expect(() => runPlugins(['toggle'], deps)).toThrow(/Usage/);
  });
});
