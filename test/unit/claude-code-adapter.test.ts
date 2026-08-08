import { describe, expect, it } from 'vitest';
import {
  LEAN_BRIEFING_MAX_CHARS,
  buildLeanBriefing,
} from '../../src/application/lean-briefing.js';
import { coachActiveContext } from '../../src/application/active-context-coach.js';
import {
  HOOK_QUERY_TRUNCATE,
  buildHookTelemetryEvent,
  sanitizeHookTelemetryPayload,
} from '../../src/application/hook-telemetry.js';
import { parseHookStdin } from '../../src/adapters/cli/report-hook.js';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

describe('lean briefing (ADR-0046 O1)', () => {
  it('caps output at LEAN_BRIEFING_MAX_CHARS', () => {
    const longPrimary = `C:/Repo/${'x'.repeat(600)}`;
    const text = buildLeanBriefing({
      status: {
        workspaceRoot: longPrimary,
        repos: [{ path: longPrimary, specialists: [], fileCount: 1, artifactCount: 1, lexicalReady: true }],
        activeContext: {
          epicRoot: longPrimary,
          primaryRoot: longPrimary,
          extraRootCount: 2,
          activatedAt: '2026-08-07T00:00:00.000Z',
          path: 'p',
        },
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

describe('active-context coach (ADR-0046 O2)', () => {
  it('detects epic from .claude/repos.json and suggests use', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-coach-'));
    const claude = path.join(root, '.claude');
    fs.mkdirSync(claude);
    fs.writeFileSync(
      path.join(claude, 'repos.json'),
      JSON.stringify({
        repos: [
          { id: 'workspace', role: 'governance', path: '.' },
          { id: 'alora-plus', role: 'code', epicRole: 'code', path: '../alora-plus' },
          { id: 'aloradatabase', role: 'database', epicRole: 'database', path: '../aloradatabase' },
        ],
      }),
    );
    const acPath = path.join(root, 'active-context.json');
    const result = coachActiveContext(root, {
      activeContextPath: acPath,
      io: {
        existsSync: (p) => fs.existsSync(p),
        readFileSync: (p) => fs.readFileSync(p, 'utf8'),
      },
    });
    expect(result.detected).toBe(true);
    expect(result.alreadyActive).toBe(false);
    expect(result.guess?.primaryRoot.toLowerCase()).toContain('alora-plus');
    expect(result.suggestedCommand).toContain('stargate-sdd use');
    expect(result.systemMessage).toMatch(/Activate with/i);
  });

  it('returns not detected without repos.json', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-coach-empty-'));
    const result = coachActiveContext(root, {
      activeContextPath: path.join(root, 'missing.json'),
    });
    expect(result.detected).toBe(false);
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
