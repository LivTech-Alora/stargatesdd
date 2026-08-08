#!/usr/bin/env node
/**
 * Resolve stargate-sdd CLI entry (ADR-0046).
 * Prefer STARGATE_SDD_HOME → common checkout paths → PATH `stargate-sdd`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Repo adapters/claude-code/scripts → package root is ../../.. */
export function packageRootFromAdapter(): string {
  return path.resolve(__dirname, '../../..');
}

export function resolveCliInvocation(env = process.env) {
  const home = env.STARGATE_SDD_HOME?.trim();
  const candidates = [
    home,
    packageRootFromAdapter(),
    'C:/Repo/StarGate-SDD',
    'C:/Repo/stargatesdd',
  ].filter(Boolean);

  for (const root of candidates) {
    const mainJs = path.join(root, 'dist', 'adapters', 'cli', 'main.js');
    if (fs.existsSync(mainJs)) {
      return { command: process.execPath, argsPrefix: [mainJs], home: root };
    }
  }
  return { command: 'stargate-sdd', argsPrefix: [], home: null };
}

export function runCli(cliArgs, opts = {}) {
  const inv = resolveCliInvocation(opts.env);
  const result = spawnSync(inv.command, [...inv.argsPrefix, ...cliArgs], {
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 15_000,
    maxBuffer: 2 * 1024 * 1024,
    input: opts.input,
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
