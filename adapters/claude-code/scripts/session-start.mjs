#!/usr/bin/env node
/**
 * Claude Code SessionStart hook — lean StarGate briefing (ADR-0046 O1 / ADR-0051).
 * Single CLI spawn: status --brief --with-coach (≤500 chars). Aggressive timeout.
 */
import { emitHookJson, readStdinJson, runCli } from './lib.mjs';

const MAX = 500;

async function main() {
  const input = await readStdinJson();
  const eventName = input.hook_event_name || 'SessionStart';
  const cwd = typeof input.cwd === 'string' ? input.cwd : process.cwd();

  const brief = runCli(['status', '--brief', '--with-coach'], {
    env: { ...process.env, STARGATE_WORKSPACE_ROOT: cwd },
    timeoutMs: 5_000,
  });

  let text = (brief.stdout || '').trim();
  if (!text || brief.status !== 0) {
    text = 'StarGate: status unavailable. Tip: discover→search→neighbors';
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
