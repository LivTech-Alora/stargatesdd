import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildStarGateHookGroups,
  installClaudeCodeHooks,
  isStarGateHookCommand,
  mergeStarGateHooksIntoSettings,
  normalizeHooksHome,
  removeClaudeCodeHooks,
  stripStarGateHookGroups,
  userClaudeSettingsPath,
} from '../../src/adapters/cli/claude-hooks-setup.js';
import { parseHookStdin } from '../../src/adapters/cli/report-hook.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-hooks-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function seedFakePackage(root: string): void {
  const scripts = path.join(root, 'adapters', 'claude-code', 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  for (const name of [
    'session-start.mjs',
    'post-tool-telemetry.mjs',
    'lib.mjs',
  ]) {
    fs.writeFileSync(path.join(scripts, name), '// stub\n');
  }
}

describe('claude hooks setup merge (ADR-0051)', () => {
  it('detects StarGate hook commands by script marker', () => {
    expect(
      isStarGateHookCommand('node "C:/x/adapters/claude-code/scripts/session-start.mjs"'),
    ).toBe(true);
    expect(isStarGateHookCommand('node other-hook.js')).toBe(false);
  });

  it('strips only StarGate matcher groups', () => {
    const kept = stripStarGateHookGroups([
      {
        hooks: [{ type: 'command', command: 'echo other' }],
      },
      {
        hooks: [
          {
            type: 'command',
            command: 'node "C:/x/adapters/claude-code/scripts/session-start.mjs"',
          },
        ],
      },
    ]);
    expect(kept).toHaveLength(1);
    expect((kept[0] as { hooks: { command: string }[] }).hooks[0]!.command).toBe('echo other');
  });

  it('merges idempotently without dropping foreign hooks', () => {
    const home = normalizeHooksHome('C:/tools/stargate-sdd');
    const first = mergeStarGateHooksIntoSettings(
      {
        someKey: true,
        hooks: {
          SessionStart: [
            { hooks: [{ type: 'command', command: 'echo keep-me' }] },
          ],
          Notification: [{ hooks: [{ type: 'command', command: 'echo notify' }] }],
        },
      },
      home,
    );
    const second = mergeStarGateHooksIntoSettings(first, home);
    expect(second.someKey).toBe(true);

    const session = second.hooks!.SessionStart as unknown[];
    expect(session).toHaveLength(2);
    expect(JSON.stringify(session[0])).toContain('keep-me');
    expect(JSON.stringify(session[1])).toContain('session-start.mjs');

    // Second merge still one StarGate group (idempotent).
    const session2 = second.hooks!.SessionStart as unknown[];
    const starGateCount = session2.filter((g) =>
      JSON.stringify(g).includes('adapters/claude-code/scripts/'),
    ).length;
    expect(starGateCount).toBe(1);

    expect(second.hooks!.Notification).toEqual([
      { hooks: [{ type: 'command', command: 'echo notify' }] },
    ]);

    const groups = buildStarGateHookGroups(home);
    expect(JSON.stringify(groups.PostToolUseFailure)).toContain('post-tool-telemetry.mjs');
  });

  it('installs into user settings path under a fake home', () => {
    const home = makeTempDir();
    const pkg = makeTempDir();
    seedFakePackage(pkg);
    const settingsPath = userClaudeSettingsPath(() => home);

    // Pre-existing foreign hook
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        hooks: {
          SessionStart: [{ hooks: [{ type: 'command', command: 'echo foreign' }] }],
        },
      }),
      'utf8',
    );

    const written = installClaudeCodeHooks({
      packageHome: pkg,
      settingsPath,
      deps: { log: () => {} },
    });
    expect(written).toBe(settingsPath);

    const again = installClaudeCodeHooks({
      packageHome: pkg,
      settingsPath,
      deps: { log: () => {} },
    });
    expect(again).toBe(settingsPath);

    const doc = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as {
      hooks: { SessionStart: unknown[] };
    };
    const session = doc.hooks.SessionStart;
    expect(session.filter((g) => JSON.stringify(g).includes('echo foreign'))).toHaveLength(1);
    expect(
      session.filter((g) => JSON.stringify(g).includes('adapters/claude-code/scripts/')),
    ).toHaveLength(1);
  });

  it('strips StarGate groups from events it no longer registers (CwdChanged)', () => {
    const merged = mergeStarGateHooksIntoSettings(
      {
        hooks: {
          CwdChanged: [
            { hooks: [{ type: 'command', command: 'node "C:/old/adapters/claude-code/scripts/cwd-coach.mjs"' }] },
            { hooks: [{ type: 'command', command: 'echo foreign-cwd' }] },
          ],
          DirectoryAdded: [
            { hooks: [{ type: 'command', command: 'node "C:/old/adapters/claude-code/scripts/cwd-coach.mjs"' }] },
          ],
        },
      },
      'C:/home/.stargate/app/current',
    );
    expect(merged.hooks!.CwdChanged).toEqual([
      { hooks: [{ type: 'command', command: 'echo foreign-cwd' }] },
    ]);
    expect(merged.hooks!.DirectoryAdded).toBeUndefined();
    expect(Object.keys(merged.hooks!)).toEqual(
      expect.arrayContaining(['SessionStart', 'PostToolUse', 'PostToolUseFailure']),
    );
  });

  it('uses the setup node binary in hook commands', () => {
    const groups = buildStarGateHookGroups('C:/h/app/current', 'C:\\Program Files\\nodejs\\node.exe');
    const cmd = JSON.stringify(groups.SessionStart);
    expect(cmd).toContain('C:/Program Files/nodejs/node.exe');
    expect(cmd).toContain('C:/h/app/current/adapters/claude-code/scripts/session-start.mjs');
  });

  it('removes every StarGate hook and keeps foreign ones', () => {
    const dir = makeTempDir();
    const settingsPath = path.join(dir, 'settings.json');
    const merged = mergeStarGateHooksIntoSettings(
      { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo keep' }] }] } },
      'C:/h/app/current',
    );
    fs.writeFileSync(settingsPath, JSON.stringify(merged), 'utf8');
    expect(removeClaudeCodeHooks({ settingsPath, deps: { log: () => {} } })).toBe(settingsPath);
    const doc = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as { hooks: Record<string, unknown> };
    expect(doc.hooks).toEqual({ SessionStart: [{ hooks: [{ type: 'command', command: 'echo keep' }] }] });
    expect(removeClaudeCodeHooks({ settingsPath, deps: { log: () => {} } })).toBeUndefined();
  });
});

describe('hook ok from failure event (ADR-0051)', () => {
  it('parseHookStdin sets ok false for PostToolUseFailure', () => {
    const input = parseHookStdin(
      JSON.stringify({
        session_id: 's1',
        tool_name: 'mcp__stargate-sdd__stargate_search',
        hook_event_name: 'PostToolUseFailure',
        cwd: 'C:/Repo/workspaces/ALORAMVC-35629',
      }),
    );
    expect(input.ok).toBe(false);
  });

  it('parseHookStdin keeps ok true for PostToolUse', () => {
    const input = parseHookStdin(
      JSON.stringify({
        session_id: 's1',
        tool_name: 'mcp__stargate-sdd__stargate_search',
        hook_event_name: 'PostToolUse',
      }),
    );
    expect(input.ok).toBe(true);
  });

  it('lib.mjs deriveHookOk marks failure events', () => {
    const libUrl = pathToFileURL(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../adapters/claude-code/scripts/lib.mjs',
      ),
    ).href;
    const probe = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { deriveHookOk } from ${JSON.stringify(libUrl)};
         process.stdout.write(JSON.stringify({
           fail: deriveHookOk({ hook_event_name: 'PostToolUseFailure' }),
           ok: deriveHookOk({ hook_event_name: 'PostToolUse' }),
           explicit: deriveHookOk({ ok: false }),
         }));`,
      ],
      { encoding: 'utf8' },
    );
    expect(probe.status, probe.stderr).toBe(0);
    expect(JSON.parse(probe.stdout)).toEqual({ fail: false, ok: true, explicit: false });
  });
});

describe('lib.mjs path resolution (ADR-0051)', () => {
  it('does not hardcode C:/Repo/StarGate-SDD', () => {
    const libPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../adapters/claude-code/scripts/lib.mjs',
    );
    const src = fs.readFileSync(libPath, 'utf8');
    expect(src).not.toMatch(/C:\/Repo\/StarGate-SDD/);
    expect(src).not.toMatch(/C:\/Repo\/stargatesdd/);
  });

  it('resolves package root from adapter scripts path', () => {
    const libUrl = pathToFileURL(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../adapters/claude-code/scripts/lib.mjs',
      ),
    ).href;
    const probe = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { packageRootFromAdapter, resolveCliInvocation } from ${JSON.stringify(libUrl)};
         const root = packageRootFromAdapter();
         const inv = resolveCliInvocation({ STARGATE_SDD_HOME: '' });
         process.stdout.write(JSON.stringify({ root, home: inv.home }));`,
      ],
      { encoding: 'utf8', env: { ...process.env, STARGATE_SDD_HOME: '' } },
    );
    expect(probe.status, probe.stderr).toBe(0);
    const out = JSON.parse(probe.stdout) as { root: string; home: string | null };
    expect(fs.existsSync(path.join(out.root, 'package.json'))).toBe(true);
    // Without STARGATE_SDD_HOME, home comes from packageRootFromAdapter when dist exists.
    if (fs.existsSync(path.join(out.root, 'dist', 'adapters', 'cli', 'main.js'))) {
      expect(path.resolve(out.home!)).toBe(path.resolve(out.root));
    }
  });
});
