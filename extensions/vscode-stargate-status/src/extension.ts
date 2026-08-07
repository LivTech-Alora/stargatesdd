import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';

const MCP_SERVER_KEY = 'stargate-sdd';
const REFRESH_MS = 45_000;
const DOCTOR_TIMEOUT_MS = 25_000;

type Traffic = 'green' | 'yellow' | 'red';

type McpHit = {
  scope: 'project' | 'global';
  path: string;
  bagKey: 'servers' | 'mcpServers';
};

type ActiveContextSummary = {
  path: string;
  primaryRoot: string;
  epicRoot: string;
  activatedAt: string;
  ageLabel: string;
};

type HealthSnapshot = {
  traffic: Traffic;
  registered: boolean;
  mcpHits: McpHit[];
  doctorOk: boolean | null;
  doctorDetail: string;
  activeContext: ActiveContextSummary | null;
  indexReady: boolean | null;
  home: string | null;
  resolvedAt: string;
};

let statusBar: vscode.StatusBarItem;
let output: vscode.OutputChannel;
let refreshTimer: ReturnType<typeof setInterval> | undefined;
let refreshInFlight: Promise<void> | null = null;

export function activate(context: vscode.ExtensionContext): void {
  output = vscode.window.createOutputChannel('StarGate');
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = 'stargate.runDoctor';
  statusBar.tooltip = 'StarGate — refreshing…';
  statusBar.text = '$(sync~spin) SG · …';
  statusBar.show();

  context.subscriptions.push(
    statusBar,
    output,
    vscode.commands.registerCommand('stargate.runDoctor', () => runDoctorCommand()),
    vscode.commands.registerCommand('stargate.refreshStatus', () => refreshHealth()),
  );

  void refreshHealth();
  refreshTimer = setInterval(() => {
    void refreshHealth();
  }, REFRESH_MS);
}

export function deactivate(): void {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = undefined;
  }
}

async function refreshHealth(): Promise<void> {
  if (refreshInFlight) {
    return refreshInFlight;
  }
  refreshInFlight = (async () => {
    try {
      const snap = await collectHealth();
      applyStatusBar(snap);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      statusBar.text = '$(error) SG · err';
      statusBar.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
      statusBar.tooltip = `StarGate health check failed: ${message}\nNever claims MCP is running in Claude Code.`;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

async function collectHealth(): Promise<HealthSnapshot> {
  const home = resolveStargateHome();
  const workspaceFolders = vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath) ?? [];
  const mcpHits = findMcpRegistrations(workspaceFolders);
  const registered = mcpHits.length > 0;
  const activeContext = readActiveContextSummary();
  const indexReady = probeIndexReady(workspaceFolders, activeContext?.primaryRoot);

  let doctorOk: boolean | null = null;
  let doctorDetail = 'doctor not run';
  if (home || canUsePathBinary()) {
    const result = await runDoctorQuiet(home);
    doctorOk = result.ok;
    doctorDetail = result.detail;
  } else {
    doctorOk = false;
    doctorDetail = 'StarGate home not found (set STARGATE_SDD_HOME or install stargate-sdd on PATH)';
  }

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
    activeContext,
    indexReady,
    home,
    resolvedAt: new Date().toISOString(),
  };
}

function applyStatusBar(snap: HealthSnapshot): void {
  const labels: Record<Traffic, string> = {
    green: '$(check) SG · OK',
    yellow: '$(warning) SG · warn',
    red: '$(error) SG · err',
  };
  statusBar.text = labels[snap.traffic];
  statusBar.backgroundColor =
    snap.traffic === 'red'
      ? new vscode.ThemeColor('statusBarItem.errorBackground')
      : snap.traffic === 'yellow'
        ? new vscode.ThemeColor('statusBarItem.warningBackground')
        : undefined;
  statusBar.tooltip = buildHover(snap);
}

function buildHover(snap: HealthSnapshot): string {
  const lines: string[] = [
    'StarGate health (config / doctor / active-context — not “MCP Running”)',
    `Status: ${snap.traffic.toUpperCase()}`,
    `MCP registered: ${snap.registered ? 'yes' : 'no'}`,
  ];
  if (snap.mcpHits.length > 0) {
    for (const hit of snap.mcpHits) {
      lines.push(`  • ${hit.scope}: ${hit.path} (${hit.bagKey}.${MCP_SERVER_KEY})`);
    }
  }
  lines.push(`Doctor: ${snap.doctorOk === null ? 'n/a' : snap.doctorOk ? 'OK' : 'FAIL'} — ${snap.doctorDetail}`);
  if (snap.activeContext) {
    lines.push(
      `Active context: ${snap.activeContext.primaryRoot}`,
      `  epic: ${snap.activeContext.epicRoot}`,
      `  activated: ${snap.activeContext.activatedAt} (${snap.activeContext.ageLabel})`,
    );
  } else {
    lines.push('Active context: (none)');
  }
  if (snap.indexReady !== null) {
    lines.push(`Index sqlite: ${snap.indexReady ? 'present' : 'missing'}`);
  }
  if (snap.home) {
    lines.push(`Home: ${snap.home}`);
  }
  lines.push(`Checked: ${snap.resolvedAt}`, 'Click: Run Doctor');
  return lines.join('\n');
}

function findMcpRegistrations(workspaceFolders: string[]): McpHit[] {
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

  // User-profile VS Code MCP (Windows: %APPDATA%\Code\User\mcp.json)
  tryFile(userVscodeMcpPath(), 'global', 'servers');
  tryFile(path.join(os.homedir(), '.cursor', 'mcp.json'), 'global', 'mcpServers');

  return hits;
}

function userVscodeMcpPath(): string {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Code', 'User', 'mcp.json');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Code', 'User', 'mcp.json');
  }
  return path.join(os.homedir(), '.config', 'Code', 'User', 'mcp.json');
}

function hasStargateEntry(filePath: string, bagKey: 'servers' | 'mcpServers'): boolean {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    // Strip // and /* */ comments often present in host mcp.json files
    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const doc = JSON.parse(stripped) as Record<string, unknown>;
    const bag = doc[bagKey];
    if (!bag || typeof bag !== 'object' || Array.isArray(bag)) {
      // VS Code global sometimes uses flat add-mcp shape; also accept top-level key
      return MCP_SERVER_KEY in doc;
    }
    return MCP_SERVER_KEY in (bag as Record<string, unknown>);
  } catch {
    return false;
  }
}

function readActiveContextSummary(): ActiveContextSummary | null {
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
    const activatedAt =
      typeof raw.activatedAt === 'string' ? raw.activatedAt : new Date(0).toISOString();
    return {
      path: filePath,
      primaryRoot,
      epicRoot,
      activatedAt,
      ageLabel: formatAge(activatedAt),
    };
  } catch {
    return null;
  }
}

function formatAge(iso: string): string {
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

function probeIndexReady(workspaceFolders: string[], primaryRoot: string | undefined): boolean | null {
  const candidates = [...workspaceFolders];
  if (primaryRoot) {
    candidates.push(primaryRoot);
  }
  if (candidates.length === 0) {
    return null;
  }
  for (const root of candidates) {
    const sqlite = path.join(root, '.StarGate-SDD', 'index.sqlite');
    if (fs.existsSync(sqlite)) {
      return true;
    }
  }
  return false;
}

function resolveStargateHome(): string | null {
  const envHome = process.env.STARGATE_SDD_HOME?.trim();
  const probes = [
    envHome,
    'C:/Repo/StarGate-SDD',
    'C:/Repo/stargatesdd',
    path.resolve(__dirname, '..', '..', '..'), // extensions/vscode-stargate-status/out → repo root
  ].filter((p): p is string => Boolean(p));

  for (const candidate of probes) {
    const mainJs = path.join(candidate, 'dist', 'adapters', 'cli', 'main.js');
    if (fs.existsSync(mainJs)) {
      return path.resolve(candidate);
    }
  }
  return null;
}

function canUsePathBinary(): boolean {
  // Optimistic: spawn will fail loudly if missing
  return true;
}

type DoctorQuietResult = { ok: boolean; detail: string };

function runDoctorQuiet(home: string | null): Promise<DoctorQuietResult> {
  return new Promise((resolve) => {
    const { command, args, cwd } = doctorSpawnSpec(home);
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
      resolve({ ok: false, detail: `doctor timed out after ${DOCTOR_TIMEOUT_MS}ms` });
    }, DOCTOR_TIMEOUT_MS);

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
      resolve({ ok: false, detail: `spawn failed: ${err.message}` });
    });
    child.on('close', (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      const combined = (stdout || stderr).trim();
      const firstLine = combined.split(/\r?\n/).find((l) => l.trim().length > 0) ?? `exit ${code}`;
      resolve({ ok: code === 0, detail: firstLine.slice(0, 200) });
    });
  });
}

function doctorSpawnSpec(home: string | null): { command: string; args: string[]; cwd?: string } {
  if (home) {
    const mainJs = path.join(home, 'dist', 'adapters', 'cli', 'main.js');
    return { command: process.execPath, args: [mainJs, 'doctor'], cwd: home };
  }
  // Fall back to PATH binary
  if (process.platform === 'win32') {
    return { command: 'cmd.exe', args: ['/c', 'stargate-sdd', 'doctor'] };
  }
  return { command: 'stargate-sdd', args: ['doctor'] };
}

async function runDoctorCommand(): Promise<void> {
  const home = resolveStargateHome();
  const { command, args, cwd } = doctorSpawnSpec(home);
  output.show(true);
  output.appendLine('');
  output.appendLine(`── StarGate doctor @ ${new Date().toISOString()} ──`);
  output.appendLine(`$ ${command} ${args.join(' ')}`);
  if (home) {
    output.appendLine(`home: ${home}`);
  }

  await new Promise<void>((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      windowsHide: true,
    });
    child.stdout?.on('data', (buf: Buffer) => {
      output.append(buf.toString('utf8'));
    });
    child.stderr?.on('data', (buf: Buffer) => {
      output.append(buf.toString('utf8'));
    });
    child.on('error', (err) => {
      output.appendLine(`spawn error: ${err.message}`);
      vscode.window.showErrorMessage(`StarGate doctor failed to start: ${err.message}`);
      resolve();
    });
    child.on('close', (code) => {
      output.appendLine(`── exit ${code ?? '?'} ──`);
      if (code === 0) {
        void vscode.window.showInformationMessage('StarGate doctor: OK');
      } else {
        void vscode.window.showWarningMessage(`StarGate doctor: issues (exit ${code ?? '?'}) — see Output → StarGate`);
      }
      void refreshHealth();
      resolve();
    });
  });
}
