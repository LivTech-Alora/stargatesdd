import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { MCP_SERVER_KEY, readMcpJson } from './init.js';
import { projectMcpConfigPath, serversBagKey, type McpClientId } from './mcp-clients.js';
import { userVscodeMcpPath } from './vscode-global.js';

export type DoctorCheck = {
  id: string;
  ok: boolean;
  detail: string;
};

export type DoctorReport = {
  ok: boolean;
  checks: DoctorCheck[];
};

export type DoctorDeps = {
  nodeVersion?: string;
  enginesNode?: string;
  packageRoot?: string;
  modulesVersion?: string;
  workspaceRoot?: string;
  existsSync?: (p: string) => boolean;
  homedir?: () => string;
  tryLoadBetterSqlite3?: () => { ok: boolean; detail: string };
  log?: (message: string) => void;
  readMcpJsonFn?: typeof readMcpJson;
};

const MIN_NODE_MAJOR = 20;

function packageRootFromHere(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // dist/adapters/cli → package root is ../../..
  return path.resolve(here, '../../..');
}

function parseEnginesNode(enginesNode: string | undefined): { minMajor: number; raw: string } {
  if (!enginesNode) {
    return { minMajor: MIN_NODE_MAJOR, raw: `>=${MIN_NODE_MAJOR}` };
  }
  const match = /(\d+)/.exec(enginesNode);
  return { minMajor: match ? Number(match[1]) : MIN_NODE_MAJOR, raw: enginesNode };
}

function defaultTryLoadBetterSqlite3(packageRoot: string): { ok: boolean; detail: string } {
  try {
    const require = createRequire(path.join(packageRoot, 'package.json'));
    require('better-sqlite3');
    return { ok: true, detail: 'better-sqlite3 loads in this Node process' };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      detail: `better-sqlite3 failed to load (${message}). Use the same Node major for install and Cursor, then reinstall (npm ci).`,
    };
  }
}

type McpRegistrationHit = {
  scope: 'project' | 'global';
  client: McpClientId;
  path: string;
};

function findStargateMcpRegistrations(
  workspaceRoot: string,
  deps: DoctorDeps,
): McpRegistrationHit[] {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readMcpJsonFn = deps.readMcpJsonFn ?? readMcpJson;
  const homedir = deps.homedir ?? os.homedir;
  const hits: McpRegistrationHit[] = [];

  const projectClients: McpClientId[] = ['vscode', 'cursor', 'claude-code'];
  for (const client of projectClients) {
    const filePath = projectMcpConfigPath(workspaceRoot, client);
    if (!existsSync(filePath)) {
      continue;
    }
    const doc = readMcpJsonFn(filePath, deps);
    const key = serversBagKey(client);
    const bag = doc?.[key];
    if (
      bag &&
      typeof bag === 'object' &&
      !Array.isArray(bag) &&
      (bag as Record<string, unknown>)[MCP_SERVER_KEY] !== undefined
    ) {
      hits.push({ scope: 'project', client, path: filePath });
    }
  }

  const globalChecks: Array<{ client: McpClientId; path: string }> = [
    { client: 'vscode', path: userVscodeMcpPath({ homedir }) },
    { client: 'cursor', path: path.join(homedir(), '.cursor', 'mcp.json') },
  ];
  for (const check of globalChecks) {
    if (!existsSync(check.path)) {
      continue;
    }
    const doc = readMcpJsonFn(check.path, deps);
    const key = serversBagKey(check.client);
    const bag = doc?.[key];
    if (
      bag &&
      typeof bag === 'object' &&
      !Array.isArray(bag) &&
      (bag as Record<string, unknown>)[MCP_SERVER_KEY] !== undefined
    ) {
      hits.push({ scope: 'global', client: check.client, path: check.path });
    }
  }

  return hits;
}

/**
 * Diagnose Node version, package layout, and native module ABI for operators.
 */
export function runDoctor(deps: DoctorDeps = {}): DoctorReport {
  const log = deps.log ?? console.log;
  const nodeVersion = deps.nodeVersion ?? process.versions.node;
  const packageRoot = deps.packageRoot ?? packageRootFromHere();
  const workspaceRoot = deps.workspaceRoot ?? process.cwd();
  const existsSync = deps.existsSync ?? fs.existsSync;
  const modulesVersion = deps.modulesVersion ?? process.versions.modules;

  let enginesNode = deps.enginesNode;
  if (enginesNode === undefined) {
    try {
      const require = createRequire(path.join(packageRoot, 'package.json'));
      const pkg = require(path.join(packageRoot, 'package.json')) as { engines?: { node?: string } };
      enginesNode = pkg.engines?.node;
    } catch {
      enginesNode = `>=${MIN_NODE_MAJOR}`;
    }
  }

  const { minMajor, raw: enginesRaw } = parseEnginesNode(enginesNode);
  const major = Number(nodeVersion.split('.')[0] ?? '0');
  const nodeOk = Number.isFinite(major) && major >= minMajor;

  const serverJs = path.join(packageRoot, 'dist', 'adapters', 'mcp', 'server.js');
  const distOk = existsSync(serverJs);

  const sqlite = (deps.tryLoadBetterSqlite3 ?? (() => defaultTryLoadBetterSqlite3(packageRoot)))();
  const mcpHits = findStargateMcpRegistrations(workspaceRoot, deps);
  const mcpOk = mcpHits.length > 0;

  const checks: DoctorCheck[] = [
    {
      id: 'node',
      ok: nodeOk,
      detail: nodeOk
        ? `Node ${nodeVersion} satisfies engines.node ${enginesRaw}`
        : `Node ${nodeVersion} does not satisfy engines.node ${enginesRaw} (need Node ${minMajor}+)`,
    },
    {
      id: 'dist',
      ok: distOk,
      detail: distOk
        ? `MCP server present: ${serverJs}`
        : `MCP server missing: ${serverJs}. For a source checkout run npm run build; for a published install reinstall the package.`,
    },
    {
      id: 'better-sqlite3',
      ok: sqlite.ok,
      detail: sqlite.detail,
    },
    {
      id: 'abi',
      ok: true,
      detail: `NODE_MODULE_VERSION=${modulesVersion} (use the same Node for npm install / npx and the MCP client process)`,
    },
    {
      id: 'mcp-config',
      ok: mcpOk,
      detail: mcpOk
        ? `stargate-sdd registered: ${mcpHits.map((h) => `${h.scope}/${h.client}`).join(', ')}`
        : `No stargate-sdd MCP registration found for ${workspaceRoot}. Run: stargate-sdd setup --yes --quick (or init --yes --client vscode)`,
    },
  ];

  const ok = checks.every((c) => c.ok);
  log(`stargate-sdd doctor: ${ok ? 'OK' : 'ISSUES FOUND'}`);
  for (const check of checks) {
    log(`  [${check.ok ? 'ok' : 'FAIL'}] ${check.id}: ${check.detail}`);
  }
  return { ok, checks };
}
