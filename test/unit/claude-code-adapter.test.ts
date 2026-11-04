import { describe, expect, it } from 'vitest';
import {
  LEAN_BRIEFING_MAX_CHARS,
  buildLeanBriefing,
} from '../../src/application/lean-briefing.js';
import {
  HOOK_QUERY_TRUNCATE,
  buildHookTelemetryEvent,
  sanitizeHookTelemetryPayload,
} from '../../src/application/hook-telemetry.js';
import { parseHookStdin } from '../../src/adapters/cli/report-hook.js';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HOOK_SCRIPTS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../adapters/claude-code/scripts',
);
const HOOK_SCRIPTS = [
  'lib.mjs',
  'session-start.mjs',
  'post-tool-telemetry.mjs',
];

describe('claude-code hook scripts (ADR-0046)', () => {
  it('parses as plain ESM (no TypeScript annotations)', () => {
    for (const name of HOOK_SCRIPTS) {
      const file = path.join(HOOK_SCRIPTS_DIR, name);
      const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
      expect(check.status, `${name}: ${check.stderr}`).toBe(0);
    }
  });

  it('resolves package root from adapter scripts path', () => {
    const libUrl = pathToFileURL(path.join(HOOK_SCRIPTS_DIR, 'lib.mjs')).href;
    const probe = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { packageRootFromAdapter } from ${JSON.stringify(libUrl)};
         const root = packageRootFromAdapter();
         process.stdout.write(root);`,
      ],
      { encoding: 'utf8' },
    );
    expect(probe.status, probe.stderr).toBe(0);
    expect(fs.existsSync(path.join(probe.stdout.trim(), 'package.json'))).toBe(true);
  });

  it('lib.mjs source has no machine-local StarGate-SDD absolute', () => {
    const src = fs.readFileSync(path.join(HOOK_SCRIPTS_DIR, 'lib.mjs'), 'utf8');
    expect(src).not.toMatch(/C:\/Repo\/StarGate-SDD/);
    expect(src).not.toMatch(/C:\/Repo\/stargatesdd/);
  });
});

describe('lean briefing (ADR-0046 O1)', () => {
  it('caps output at LEAN_BRIEFING_MAX_CHARS', () => {
    const longPrimary = `C:/Repo/${'x'.repeat(600)}`;
    const text = buildLeanBriefing({
      status: {
        workspaceRoot: longPrimary,
        repos: [{ path: longPrimary, specialists: [], fileCount: 1, artifactCount: 1, lexicalReady: true }],
        roots: { tier: 'cwd_git', anchor: longPrimary, reason: `git repo of ${longPrimary}` },
      },
      doctorOk: true,
      tip: 'Tip: discover→search→neighbors',
    });
    expect(text.length).toBeLessThanOrEqual(LEAN_BRIEFING_MAX_CHARS);
    expect(text).toContain('lexicalReady=yes');
    expect(text).toContain('Tip: discover→search→neighbors');
  });

  it('marks lexicalReady when unknown', () => {
    const text = buildLeanBriefing({});
    expect(text).toContain('lexicalReady=?');
  });
});

describe('lean briefing roots (ADR-0057)', () => {
  it('reports the root tier and unit count', () => {
    const text = buildLeanBriefing({
      status: {
        workspaceRoot: 'C:/Repo/epic/alora-plus',
        repos: [
          { path: 'C:/Repo/epic/alora-plus', specialists: [], fileCount: 1, artifactCount: 1, lexicalReady: true },
          { path: 'C:/Repo/epic/aloradatabase', specialists: [], fileCount: 0, artifactCount: 0, lexicalReady: false },
        ],
        roots: { tier: 'discovery_config', anchor: 'C:/Repo/epic', reason: 'discovery.json' },
      },
    });
    expect(text).toContain('primary=C:/Repo/epic/alora-plus');
    expect(text).toContain('roots=discovery_config');
    expect(text).toContain('units=2');
    expect(text).not.toContain('epic=');
  });
});

describe('hook telemetry sanitize (ADR-0046 O3)', () => {
  it('hashes and truncates query; strips transcript fields', () => {
    const payload = sanitizeHookTelemetryPayload({
      ok: true,
      promptId: 'prompt-1',
      toolInput: {
        query: 'A'.repeat(200),
        specialist: 'code',
        transcript_path: '/secret/transcript.jsonl',
      },
    });
    expect(payload.host).toBe('claude-code');
    expect(payload.promptId).toBe('prompt-1');
    expect(String(payload.queryTruncated).length).toBeLessThanOrEqual(HOOK_QUERY_TRUNCATE);
    expect(payload.queryHash).toMatch(/^[a-f0-9]{16}$/);
    expect(payload).not.toHaveProperty('transcript_path');
    expect(JSON.stringify(payload)).not.toContain('transcript');
  });

  it('normalizes mcp__stargate-sdd__ tool names', () => {
    const event = buildHookTelemetryEvent({
      sessionId: 'abc',
      tool: 'mcp__stargate-sdd__stargate_search',
      ok: true,
      durationMs: 12,
      toolInput: { query: 'Foo' },
    });
    expect(event.tool).toBe('stargate_search');
    expect(event.sessionId).toBe('claude:abc');
    expect(event.type).toBe('mcp_tool');
  });

  it('parses Claude hook stdin JSON', () => {
    const input = parseHookStdin(
      JSON.stringify({
        session_id: 's1',
        prompt_id: 'p1',
        tool_name: 'mcp__stargate-sdd__stargate_grep',
        tool_input: { pattern: 'X' },
        cwd: 'C:/Repo/alora-plus',
        hook_event_name: 'PostToolUseFailure',
      }),
    );
    expect(input.sessionId).toBe('s1');
    expect(input.ok).toBe(false);
    expect(input.tool).toBe('mcp__stargate-sdd__stargate_grep');
    expect(input.workspaceRoot).toBe('C:/Repo/alora-plus');
  });
});
