/**
 * Pack the package (same `files` npx installs from GitHub) and confirm the
 * bin / MCP entrypoints work from an install of the tarball. ADR-0057: the
 * server resolves its roots from cwd, so the smoke starts it inside this repo.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function run(command, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: opts.cwd ?? root,
      env: opts.env ?? process.env,
      stdio: opts.stdio ?? 'inherit',
      shell: process.platform === 'win32',
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(' ')} exited ${code}`));
    });
  });
}

function runCapture(command, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: opts.cwd ?? root,
      env: opts.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      // npm needs a shell on Windows (npm.cmd); an absolute node path must not go
      // through one (spaces in "Program Files").
      shell: opts.shell ?? (process.platform === 'win32' && command === 'npm'),
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

async function mcpListTools(command, args) {
  const transport = new StdioClientTransport({
    command,
    args,
    cwd: root,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'pack-smoke', version: '0' });
  try {
    await client.connect(transport);
    const listed = await client.listTools();
    const names = new Set((listed.tools ?? []).map((t) => t.name));
    for (const required of [
      'stargate_discover',
      'stargate_index',
      'stargate_search',
      'stargate_grep',
      'stargate_neighbors',
      'stargate_status',
    ]) {
      if (!names.has(required)) {
        throw new Error(`missing tool ${required}; got ${[...names].join(', ')}`);
      }
    }
    if (names.has('stargate_answer')) {
      throw new Error('stargate_answer must be unlisted after ADR-0025');
    }
    if (names.size !== 6) {
      throw new Error(`expected exactly 6 listed tools; got ${names.size}: ${[...names].join(', ')}`);
    }
    const search = (listed.tools ?? []).find((t) => t.name === 'stargate_search');
    const modeEnum = search?.inputSchema?.properties?.mode?.enum;
    if (Array.isArray(modeEnum) && (modeEnum.includes('semantic') || modeEnum.includes('hybrid'))) {
      throw new Error(`stargate_search mode must be lexical-only; got ${JSON.stringify(modeEnum)}`);
    }
    const specialistEnum = search?.inputSchema?.properties?.specialist?.enum;
    if (!Array.isArray(specialistEnum) || !specialistEnum.includes('db')) {
      throw new Error(
        `stargate_search specialist must include db (ADR-0035 Phase 5); got ${JSON.stringify(specialistEnum)}`,
      );
    }
    const index = (listed.tools ?? []).find((t) => t.name === 'stargate_index');
    const indexSpecEnum = index?.inputSchema?.properties?.specialistIds?.items?.enum;
    if (!Array.isArray(indexSpecEnum) || !indexSpecEnum.includes('db')) {
      throw new Error(
        `stargate_index specialistIds must include db; got ${JSON.stringify(indexSpecEnum)}`,
      );
    }
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function main() {
  if (!pkg.bin?.['stargate-sdd'] || !pkg.bin?.['stargate-sdd-mcp']) {
    throw new Error('package.json bin must define stargate-sdd and stargate-sdd-mcp');
  }
  if (!Array.isArray(pkg.files) || !pkg.files.includes('dist')) {
    throw new Error('package.json files must include dist');
  }

  await run('npm', ['run', 'build']);

  const packOut = await runCapture('npm', ['pack', '--json']);
  if (packOut.code !== 0) {
    throw new Error(`npm pack failed: ${packOut.stderr || packOut.stdout}`);
  }
  const combined = `${packOut.stdout}\n${packOut.stderr}`;
  const start = combined.indexOf('[');
  const end = combined.lastIndexOf(']');
  if (start < 0 || end < start) {
    throw new Error(`npm pack --json produced no JSON array:\n${combined}`);
  }
  const packed = JSON.parse(combined.slice(start, end + 1));
  const tarballName = packed[0]?.filename ?? `${pkg.name}-${pkg.version}.tgz`;
  const tarball = path.join(root, tarballName);
  if (!fs.existsSync(tarball)) {
    throw new Error(`tarball not found: ${tarball}`);
  }

  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-pack-'));
  try {
    await run('npm', ['install', tarball], { cwd: consumer });
    const mcpBin = path.join(consumer, 'node_modules', 'stargate-sdd', 'dist', 'adapters', 'mcp', 'server.js');
    const cliBin = path.join(consumer, 'node_modules', 'stargate-sdd', 'dist', 'adapters', 'cli', 'main.js');
    if (!fs.existsSync(mcpBin) || !fs.existsSync(cliBin)) {
      throw new Error('packed install missing dist adapters');
    }
    const hookScript = path.join(consumer, 'node_modules', 'stargate-sdd', 'adapters', 'claude-code', 'scripts', 'session-start.mjs');
    if (!fs.existsSync(hookScript)) {
      throw new Error('packed install missing adapters/claude-code hook scripts');
    }

    await mcpListTools(process.execPath, [mcpBin]);
    await mcpListTools(process.execPath, [cliBin]);
    await mcpListTools(process.execPath, [cliBin, 'mcp']);

    const help = await runCapture(process.execPath, [cliBin, 'not-a-command']);
    if (help.code === 0 || !help.stdout.includes('Usage: stargate-sdd')) {
      throw new Error(`CLI usage exit unexpected: code=${help.code} out=${help.stdout}`);
    }

    console.log(`pack-smoke OK: ${tarballName} → tools/list via stargate-sdd-mcp, default bin, and mcp subcommand`);
  } finally {
    fs.rmSync(consumer, { recursive: true, force: true });
    fs.rmSync(tarball, { force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
