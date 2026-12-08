import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  appCurrentPath,
  installApp,
  readCurrentTarget,
  runtimeInstallEnv,
  writeCliShims,
} from '../../src/adapters/cli/app-install.js';
import { userClaudeJsonPath, userCursorMcpPath } from '../../src/adapters/cli/mcp-clients.js';
import {
  buildSetupPrompt,
  defaultSetupConfig,
  parseSetupConfig,
  readSetupConfigArg,
  SetupConfigError,
} from '../../src/adapters/cli/setup-config.js';
import { renderSetupPage, startSetupPageServer, windowsBrowserOpenArgs } from '../../src/adapters/cli/setup-page.js';
import { parseSetupArgs, runSetup, SetupError, setupRepoRows } from '../../src/adapters/cli/setup.js';
import { loadRepoRegistry } from '../../src/domain/repo-registry.js';

const temps: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Minimal built stargate-sdd package. */
function fakePackage(marker = 'v1'): string {
  const root = tmp('sg-pkg-');
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'stargate-sdd',
      version: '1.0.0',
      type: 'module',
      scripts: { prepare: 'npm run build' },
      dependencies: { zod: '^3' },
      devDependencies: { typescript: '^5' },
    }),
  );
  for (const rel of ['dist/adapters/mcp/server.js', 'dist/adapters/cli/main.js']) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), `// ${marker}\n`);
  }
  const scripts = path.join(root, 'adapters', 'claude-code', 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  for (const name of ['session-start.mjs', 'post-tool-telemetry.mjs', 'lib.mjs']) {
    fs.writeFileSync(path.join(scripts, name), '// stub\n');
  }
  return root;
}

const noDeps = () => undefined;
const quiet = () => undefined;

describe('installApp (ADR-0057 user-level copy)', () => {
  it('copies the payload, strips scripts/devDependencies, and points current at it', () => {
    const home = tmp('sg-home-');
    const pkg = fakePackage();
    const result = installApp({ sourceRoot: pkg }, { homedir: () => home, installRuntimeDeps: noDeps, log: quiet });
    expect(result.mode).toBe('copy');
    expect(result.changed).toBe(true);
    expect(path.basename(result.target)).toMatch(/^1\.0\.0-[0-9a-f]{8}$/);
    expect(readCurrentTarget(() => home)?.toLowerCase()).toBe(fs.realpathSync(result.target).toLowerCase());
    const installed = JSON.parse(fs.readFileSync(path.join(appCurrentPath(() => home), 'package.json'), 'utf8'));
    expect(installed.scripts).toBeUndefined();
    expect(installed.devDependencies).toBeUndefined();
    expect(installed.dependencies).toEqual({ zod: '^3' });
    expect(installed.allowScripts).toEqual({ 'better-sqlite3': true });
    expect(fs.existsSync(path.join(appCurrentPath(() => home), 'adapters/claude-code/scripts/lib.mjs'))).toBe(true);
  });

  it('reuses an identical copy and switches + prunes on a new build', () => {
    const home = tmp('sg-home-');
    const pkg = fakePackage('v1');
    const first = installApp({ sourceRoot: pkg }, { homedir: () => home, installRuntimeDeps: noDeps, log: quiet });
    const again = installApp({ sourceRoot: pkg }, { homedir: () => home, installRuntimeDeps: noDeps, log: quiet });
    expect(again.changed).toBe(false);
    fs.writeFileSync(path.join(pkg, 'dist/adapters/mcp/server.js'), '// v2\n');
    const second = installApp({ sourceRoot: pkg }, { homedir: () => home, installRuntimeDeps: noDeps, log: quiet });
    expect(second.target).not.toBe(first.target);
    fs.writeFileSync(path.join(pkg, 'dist/adapters/mcp/server.js'), '// v3\n');
    installApp({ sourceRoot: pkg }, { homedir: () => home, installRuntimeDeps: noDeps, log: quiet });
    // Keeps the active copy and the previous one only.
    expect(fs.existsSync(first.target)).toBe(false);
    expect(fs.existsSync(second.target)).toBe(true);
  });

  it('links current to a checkout with --link', () => {
    const home = tmp('sg-home-');
    const pkg = fakePackage();
    const result = installApp({ sourceRoot: pkg, link: true }, { homedir: () => home, log: quiet });
    expect(result.mode).toBe('link');
    expect(readCurrentTarget(() => home)?.toLowerCase()).toBe(fs.realpathSync(pkg).toLowerCase());
  });

  it('rejects a package without dist', () => {
    const home = tmp('sg-home-');
    const pkg = fakePackage();
    fs.rmSync(path.join(pkg, 'dist'), { recursive: true });
    expect(() => installApp({ sourceRoot: pkg }, { homedir: () => home, log: quiet })).toThrow(/npm run build/);
  });

  it('falls back to a sibling slot on EPERM/EBUSY and replaces a legacy non-link current folder', () => {
    const home = tmp('sg-home-lock-');
    const pkg = fakePackage('v1');
    const current = appCurrentPath(() => home);
    fs.mkdirSync(current, { recursive: true });
    fs.writeFileSync(path.join(current, 'stale.txt'), 'old');
    const result = installApp(
      { sourceRoot: pkg },
      {
        homedir: () => home,
        installRuntimeDeps: noDeps,
        log: quiet,
        rmDirSync: () => {
          const e = new Error('EPERM: resource busy') as NodeJS.ErrnoException;
          e.code = 'EPERM';
          throw e;
        },
      },
    );
    expect(result.changed).toBe(true);
    expect(path.basename(result.target)).toMatch(/^1\.0\.0-[0-9a-f]{8}-\d+$/);
    expect(readCurrentTarget(() => home)?.toLowerCase()).toBe(fs.realpathSync(result.target).toLowerCase());
    expect(fs.existsSync(path.join(result.target, 'package.json'))).toBe(true);
  });

  it('drops the inherited npx allow-scripts value from the nested npm install env', () => {
    const env = runtimeInstallEnv({
      PATH: '/bin',
      npm_config_allow_scripts: 'better-sqlite3',
      NPM_CONFIG_ALLOW_SCRIPTS: '',
      npm_config_cache: '/cache',
    });
    expect(env).toEqual({ PATH: '/bin', npm_config_cache: '/cache' });
  });

  it('writes stargate-sdd shims that call the installed CLI', () => {
    const home = tmp('sg-home-');
    const [cmd, sh] = writeCliShims('C:/node/node.exe', () => home);
    expect(fs.readFileSync(cmd!, 'utf8')).toContain('dist');
    expect(fs.readFileSync(sh!, 'utf8')).toMatch(/^#!\/bin\/sh/);
  });
});

describe('setup config + copy prompt', () => {
  it('defaults to detected clients, hooks when Claude Code is detected, missing-code, and cleanup', () => {
    expect(defaultSetupConfig(['claude-code', 'vscode', 'cursor'])).toEqual({
      clients: ['claude-code', 'vscode', 'cursor'],
      hooks: true,
      autoIndex: 'missing-code',
      removeProjectEntries: true,
    });
    expect(defaultSetupConfig(['vscode'])).toEqual({
      clients: ['vscode'],
      hooks: false,
      autoIndex: 'missing-code',
      removeProjectEntries: true,
    });
  });

  it('validates and orders clients', () => {
    expect(
      parseSetupConfig({ clients: ['cursor', 'claude-code'], hooks: true, autoIndex: 'off', removeProjectEntries: false })
        .clients,
    ).toEqual(['claude-code', 'cursor']);
    expect(() => parseSetupConfig({ clients: [], hooks: true, autoIndex: 'off', removeProjectEntries: true })).toThrow(
      SetupConfigError,
    );
    expect(() =>
      parseSetupConfig({ clients: ['claude-code'], hooks: true, autoIndex: 'off', removeProjectEntries: true, extra: 1 }),
    ).toThrow(SetupConfigError);
    expect(readSetupConfigArg('{"clients":["vscode"],"hooks":false,"autoIndex":"ask","removeProjectEntries":true}').clients).toEqual([
      'vscode',
    ]);
  });

  it('builds a prompt with the exact apply command and what it does', () => {
    const prompt = buildSetupPrompt(defaultSetupConfig(['claude-code', 'vscode']), {
      nodePath: 'C:/node/node.exe',
      cliMain: 'C:/h/.stargate/app/current/dist/adapters/cli/main.js',
    });
    expect(prompt).toContain(
      `"C:/node/node.exe" "C:/h/.stargate/app/current/dist/adapters/cli/main.js" setup --config '{"clients":["claude-code","vscode"],"hooks":true,"autoIndex":"missing-code","removeProjectEntries":true}'`,
    );
    expect(prompt).toContain('Claude Code, VS Code');
    expect(prompt).toMatch(/restart/i);
  });

  it('renders a page that embeds the same prompt builder and token', () => {
    const html = renderSetupPage({
      token: 'tok123',
      defaults: defaultSetupConfig(['claude-code']),
      detected: ['claude-code'],
      projectEntries: ['C:/Repo/x/.mcp.json'],
      appTarget: 'C:/h/.stargate/app/1.0.0-abc',
      nodePath: 'C:/node/node.exe',
      cliMain: 'C:/h/main.js',
      version: '1.0.0-abc',
      repoRows: [{ kind: 'alora-plus', path: 'C:\\Repo\\alora-plus' }],
      repoRegistryLabel: 'C:/h/.stargate-sdd/repos.json',
      caseInsensitive: true,
    });
    expect(html).toContain('value="claude-code" checked');
    expect(html).not.toContain('value="vscode" checked');
    expect(html).not.toContain('value="cursor" checked');
    expect(html).toContain('name="hooks" checked');
    expect(html).toContain('value="missing-code" checked');
    expect(html).toContain('name="removeProjectEntries" checked');
    expect(html).toContain("data.get('autoIndex') || 'missing-code'");
    expect(html).toContain('tok123');
    expect(html).toContain('const buildSetupPrompt = function buildSetupPrompt');
    expect(html).toContain('Copy prompt');
    expect(html).toContain('claude-cli://open?q=');
    expect(html).toContain('C:/Repo/x/.mcp.json');
    expect(html).not.toMatch(/<\/script>[\s\S]*<\/script>[\s\S]*<\/script>/);
    expect(html).toContain('Folders to index');
    expect(html).toContain('Add folder');
    expect(html).toContain('C:/h/.stargate-sdd/repos.json');
    expect(html).toContain('C:\\\\Repo\\\\alora-plus');
    expect(html).toContain('repos: readRepoRows(repoRowsEl)');
  });

  it('adds repos to the prompt only when the page sent them', () => {
    const base = defaultSetupConfig(['claude-code']);
    const ctx = { nodePath: 'node', cliMain: 'main.js' };
    expect(buildSetupPrompt(base, ctx)).not.toContain('repos');
    const withRepos = buildSetupPrompt(
      { ...base, repos: [{ kind: 'other-code', path: "C:/Repo/o'neil" }, { kind: 'plain-text', path: '' }] },
      ctx,
    );
    expect(withRepos).toContain(`"repos":[{"kind":"other-code","path":"C:/Repo/o'\\''neil"}`);
    expect(withRepos).toContain("repos.json with: C:/Repo/o'neil.");
    expect(buildSetupPrompt({ ...base, repos: [] }, ctx)).toContain('Clears the folders to index');
  });

  it('rejects a repeated folder or an unknown kind in repos', () => {
    const base = { clients: ['cursor'], hooks: false, autoIndex: 'off', removeProjectEntries: false };
    expect(() =>
      parseSetupConfig({ ...base, repos: [{ kind: 'other-code', path: 'C:/A' }, { kind: 'plain-text', path: 'c:\\a\\' }] }, 'win32'),
    ).toThrow(/already in the list/);
    expect(() => parseSetupConfig({ ...base, repos: [{ kind: 'nope', path: 'C:/A' }] })).toThrow(/Unknown repo kind/);
    expect(parseSetupConfig({ ...base, repos: [{ kind: 'nope', path: ' ' }] }).repos).toHaveLength(1);
  });
});

describe('windows browser open', () => {
  it('quotes the URL so cmd start keeps ? and & in one argument', () => {
    const url = 'http://127.0.0.1:9/?t=abc&x=1';
    expect(windowsBrowserOpenArgs(url)).toEqual(['/c', 'start', '""', `"${url}"`]);
  });
});

describe('setup page server', () => {
  it('serves the page only with the token and applies one valid config', async () => {
    const applied: unknown[] = [];
    const page = await startSetupPageServer(
      {
        defaults: defaultSetupConfig(['claude-code']),
        detected: ['claude-code'],
        projectEntries: [],
        appTarget: 'x',
        nodePath: 'node',
        cliMain: 'main.js',
        version: 'v',
        repoRows: [],
        repoRegistryLabel: 'repos.json',
        caseInsensitive: false,
      },
      async (config) => {
        applied.push(config);
        return ['Registered Claude Code'];
      },
      { timeoutMs: 10_000 },
    );
    const url = new URL(page.url);
    const token = url.searchParams.get('t')!;
    expect((await fetch(`${url.origin}/?t=wrong`)).status).toBe(403);
    expect((await fetch(page.url)).status).toBe(200);
    const bad = await fetch(`${url.origin}/apply`, {
      method: 'POST',
      body: JSON.stringify({ token: 'nope', config: {} }),
    });
    expect(bad.status).toBe(403);
    const invalid = await fetch(`${url.origin}/apply`, {
      method: 'POST',
      body: JSON.stringify({ token, config: { clients: [] } }),
    });
    expect(invalid.status).toBe(400);
    const ok = await fetch(`${url.origin}/apply`, {
      method: 'POST',
      body: JSON.stringify({
        token,
        config: { clients: ['claude-code'], hooks: false, autoIndex: 'off', removeProjectEntries: false },
      }),
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, log: ['Registered Claude Code'] });
    await page.done;
    expect(applied).toHaveLength(1);
  });
});

describe('runSetup (machine scope)', () => {
  function env() {
    const home = tmp('sg-setup-home-');
    const cwd = tmp('sg-setup-cwd-');
    const policy: string[] = [];
    const deps = {
      homedir: () => home,
      platform: 'linux' as NodeJS.Platform,
      env: { PATH: '' } as NodeJS.ProcessEnv,
      cwd: () => cwd,
      isTTY: () => false,
      hasCli: () => false,
      nodePath: 'C:/node/node.exe',
      sourceRoot: fakePackage(),
      installRuntimeDeps: noDeps,
      persistAutoIndex: (p: string) => {
        policy.push(p);
        return path.join(home, '.stargate-sdd', 'config.json');
      },
      claudeSettingsPath: path.join(home, '.claude', 'settings.json'),
      log: quiet,
    };
    return { home, cwd, deps, policy };
  }

  it('rejects per-repo flags and refuses non-TTY without --yes/--config', async () => {
    expect(() => parseSetupArgs(['--workspace', 'x'])).toThrow(/init/);
    const { deps } = env();
    await expect(runSetup([], deps)).rejects.toThrow(SetupError);
  });

  it('--config registers user-level entries without env, installs hooks, and removes project entries', async () => {
    const { home, cwd, deps, policy } = env();
    fs.writeFileSync(
      path.join(cwd, '.mcp.json'),
      JSON.stringify({ mcpServers: { 'stargate-sdd': { command: 'node', args: ['C:/Repo/stargatesdd/dist/adapters/mcp/server.js'], env: { STARGATE_WORKSPACE_ROOT: 'C:/Repo/alora-plus' } } } }),
    );
    const config = '{"clients":["claude-code","cursor"],"hooks":true,"autoIndex":"missing-text","removeProjectEntries":true}';
    const lines = await runSetup(['--config', config], deps);

    const claude = JSON.parse(fs.readFileSync(userClaudeJsonPath(deps), 'utf8'));
    const entry = claude.mcpServers['stargate-sdd'];
    expect(entry.env).toBeUndefined();
    expect(entry.command).toBe('C:/node/node.exe');
    expect(entry.args[0]).toBe(path.join(home, '.stargate', 'app', 'current', 'dist', 'adapters', 'mcp', 'server.js').replace(/\\/g, '/'));
    expect(JSON.parse(fs.readFileSync(userCursorMcpPath(deps), 'utf8')).mcpServers['stargate-sdd']).toBeTruthy();

    const settings = JSON.parse(fs.readFileSync(deps.claudeSettingsPath, 'utf8'));
    expect(JSON.stringify(settings.hooks.SessionStart)).toContain('/.stargate/app/current/adapters/claude-code/scripts/session-start.mjs');
    expect(policy).toEqual(['missing-text']);
    expect(fs.existsSync(path.join(cwd, '.mcp.json'))).toBe(false);
    expect(lines.some((l) => l.includes('Deleted (only StarGate inside)'))).toBe(true);
    expect(fs.existsSync(path.join(home, '.stargate', 'bin', 'stargate-sdd.cmd'))).toBe(true);
  });

  it('removes entries and hooks for clients turned off on re-run', async () => {
    const { deps } = env();
    await runSetup(['--config', '{"clients":["claude-code","cursor"],"hooks":true,"autoIndex":"ask","removeProjectEntries":false}'], deps);
    await runSetup(['--config', '{"clients":["cursor"],"hooks":false,"autoIndex":"ask","removeProjectEntries":false}'], deps);
    const claude = JSON.parse(fs.readFileSync(userClaudeJsonPath(deps), 'utf8'));
    expect(claude.mcpServers['stargate-sdd']).toBeUndefined();
    const settings = JSON.parse(fs.readFileSync(deps.claudeSettingsPath, 'utf8'));
    expect(JSON.stringify(settings)).not.toContain('adapters/claude-code/scripts');
  });

  it('page flow applies the config posted by the page', async () => {
    const { deps } = env();
    let seenDefaults: unknown;
    const lines = await runSetup([], {
      ...deps,
      isTTY: () => true,
      runPageFlow: async (ctx) => {
        seenDefaults = ctx.defaults;
        await ctx.apply({ clients: ['cursor'], hooks: false, autoIndex: 'off', removeProjectEntries: false });
      },
    });
    expect(seenDefaults).toEqual(defaultSetupConfig(['claude-code']));
    expect(lines.some((l) => l.startsWith('Registered Cursor'))).toBe(true);
  });

  it('page Apply writes the folders to index to repos.json and keeps them out of setup-config.json', async () => {
    const { home, deps } = env();
    const repoDir = tmp('sg-setup-repo-');
    const registryFile = path.join(home, '.stargate-sdd', 'repos.json');
    let seenRows: unknown;
    const lines = await runSetup([], {
      ...deps,
      isTTY: () => true,
      runPageFlow: async (ctx) => {
        seenRows = ctx.repoRows;
        expect(ctx.repoRegistryFile).toBe(registryFile);
        await ctx.apply({
          clients: ['cursor'],
          hooks: false,
          autoIndex: 'off',
          removeProjectEntries: false,
          repos: [
            { kind: 'other-code', path: repoDir },
            { kind: 'plain-text', path: '' },
          ],
        });
      },
    });
    expect((seenRows as { path: string }[]).every((row) => typeof row.path === 'string')).toBe(true);
    const stored = loadRepoRegistry(registryFile);
    expect(stored.map((e) => e.kind)).toEqual(['other-code']);
    expect(stored[0]!.path).toBe(path.resolve(repoDir).replace(/\\/g, '/').replace(/^([a-z]):/, (m) => m.toUpperCase()));
    expect(lines.some((l) => l.startsWith('Folders to index (1)'))).toBe(true);
    const saved = JSON.parse(fs.readFileSync(path.join(home, '.stargate', 'setup-config.json'), 'utf8'));
    expect(saved.config.repos).toBeUndefined();
  });

  it('page Apply writes the changed text-exclude.json of a listed repo only (ADR-0066)', async () => {
    const { deps } = env();
    const repoDir = tmp('sg-setup-repo-');
    fs.mkdirSync(path.join(repoDir, 'docs'));
    const lines = await runSetup([], {
      ...deps,
      isTTY: () => true,
      runPageFlow: async (ctx) => {
        await ctx.apply({
          clients: ['cursor'],
          hooks: false,
          autoIndex: 'off',
          removeProjectEntries: false,
          repos: [{ kind: 'other-code', path: repoDir }],
          textExcludes: [{ repo: repoDir, pathPrefixes: ['docs'] }],
        });
      },
    });
    const file = path.join(repoDir, '.StarGate-SDD', 'text-exclude.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ pathPrefixes: ['docs'] });
    expect(lines.some((l) => l.startsWith('Text exclusions (+1 excluded)'))).toBe(true);

    const other = tmp('sg-setup-other-');
    await expect(
      runSetup([], {
        ...deps,
        isTTY: () => true,
        runPageFlow: async (ctx) => {
          await ctx.apply({
            clients: ['cursor'],
            hooks: false,
            autoIndex: 'off',
            removeProjectEntries: false,
            repos: [{ kind: 'other-code', path: repoDir }],
            textExcludes: [{ repo: other, pathPrefixes: ['docs'] }],
          });
        },
      }),
    ).rejects.toThrow(/not in the folders to index/);
  });

  it('--yes with --text-exclude and --import-gitignore adds to a listed repo (ADR-0066 Phase 3)', async () => {
    const { home, deps } = env();
    const repoDir = tmp('sg-setup-repo-');
    fs.mkdirSync(path.join(repoDir, 'docs'));
    fs.mkdirSync(path.join(repoDir, 'coverage'));
    fs.writeFileSync(path.join(repoDir, '.gitignore'), 'coverage/\nnode_modules/\n');
    const registry = path.join(home, '.stargate-sdd', 'repos.json');
    fs.mkdirSync(path.dirname(registry), { recursive: true });
    fs.writeFileSync(registry, JSON.stringify({ schemaVersion: 1, repos: [{ kind: 'other-code', path: repoDir, specialists: ['code', 'text'] }] }));
    expect(parseSetupArgs(['--text-exclude', `${repoDir}=docs`, '--import-gitignore', repoDir]).importGitignore).toEqual([repoDir]);
    expect(() => parseSetupArgs(['--text-exclude'])).toThrow(/Missing value/);
    const lines = await runSetup(['--yes', '--text-exclude', `${repoDir}=docs`, '--import-gitignore', repoDir], deps);
    const file = path.join(repoDir, '.StarGate-SDD', 'text-exclude.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).pathPrefixes).toEqual(['coverage', 'docs']);
    expect(lines.some((l) => /\.gitignore import .*added coverage; skipped 1 built in/.test(l))).toBe(true);
    await expect(runSetup(['--yes', '--text-exclude', `${tmp('sg-x-')}=docs`], deps)).rejects.toThrow(/not in the folders to index/);
  });

  it('page Apply with no folders and no repos.json does not create the file', async () => {
    const { home, deps } = env();
    const lines = await runSetup([], {
      ...deps,
      isTTY: () => true,
      runPageFlow: async (ctx) => {
        await ctx.apply({ ...defaultSetupConfig(['cursor']), repos: [{ kind: 'alora-plus', path: '' }] });
      },
    });
    expect(fs.existsSync(path.join(home, '.stargate-sdd', 'repos.json'))).toBe(false);
    expect(lines).toContain('No folders to index registered.');
  });

  it('setupRepoRows prefills defaults only for folders that exist', () => {
    const registryFile = path.join(tmp('sg-setup-reg-'), 'repos.json');
    const rows = setupRepoRows(registryFile, (p) => p === 'C:\\Repo\\aloradatabase');
    expect(rows).toEqual([
      { kind: 'alora-plus', path: '' },
      { kind: 'aloradatabase', path: 'C:\\Repo\\aloradatabase' },
      { kind: 'alora-plus-ui', path: '' },
    ]);
  });

  it('terminal flow asks for clients, hooks, policy', async () => {
    const { deps } = env();
    const answers = ['1,3', 'n', 'off'];
    const lines = await runSetup(['--terminal'], {
      ...deps,
      isTTY: () => true,
      ask: async () => answers.shift() ?? '',
    });
    expect(lines.filter((l) => l.startsWith('Registered')).map((l) => l.split(':')[0])).toEqual([
      'Registered Claude Code',
      'Registered Cursor',
    ]);
  });

  it('supports --exit-after-apply flag and config.plugins persistence', async () => {
    expect(parseSetupArgs(['--exit-after-apply']).exitAfterApply).toBe(true);
    expect(parseSetupArgs([]).exitAfterApply).toBe(false);

    const { home, deps } = env();
    const lines = await runSetup(
      [
        '--config',
        JSON.stringify({
          clients: ['claude-code'],
          hooks: true,
          autoIndex: 'missing-code',
          removeProjectEntries: true,
          plugins: ['alora'],
        }),
      ],
      deps,
    );
    expect(lines.some((l) => l.startsWith('Enabled plugins (alora):'))).toBe(true);
    const pluginsJson = JSON.parse(fs.readFileSync(path.join(home, '.stargate', 'plugins.json'), 'utf8'));
    expect(pluginsJson.enabled).toEqual(['alora']);

    const page = await startSetupPageServer(
      {
        defaults: defaultSetupConfig(['claude-code']),
        detected: ['claude-code'],
        projectEntries: [],
        appTarget: 'x',
        nodePath: 'node',
        cliMain: 'main.js',
        version: 'v',
        repoRows: [],
        repoRegistryLabel: 'repos.json',
        caseInsensitive: false,
      },
      async () => ['Applied cleanly'],
      { timeoutMs: 10_000, exitAfterApply: true },
    );
    const url = new URL(page.url);
    const token = url.searchParams.get('t')!;
    const ok = await fetch(`${url.origin}/apply`, {
      method: 'POST',
      body: JSON.stringify({
        token,
        config: { clients: ['claude-code'], hooks: false, autoIndex: 'off', removeProjectEntries: false },
      }),
    });
    expect(ok.status).toBe(200);
    await page.done;
    await new Promise((r) => setTimeout(r, 60));
    await expect(fetch(page.url)).rejects.toThrow();
  });
});
