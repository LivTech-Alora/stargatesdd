#!/usr/bin/env node
/**
 * Claude Code CwdChanged / DirectoryAdded coach (ADR-0046 O2).
 * Suggests `stargate-sdd use` via systemMessage; auto-write only when
 * STARGATE_HOOKS_AUTO_USE=1 (passes --auto to CLI).
 */
import { emitHookJson, readStdinJson, runCli } from './lib.mjs';

async function main() {
  const input = await readStdinJson();
  const eventName = input.hook_event_name || 'CwdChanged';
  const cwd =
    (typeof input.cwd === 'string' && input.cwd) ||
    (typeof input.path === 'string' && input.path) ||
    (typeof input.directory === 'string' && input.directory) ||
    process.cwd();

  const auto = process.env.STARGATE_HOOKS_AUTO_USE === '1';
  const args = ['use', '--coach', '--cwd', cwd];
  if (auto) args.push('--auto');

  const result = runCli(args, { timeoutMs: 10_000 });
  let systemMessage;
  try {
    const parsed = JSON.parse(result.stdout || '{}');
    systemMessage = parsed?.coach?.systemMessage;
    if (parsed?.wrote?.context) {
      systemMessage = `StarGate: active-context written for ${parsed.wrote.context.epicRoot}`;
    }
  } catch {
    systemMessage = undefined;
  }

  if (!systemMessage) {
    // No epic detected — stay silent (empty JSON ok).
    emitHookJson({ suppressOutput: true });
    return;
  }

  emitHookJson({
    systemMessage,
    hookSpecificOutput: {
      hookEventName: eventName,
    },
  });
}

main().catch((e) => {
  process.stderr.write(String(e?.message ?? e));
  // Non-blocking: never fail the session on coach errors.
  emitHookJson({ suppressOutput: true });
  process.exit(0);
});
