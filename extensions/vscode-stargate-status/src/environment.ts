/**
 * Environment snapshot collection for StarGate Environment panel + dump.
 * Honest telemetry only — no invented token KPIs.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { ToolCatalogEntry } from './tools-catalog';
import { OPERATOR_TOOLS } from './tools-catalog';
import { enrichIndexUnitsWithExcludes, formatUnitExcludesPlain } from './excludes-report';

export const MCP_SERVER_KEY = 'stargate-sdd';
export const CLI_TIMEOUT_MS = 25_000;
export const DOCTOR_TIMEOUT_MS = 25_000;

/** Node used to spawn StarGate CLI (never Electron/Code/Cursor). */
export type CliNodeInfo = {
  path: string;
  modules: string | null;
  source: 'env' | 'path' | 'common' | 'fallback';
};

export type Traffic = 'green' | 'yellow' | 'red';

export type McpHit = {
  scope: 'project' | 'global';
  path: string;
  bagKey: 'servers' | 'mcpServers';
};

export type ActiveContextView = {
  path: string;
  epicRoot: string;
  primaryRoot: string;
  extraRoots: string[];
  activatedAt: string;
  source: string | null;
  codeProfile: string | null;
  ageLabel: string;
  raw: Record<string, unknown> | null;
};

/** Why this root appears in the Environment index list. */
export type IndexUnitRole = 'primary' | 'extra' | 'epic' | 'workspace' | 'other';

export type MountView = {
  id: string;
  path: string;
  /** From mounts.json / status when present (relative to mount root). */
  excludePathPrefixes?: string[];
};

export type IndexUnitView = {
  root: string;
  indexSqlite: string;
  present: boolean;
  fileCount?: number;
  artifactCount?: number;
  lexicalReady?: boolean;
  /** Roles relative to active-context + VS Code workspace folders. */
  roles?: IndexUnitRole[];
  /** True when this root is primary, epic, or an active-context extra. */
  inActiveContext?: boolean;
  /** Parent-owned satellite mounts (same sqlite as this unit). */
  mounts?: MountView[];
  /** Built-ins + text-exclude.json + mounts.json excludes (read-only dump). */
  excludes?: import('./excludes-report').UnitExcludesView;
};

export type TelemetryView =
  | {
      state: 'missing';
      pathsTried: string[];
      message: string;
    }
  | {
      state: 'present';
      path: string;
      eventCount: number;
      avgDurationMs: number | null;
      totalResultBytes: number | null;
      /** Labeled estimate only when derived from resultBytes/4 */
      approxTokensEstimate: number | null;
      bySpecialist: Record<string, number>;
      retrievalEventCount: number;
      source: 'report-search' | 'status+report';
      note?: string;
    };

export type EnvironmentSnapshot = {
  traffic: Traffic;
  registered: boolean;
  mcpHits: McpHit[];
  doctorOk: boolean | null;
  doctorDetail: string;
  doctorFull: string | null;
  home: string | null;
  /** Real Node binary used for CLI spawns (not Electron/Code/Cursor). */
  cliNode: CliNodeInfo | null;
  activeContext: ActiveContextView | null;
  indexUnits: IndexUnitView[];
  statusJson: unknown | null;
  statusRaw: string | null;
  statusError: string | null;
  telemetry: TelemetryView;
  tools: readonly ToolCatalogEntry[];
  resolvedAt: string;
};

export type CliSpawnSpec = { command: string; args: string[]; cwd?: string };

function canTryPathBinary(): boolean {
  return true;
}

/** True when `execPath` is VS Code / Cursor / Electron — never use for native modules. */
export function isElectronLikeExecPath(execPath: string): boolean {
  const base = path.basename(execPath).toLowerCase();
  return (
    base === 'code.exe' ||
    base === 'code' ||
    base === 'cursor.exe' ||
    base === 'cursor' ||
    base === 'electron.exe' ||
    base === 'electron' ||
    base.includes('code - ') ||
    /[/\\]electron[/\\]/i.test(execPath)
  );
}

function looksLikeNodeBinary(candidate: string): boolean {
  const base = path.basename(candidate).toLowerCase();
  return base === 'node' || base === 'node.exe';
}

function fileExistsExecutable(candidate: string): boolean {
  try {
    if (!fs.existsSync(candidate)) {
      return false;
    }
    const st = fs.statSync(candidate);
    return st.isFile();
  } catch {
    return false;
  }
}

function probeNodeModules(nodePath: string): string | null {
  try {
    const r = spawnSync(nodePath, ['-p', 'process.versions.modules'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5_000,
    });
    if (r.error || r.status !== 0) {
      return null;
    }
    const out = (r.stdout || '').trim();
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

function lookupNodeOnPath(): string | null {
  try {
    if (process.platform === 'win32') {
      const r = spawnSync('where.exe', ['node'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 5_000,
      });
      const lines = (r.stdout || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (const line of lines) {
        if (fileExistsExecutable(line) && looksLikeNodeBinary(line) && !isElectronLikeExecPath(line)) {
          return path.resolve(line);
        }
      }
      return null;
    }
    const r = spawnSync('which', ['node'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5_000,
    });
    const line = (r.stdout || '').trim().split(/\r?\n/)[0]?.trim();
    if (line && fileExistsExecutable(line) && !isElectronLikeExecPath(line)) {
      return path.resolve(line);
    }
  } catch {
    /* ignore */
  }
  return null;
}

function commonNodeCandidates(): string[] {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return [
      path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs', 'node.exe'),
      path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'nodejs', 'node.exe'),
      path.join(home, 'AppData', 'Local', 'Programs', 'nodejs', 'node.exe'),
      path.join(home, '.nvm', 'nodejs', 'node.exe'),
    ];
  }
  return ['/usr/local/bin/node', '/usr/bin/node', path.join(home, '.nvm', 'current', 'bin', 'node')];
}

let cachedCliNode: CliNodeInfo | null | undefined;

/**
 * Resolve a real Node.js binary for spawning StarGate CLI (better-sqlite3 ABI).
 * Prefer STARGATE_NODE / NODE_BINARY, then PATH, then common install paths.
 * Never returns Electron / Code.exe / Cursor.exe.
 */
export function resolveCliNode(): CliNodeInfo | null {
  if (cachedCliNode !== undefined) {
    return cachedCliNode;
  }

  const envCandidates: Array<{ path: string; source: CliNodeInfo['source'] }> = [];
  for (const key of ['STARGATE_NODE', 'NODE_BINARY'] as const) {
    const v = process.env[key]?.trim();
    if (v) {
      envCandidates.push({ path: v, source: 'env' });
    }
  }

  const tryCandidate = (
    candidate: string,
    source: CliNodeInfo['source'],
  ): CliNodeInfo | null => {
    const resolved = path.resolve(candidate);
    if (!fileExistsExecutable(resolved)) {
      return null;
    }
    if (isElectronLikeExecPath(resolved)) {
      return null;
    }
    if (!looksLikeNodeBinary(resolved) && source !== 'env') {
      return null;
    }
    return {
      path: resolved,
      modules: probeNodeModules(resolved),
      source,
    };
  };

  for (const c of envCandidates) {
    const hit = tryCandidate(c.path, c.source);
    if (hit) {
      cachedCliNode = hit;
      return hit;
    }
  }

  const onPath = lookupNodeOnPath();
  if (onPath) {
    const hit = tryCandidate(onPath, 'path');
    if (hit) {
      cachedCliNode = hit;
      return hit;
    }
  }

  for (const c of commonNodeCandidates()) {
    const hit = tryCandidate(c, 'common');
    if (hit) {
      cachedCliNode = hit;
      return hit;
    }
  }

  // Last resort: process.execPath only if it is real Node (e.g. extension host under node in tests).
  if (!isElectronLikeExecPath(process.execPath) && looksLikeNodeBinary(process.execPath)) {
    cachedCliNode = {
      path: process.execPath,
      modules: probeNodeModules(process.execPath),
      source: 'fallback',
    };
    return cachedCliNode;
  }

  cachedCliNode = null;
  return null;
}

/** Format for Dump / Output headers. */
export function formatCliNodeHeader(info: CliNodeInfo | null): string {
  if (!info) {
    return 'CLI Node: (not resolved — set STARGATE_NODE or install node on PATH)';
  }
  const mod = info.modules ?? '?';
  return `CLI Node: ${info.path} (NODE_MODULE_VERSION ${mod}, source=${info.source})`;
}

export function abiMismatchHint(statusError: string | null, cliNode: CliNodeInfo | null): string | null {
  if (!statusError) {
    return null;
  }
  const lower = statusError.toLowerCase();
  if (
    !lower.includes('node_module_version') &&
    !lower.includes('better_sqlite3') &&
    !lower.includes('was compiled against')
  ) {
    return null;
  }
  const nodeLine = formatCliNodeHeader(cliNode);
  const rebuild =
    cliNode != null
      ? `Rebuild with that Node: cd <StarGate home> && "${cliNode.path}" -p process.versions.modules && npm rebuild better-sqlite3`
      : 'Rebuild better-sqlite3 with the same Node the extension uses (STARGATE_NODE / PATH node).';
  return `${nodeLine}. ${rebuild}`;
}

export function resolveStargateHome(): string | null {
  const envHome = process.env.STARGATE_SDD_HOME?.trim();
  const probes = [
    envHome,
    'C:/Repo/StarGate-SDD',
    'C:/Repo/stargatesdd',
    path.resolve(__dirname, '..', '..', '..'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of probes) {
    const mainJs = path.join(candidate, 'dist', 'adapters', 'cli', 'main.js');
    if (fs.existsSync(mainJs)) {
      return path.resolve(candidate);
    }
  }
  return null;
}

export function cliSpawnSpec(
  home: string | null,
  subArgs: string[],
): CliSpawnSpec {
  if (home) {
    const mainJs = path.join(home, 'dist', 'adapters', 'cli', 'main.js');
    const node = resolveCliNode();
    if (node) {
      return { command: node.path, args: [mainJs, ...subArgs], cwd: home };
    }
    // No real Node found — do not fall back to Electron execPath (ABI crash).
    if (process.platform === 'win32') {
      return { command: 'cmd.exe', args: ['/c', 'node', mainJs, ...subArgs], cwd: home };
    }
    return { command: 'node', args: [mainJs, ...subArgs], cwd: home };
  }
  if (process.platform === 'win32') {
    return { command: 'cmd.exe', args: ['/c', 'stargate-sdd', ...subArgs] };
  }
  return { command: 'stargate-sdd', args: subArgs };
}

export function userVscodeMcpPath(): string {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Code', 'User', 'mcp.json');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Code', 'User', 'mcp.json');
  }
  return path.join(os.homedir(), '.config', 'Code', 'User', 'mcp.json');
}

export function findMcpRegistrations(workspaceFolders: string[]): McpHit[] {
  const hits: McpHit[] = [];
  const seen = new Set<string>();

  const tryFile = (filePath: string, scope: 'project' | 'global', bagKey: 'servers' | 'mcpServers') => {
    if (seen.has(filePath) || !fs.existsSync(filePath)) {
      return;
    }
    seen.add(filePath);
    if (hasStargateEntry(filePath, bagKey)) {
      hits.push({ scope, path: filePath, bagKey });
    }
  };

  for (const root of workspaceFolders) {
    tryFile(path.join(root, '.mcp.json'), 'project', 'mcpServers');
    tryFile(path.join(root, '.vscode', 'mcp.json'), 'project', 'servers');
    tryFile(path.join(root, '.cursor', 'mcp.json'), 'project', 'mcpServers');
  }

  tryFile(userVscodeMcpPath(), 'global', 'servers');
  tryFile(path.join(os.homedir(), '.cursor', 'mcp.json'), 'global', 'mcpServers');

  return hits;
}

function hasStargateEntry(filePath: string, bagKey: 'servers' | 'mcpServers'): boolean {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const doc = JSON.parse(stripped) as Record<string, unknown>;
    const bag = doc[bagKey];
    if (!bag || typeof bag !== 'object' || Array.isArray(bag)) {
      return MCP_SERVER_KEY in doc;
    }
    return MCP_SERVER_KEY in (bag as Record<string, unknown>);
  } catch {
    return false;
  }
}

export function readActiveContextView(): ActiveContextView | null {
  const override = process.env.STARGATE_ACTIVE_CONTEXT?.trim();
  const filePath = override
    ? path.resolve(override)
    : path.join(os.homedir(), '.stargate', 'active-context.json');
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
    const primaryRoot = typeof raw.primaryRoot === 'string' ? raw.primaryRoot : '';
    const epicRoot = typeof raw.epicRoot === 'string' ? raw.epicRoot : '';
    if (!primaryRoot || !epicRoot) {
      return null;
    }
    const extraRoots = Array.isArray(raw.extraRoots)
      ? raw.extraRoots.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
    const activatedAt =
      typeof raw.activatedAt === 'string' ? raw.activatedAt : new Date(0).toISOString();
    return {
      path: filePath,
      primaryRoot,
      epicRoot,
      extraRoots,
      activatedAt,
      source: typeof raw.source === 'string' ? raw.source : null,
      codeProfile: typeof raw.codeProfile === 'string' ? raw.codeProfile : null,
      ageLabel: formatAge(activatedAt),
      raw,
    };
  } catch {
    return null;
  }
}

export function formatAge(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) {
    return 'unknown age';
  }
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60_000));
  if (mins < 60) {
    return `${mins}m ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 48) {
    return `${hours}h ago`;
  }
  return `${Math.floor(hours / 24)}d ago`;
}

function telemetryPathFor(root: string): string {
  return path.join(root, '.StarGate-SDD', 'telemetry.sqlite');
}

function indexPathFor(root: string): string {
  return path.join(root, '.StarGate-SDD', 'index.sqlite');
}

/**
 * Normalize path keys for Map/Set merge (Windows-safe).
 * Same idea as core `toPosix`: resolve + `\` → `/` + lowerCase.
 */
export function normalizeRootKey(root: string): string {
  return path.resolve(root).replace(/\\/g, '/').toLowerCase();
}

/** CSV for `STARGATE_EXTRA_ROOTS` (forward slashes; mirrors core formatExtraRootsCsv). */
export function formatExtraRootsCsv(paths: string[]): string {
  return paths
    .map((p) => String(p).trim().replace(/\\/g, '/'))
    .filter((p) => p.length > 0)
    .join(',');
}

/**
 * Dedupe roots for index-unit probes: workspace folders ∪ primary ∪ active extras ∪ epic.
 */
export function candidateRoots(
  workspaceFolders: string[],
  primaryRoot?: string,
  extraRoots: string[] = [],
  epicRoot?: string,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of [
    ...workspaceFolders,
    primaryRoot,
    ...extraRoots,
    epicRoot,
  ].filter((x): x is string => Boolean(x && String(x).trim()))) {
    const resolved = path.resolve(r);
    const key = normalizeRootKey(resolved);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(resolved);
    }
  }
  return out;
}

/**
 * Companion roots for one status CLI spawn: workspace folders + active extras, minus primary.
 */
export function statusCompanionRoots(
  workspaceFolders: string[],
  primaryRoot: string,
  activeExtraRoots: string[] = [],
): string[] {
  const primaryKey = normalizeRootKey(primaryRoot);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of [...workspaceFolders, ...activeExtraRoots]) {
    if (!r || !String(r).trim()) {
      continue;
    }
    const resolved = path.resolve(r);
    const key = normalizeRootKey(resolved);
    if (key === primaryKey || seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(resolved);
  }
  return out;
}

export type IndexTotals = {
  fileCount: number;
  artifactCount: number;
  withMetrics: number;
  total: number;
};

/** Sum defined file/artifact counts; count how many roots have metrics vs listed. */
export function summarizeIndexTotals(units: IndexUnitView[]): IndexTotals {
  let fileCount = 0;
  let artifactCount = 0;
  let withMetrics = 0;
  for (const u of units) {
    const hasFile = typeof u.fileCount === 'number';
    const hasArt = typeof u.artifactCount === 'number';
    if (hasFile || hasArt) {
      withMetrics += 1;
    }
    if (hasFile) {
      fileCount += u.fileCount as number;
    }
    if (hasArt) {
      artifactCount += u.artifactCount as number;
    }
  }
  return { fileCount, artifactCount, withMetrics, total: units.length };
}

/** User-facing totals line for Environment report / dump. */
export function formatIndexTotalsLine(units: IndexUnitView[]): string {
  const t = summarizeIndexTotals(units);
  return `Totals: ${t.fileCount} files, ${t.artifactCount} artifacts across ${t.withMetrics}/${t.total} roots with status`;
}

type CliCapture = { code: number | null; stdout: string; stderr: string; timedOut: boolean };

function runCliCapture(
  home: string | null,
  subArgs: string[],
  opts: { timeoutMs: number; workspaceRoot?: string; extraRoots?: string[] },
): Promise<CliCapture> {
  return new Promise((resolve) => {
    const { command, args, cwd } = cliSpawnSpec(home, subArgs);
    const env = { ...process.env };
    if (opts.workspaceRoot) {
      env.STARGATE_WORKSPACE_ROOT = opts.workspaceRoot;
    }
    if (opts.extraRoots && opts.extraRoots.length > 0) {
      env.STARGATE_EXTRA_ROOTS = formatExtraRootsCsv(opts.extraRoots);
    }
    const child = spawn(command, args, {
      cwd: opts.workspaceRoot ?? cwd,
      env,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill();
      resolve({ code: null, stdout, stderr, timedOut: true });
    }, opts.timeoutMs);

    child.stdout?.on('data', (buf: Buffer) => {
      stdout += buf.toString('utf8');
    });
    child.stderr?.on('data', (buf: Buffer) => {
      stderr += buf.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({
        code: null,
        stdout,
        stderr: `${stderr}\nspawn failed: ${err.message}`.trim(),
        timedOut: false,
      });
    });
    child.on('close', (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut: false });
    });
  });
}

async function runDoctorQuiet(home: string | null): Promise<{ ok: boolean; detail: string; full: string }> {
  const result = await runCliCapture(home, ['doctor'], { timeoutMs: DOCTOR_TIMEOUT_MS });
  const combined = (result.stdout || result.stderr).trim();
  if (result.timedOut) {
    return {
      ok: false,
      detail: `doctor timed out after ${DOCTOR_TIMEOUT_MS}ms`,
      full: combined || `timed out after ${DOCTOR_TIMEOUT_MS}ms`,
    };
  }
  const firstLine = combined.split(/\r?\n/).find((l) => l.trim().length > 0) ?? `exit ${result.code}`;
  return {
    ok: result.code === 0,
    detail: firstLine.slice(0, 200),
    full: combined || firstLine,
  };
}

function parseMountsField(raw: unknown): MountView[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  const mounts: MountView[] = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object') {
      continue;
    }
    const row = m as Record<string, unknown>;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const mountPath = typeof row.path === 'string' ? row.path.trim() : '';
    if (!id || !mountPath) {
      continue;
    }
    const excludePathPrefixes = Array.isArray(row.excludePathPrefixes)
      ? row.excludePathPrefixes
          .filter((x): x is string => typeof x === 'string')
          .map((p) => p.replace(/\\/g, '/'))
          .filter(Boolean)
      : undefined;
    mounts.push({
      id,
      path: mountPath.replace(/\\/g, '/'),
      ...(excludePathPrefixes?.length ? { excludePathPrefixes } : {}),
    });
  }
  return mounts.length ? mounts : undefined;
}

export function parseStatusRepos(
  statusJson: unknown,
  fallbackRoots: string[],
): IndexUnitView[] {
  const byRoot = new Map<string, IndexUnitView>();
  for (const root of fallbackRoots) {
    const resolved = path.resolve(root);
    const sqlite = indexPathFor(resolved);
    byRoot.set(normalizeRootKey(resolved), {
      root: resolved,
      indexSqlite: sqlite,
      present: fs.existsSync(sqlite),
    });
  }

  if (statusJson && typeof statusJson === 'object') {
    const repos = (statusJson as { repos?: unknown }).repos;
    if (Array.isArray(repos)) {
      for (const r of repos) {
        if (!r || typeof r !== 'object') {
          continue;
        }
        const row = r as Record<string, unknown>;
        const root = typeof row.path === 'string' ? row.path : null;
        if (!root) {
          continue;
        }
        const resolved = path.resolve(root);
        const key = normalizeRootKey(resolved);
        const sqlite = indexPathFor(resolved);
        const prev = byRoot.get(key);
        const mounts = parseMountsField(row.mounts) ?? prev?.mounts;
        byRoot.set(key, {
          root: prev?.root ?? resolved,
          indexSqlite: sqlite,
          present: fs.existsSync(sqlite),
          fileCount: typeof row.fileCount === 'number' ? row.fileCount : prev?.fileCount,
          artifactCount:
            typeof row.artifactCount === 'number' ? row.artifactCount : prev?.artifactCount,
          lexicalReady:
            typeof row.lexicalReady === 'boolean' ? row.lexicalReady : prev?.lexicalReady,
          ...(mounts ? { mounts } : {}),
        });
      }
    }
  }

  return [...byRoot.values()];
}

const ROLE_SORT: Record<IndexUnitRole, number> = {
  primary: 0,
  extra: 1,
  epic: 2,
  workspace: 3,
  other: 4,
};

/**
 * Tag index units with active-context / workspace roles and sort primary → extras → epic.
 * Does not invent membership: roles come only from active-context + workspace folders.
 */
export function annotateIndexUnits(
  units: IndexUnitView[],
  opts: {
    primaryRoot?: string;
    extraRoots?: string[];
    epicRoot?: string;
    workspaceFolders?: string[];
  },
): IndexUnitView[] {
  const primaryKey = opts.primaryRoot ? normalizeRootKey(opts.primaryRoot) : null;
  const epicKey = opts.epicRoot ? normalizeRootKey(opts.epicRoot) : null;
  const extraKeys = new Set((opts.extraRoots ?? []).map(normalizeRootKey));
  const workspaceKeys = new Set((opts.workspaceFolders ?? []).map(normalizeRootKey));

  const annotated = units.map((u) => {
    const key = normalizeRootKey(u.root);
    const roles: IndexUnitRole[] = [];
    if (primaryKey && key === primaryKey) {
      roles.push('primary');
    }
    if (extraKeys.has(key)) {
      roles.push('extra');
    }
    if (epicKey && key === epicKey) {
      roles.push('epic');
    }
    if (workspaceKeys.has(key) && !roles.includes('primary') && !roles.includes('extra') && !roles.includes('epic')) {
      roles.push('workspace');
    }
    if (roles.length === 0) {
      roles.push('other');
    }
    const inActiveContext = roles.some((r) => r === 'primary' || r === 'extra' || r === 'epic');
    return { ...u, roles, inActiveContext };
  });

  annotated.sort((a, b) => {
    const ra = Math.min(...(a.roles ?? ['other']).map((r) => ROLE_SORT[r]));
    const rb = Math.min(...(b.roles ?? ['other']).map((r) => ROLE_SORT[r]));
    if (ra !== rb) {
      return ra - rb;
    }
    return a.root.localeCompare(b.root);
  });
  return annotated;
}

function findTelemetryDb(roots: string[]): { path: string } | { missing: string[] } {
  const tried: string[] = [];
  for (const root of roots) {
    const p = telemetryPathFor(root);
    tried.push(p);
    if (fs.existsSync(p)) {
      return { path: p };
    }
  }
  return { missing: tried };
}

function aggregateResultBytes(events: unknown[]): { total: number | null; count: number } {
  let total = 0;
  let count = 0;
  for (const e of events) {
    if (!e || typeof e !== 'object') {
      continue;
    }
    const payload = (e as { payload?: unknown }).payload;
    if (!payload || typeof payload !== 'object') {
      continue;
    }
    const rb = (payload as { resultBytes?: unknown }).resultBytes;
    if (typeof rb === 'number' && Number.isFinite(rb)) {
      total += rb;
      count += 1;
    }
  }
  return count ? { total, count } : { total: null, count: 0 };
}

async function collectTelemetry(
  home: string | null,
  roots: string[],
  statusJson: unknown | null,
): Promise<TelemetryView> {
  const found = findTelemetryDb(roots);
  if ('missing' in found) {
    return {
      state: 'missing',
      pathsTried: found.missing,
      message: 'No telemetry yet',
    };
  }

  const workspaceForReport = path.dirname(path.dirname(found.path));
  const report = await runCliCapture(
    home,
    ['report', 'search', '--format', 'json', '--workspace', workspaceForReport, '--limit', '100'],
    { timeoutMs: CLI_TIMEOUT_MS, workspaceRoot: workspaceForReport },
  );

  let retrievalEventCount = 0;
  let avgDurationMs: number | null = null;
  let bySpecialist: Record<string, number> = {};
  let totalResultBytes: number | null = null;
  let note: string | undefined;

  if (report.timedOut) {
    note = `report search timed out after ${CLI_TIMEOUT_MS}ms`;
  } else if (report.stdout.trim()) {
    try {
      const parsed = JSON.parse(report.stdout) as {
        summary?: {
          eventCount?: number;
          avgDurationMs?: number | null;
          bySpecialist?: Record<string, number>;
        };
        events?: unknown[];
      };
      retrievalEventCount = parsed.summary?.eventCount ?? 0;
      avgDurationMs =
        typeof parsed.summary?.avgDurationMs === 'number' ? parsed.summary.avgDurationMs : null;
      bySpecialist = parsed.summary?.bySpecialist ?? {};
      const agg = aggregateResultBytes(Array.isArray(parsed.events) ? parsed.events : []);
      totalResultBytes = agg.total;
    } catch {
      note = 'Could not parse report search JSON; showing DB presence only';
    }
  } else if (report.stderr.trim()) {
    note = report.stderr.trim().slice(0, 240);
  }

  let eventCount = retrievalEventCount;
  let source: 'report-search' | 'status+report' = 'report-search';
  if (statusJson && typeof statusJson === 'object') {
    const tel = (statusJson as { telemetry?: { eventCount?: number } }).telemetry;
    if (typeof tel?.eventCount === 'number' && tel.eventCount > eventCount) {
      eventCount = tel.eventCount;
      source = 'status+report';
      note = note
        ? `${note}; status.telemetry.eventCount includes non-retrieval events`
        : 'status.telemetry.eventCount includes all event types; retrieval avg from report search';
    }
  }

  const approxTokensEstimate =
    totalResultBytes !== null && totalResultBytes > 0
      ? Math.round(totalResultBytes / 4)
      : null;

  return {
    state: 'present',
    path: found.path,
    eventCount,
    avgDurationMs,
    totalResultBytes,
    approxTokensEstimate,
    bySpecialist,
    retrievalEventCount,
    source,
    note:
      eventCount === 0 && retrievalEventCount === 0
        ? note ?? 'Telemetry DB present; no events recorded yet'
        : note,
  };
}

export async function collectEnvironment(workspaceFolders: string[]): Promise<EnvironmentSnapshot> {
  const home = resolveStargateHome();
  const cliNode = resolveCliNode();
  const mcpHits = findMcpRegistrations(workspaceFolders);
  const registered = mcpHits.length > 0;
  const activeContext = readActiveContextView();
  const roots = candidateRoots(
    workspaceFolders,
    activeContext?.primaryRoot,
    activeContext?.extraRoots ?? [],
    activeContext?.epicRoot,
  );

  let doctorOk: boolean | null = null;
  let doctorDetail = 'doctor not run';
  let doctorFull: string | null = null;
  if (home || canTryPathBinary()) {
    const doctor = await runDoctorQuiet(home);
    doctorOk = doctor.ok;
    doctorDetail = doctor.detail;
    doctorFull = doctor.full;
  } else {
    doctorOk = false;
    doctorDetail = 'StarGate home not found (set STARGATE_SDD_HOME or install stargate-sdd on PATH)';
    doctorFull = doctorDetail;
  }

  const statusRoot = activeContext?.primaryRoot ?? workspaceFolders[0] ?? home ?? process.cwd();
  const statusExtras = statusCompanionRoots(
    workspaceFolders,
    statusRoot,
    activeContext?.extraRoots ?? [],
  );
  let statusJson: unknown | null = null;
  let statusRaw: string | null = null;
  let statusError: string | null = null;
  const statusCap = await runCliCapture(home, ['status'], {
    timeoutMs: CLI_TIMEOUT_MS,
    workspaceRoot: statusRoot,
    extraRoots: statusExtras,
  });
  if (statusCap.timedOut) {
    statusError = `status timed out after ${CLI_TIMEOUT_MS}ms`;
  } else if (statusCap.stdout.trim()) {
    statusRaw = statusCap.stdout.trim();
    try {
      statusJson = JSON.parse(statusRaw);
    } catch {
      statusError = 'status returned non-JSON output';
      statusJson = null;
    }
  } else {
    statusError = (statusCap.stderr || `status exit ${statusCap.code}`).trim().slice(0, 240);
  }

  const indexUnits = enrichIndexUnitsWithExcludes(
    annotateIndexUnits(parseStatusRepos(statusJson, roots), {
      primaryRoot: activeContext?.primaryRoot,
      extraRoots: activeContext?.extraRoots,
      epicRoot: activeContext?.epicRoot,
      workspaceFolders,
    }),
  );
  const indexReady =
    indexUnits.length === 0 ? null : indexUnits.some((u) => u.present || u.lexicalReady === true);

  const telemetry = await collectTelemetry(home, roots, statusJson);

  const hasProjectReg = mcpHits.some((h) => h.scope === 'project');
  const hasGlobalReg = mcpHits.some((h) => h.scope === 'global');
  const missingActiveForGlobal = hasGlobalReg && !hasProjectReg && !activeContext;

  let traffic: Traffic;
  if (!registered || doctorOk === false) {
    traffic = 'red';
  } else if (doctorOk === true && (missingActiveForGlobal || indexReady === false)) {
    traffic = 'yellow';
  } else if (doctorOk === true) {
    traffic = 'green';
  } else {
    traffic = 'yellow';
  }

  return {
    traffic,
    registered,
    mcpHits,
    doctorOk,
    doctorDetail,
    doctorFull,
    home,
    cliNode,
    activeContext,
    indexUnits,
    statusJson,
    statusRaw,
    statusError,
    telemetry,
    tools: OPERATOR_TOOLS,
    resolvedAt: new Date().toISOString(),
  };
}

/** Lean health fields for status-bar (subset of environment). */
export function healthFromEnvironment(snap: EnvironmentSnapshot): {
  traffic: Traffic;
  registered: boolean;
  mcpHits: McpHit[];
  doctorOk: boolean | null;
  doctorDetail: string;
  activeContext: ActiveContextView | null;
  indexReady: boolean | null;
  home: string | null;
  resolvedAt: string;
} {
  const indexReady =
    snap.indexUnits.length === 0
      ? null
      : snap.indexUnits.some((u) => u.present || u.lexicalReady === true);
  return {
    traffic: snap.traffic,
    registered: snap.registered,
    mcpHits: snap.mcpHits,
    doctorOk: snap.doctorOk,
    doctorDetail: snap.doctorDetail,
    activeContext: snap.activeContext,
    indexReady,
    home: snap.home,
    resolvedAt: snap.resolvedAt,
  };
}

export function formatEnvironmentDump(snap: EnvironmentSnapshot): string {
  const lines: string[] = [
    `── StarGate Environment dump @ ${snap.resolvedAt} ──`,
    formatCliNodeHeader(snap.cliNode),
    '',
    '## Home',
    snap.home ?? '(not resolved — set STARGATE_SDD_HOME or install stargate-sdd on PATH)',
    '',
    '## Traffic',
    `${snap.traffic.toUpperCase()} (config/doctor/active-context — not “MCP Running”)`,
    '',
    '## MCP registration hits',
  ];
  if (snap.mcpHits.length === 0) {
    lines.push('(none)');
  } else {
    for (const hit of snap.mcpHits) {
      lines.push(`- ${hit.scope}: ${hit.path} (${hit.bagKey}.${MCP_SERVER_KEY})`);
    }
  }

  lines.push('', '## Active context');
  if (!snap.activeContext) {
    lines.push('(none)');
  } else {
    lines.push(`path: ${snap.activeContext.path}`);
    lines.push(JSON.stringify(snap.activeContext.raw ?? {
      epicRoot: snap.activeContext.epicRoot,
      primaryRoot: snap.activeContext.primaryRoot,
      extraRoots: snap.activeContext.extraRoots,
      activatedAt: snap.activeContext.activatedAt,
      source: snap.activeContext.source,
      codeProfile: snap.activeContext.codeProfile,
    }, null, 2));
  }

  lines.push('', '## Doctor');
  lines.push(`ok: ${snap.doctorOk === null ? 'n/a' : snap.doctorOk}`);
  lines.push(snap.doctorFull ?? snap.doctorDetail);

  lines.push('', '## Index units');
  if (snap.indexUnits.length === 0) {
    lines.push('(no workspace / primary roots)');
  } else {
    for (const u of snap.indexUnits) {
      lines.push(
        `- ${u.root}`,
        `  index: ${u.indexSqlite} (${u.present ? 'present' : 'missing'})`,
        `  fileCount=${u.fileCount ?? 'n/a'} artifactCount=${u.artifactCount ?? 'n/a'} lexicalReady=${u.lexicalReady ?? 'n/a'}`,
      );
      if (u.mounts?.length) {
        for (const m of u.mounts) {
          const excl = m.excludePathPrefixes?.length
            ? ` excludes=[${m.excludePathPrefixes.join(', ')}]`
            : '';
          lines.push(`  mount ${m.id}: ${m.path}${excl}`);
        }
      }
      for (const exclLine of formatUnitExcludesPlain(u)) {
        lines.push(exclLine);
      }
    }
    lines.push(formatIndexTotalsLine(snap.indexUnits));
  }

  lines.push('', '## Status JSON');
  if (snap.statusRaw) {
    lines.push(snap.statusRaw);
  } else {
    lines.push(snap.statusError ?? '(unavailable)');
    const abi = abiMismatchHint(snap.statusError, snap.cliNode);
    if (abi) {
      lines.push(abi);
    }
  }

  lines.push('', '## Telemetry');
  if (snap.telemetry.state === 'missing') {
    lines.push(snap.telemetry.message);
    lines.push(`tried: ${snap.telemetry.pathsTried.join(' | ') || '(no roots)'}`);
  } else {
    lines.push(`path: ${snap.telemetry.path}`);
    lines.push(`eventCount: ${snap.telemetry.eventCount}`);
    lines.push(`retrievalEventCount: ${snap.telemetry.retrievalEventCount}`);
    lines.push(`avgDurationMs: ${snap.telemetry.avgDurationMs ?? 'n/a'}`);
    lines.push(`totalResultBytes: ${snap.telemetry.totalResultBytes ?? 'n/a'}`);
    if (snap.telemetry.approxTokensEstimate !== null) {
      lines.push(
        `approxTokensEstimate: ${snap.telemetry.approxTokensEstimate} (estimate only = resultBytes/4)`,
      );
    }
    lines.push(`source: ${snap.telemetry.source}`);
    if (snap.telemetry.note) {
      lines.push(`note: ${snap.telemetry.note}`);
    }
    lines.push(`bySpecialist: ${JSON.stringify(snap.telemetry.bySpecialist)}`);
  }

  lines.push('', '── end dump ──');
  return lines.join('\n');
}
