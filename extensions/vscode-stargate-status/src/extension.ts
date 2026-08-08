import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { OPERATOR_TOOLS, findTool, type ToolCatalogEntry } from './tools-catalog';

const MCP_SERVER_KEY = 'stargate-sdd';
const REFRESH_MS = 45_000;
const DOCTOR_TIMEOUT_MS = 25_000;
const CLI_TIMEOUT_MS = 25_000;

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
  statusBar.command = 'stargate.showMenu';
  statusBar.tooltip = 'StarGate — refreshing…';
  statusBar.text = '⚫⚫⚫ SG · …';
  statusBar.show();

  context.subscriptions.push(
    statusBar,
    output,
    vscode.commands.registerCommand('stargate.showMenu', () => showStarGateMenu()),
    vscode.commands.registerCommand('stargate.runDoctor', () => runDoctorCommand()),
    vscode.commands.registerCommand('stargate.refreshStatus', () => refreshHealth()),
    vscode.commands.registerCommand('stargate.showTools', () => showToolsQuickPick()),
    vscode.commands.registerCommand('stargate.tool.discover', () => showToolHelp('stargate_discover')),
    vscode.commands.registerCommand('stargate.tool.index', () => showToolHelp('stargate_index')),
    vscode.commands.registerCommand('stargate.tool.search', () => showToolHelp('stargate_search')),
    vscode.commands.registerCommand('stargate.tool.grep', () => showToolHelp('stargate_grep')),
    vscode.commands.registerCommand('stargate.tool.neighbors', () => showToolHelp('stargate_neighbors')),
    vscode.commands.registerCommand('stargate.tool.status', () => showToolHelp('stargate_status')),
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
      statusBar.text = '⚫⚫🔴 SG · err';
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

/** Three-ball traffic light: active lit, others dimmed with black circle. */
function trafficLightGlyphs(traffic: Traffic): string {
  switch (traffic) {
    case 'green':
      return '🟢⚫⚫';
    case 'yellow':
      return '⚫🟡⚫';
    case 'red':
      return '⚫⚫🔴';
  }
}

function applyStatusBar(snap: HealthSnapshot): void {
  const short: Record<Traffic, string> = {
    green: 'OK',
    yellow: 'warn',
    red: 'err',
  };
  statusBar.text = `${trafficLightGlyphs(snap.traffic)} SG · ${short[snap.traffic]}`;
  statusBar.color = undefined;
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
  lines.push(`Checked: ${snap.resolvedAt}`, 'Click: StarGate menu (Doctor + tools)');
  return lines.join('\n');
}

type MenuPick = vscode.QuickPickItem & {
  action: 'doctor' | 'refresh' | 'tools' | 'tool';
  toolId?: string;
};

async function showStarGateMenu(): Promise<void> {
  const items: MenuPick[] = [
    {
      label: '$(heart) Run Doctor',
      description: 'CLI doctor → Output',
      action: 'doctor',
    },
    {
      label: '$(sync) Refresh Status',
      description: 'Re-probe health',
      action: 'refresh',
    },
    {
      label: '$(list-unordered) Show Tools',
      description: 'Browse six MCP tools',
      action: 'tools',
    },
    { label: '', kind: vscode.QuickPickItemKind.Separator, action: 'tools' },
    ...OPERATOR_TOOLS.map(
      (t): MenuPick => ({
        label: `$(${t.icon}) ${t.emoji} ${t.label}`,
        description: t.id,
        detail: t.description,
        action: 'tool',
        toolId: t.id,
      }),
    ),
  ];

  const picked = await vscode.window.showQuickPick(items, {
    title: 'StarGate',
    placeHolder: 'Doctor, tools, or refresh',
    matchOnDescription: true,
    matchOnDetail: true,
  });
  if (!picked || picked.kind === vscode.QuickPickItemKind.Separator) {
    return;
  }
  switch (picked.action) {
    case 'doctor':
      await runDoctorCommand();
      break;
    case 'refresh':
      await refreshHealth();
      break;
    case 'tools':
      await showToolsQuickPick();
      break;
    case 'tool':
      if (picked.toolId) {
        await showToolHelp(picked.toolId);
      }
      break;
  }
}

async function showToolsQuickPick(): Promise<void> {
  const items = OPERATOR_TOOLS.map((t) => ({
    label: `$(${t.icon}) ${t.emoji} ${t.label}`,
    description: t.id,
    detail: t.description,
    toolId: t.id,
  }));
  const picked = await vscode.window.showQuickPick(items, {
    title: 'StarGate MCP tools',
    placeHolder: 'Select a tool for description + copy-paste example',
    matchOnDescription: true,
    matchOnDetail: true,
  });
  if (!picked) {
    return;
  }
  await showToolHelp(picked.toolId);
}

async function showToolHelp(toolId: string): Promise<void> {
  const tool = findTool(toolId);
  if (!tool) {
    void vscode.window.showWarningMessage(`Unknown StarGate tool: ${toolId}`);
    return;
  }

  output.show(true);
  output.appendLine('');
  output.appendLine(`── ${tool.id} ──`);
  output.appendLine(tool.description);
  output.appendLine('');
  output.appendLine('This extension does not call Claude Code MCP. Use the example below in your MCP client.');
  output.appendLine('');
  output.appendLine('MCP example:');
  output.appendLine(tool.mcpExample);
  if (tool.cliExample) {
    output.appendLine('');
    output.appendLine('CLI equivalent:');
    output.appendLine(`  ${tool.cliExample}`);
  }
  output.appendLine('──');

  const actions: string[] = ['Copy MCP example'];
  if (tool.cliExample) {
    actions.push('Run via CLI');
  }
  const choice = await vscode.window.showInformationMessage(
    `${tool.emoji} ${tool.id}: ${tool.description}`,
    ...actions,
  );
  if (choice === 'Copy MCP example') {
    await vscode.env.clipboard.writeText(tool.mcpExample);
    void vscode.window.showInformationMessage('MCP example copied to clipboard');
  } else if (choice === 'Run via CLI' && tool.cliExample) {
    await runCliHelpCommand(tool);
  }
}

async function runCliHelpCommand(tool: ToolCatalogEntry): Promise<void> {
  const home = resolveStargateHome();
  const subcommand = tool.cliExample?.replace(/^stargate-sdd\s+/, '').trim();
  if (!subcommand) {
    return;
  }
  const { command, args, cwd } = cliSpawnSpec(home, subcommand.split(/\s+/));
  output.show(true);
  output.appendLine('');
  output.appendLine(`── StarGate CLI ${subcommand} @ ${new Date().toISOString()} ──`);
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
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill();
      output.appendLine(`── timed out after ${CLI_TIMEOUT_MS}ms ──`);
      resolve();
    }, CLI_TIMEOUT_MS);

    child.stdout?.on('data', (buf: Buffer) => {
      output.append(buf.toString('utf8'));
    });
    child.stderr?.on('data', (buf: Buffer) => {
      output.append(buf.toString('utf8'));
    });
    child.on('error', (err) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      output.appendLine(`spawn error: ${err.message}`);
      void vscode.window.showErrorMessage(`StarGate CLI failed: ${err.message}`);
      resolve();
    });
    child.on('close', (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      output.appendLine(`── exit ${code ?? '?'} ──`);
      resolve();
    });
  });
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

function canUsePathBinary(): boolean {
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
  return cliSpawnSpec(home, ['doctor']);
}

function cliSpawnSpec(
  home: string | null,
  subArgs: string[],
): { command: string; args: string[]; cwd?: string } {
  if (home) {
    const mainJs = path.join(home, 'dist', 'adapters', 'cli', 'main.js');
    return { command: process.execPath, args: [mainJs, ...subArgs], cwd: home };
  }
  if (process.platform === 'win32') {
    return { command: 'cmd.exe', args: ['/c', 'stargate-sdd', ...subArgs] };
  }
  return { command: 'stargate-sdd', args: subArgs };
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
        void vscode.window.showWarningMessage(
          `StarGate doctor: issues (exit ${code ?? '?'}) — see Output → StarGate`,
        );
      }
      void refreshHealth();
      resolve();
    });
  });
}
