#!/usr/bin/env node
/**
 * Claude Code SessionStart hook — lean StarGate briefing (ADR-0046 O1).
 * Reads hook JSON on stdin; prints hookSpecificOutput.additionalContext.
 */
import { emitHookJson, readStdinJson, runCli } from './lib.mjs';

const MAX = 500;

async function main() {
  const input = await readStdinJson();
  const eventName = input.hook_event_name || 'SessionStart';
  const cwd = typeof input.cwd === 'string' ? input.cwd : process.cwd();

  const brief = runCli(['status', '--brief'], {
    env: { ...process.env, STARGATE_WORKSPACE_ROOT: cwd },
    timeoutMs: 12_000,
  });

  let text = (brief.stdout || '').trim();
  if (!text || brief.status !== 0) {
    text = 'StarGate: status unavailable. Tip: discover→search→neighbors';
  }
  if (text.length > MAX) text = `${text.slice(0, MAX - 1)}…`;

  // Optional coach nudge when cwd is an epic (still tiny).
  const coach = runCli(['use', '--coach', '--cwd', cwd], { timeoutMs: 8_000 });
  try {
    const parsed = JSON.parse(coach.stdout || '{}');
    if (parsed?.coach?.detected && !parsed?.coach?.alreadyActive && parsed?.coach?.suggestedCommand) {
      const extra = ` Activate: ${parsed.coach.suggestedCommand}`;
      const room = MAX - text.length;
      if (room > 40) text = `${text}${extra.slice(0, room - 1)}`;
    }
  } catch {
    // ignore coach parse failures
  }
  if (text.length > MAX) text = `${text.slice(0, MAX - 1)}…`;

  emitHookJson({
    hookSpecificOutput: {
      hookEventName: eventName,
      additionalContext: text,
    },
  });
}

main().catch((e) => {
  emitHookJson({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: 'StarGate: briefing failed. Tip: discover→search→neighbors',
    },
  });
  process.stderr.write(String(e?.message ?? e));
  process.exit(0);
});
