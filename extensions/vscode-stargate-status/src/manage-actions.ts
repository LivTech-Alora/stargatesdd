/**
 * Environment panel mutations — always via CLI spawn (never silent-index;
 * never hand-write JSON from the extension except opening files in the editor).
 */
import * as vscode from 'vscode';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  SETUP_COMMAND,
  cliSpawnSpec,
  formatCliNodeHeader,
  resolveCliNode,
  resolveStargateHome,
  type EnvironmentSnapshot,
  type IndexUnitView,
} from './environment';

export const INDEX_SPAWN_TIMEOUT_MS = 30 * 60_000;

export type StreamCliOpts = {
  output: vscode.OutputChannel;
  home: string | null;
  subArgs: string[];
  /** Target folder: the CLI derives index roots from its cwd (ADR-0057). */
  cwd?: string;
  timeoutMs?: number;
  label?: string;
};

export async function streamCliToOutput(opts: StreamCliOpts): Promise<number | null> {
  const { command, args, cwd: workCwd } = cliSpawnSpec(opts.home, opts.subArgs, opts.cwd);
  opts.output.show(true);
  opts.output.appendLine('');
  opts.output.appendLine(
    `── StarGate ${opts.label ?? opts.subArgs[0] ?? 'cli'} @ ${new Date().toISOString()} ──`,
  );
  opts.output.appendLine(formatCliNodeHeader(resolveCliNode()));
  opts.output.appendLine(`$ ${command} ${args.join(' ')}`);
  if (workCwd) {
    opts.output.appendLine(`cwd: ${workCwd}`);
  }

  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: workCwd,
      env: process.env,
      windowsHide: true,
    });
    let settled = false;
    const timeoutMs = opts.timeoutMs;
    const timer =
      typeof timeoutMs === 'number' && timeoutMs > 0
        ? setTimeout(() => {
            if (settled) return;
            settled = true;
            child.kill();
            opts.output.appendLine(`── timed out after ${timeoutMs}ms ──`);
            resolve(null);
          }, timeoutMs)
        : undefined;

    child.stdout?.on('data', (buf: Buffer) => {
      opts.output.append(buf.toString('utf8'));
    });
    child.stderr?.on('data', (buf: Buffer) => {
      opts.output.append(buf.toString('utf8'));
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      opts.output.appendLine(`spawn error: ${err.message}`);
      void vscode.window.showErrorMessage(`StarGate CLI failed: ${err.message}`);
      resolve(null);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      opts.output.appendLine(`── exit ${code ?? '?'} ──`);
      resolve(code);
    });
  });
}

/**
 * Folder to spawn unit-scoped CLI commands from: the workspace folder whose
 * status run returned the unit (keeps its discovery.json context), else the unit root.
 */
export function unitSpawnCwd(u: IndexUnitView): string {
  return u.scopeFolders?.[0] ?? u.root;
}

function unitScopeLabel(u: IndexUnitView): string {
  return u.inScope ? `in scope (${(u.scopeFolders ?? []).length} folder(s))` : 'probe only';
}

async function pickUnit(
  snap: EnvironmentSnapshot,
  title: string,
): Promise<IndexUnitView | undefined> {
  const inScope = snap.indexUnits.filter((u) => u.inScope);
  const pool = inScope.length ? inScope : snap.indexUnits;
  if (pool.length === 0) {
    void vscode.window.showWarningMessage('No index units — open a workspace folder first.');
    return undefined;
  }
  if (pool.length === 1) {
    return pool[0];
  }
  const picked = await vscode.window.showQuickPick(
    pool.map((u) => ({
      label: path.basename(u.root),
      description: unitScopeLabel(u),
      detail: u.root,
      unit: u,
    })),
    { title },
  );
  return picked?.unit;
}

/** Open the discovery.json that supplied a folder's unit set (companions live there). */
export async function openDiscoveryConfig(snap: EnvironmentSnapshot): Promise<void> {
  const paths = [
    ...new Set(
      snap.folderStatuses
        .map((v) => v.roots?.discoveryPath)
        .filter((p): p is string => Boolean(p)),
    ),
  ];
  if (paths.length === 0) {
    void vscode.window.showInformationMessage(
      'No discovery.json resolved for these folders. Units come from the git toplevel. Run "stargate-sdd init --workspace <file>" in the epic folder to define companions.',
    );
    return;
  }
  const target =
    paths.length === 1
      ? paths[0]
      : (
          await vscode.window.showQuickPick(paths.map((p) => ({ label: path.basename(path.dirname(path.dirname(p))), detail: p, p })), {
            title: 'Open discovery.json',
          })
        )?.p;
  if (!target) return;
  await vscode.window.showTextDocument(vscode.Uri.file(target), { preview: true });
}

export async function indexSelectedUnitsViaCli(
  output: vscode.OutputChannel,
  snap: EnvironmentSnapshot,
): Promise<boolean> {
  const units = snap.indexUnits.filter((u) => u.inScope);
  const pool = units.length ? units : snap.indexUnits;
  if (pool.length === 0) {
    void vscode.window.showWarningMessage('No index units to select.');
    return false;
  }

  const picks = await vscode.window.showQuickPick(
    pool.map((u) => ({
      label: path.basename(u.root),
      description: unitScopeLabel(u),
      detail: u.root,
      unit: u,
      picked: true,
    })),
    {
      title: 'Index selected unit(s)',
      canPickMany: true,
      placeHolder: 'Confirm which roots to index (explicit path; no silent dump-all)',
    },
  );
  if (!picks || picks.length === 0) return false;

  const confirm = await vscode.window.showWarningMessage(
    `Index ${picks.length} unit(s)? This runs stargate-sdd index with explicit paths (may take minutes).`,
    { modal: true },
    'Index now',
  );
  if (confirm !== 'Index now') return false;

  const home = resolveStargateHome();
  let anyFail = false;
  for (const p of picks) {
    const code = await streamCliToOutput({
      output,
      home,
      subArgs: ['index', p.unit.root],
      cwd: unitSpawnCwd(p.unit),
      timeoutMs: INDEX_SPAWN_TIMEOUT_MS,
      label: `index ${path.basename(p.unit.root)}`,
    });
    if (code !== 0) anyFail = true;
  }
  if (anyFail) {
    void vscode.window.showWarningMessage('One or more index runs failed — see Output → StarGate');
  } else {
    void vscode.window.showInformationMessage('Index finished — see Output → StarGate');
  }
  return !anyFail;
}

/** Epic folder: parent of the resolved discovery.json's `.StarGate-SDD/`, else a heuristic folder. */
function epicFolder(snap: EnvironmentSnapshot | null, folders: string[]): string | undefined {
  const discovery = snap?.folderStatuses.find((v) => v.roots?.discoveryPath)?.roots?.discoveryPath;
  if (discovery) {
    return path.dirname(path.dirname(discovery));
  }
  return folders.find((f) => /ALORAMVC/i.test(f)) ?? folders[0];
}

export async function openProductSetupTerminal(snap: EnvironmentSnapshot | null = null): Promise<void> {
  const home = resolveStargateHome();
  const folders = vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath) ?? [];
  const epic = epicFolder(snap, folders);
  const workspaceGlob = epic
    ? path.join(epic, '*.code-workspace')
    : '<path-to-epic>\\*.code-workspace';

  // Prefill only — init is per repo / epic and runs from the epic folder.
  const cli = home ? `node "${path.join(home, 'dist', 'adapters', 'cli', 'main.js')}"` : 'stargate-sdd';
  const cmd = `${cli} init --workspace "${workspaceGlob}" --yes`;

  const term = vscode.window.createTerminal({
    name: 'StarGate init',
    cwd: epic ?? undefined,
  });
  term.show(true);
  term.sendText(cmd, false);
  void vscode.window.showInformationMessage(
    `Terminal opened with init (not auto-run): writes discovery.json, mounts and excludes for this epic. Machine install / MCP registration: ${SETUP_COMMAND}`,
  );
}

export async function manageMountsHonest(output: vscode.OutputChannel, snap: EnvironmentSnapshot): Promise<void> {
  const unit = await pickUnit(snap, 'Manage mounts — pick parent unit');
  if (!unit) return;
  const mountsPath = path.join(unit.root, '.StarGate-SDD', 'mounts.json');
  const mountsPresent = fs.existsSync(mountsPath);

  const choice = await vscode.window.showQuickPick(
    [
      {
        label: '$(file) Open mounts.json',
        description: mountsPath,
        action: 'open' as const,
      },
      {
        label: '$(terminal) Prefill init (writes discovery.json + mounts)',
        description: 'Writes via CLI init from the epic folder',
        action: 'setup-mounts' as const,
      },
      {
        label: '$(database) Reindex unit (after mounts.json edit)',
        description: unit.root,
        action: 'reindex' as const,
      },
    ],
    {
      title: 'Manage mounts (CLI / file — panel is not SoT)',
      placeHolder: mountsPresent
        ? `mounts.json present on ${path.basename(unit.root)}`
        : 'No mounts.json yet — use init or create file',
    },
  );
  if (!choice) return;

  if (choice.action === 'open') {
    const uri = vscode.Uri.file(mountsPath);
    await vscode.window.showTextDocument(uri, { preview: true });
    return;
  }
  if (choice.action === 'setup-mounts') {
    await openProductSetupTerminal(snap);
    return;
  }
  if (choice.action === 'reindex') {
    const confirm = await vscode.window.showWarningMessage(
      `Reindex ${unit.root}?`,
      { modal: true },
      'Index now',
    );
    if (confirm !== 'Index now') return;
    await streamCliToOutput({
      output,
      home: resolveStargateHome(),
      subArgs: ['index', unit.root],
      cwd: unitSpawnCwd(unit),
      timeoutMs: INDEX_SPAWN_TIMEOUT_MS,
      label: `index ${path.basename(unit.root)}`,
    });
  }
}

export async function manageExcludesViaCli(
  output: vscode.OutputChannel,
  snap: EnvironmentSnapshot,
): Promise<void> {
  const unit = await pickUnit(snap, 'Exclude management — pick unit');
  if (!unit) return;

  const action = await vscode.window.showQuickPick(
    [
      { label: '$(list-unordered) List excludes', action: 'list' as const },
      { label: '$(add) Add path prefix', action: 'add' as const },
      { label: '$(remove) Remove path prefix', action: 'remove' as const },
      { label: '$(file) Open text-exclude.json', action: 'open' as const },
      {
        label: '$(database) Reindex this unit',
        description: 'Apply walk/purge after exclude edits',
        action: 'reindex' as const,
      },
    ],
    { title: `Excludes — ${path.basename(unit.root)}` },
  );
  if (!action) return;

  const home = resolveStargateHome();
  const filePath = path.join(unit.root, '.StarGate-SDD', 'text-exclude.json');

  if (action.action === 'open') {
    await vscode.window.showTextDocument(vscode.Uri.file(filePath), { preview: true });
    return;
  }
  if (action.action === 'list') {
    await streamCliToOutput({
      output,
      home,
      subArgs: ['exclude', 'list', '--repo', unit.root],
      cwd: unit.root,
      timeoutMs: 30_000,
      label: 'exclude list',
    });
    return;
  }
  if (action.action === 'add' || action.action === 'remove') {
    const prefix = await vscode.window.showInputBox({
      title: action.action === 'add' ? 'Add exclude path prefix' : 'Remove exclude path prefix',
      prompt: 'Repo-relative posix prefix (e.g. Deploy or Alora/Logs)',
      ignoreFocusOut: true,
    });
    if (!prefix?.trim()) return;
    await streamCliToOutput({
      output,
      home,
      subArgs: ['exclude', action.action, prefix.trim(), '--repo', unit.root],
      cwd: unit.root,
      timeoutMs: 30_000,
      label: `exclude ${action.action}`,
    });
    return;
  }
  if (action.action === 'reindex') {
    const confirm = await vscode.window.showWarningMessage(
      `Reindex ${unit.root} after exclude changes?`,
      { modal: true },
      'Index now',
    );
    if (confirm !== 'Index now') return;
    await streamCliToOutput({
      output,
      home,
      subArgs: ['index', unit.root],
      cwd: unitSpawnCwd(unit),
      timeoutMs: INDEX_SPAWN_TIMEOUT_MS,
      label: 'index after exclude',
    });
  }
}
