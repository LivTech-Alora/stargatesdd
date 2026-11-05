#!/usr/bin/env node
/**
 * Claude Code PostToolUse / PostToolUseFailure telemetry (ADR-0046 O3 / ADR-0051).
 * Async matcher mcp__stargate-sdd__.* — records sanitized correlation only.
 * Failure events must record ok:false (derive from hook_event_name).
 */
import { deriveHookOk, emitHookJson, readStdinJson, runCli } from './lib.mjs';

async function main() {
  const input = await readStdinJson();
  const ok = deriveHookOk(input);
  const payload = { ...input, ok };

  const result = runCli(['report', 'hook', '--stdin'], {
    input: JSON.stringify(payload),
    timeoutMs: 10_000,
  });

  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || 'report hook failed');
  }

  // Async telemetry: no additionalContext; stay silent.
  emitHookJson({ suppressOutput: true });
}

main().catch((e) => {
  process.stderr.write(String(e?.message ?? e));
  process.exit(0);
});
