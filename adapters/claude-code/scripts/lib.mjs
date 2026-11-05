#!/usr/bin/env node
/**
 * Resolve stargate-sdd CLI entry (ADR-0046 / ADR-0051 / ADR-0057).
 * The package root is derived from this adapter path (the user-level install at
 * ~/.stargate/app/current, or a linked checkout); PATH `stargate-sdd` otherwise.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Repo adapters/claude-code/scripts → package root is ../../.. */
export function packageRootFromAdapter() {
  return path.resolve(__dirname, '../../..');
}

export function resolveCliInvocation() {
  const root = packageRootFromAdapter();
  const mainJs = path.join(root, 'dist', 'adapters', 'cli', 'main.js');
  if (fs.existsSync(mainJs)) {
    return { command: process.execPath, argsPrefix: [mainJs], home: root };
  }
  return { command: 'stargate-sdd', argsPrefix: [], home: null };
}

export function runCli(cliArgs, opts = {}) {
  const inv = resolveCliInvocation();
  const result = spawnSync(inv.command, [...inv.argsPrefix, ...cliArgs], {
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 15_000,
    maxBuffer: 2 * 1024 * 1024,
    input: opts.input,
    cwd: opts.cwd,
    windowsHide: true,
    env: opts.env ?? process.env,
  });
  return {
    ...inv,
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error,
  };
}

export async function readStdinJson() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const raw = Buffer.concat(chunks.map((c) => (Buffer.isBuffer(c) ? c : Buffer.from(c)))).toString(
    'utf8',
  );
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { _raw: raw };
  }
}

export function emitHookJson(obj) {
  process.stdout.write(JSON.stringify(obj));
}

/** Derive telemetry ok from Claude hook event name / explicit flags. */
export function deriveHookOk(input) {
  if (!input || typeof input !== 'object') return true;
  if (input.ok === false || input.success === false) return false;
  const event = typeof input.hook_event_name === 'string' ? input.hook_event_name : '';
  if (event === 'PostToolUseFailure' || /failure/i.test(event)) return false;
  return true;
}
