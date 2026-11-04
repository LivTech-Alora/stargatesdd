import * as vscode from 'vscode';
import { spawn } from 'node:child_process';
import {
  CLI_TIMEOUT_MS,
  collectEnvironment,
  formatEnvironmentDump,
  formatCliNodeHeader,
  healthFromEnvironment,
  resolveStargateHome,
  resolveCliNode,
  cliSpawnSpec,
  formatMcpHitLabel,
  formatRootsLine,
  type EnvironmentSnapshot,
  type FolderStatusView,
  type McpHit,
  type Traffic,
} from './environment';
import { buildPlainTextReport, renderEnvironmentHtml } from './environment-panel';
import { OPERATOR_TOOLS, findTool, type ToolCatalogEntry } from './tools-catalog';
import {
  indexSelectedUnitsViaCli,
  manageExcludesViaCli,
  manageMountsHonest,
  openDiscoveryConfig,
  openProductSetupTerminal,
} from './manage-actions';

const REFRESH_MS = 45_000;

type HealthSnapshot = {
  traffic: Traffic;
  registered: boolean;
  mcpHits: McpHit[];
  doctorOk: boolean | null;
  doctorDetail: string;
  folderStatuses: FolderStatusView[];
  indexReady: boolean | null;
  home: string | null;
  resolvedAt: string;
};

let statusBar: vscode.StatusBarItem;
let output: vscode.OutputChannel;
let refreshTimer: ReturnType<typeof setInterval> | undefined;
let refreshInFlight: Promise<void> | null = null;
let lastEnvironment: EnvironmentSnapshot | null = null;
let environmentPanel: vscode.WebviewPanel | undefined;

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
    vscode.commands.registerCommand('stargate.openEnvironment', () => openEnvironmentPanel()),
    vscode.commands.registerCommand('stargate.dumpEnvironment', () => dumpEnvironment()),
    vscode.commands.registerCommand('stargate.copyEnvironmentReport', () => copyEnvironmentReport()),
    vscode.commands.registerCommand('stargate.indexSelectedUnits', () =>
      runManage(async () => {
        const snap = await ensureEnvironment(true);
        return indexSelectedUnitsViaCli(output, snap);
      }),
    ),
    vscode.commands.registerCommand('stargate.openProductSetup', () => openProductSetupTerminal(lastEnvironment)),
    vscode.commands.registerCommand('stargate.manageMounts', () =>
      runManage(async () => {
        const snap = await ensureEnvironment(true);
        await manageMountsHonest(output, snap);
        return true;
      }),
    ),
    vscode.commands.registerCommand('stargate.manageExcludes', () =>
      runManage(async () => {
        const snap = await ensureEnvironment(true);
        await manageExcludesViaCli(output, snap);
        return true;
      }),
    ),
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

async function runManage(fn: () => Promise<boolean | void>): Promise<void> {
  try {
    await fn();
  } finally {
    await refreshHealth();
  }
}

function workspaceFolders(): string[] {
  return vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath) ?? [];
}

async function refreshHealth(): Promise<void> {
  if (refreshInFlight) {
    return refreshInFlight;
  }
  refreshInFlight = (async () => {
    try {
      const env = await collectEnvironment(workspaceFolders());
      lastEnvironment = env;
      applyStatusBar(healthFromEnvironment(env));
      if (environmentPanel) {
        environmentPanel.webview.html = renderEnvironmentHtml(env);
      }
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

async function ensureEnvironment(force = false): Promise<EnvironmentSnapshot> {
  if (!force && lastEnvironment) {
    return lastEnvironment;
  }
  await refreshHealth();
  if (!lastEnvironment) {
    throw new Error('Failed to collect StarGate environment');
  }
  return lastEnvironment;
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
    'StarGate health (config / doctor / index roots — not “MCP Running”)',
    `Status: ${snap.traffic.toUpperCase()}`,
    `MCP registered: ${snap.registered ? 'yes' : 'no'}`,
  ];
  if (snap.mcpHits.length > 0) {
    for (const hit of snap.mcpHits) {
      lines.push(`  • ${formatMcpHitLabel(hit)}`);
    }
  }
  lines.push(`Doctor: ${snap.doctorOk === null ? 'n/a' : snap.doctorOk ? 'OK' : 'FAIL'} — ${snap.doctorDetail}`);
  if (snap.folderStatuses.length === 0) {
    lines.push('Index roots: (no workspace folders)');
  } else {
    lines.push('Index roots:');
    for (const view of snap.folderStatuses) {
      lines.push(`  • ${view.folder}: ${formatRootsLine(view)} (${view.unitRoots.length} unit(s))`);
    }
  }
  if (snap.indexReady !== null) {
    lines.push(`Index sqlite: ${snap.indexReady ? 'present' : 'missing'}`);
  }
  if (snap.home) {
    lines.push(`Home: ${snap.home}`);
  }
  lines.push(`Checked: ${snap.resolvedAt}`, 'Click: StarGate menu (Environment + Doctor + tools)');
  return lines.join('\n');
}

type MenuPick = vscode.QuickPickItem & {
  action:
    | 'environment'
    | 'dump'
    | 'copy'
    | 'doctor'
    | 'refresh'
    | 'tools'
    | 'tool'
    | 'openDiscovery'
    | 'indexUnits'
    | 'openSetup'
    | 'manageMounts'
    | 'manageExcludes';
  toolId?: string;
};

async function showStarGateMenu(): Promise<void> {
  const items: MenuPick[] = [
    {
      label: '$(window) Open Environment Panel',
      description: 'Explained config + manage indexing + honest metrics',
      action: 'environment',
    },
    {
      label: '$(clippy) Dump Environment',
      description: 'Full dump → Output StarGate',
      action: 'dump',
    },
    {
      label: '$(copy) Copy Environment Report',
      description: 'Plain-text panel summary → clipboard',
      action: 'copy',
    },
    { label: '', kind: vscode.QuickPickItemKind.Separator, action: 'refresh' },
    {
      label: '$(json) Open discovery.json',
      description: 'Unit set (companions) for the epic',
      action: 'openDiscovery',
    },
    {
      label: '$(database) Index selected unit(s)',
      description: 'Confirm → spawn index (Output StarGate)',
      action: 'indexUnits',
    },
    {
      label: '$(terminal) Open / run product setup',
      description: 'Prefill init --workspace in terminal',
      action: 'openSetup',
    },
    {
      label: '$(folder) Manage mounts',
      description: 'Open mounts.json / init / reindex',
      action: 'manageMounts',
    },
    {
      label: '$(exclude) Manage excludes',
      description: 'exclude list|add|remove CLI',
      action: 'manageExcludes',
    },
    { label: '', kind: vscode.QuickPickItemKind.Separator, action: 'doctor' },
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
    placeHolder: 'Environment, manage indexing, Doctor, tools',
    matchOnDescription: true,
    matchOnDetail: true,
  });
  if (!picked || picked.kind === vscode.QuickPickItemKind.Separator) {
    return;
  }
  switch (picked.action) {
    case 'environment':
      await openEnvironmentPanel();
      break;
    case 'dump':
      await dumpEnvironment();
      break;
    case 'copy':
      await copyEnvironmentReport();
      break;
    case 'openDiscovery':
      await openDiscoveryConfig(await ensureEnvironment());
      break;
    case 'indexUnits':
      await runManage(async () => {
        const snap = await ensureEnvironment(true);
        return indexSelectedUnitsViaCli(output, snap);
      });
      break;
    case 'openSetup':
      await openProductSetupTerminal(lastEnvironment);
      break;
    case 'manageMounts':
      await runManage(async () => {
        const snap = await ensureEnvironment(true);
        await manageMountsHonest(output, snap);
        return true;
      });
      break;
    case 'manageExcludes':
      await runManage(async () => {
        const snap = await ensureEnvironment(true);
        await manageExcludesViaCli(output, snap);
        return true;
      });
      break;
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

async function handlePanelMessage(msg: { type?: string }): Promise<void> {
  switch (msg?.type) {
    case 'copyReport':
      await copyEnvironmentReport(false);
      break;
    case 'refresh':
      await refreshHealth();
      break;
    case 'openDiscovery':
      await openDiscoveryConfig(await ensureEnvironment());
      break;
    case 'indexUnits':
      await runManage(async () => {
        const snap = await ensureEnvironment(true);
        return indexSelectedUnitsViaCli(output, snap);
      });
      break;
    case 'openSetup':
      await openProductSetupTerminal(lastEnvironment);
      break;
    case 'manageMounts':
      await runManage(async () => {
        const snap = await ensureEnvironment(true);
        await manageMountsHonest(output, snap);
        return true;
      });
      break;
    case 'manageExcludes':
      await runManage(async () => {
        const snap = await ensureEnvironment(true);
        await manageExcludesViaCli(output, snap);
        return true;
      });
      break;
    default:
      break;
  }
}

async function openEnvironmentPanel(): Promise<void> {
  const snap = await ensureEnvironment(true);
  if (environmentPanel) {
    environmentPanel.reveal(vscode.ViewColumn.Beside, true);
    environmentPanel.webview.html = renderEnvironmentHtml(snap);
    return;
  }

  environmentPanel = vscode.window.createWebviewPanel(
    'stargate.environment',
    'StarGate Environment',
    vscode.ViewColumn.Beside,
    { enableScripts: true, retainContextWhenHidden: true },
  );
  environmentPanel.webview.html = renderEnvironmentHtml(snap);
  environmentPanel.webview.onDidReceiveMessage((msg: { type?: string }) => {
    void handlePanelMessage(msg);
  });
  environmentPanel.onDidDispose(() => {
    environmentPanel = undefined;
  });
}

async function copyEnvironmentReport(forceRefresh = true): Promise<void> {
  const snap = await ensureEnvironment(forceRefresh);
  await vscode.env.clipboard.writeText(buildPlainTextReport(snap));
  void vscode.window.showInformationMessage('StarGate report copied');
}

async function dumpEnvironment(): Promise<void> {
  const snap = await ensureEnvironment(true);
  output.show(true);
  output.appendLine('');
  output.appendLine(formatEnvironmentDump(snap));
  void vscode.window.showInformationMessage('StarGate environment dumped to Output → StarGate');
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
  const { command, args, cwd } = cliSpawnSpec(home, subcommand.split(/\s+/), workspaceFolders()[0]);
  output.show(true);
  output.appendLine('');
  output.appendLine(`── StarGate CLI ${subcommand} @ ${new Date().toISOString()} ──`);
  output.appendLine(formatCliNodeHeader(resolveCliNode()));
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

async function runDoctorCommand(): Promise<void> {
  const home = resolveStargateHome();
  const { command, args, cwd } = cliSpawnSpec(home, ['doctor'], workspaceFolders()[0]);
  output.show(true);
  output.appendLine('');
  output.appendLine(`── StarGate doctor @ ${new Date().toISOString()} ──`);
  output.appendLine(formatCliNodeHeader(resolveCliNode()));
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
