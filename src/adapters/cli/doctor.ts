import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { MCP_SERVER_KEY, readMcpJson, type McpJson } from './init.js';
import { projectMcpConfigPath, serversBagKey, type McpClientId } from './mcp-clients.js';
import { userVscodeMcpPath } from './vscode-global.js';
import {
  DISCOVERY_HASH_ENV,
  listedGlobalTopologyEnvKeys,
  loadDiscoveryConfig,
} from '../../domain/discovery-config.js';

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
  /** Override process.env for global VS Code path resolution (APPDATA on Windows). */
  env?: NodeJS.ProcessEnv;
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
  env?: Record<string, string>;
};

function readStargateEnv(doc: McpJson, client: McpClientId): Record<string, string> | undefined {
  const key = serversBagKey(client);
  const bag = doc[key];
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return undefined;
  const raw = (bag as Record<string, unknown>)[MCP_SERVER_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const env = (raw as { env?: unknown }).env;
  if (!env || typeof env !== 'object' || Array.isArray(env)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function findStargateMcpRegistrations(
  workspaceRoot: string,
  deps: DoctorDeps,
): { hits: McpRegistrationHit[]; unreadable: string[] } {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readMcpJsonFn = deps.readMcpJsonFn ?? readMcpJson;
  const homedir = deps.homedir ?? os.homedir;
  const hits: McpRegistrationHit[] = [];
  const unreadable: string[] = [];

  const tryHit = (scope: 'project' | 'global', client: McpClientId, filePath: string): void => {
    if (!existsSync(filePath)) {
      return;
    }
    let doc: ReturnType<typeof readMcpJsonFn>;
    try {
      doc = readMcpJsonFn(filePath, deps);
    } catch {
      // Host mcp.json may be comments/trailing-commas/corrupt — skip, do not abort doctor.
      unreadable.push(filePath);
      return;
    }
    // readMcpJson returns null for empty/unparseable without throwing.
    if (doc === null) {
      unreadable.push(filePath);
      return;
    }
    const key = serversBagKey(client);
    const bag = doc[key];
    if (
      bag &&
      typeof bag === 'object' &&
      !Array.isArray(bag) &&
      (bag as Record<string, unknown>)[MCP_SERVER_KEY] !== undefined
    ) {
      hits.push({
        scope,
        client,
        path: filePath,
        env: doc ? readStargateEnv(doc, client) : undefined,
      });
    }
  };

  const projectClients: McpClientId[] = ['vscode', 'cursor', 'claude-code'];
  for (const client of projectClients) {
    tryHit('project', client, projectMcpConfigPath(workspaceRoot, client));
  }

  tryHit('global', 'vscode', userVscodeMcpPath({ homedir, env: deps.env }));
  tryHit('global', 'cursor', path.join(homedir(), '.cursor', 'mcp.json'));

  return { hits, unreadable };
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
  const { hits: mcpHits, unreadable: mcpUnreadable } = findStargateMcpRegistrations(
    workspaceRoot,
    deps,
  );
  const mcpOk = mcpHits.length > 0;
  const unreadableNote =
    mcpUnreadable.length > 0
      ? ` (unreadable mcp.json skipped: ${mcpUnreadable.join(', ')})`
      : '';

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
        ? `stargate-sdd registered: ${mcpHits.map((h) => `${h.scope}/${h.client}`).join(', ')}${unreadableNote}`
        : `No stargate-sdd MCP registration found for ${workspaceRoot}. Run: stargate-sdd setup --yes --quick (or init --yes --client vscode)${unreadableNote}`,
    },
  ];

  const globalTopologyHits = mcpHits.filter(
    (h) => h.scope === 'global' && listedGlobalTopologyEnvKeys(h.env).length > 0,
  );
  checks.push({
    id: 'global-topology-env',
    ok: globalTopologyHits.length === 0,
    detail:
      globalTopologyHits.length === 0
        ? 'Global MCP has no topology env (STARGATE_EXTRA_ROOTS / STARGATE_CODE_PROFILE / STARGATE_WORKSPACE_ROOT)'
        : `Global MCP still pins topology env (deprecated as primary path; ADR-0053). Re-run: stargate-sdd setup --yes --global --force. Hits: ${globalTopologyHits
            .map((h) => `${h.client} (${listedGlobalTopologyEnvKeys(h.env).join(', ')})`)
            .join('; ')}`,
  });

  const discovery = loadDiscoveryConfig({
    env: deps.env ?? process.env,
    cwd: workspaceRoot,
  });
  if (discovery.status === 'resolved') {
    const expected = discovery.config.inputHash;
    const projectStamps = mcpHits
      .filter((h) => h.scope === 'project')
      .map((h) => h.env?.[DISCOVERY_HASH_ENV]?.trim())
      .filter((v): v is string => Boolean(v));
    const hashOk =
      projectStamps.length > 0 && projectStamps.every((stamp) => stamp === expected);
    checks.push({
      id: 'discovery-hash',
      ok: hashOk,
      detail: hashOk
        ? `discovery.json inputHash matches derived MCP stamp (${expected})`
        : `discovery.json inputHash does not match derived MCP stamp — regenerate (stargate-sdd setup --from-discovery-config). Expected ${expected}`,
    });
  }

  const ok = checks.every((c) => c.ok);
  log(`stargate-sdd doctor: ${ok ? 'OK' : 'ISSUES FOUND'}`);
  for (const check of checks) {
    log(`  [${check.ok ? 'ok' : 'FAIL'}] ${check.id}: ${check.detail}`);
  }
  return { ok, checks };
}
