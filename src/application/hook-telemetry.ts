import crypto from 'node:crypto';
import type { TelemetryEvent } from '../domain/types.js';
import type { TelemetrySink } from '../domain/ports.js';

export const HOOK_QUERY_TRUNCATE = 64;

export type HookTelemetryInput = {
  sessionId?: string;
  promptId?: string;
  tool?: string;
  ok?: boolean;
  durationMs?: number;
  /** Raw tool_input from Claude Code hook stdin — sanitized before persist. */
  toolInput?: unknown;
  workspaceRoot?: string;
  ts?: string;
};

/**
 * Sanitize Claude Code PostToolUse payload for telemetry (ADR-0046 O3).
 * Never keeps full prompts/transcripts; hashes+truncates query-like fields.
 */
export function sanitizeHookTelemetryPayload(
  input: HookTelemetryInput,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    host: 'claude-code',
    ok: input.ok !== false,
  };
  if (input.promptId) payload.promptId = String(input.promptId).slice(0, 80);
  if (input.toolInput && typeof input.toolInput === 'object') {
    const ti = input.toolInput as Record<string, unknown>;
    const query = pickQueryLike(ti);
    if (query !== undefined) {
      const truncated = query.slice(0, HOOK_QUERY_TRUNCATE);
      payload.queryTruncated = truncated;
      payload.queryHash = crypto.createHash('sha256').update(query).digest('hex').slice(0, 16);
    }
    if (typeof ti.specialist === 'string') payload.specialist = ti.specialist.slice(0, 32);
    if (typeof ti.repo === 'string') payload.repoArg = String(ti.repo).slice(0, 120);
    if (ti.fuse === true) payload.fuse = true;
  }
  return payload;
}

export function buildHookTelemetryEvent(input: HookTelemetryInput): TelemetryEvent {
  return {
    type: 'mcp_tool',
    ts: input.ts ?? new Date().toISOString(),
    sessionId: input.sessionId ? `claude:${input.sessionId}` : undefined,
    tool: normalizeToolName(input.tool),
    durationMs: typeof input.durationMs === 'number' ? input.durationMs : undefined,
    payload: sanitizeHookTelemetryPayload(input),
  };
}

/**
 * Record a host-side MCP tool correlation event into the workspace telemetry sink.
 */
export function recordHookTelemetryEvent(
  sink: TelemetrySink,
  input: HookTelemetryInput,
): TelemetryEvent {
  const event = buildHookTelemetryEvent(input);
  sink.record(event);
  return event;
}

function normalizeToolName(tool: string | undefined): string | undefined {
  if (!tool) return undefined;
  // mcp__stargate-sdd__stargate_search → stargate_search
  const m = /^mcp__stargate-sdd__(.+)$/i.exec(tool);
  return m ? m[1] : tool.slice(0, 80);
}

function pickQueryLike(ti: Record<string, unknown>): string | undefined {
  for (const key of ['query', 'q', 'pattern', 'symbol', 'name']) {
    const v = ti[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}
