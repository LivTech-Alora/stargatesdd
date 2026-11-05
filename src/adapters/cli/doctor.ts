import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  describeRootResolution,
  resolveRootsFromLocation,
  type RootResolutionResult,
} from '../../domain/index-unit.js';
import { readPluginSelection } from '../../domain/plugin-selection.js';
import { createPluginRegistry } from '../../plugins/registry.js';
import { appCurrentPath, readCurrentTarget, runningPackageRoot } from './app-install.js';
import { MCP_CLIENT_LABELS } from './mcp-clients.js';
import {
  findProjectRegistrations,
  listUserRegistrations,
  type ProjectRegistration,
} from './mcp-registration.js';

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
  cwd?: string;
  existsSync?: (p: string) => boolean;
  homedir?: () => string;
  /** Override process.env for user config paths (APPDATA on Windows). */
  env?: NodeJS.ProcessEnv;
  tryLoadBetterSqlite3?: () => { ok: boolean; detail: string };
  resolveRoots?: (cwd: string) => RootResolutionResult;
  log?: (message: string) => void;
};

const MIN_NODE_MAJOR = 20;
const SETUP_HINT = 'npx github:LivTech-Alora/stargatesdd setup';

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
      detail: `better-sqlite3 failed to load (${message}). Re-run ${SETUP_HINT} with the Node your MCP clients use.`,
    };
  }
}

function displayPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function describeHit(hit: ProjectRegistration): string {
  return hit.kind === 'file'
    ? displayPath(hit.path)
    : `${displayPath(hit.path)} projects["${hit.project}"]`;
}

/**
 * Diagnose the user-level install (ADR-0057): Node, app copy, native module,
 * user MCP registrations, legacy project entries, and how roots resolve here.
 */
export function runDoctor(deps: DoctorDeps = {}): DoctorReport {
  const log = deps.log ?? console.log;
  const nodeVersion = deps.nodeVersion ?? process.versions.node;
  const packageRoot = deps.packageRoot ?? runningPackageRoot();
  const cwd = deps.cwd ?? process.cwd();
  const existsSync = deps.existsSync ?? fs.existsSync;
  const homedir = deps.homedir ?? os.homedir;
  const modulesVersion = deps.modulesVersion ?? process.versions.modules;
  const fsDeps = { homedir, env: deps.env, existsSync };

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

  const current = appCurrentPath(homedir);
  const currentTarget = readCurrentTarget(homedir);
  const appServer = path.join(current, 'dist', 'adapters', 'mcp', 'server.js');
  const appOk = Boolean(currentTarget) && existsSync(appServer);

  const registrations = listUserRegistrations(fsDeps);
  const brokenRegs = registrations.filter(
    (r) => !r.entry.args.some((a) => existsSync(a)) || Object.keys(r.entry.env ?? {}).length > 0,
  );

  let legacy: ProjectRegistration[] = [];
  try {
    legacy = findProjectRegistrations([cwd], fsDeps);
  } catch {
    legacy = [];
  }

  const pluginSelection = readPluginSelection({ homedir, env: deps.env });
  const plugins = createPluginRegistry(pluginSelection.enabled, { warn: () => undefined });
  const pluginProblems = [
    ...(pluginSelection.error ? [`${displayPath(pluginSelection.file)} ignored: ${pluginSelection.error}`] : []),
    ...plugins.issues.map((i) => `${i.id}: ${i.reason}`),
  ];

  let rootsDetail: string;
  try {
    rootsDetail = describeRootResolution(
      (deps.resolveRoots ?? ((dir: string) => resolveRootsFromLocation({ cwd: dir })))(cwd),
    );
  } catch (e) {
    rootsDetail = `cannot resolve: ${e instanceof Error ? e.message : String(e)}`;
  }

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
      detail: distOk ? `MCP server present: ${displayPath(serverJs)}` : `MCP server missing: ${displayPath(serverJs)}. Run npm run build.`,
    },
    { id: 'better-sqlite3', ok: sqlite.ok, detail: sqlite.detail },
    {
      id: 'abi',
      ok: true,
      detail: `NODE_MODULE_VERSION=${modulesVersion} (MCP entries and hooks run the Node that ran setup)`,
    },
    {
      id: 'app',
      ok: appOk,
      detail: appOk
        ? `user install: ${displayPath(current)} → ${displayPath(currentTarget!)}`
        : `No user install at ${displayPath(current)}. Run: ${SETUP_HINT}`,
    },
    {
      id: 'mcp-user',
      ok: registrations.length > 0 && brokenRegs.length === 0,
      detail:
        registrations.length === 0
          ? `stargate-sdd is not registered for any client. Run: ${SETUP_HINT}`
          : brokenRegs.length > 0
            ? `Stale entries (missing server script or env set): ${brokenRegs
                .map((r) => `${MCP_CLIENT_LABELS[r.client]} ${displayPath(r.path)}`)
                .join('; ')}. Run: ${SETUP_HINT}`
            : `registered: ${registrations.map((r) => MCP_CLIENT_LABELS[r.client]).join(', ')}`,
    },
    {
      id: 'legacy-project-entries',
      ok: legacy.length === 0,
      detail:
        legacy.length === 0
          ? 'no project-scope stargate-sdd entries'
          : `project-scope entries override the user install: ${legacy.map(describeHit).join('; ')}. Run: ${SETUP_HINT}`,
    },
    {
      id: 'plugins',
      ok: pluginProblems.length === 0,
      detail: `enabled: ${plugins.enabled.map((p) => p.id).join(', ') || 'none'} (${pluginSelection.source})${
        pluginProblems.length ? ` — ${pluginProblems.join('; ')}` : ''
      }`,
    },
    { id: 'roots', ok: true, detail: `${displayPath(cwd)}: ${rootsDetail}` },
  ];

  const ok = checks.every((c) => c.ok);
  log(`stargate-sdd doctor: ${ok ? 'OK' : 'ISSUES FOUND'}`);
  for (const check of checks) {
    log(`  [${check.ok ? 'ok' : 'FAIL'}] ${check.id}: ${check.detail}`);
  }
  return { ok, checks };
}
