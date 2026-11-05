import { createStarGateContext } from '../../infrastructure/composition.js';
import { loadConfig } from '../../domain/config.js';
import { recordHookTelemetryEvent, type HookTelemetryInput } from '../../application/hook-telemetry.js';
import { locationHome } from '../../domain/index-unit.js';

export class ReportHookError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'ReportHookError';
  }
}

export type ReportHookArgs = {
  sessionId?: string;
  promptId?: string;
  tool?: string;
  ok: boolean;
  durationMs?: number;
  workspace?: string;
  /** Raw JSON string of tool_input (optional). */
  toolInputJson?: string;
  help: boolean;
};

export function parseReportHookArgs(argv: string[]): ReportHookArgs {
  let sessionId: string | undefined;
  let promptId: string | undefined;
  let tool: string | undefined;
  let ok = true;
  let durationMs: number | undefined;
  let workspace: string | undefined;
  let toolInputJson: string | undefined;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--help' || a === '-h') {
      help = true;
      continue;
    }
    if (a === '--ok') {
      ok = true;
      continue;
    }
    if (a === '--fail' || a === '--error') {
      ok = false;
      continue;
    }
    if (a === '--session-id' || a.startsWith('--session-id=')) {
      const t = takeValue(argv, i, '--session-id');
      sessionId = t.value;
      i = t.next;
      continue;
    }
    if (a === '--prompt-id' || a.startsWith('--prompt-id=')) {
      const t = takeValue(argv, i, '--prompt-id');
      promptId = t.value;
      i = t.next;
      continue;
    }
    if (a === '--tool' || a.startsWith('--tool=')) {
      const t = takeValue(argv, i, '--tool');
      tool = t.value;
      i = t.next;
      continue;
    }
    if (a === '--duration-ms' || a.startsWith('--duration-ms=')) {
      const t = takeValue(argv, i, '--duration-ms');
      durationMs = Number(t.value);
      i = t.next;
      continue;
    }
    if (a === '--workspace' || a.startsWith('--workspace=')) {
      const t = takeValue(argv, i, '--workspace');
      workspace = t.value;
      i = t.next;
      continue;
    }
    if (a === '--tool-input' || a.startsWith('--tool-input=')) {
      const t = takeValue(argv, i, '--tool-input');
      toolInputJson = t.value;
      i = t.next;
      continue;
    }
    throw new ReportHookError(`Unknown report hook flag: ${a}`);
  }

  return { sessionId, promptId, tool, ok, durationMs, workspace, toolInputJson, help };
}

/**
 * Record a Claude Code PostToolUse correlation event (ADR-0046 O3).
 * Prefer piping full hook stdin JSON: `stargate-sdd report hook --stdin`.
 */
export async function runReportHook(
  argv: string[],
  stdinRaw?: string,
): Promise<{ ok: true; event: ReturnType<typeof recordHookTelemetryEvent> }> {
  const fromStdin = argv.includes('--stdin');
  const args = parseReportHookArgs(argv.filter((a) => a !== '--stdin'));
  if (args.help) {
    throw new ReportHookError(
      `Usage: stargate-sdd report hook [--stdin] [--session-id <id>] [--prompt-id <id>]
  [--tool <name>] [--ok|--fail] [--duration-ms <n>] [--workspace <path>]
  [--tool-input <json>]

Records a sanitized mcp_tool telemetry event (no transcripts/prompts).`,
      0,
    );
  }

  let input: HookTelemetryInput = {
    sessionId: args.sessionId,
    promptId: args.promptId,
    tool: args.tool,
    ok: args.ok,
    durationMs: args.durationMs,
    workspaceRoot: args.workspace,
  };

  if (args.toolInputJson) {
    try {
      input.toolInput = JSON.parse(args.toolInputJson) as unknown;
    } catch {
      throw new ReportHookError('Invalid --tool-input JSON');
    }
  }

  if (fromStdin || stdinRaw) {
    const raw = stdinRaw ?? (await readStdin());
    if (raw.trim()) {
      input = { ...input, ...parseHookStdin(raw, input) };
    }
  }

  if (!input.tool && !input.sessionId) {
    throw new ReportHookError('report hook requires --tool or --stdin with tool_name/session_id');
  }

  const ws = input.workspaceRoot ?? args.workspace ?? process.cwd();
  const ctx = createStarGateContext(loadConfig(), { home: locationHome(ws) });
  const event = recordHookTelemetryEvent(ctx.telemetry, input);
  await ctx.telemetry.flush?.();
  console.log(JSON.stringify({ ok: true, event }, null, 2));
  return { ok: true, event };
}

export function parseHookStdin(
  raw: string,
  base: HookTelemetryInput = {},
): HookTelemetryInput {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new ReportHookError('Invalid hook stdin JSON');
  }

  const tool =
    (typeof parsed.tool_name === 'string' ? parsed.tool_name : undefined) ??
    (typeof parsed.toolName === 'string' ? parsed.toolName : undefined) ??
    base.tool;

  const durationMs =
    typeof parsed.duration_ms === 'number'
      ? parsed.duration_ms
      : typeof parsed.tool_duration_ms === 'number'
        ? parsed.tool_duration_ms
        : base.durationMs;

  const ok =
    parsed.ok === false ||
    parsed.success === false ||
    parsed.hook_event_name === 'PostToolUseFailure' ||
    (typeof parsed.hook_event_name === 'string' &&
      /failure/i.test(parsed.hook_event_name))
      ? false
      : base.ok !== false;

  return {
    ...base,
    sessionId:
      (typeof parsed.session_id === 'string' ? parsed.session_id : undefined) ?? base.sessionId,
    promptId:
      (typeof parsed.prompt_id === 'string' ? parsed.prompt_id : undefined) ?? base.promptId,
    tool,
    ok,
    durationMs,
    toolInput: parsed.tool_input ?? parsed.toolInput ?? base.toolInput,
    workspaceRoot:
      (typeof parsed.cwd === 'string' ? parsed.cwd : undefined) ?? base.workspaceRoot,
  };
}

function takeValue(argv: string[], i: number, flag: string): { value: string; next: number } {
  const cur = argv[i]!;
  if (cur.startsWith(`${flag}=`)) {
    return { value: cur.slice(flag.length + 1), next: i };
  }
  const next = argv[i + 1];
  if (!next || next.startsWith('-')) {
    throw new ReportHookError(`Missing value for ${flag}`);
  }
  return { value: next, next: i + 1 };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}
