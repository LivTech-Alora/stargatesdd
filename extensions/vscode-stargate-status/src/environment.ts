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

/**
 * `user` = supported user-level registration (ADR-0057).
 * `legacy-project` = project-scope entry that `setup` removes.
 */
export type McpHit = {
  scope: 'user' | 'legacy-project';
  path: string;
  bagKey: 'servers' | 'mcpServers';
};

/** Command operators run to install StarGate and remove legacy project-scope MCP entries. */
export const SETUP_COMMAND = 'npx github:LivTech-Alora/stargatesdd setup';

/** `status.roots` from the CLI: how index roots were derived from location. */
export type RootsResolutionView = {
  /** `discovery_config` | `mcp_roots` | `tool` | `cwd_git` | `cwd`. */
  tier: string;
  anchor: string;
  discoveryPath?: string;
  reason: string;
};

/** One `stargate-sdd status` run with `cwd` = a VS Code workspace folder. */
export type FolderStatusView = {
  folder: string;
  workspaceRoot: string | null;
  roots: RootsResolutionView | null;
  /** Unit roots returned by this run (resolved paths). */
  unitRoots: string[];
  statusJson: unknown | null;
  statusRaw: string | null;
  statusError: string | null;
};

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
  /** True when at least one per-folder status run returned this unit. */
  inScope?: boolean;
  /** Workspace folders whose status run returned this unit. */
  scopeFolders?: string[];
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
  /** One status run per VS Code workspace folder (cwd = folder). */
  folderStatuses: FolderStatusView[];
  indexUnits: IndexUnitView[];
  telemetry: TelemetryView;
  tools: readonly ToolCatalogEntry[];
  resolvedAt: string;
};

export type CliSpawnSpec = { command: string; args: string[]; cwd?: string };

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

/** User-level install junction written by `stargate-sdd setup` (ADR-0057). */
export function stargateAppCurrentDir(): string {
  return path.join(os.homedir(), '.stargate', 'app', 'current');
}

/** `~/.stargate/app/current` when installed; otherwise null (use `stargate-sdd` on PATH). */
export function resolveStargateHome(): string | null {
  const current = stargateAppCurrentDir();
  if (fs.existsSync(path.join(current, 'dist', 'adapters', 'cli', 'main.js'))) {
    return current;
  }
  return null;
}

/**
 * Spawn spec for the CLI. `cwd` decides which index roots the CLI resolves
 * (discovery.json walk-up, then git toplevel, then cwd), so pass the target folder.
 */
export function cliSpawnSpec(
  home: string | null,
  subArgs: string[],
  cwd?: string,
): CliSpawnSpec {
  const workCwd = cwd ?? home ?? undefined;
  if (home) {
    const mainJs = path.join(home, 'dist', 'adapters', 'cli', 'main.js');
    const node = resolveCliNode();
    if (node) {
      return { command: node.path, args: [mainJs, ...subArgs], cwd: workCwd };
    }
    // No real Node found — do not fall back to Electron execPath (ABI crash).
    if (process.platform === 'win32') {
      return { command: 'cmd.exe', args: ['/c', 'node', mainJs, ...subArgs], cwd: workCwd };
    }
    return { command: 'node', args: [mainJs, ...subArgs], cwd: workCwd };
  }
  if (process.platform === 'win32') {
    return { command: 'cmd.exe', args: ['/c', 'stargate-sdd', ...subArgs], cwd: workCwd };
  }
  return { command: 'stargate-sdd', args: subArgs, cwd: workCwd };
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

  const tryFile = (filePath: string, scope: McpHit['scope'], bagKey: 'servers' | 'mcpServers') => {
    if (seen.has(filePath) || !fs.existsSync(filePath)) {
      return;
    }
    seen.add(filePath);
    if (hasStargateEntry(filePath, bagKey)) {
      hits.push({ scope, path: filePath, bagKey });
    }
  };

  tryFile(path.join(os.homedir(), '.claude.json'), 'user', 'mcpServers');
  tryFile(userVscodeMcpPath(), 'user', 'servers');
  tryFile(path.join(os.homedir(), '.cursor', 'mcp.json'), 'user', 'mcpServers');

  for (const root of workspaceFolders) {
    tryFile(path.join(root, '.mcp.json'), 'legacy-project', 'mcpServers');
    tryFile(path.join(root, '.vscode', 'mcp.json'), 'legacy-project', 'servers');
    tryFile(path.join(root, '.cursor', 'mcp.json'), 'legacy-project', 'mcpServers');
  }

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

/**
 * Dedupe roots for index-unit probes: workspace folders plus status `workspaceRoot`s.
 */
export function candidateRoots(workspaceFolders: string[], resolvedRoots: string[] = []): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of [...workspaceFolders, ...resolvedRoots]) {
    if (!r || !String(r).trim()) {
      continue;
    }
    const resolved = path.resolve(r);
    const key = normalizeRootKey(resolved);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(resolved);
    }
  }
  return out;
}

/** Read `status.roots` (tier / anchor / reason) from CLI status JSON. */
export function parseStatusRoots(statusJson: unknown): RootsResolutionView | null {
  if (!statusJson || typeof statusJson !== 'object') {
    return null;
  }
  const raw = (statusJson as { roots?: unknown }).roots;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const row = raw as Record<string, unknown>;
  const tier = typeof row.tier === 'string' ? row.tier : '';
  if (!tier) {
    return null;
  }
  return {
    tier,
    anchor: typeof row.anchor === 'string' ? row.anchor : '',
    ...(typeof row.discoveryPath === 'string' && row.discoveryPath
      ? { discoveryPath: row.discoveryPath }
      : {}),
    reason: typeof row.reason === 'string' ? row.reason : '',
  };
}

/** Build the per-folder view of one status run (pure; no fs). */
export function folderStatusFromJson(
  folder: string,
  statusJson: unknown | null,
  statusRaw: string | null,
  statusError: string | null,
): FolderStatusView {
  let workspaceRoot: string | null = null;
  const unitRoots: string[] = [];
  if (statusJson && typeof statusJson === 'object') {
    const ws = (statusJson as { workspaceRoot?: unknown }).workspaceRoot;
    workspaceRoot = typeof ws === 'string' && ws.trim() ? path.resolve(ws) : null;
    const repos = (statusJson as { repos?: unknown }).repos;
    if (Array.isArray(repos)) {
      for (const r of repos) {
        const p = r && typeof r === 'object' ? (r as { path?: unknown }).path : undefined;
        if (typeof p === 'string' && p.trim()) {
          unitRoots.push(path.resolve(p));
        }
      }
    }
  }
  return {
    folder: path.resolve(folder),
    workspaceRoot,
    roots: parseStatusRoots(statusJson),
    unitRoots,
    statusJson,
    statusRaw,
    statusError,
  };
}

/** One-line label for a folder's roots resolution (panel, report, hover). */
export function formatRootsLine(view: FolderStatusView): string {
  if (!view.roots) {
    return view.statusError ? `status failed: ${view.statusError}` : 'roots not reported by status';
  }
  const reason = view.roots.reason ? ` — ${view.roots.reason}` : '';
  return `tier ${view.roots.tier}${reason}`;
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
  opts: { timeoutMs: number; cwd?: string },
): Promise<CliCapture> {
  return new Promise((resolve) => {
    const { command, args, cwd } = cliSpawnSpec(home, subArgs, opts.cwd);
    const child = spawn(command, args, {
      cwd,
      env: process.env,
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

async function runDoctorQuiet(
  home: string | null,
  cwd: string | undefined,
): Promise<{ ok: boolean; detail: string; full: string }> {
  const result = await runCliCapture(home, ['doctor'], { timeoutMs: DOCTOR_TIMEOUT_MS, cwd });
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

/**
 * Mark units returned by a per-folder status run as in scope (with the folders
 * that returned them) and sort in-scope units first. Membership comes only from
 * status output — never invented.
 */
export function annotateIndexUnits(
  units: IndexUnitView[],
  folderStatuses: FolderStatusView[],
): IndexUnitView[] {
  const foldersByUnit = new Map<string, string[]>();
  for (const view of folderStatuses) {
    for (const root of view.unitRoots) {
      const key = normalizeRootKey(root);
      const list = foldersByUnit.get(key) ?? [];
      if (!list.some((f) => normalizeRootKey(f) === normalizeRootKey(view.folder))) {
        list.push(view.folder);
      }
      foldersByUnit.set(key, list);
    }
  }

  const annotated = units.map((u) => {
    const scopeFolders = foldersByUnit.get(normalizeRootKey(u.root)) ?? [];
    return { ...u, inScope: scopeFolders.length > 0, scopeFolders };
  });

  annotated.sort((a, b) => {
    if (a.inScope !== b.inScope) {
      return a.inScope ? -1 : 1;
    }
    return a.root.localeCompare(b.root);
  });
  return annotated;
}

/** Telemetry lives under each folder's resolved `workspaceRoot` (folder when status failed). */
export function telemetryRoots(folderStatuses: FolderStatusView[]): string[] {
  return candidateRoots(
    [],
    folderStatuses.map((v) => v.workspaceRoot ?? v.folder),
  );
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
  folderStatuses: FolderStatusView[],
): Promise<TelemetryView> {
  const found = findTelemetryDb(telemetryRoots(folderStatuses));
  if ('missing' in found) {
    return {
      state: 'missing',
      pathsTried: found.missing,
      message: 'No telemetry yet',
    };
  }

  const workspaceForReport = path.dirname(path.dirname(found.path));
  const reportKey = normalizeRootKey(workspaceForReport);
  const statusJson =
    folderStatuses.find(
      (v) => normalizeRootKey(v.workspaceRoot ?? v.folder) === reportKey,
    )?.statusJson ?? null;
  const report = await runCliCapture(
    home,
    ['report', 'search', '--format', 'json', '--workspace', workspaceForReport, '--limit', '100'],
    { timeoutMs: CLI_TIMEOUT_MS, cwd: workspaceForReport },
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

async function runFolderStatus(home: string | null, folder: string): Promise<FolderStatusView> {
  let statusJson: unknown | null = null;
  let statusRaw: string | null = null;
  let statusError: string | null = null;
  const statusCap = await runCliCapture(home, ['status'], { timeoutMs: CLI_TIMEOUT_MS, cwd: folder });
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
  return folderStatusFromJson(folder, statusJson, statusRaw, statusError);
}

/** Merge repos from every per-folder status run; folders with no units fall back to a probe. */
export function mergeFolderUnits(folderStatuses: FolderStatusView[]): IndexUnitView[] {
  const byRoot = new Map<string, IndexUnitView>();
  for (const view of folderStatuses) {
    const fallback = view.unitRoots.length === 0 ? [view.folder] : [];
    for (const u of parseStatusRepos(view.statusJson, fallback)) {
      const key = normalizeRootKey(u.root);
      const prev = byRoot.get(key);
      byRoot.set(key, prev ? { ...prev, ...definedOnly(u), root: prev.root } : u);
    }
  }
  return [...byRoot.values()];
}

function definedOnly(u: IndexUnitView): Partial<IndexUnitView> {
  return Object.fromEntries(
    Object.entries(u).filter(([, v]) => v !== undefined),
  ) as Partial<IndexUnitView>;
}

export async function collectEnvironment(workspaceFolders: string[]): Promise<EnvironmentSnapshot> {
  const home = resolveStargateHome();
  const cliNode = resolveCliNode();
  const mcpHits = findMcpRegistrations(workspaceFolders);
  const registered = mcpHits.some((h) => h.scope === 'user');
  const hasLegacyProjectReg = mcpHits.some((h) => h.scope === 'legacy-project');

  const doctor = await runDoctorQuiet(home, workspaceFolders[0]);
  const doctorOk: boolean | null = doctor.ok;
  const doctorDetail = doctor.detail;
  const doctorFull: string | null = doctor.full;

  const folderStatuses: FolderStatusView[] = [];
  for (const folder of candidateRoots(workspaceFolders)) {
    folderStatuses.push(await runFolderStatus(home, folder));
  }

  const indexUnits = enrichIndexUnitsWithExcludes(
    annotateIndexUnits(mergeFolderUnits(folderStatuses), folderStatuses),
  );
  const indexReady =
    indexUnits.length === 0 ? null : indexUnits.some((u) => u.present || u.lexicalReady === true);
  // The MCP server refuses tier `cwd` (no git, no discovery.json) with `no_workspace_root`.
  const unresolvedFolder = folderStatuses.some((v) => v.roots?.tier === 'cwd');

  const telemetry = await collectTelemetry(home, folderStatuses);

  let traffic: Traffic;
  if (!registered || doctorOk === false) {
    traffic = 'red';
  } else if (hasLegacyProjectReg || unresolvedFolder || indexReady === false) {
    traffic = 'yellow';
  } else {
    traffic = 'green';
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
    folderStatuses,
    indexUnits,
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
  folderStatuses: FolderStatusView[];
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
    folderStatuses: snap.folderStatuses,
    indexReady,
    home: snap.home,
    resolvedAt: snap.resolvedAt,
  };
}

/** Label for an MCP hit; legacy project entries carry the removal hint. */
export function formatMcpHitLabel(hit: McpHit): string {
  return hit.scope === 'user'
    ? `user: ${hit.path} (${hit.bagKey}.${MCP_SERVER_KEY})`
    : `legacy project: ${hit.path} (${hit.bagKey}.${MCP_SERVER_KEY}) — run \`${SETUP_COMMAND}\` to remove`;
}

/** Plain-text "Index roots" lines: one block per workspace folder. */
export function formatIndexRootsPlain(folderStatuses: FolderStatusView[]): string[] {
  if (folderStatuses.length === 0) {
    return ['(no workspace folders)'];
  }
  const lines: string[] = [];
  for (const view of folderStatuses) {
    lines.push(`- ${view.folder}: ${formatRootsLine(view)}`);
    if (view.roots) {
      lines.push(`  anchor: ${view.roots.anchor || '(n/a)'}`);
      if (view.roots.discoveryPath) {
        lines.push(`  discovery: ${view.roots.discoveryPath}`);
      }
    }
    if (view.workspaceRoot) {
      lines.push(`  workspaceRoot: ${view.workspaceRoot}`);
    }
    lines.push(
      `  units: ${view.unitRoots.length ? view.unitRoots.join(', ') : '(none returned)'}`,
    );
  }
  return lines;
}

export function formatEnvironmentDump(snap: EnvironmentSnapshot): string {
  const lines: string[] = [
    `── StarGate Environment dump @ ${snap.resolvedAt} ──`,
    formatCliNodeHeader(snap.cliNode),
    '',
    '## Home',
    snap.home ?? `(not resolved — ${stargateAppCurrentDir()} missing; using stargate-sdd on PATH)`,
    '',
    '## Traffic',
    `${snap.traffic.toUpperCase()} (config/doctor/index roots — not “MCP Running”)`,
    '',
    '## MCP registration hits',
  ];
  if (snap.mcpHits.length === 0) {
    lines.push(`(none — run ${SETUP_COMMAND})`);
  } else {
    for (const hit of snap.mcpHits) {
      lines.push(`- ${formatMcpHitLabel(hit)}`);
    }
  }

  lines.push('', '## Index roots (status per workspace folder, cwd = folder)');
  lines.push(...formatIndexRootsPlain(snap.folderStatuses));

  lines.push('', '## Doctor');
  lines.push(`ok: ${snap.doctorOk === null ? 'n/a' : snap.doctorOk}`);
  lines.push(snap.doctorFull ?? snap.doctorDetail);

  lines.push('', '## Index units');
  if (snap.indexUnits.length === 0) {
    lines.push('(no workspace folders)');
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
  if (snap.folderStatuses.length === 0) {
    lines.push('(no workspace folders)');
  }
  for (const view of snap.folderStatuses) {
    lines.push(`### ${view.folder}`);
    if (view.statusRaw) {
      lines.push(view.statusRaw);
    } else {
      lines.push(view.statusError ?? '(unavailable)');
      const abi = abiMismatchHint(view.statusError, snap.cliNode);
      if (abi) {
        lines.push(abi);
      }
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
