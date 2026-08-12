/**
 * Environment panel mutations — always via CLI spawn (never silent-index;
 * never hand-write JSON from the extension except opening files in the editor).
 */
import * as vscode from 'vscode';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  cliSpawnSpec,
  formatCliNodeHeader,
  formatExtraRootsCsv,
  normalizeRootKey,
  readActiveContextView,
  resolveCliNode,
  resolveStargateHome,
  type ActiveContextView,
  type EnvironmentSnapshot,
  type IndexUnitView,
} from './environment';
import { looksLikeDatabaseDboMountCandidate } from './excludes-report';

export const INDEX_SPAWN_TIMEOUT_MS = 30 * 60_000;

export type StreamCliOpts = {
  output: vscode.OutputChannel;
  home: string | null;
  subArgs: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  label?: string;
};

export async function streamCliToOutput(opts: StreamCliOpts): Promise<number | null> {
  const { command, args, cwd } = cliSpawnSpec(opts.home, opts.subArgs);
  const workCwd = opts.cwd ?? cwd;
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
      env: opts.env ?? process.env,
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

function requireActiveContext(): ActiveContextView | null {
  const ctx = readActiveContextView();
  if (!ctx) {
    void vscode.window.showWarningMessage(
      'No active-context. Run setup / stargate-sdd use first (epic + primary required).',
    );
    return null;
  }
  return ctx;
}

/** Rewrite active-context extras via `stargate-sdd use` (full replace of extraRoots). */
export async function spawnUseWithExtras(
  output: vscode.OutputChannel,
  ctx: ActiveContextView,
  extraRoots: string[],
  source = 'vscode-environment-panel',
): Promise<boolean> {
  const home = resolveStargateHome();
  const args = [
    'use',
    '--epic',
    ctx.epicRoot,
    '--primary',
    ctx.primaryRoot,
    '--source',
    source,
  ];
  if (ctx.codeProfile) {
    args.push('--code-profile', ctx.codeProfile);
  }
  if (extraRoots.length > 0) {
    args.push('--extra-roots', formatExtraRootsCsv(extraRoots));
  }
  const code = await streamCliToOutput({
    output,
    home,
    subArgs: args,
    label: 'use',
    timeoutMs: 60_000,
  });
  return code === 0;
}

export async function addCompanionViaCli(output: vscode.OutputChannel): Promise<boolean> {
  const ctx = requireActiveContext();
  if (!ctx) return false;

  const uris = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: 'Add as companion (extra root)',
    title: 'StarGate — add companion folder',
  });
  const picked = uris?.[0]?.fsPath;
  if (!picked) return false;

  if (looksLikeDatabaseDboMountCandidate(picked)) {
    void vscode.window.showErrorMessage(
      'Refusing: do not mount aloradatabase/dbo under plus. Index aloradatabase as a companion (extra), not a mount.',
    );
    return false;
  }

  const key = normalizeRootKey(picked);
  if (key === normalizeRootKey(ctx.primaryRoot)) {
    void vscode.window.showWarningMessage('That folder is already the primary root.');
    return false;
  }
  if (ctx.extraRoots.some((r) => normalizeRootKey(r) === key)) {
    void vscode.window.showInformationMessage('Companion already in active-context extras.');
    return false;
  }

  const next = [...ctx.extraRoots, path.resolve(picked)];
  const ok = await spawnUseWithExtras(output, ctx, next, 'vscode-add-companion');
  if (ok) {
    void vscode.window.showInformationMessage(`Added companion: ${picked}`);
  }
  return ok;
}

export async function removeCompanionViaCli(output: vscode.OutputChannel): Promise<boolean> {
  const ctx = requireActiveContext();
  if (!ctx) return false;
  if (ctx.extraRoots.length === 0) {
    void vscode.window.showInformationMessage('No companion extras to remove.');
    return false;
  }

  const picked = await vscode.window.showQuickPick(
    ctx.extraRoots.map((r) => ({ label: path.basename(r), description: r, root: r })),
    { title: 'Remove companion from active-context', placeHolder: 'Select extra root to remove' },
  );
  if (!picked) return false;

  const next = ctx.extraRoots.filter((r) => normalizeRootKey(r) !== normalizeRootKey(picked.root));
  const ok = await spawnUseWithExtras(output, ctx, next, 'vscode-remove-companion');
  if (ok) {
    void vscode.window.showInformationMessage(`Removed companion: ${picked.root}`);
  }
  return ok;
}

export async function indexSelectedUnitsViaCli(
  output: vscode.OutputChannel,
  snap: EnvironmentSnapshot,
): Promise<boolean> {
  const units = snap.indexUnits.filter((u) => u.inActiveContext !== false);
  const pool = units.length ? units : snap.indexUnits;
  if (pool.length === 0) {
    void vscode.window.showWarningMessage('No index units to select.');
    return false;
  }

  const picks = await vscode.window.showQuickPick(
    pool.map((u) => ({
      label: path.basename(u.root),
      description: (u.roles ?? []).join('+') || 'unit',
      detail: u.root,
      root: u.root,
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
  const ctx = snap.activeContext;
  let anyFail = false;
  for (const p of picks) {
    const env = { ...process.env };
    if (ctx?.primaryRoot) {
      env.STARGATE_WORKSPACE_ROOT = ctx.primaryRoot;
    }
    if (ctx?.extraRoots?.length) {
      env.STARGATE_EXTRA_ROOTS = formatExtraRootsCsv(ctx.extraRoots);
    }
    const code = await streamCliToOutput({
      output,
      home,
      subArgs: ['index', p.root],
      cwd: ctx?.primaryRoot ?? p.root,
      env,
      timeoutMs: INDEX_SPAWN_TIMEOUT_MS,
      label: `index ${path.basename(p.root)}`,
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

export function primaryUnit(snap: EnvironmentSnapshot): IndexUnitView | undefined {
  return (
    snap.indexUnits.find((u) => (u.roles ?? []).includes('primary')) ??
    (snap.activeContext
      ? snap.indexUnits.find(
          (u) => normalizeRootKey(u.root) === normalizeRootKey(snap.activeContext!.primaryRoot),
        )
      : undefined)
  );
}

export async function openProductSetupTerminal(): Promise<void> {
  const home = resolveStargateHome();
  const ctx = readActiveContextView();
  const folders = vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath) ?? [];
  const epic = ctx?.epicRoot ?? folders.find((f) => /ALORAMVC/i.test(f)) ?? folders[0];
  const workspaceGlob = epic
    ? path.join(epic, '*.code-workspace')
    : '<path-to-epic>\\*.code-workspace';

  // Prefer prefilled terminal — interactive TTY setup is awkward inside VS Code spawn.
  const cmd = home
    ? `cd "${home}"; npm run cli -- setup --workspace "${workspaceGlob}" --yes --mounts --no-index-now`
    : `stargate-sdd setup --workspace "${workspaceGlob}" --yes --mounts --no-index-now`;

  const term = vscode.window.createTerminal({
    name: 'StarGate setup',
    cwd: home ?? epic ?? undefined,
  });
  term.show(true);
  term.sendText(cmd, false);
  void vscode.window.showInformationMessage(
    'Terminal opened with setup command (not auto-run). Review flags, then Enter. Prefer mounts for classic; use --classic-sticky only when classic must be a companion extra.',
  );
}

export async function manageMountsHonest(output: vscode.OutputChannel, snap: EnvironmentSnapshot): Promise<void> {
  const primary = primaryUnit(snap);
  const mountsPath = primary
    ? path.join(primary.root, '.StarGate-SDD', 'mounts.json')
    : null;
  const mountsPresent = mountsPath ? fs.existsSync(mountsPath) : false;

  const choice = await vscode.window.showQuickPick(
    [
      {
        label: '$(file) Open mounts.json',
        description: mountsPath ?? '(no primary)',
        action: 'open' as const,
      },
      {
        label: '$(terminal) Prefill setup --yes --mounts (classic mounts recipe)',
        description: 'Writes via CLI setup; prefer mounts over sticky classic',
        action: 'setup-mounts' as const,
      },
      {
        label: '$(database) Reindex primary (after mounts.json edit)',
        description: primary?.root ?? '(no primary)',
        action: 'reindex' as const,
      },
    ],
    {
      title: 'Manage mounts (CLI / file — panel is not SoT)',
      placeHolder: mountsPresent
        ? 'mounts.json present on primary'
        : 'No mounts.json yet — use setup --mounts or create file',
    },
  );
  if (!choice) return;

  if (choice.action === 'open') {
    if (!mountsPath) {
      void vscode.window.showWarningMessage('No primary root to open mounts.json');
      return;
    }
    const uri = vscode.Uri.file(mountsPath);
    await vscode.window.showTextDocument(uri, { preview: true });
    return;
  }
  if (choice.action === 'setup-mounts') {
    await openProductSetupTerminal();
    return;
  }
  if (choice.action === 'reindex' && primary) {
    const confirm = await vscode.window.showWarningMessage(
      `Reindex primary ${primary.root}?`,
      { modal: true },
      'Index now',
    );
    if (confirm !== 'Index now') return;
    const home = resolveStargateHome();
    const ctx = snap.activeContext;
    const env = { ...process.env };
    if (ctx?.primaryRoot) env.STARGATE_WORKSPACE_ROOT = ctx.primaryRoot;
    if (ctx?.extraRoots?.length) {
      env.STARGATE_EXTRA_ROOTS = formatExtraRootsCsv(ctx.extraRoots);
    }
    await streamCliToOutput({
      output,
      home,
      subArgs: ['index', primary.root],
      cwd: primary.root,
      env,
      timeoutMs: INDEX_SPAWN_TIMEOUT_MS,
      label: 'index primary',
    });
  }
}

export async function manageExcludesViaCli(
  output: vscode.OutputChannel,
  snap: EnvironmentSnapshot,
): Promise<void> {
  const pool = snap.indexUnits.length ? snap.indexUnits : [];
  if (pool.length === 0) {
    void vscode.window.showWarningMessage('No index units for exclude management.');
    return;
  }
  const unit = await vscode.window.showQuickPick(
    pool.map((u) => ({
      label: path.basename(u.root),
      description: (u.roles ?? []).join('+'),
      detail: u.root,
      root: u.root,
    })),
    { title: 'Exclude management — pick unit', placeHolder: 'Repo for text-exclude.json' },
  );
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
    const ctx = snap.activeContext;
    const env = { ...process.env };
    if (ctx?.primaryRoot) env.STARGATE_WORKSPACE_ROOT = ctx.primaryRoot;
    if (ctx?.extraRoots?.length) {
      env.STARGATE_EXTRA_ROOTS = formatExtraRootsCsv(ctx.extraRoots);
    }
    await streamCliToOutput({
      output,
      home,
      subArgs: ['index', unit.root],
      cwd: unit.root,
      env,
      timeoutMs: INDEX_SPAWN_TIMEOUT_MS,
      label: 'index after exclude',
    });
  }
}

export async function toggleClassicStickyHint(output: vscode.OutputChannel): Promise<void> {
  const ctx = requireActiveContext();
  if (!ctx) return;
  const classic = ctx.extraRoots.find((r) => /aloraclassic/i.test(path.basename(r)));
  const choice = await vscode.window.showQuickPick(
    [
      {
        label: '$(info) Prefer mounts (recommended)',
        description: 'Classic AloraBP/AloraDL under plus via mounts.json — open setup --mounts',
        action: 'mounts' as const,
      },
      {
        label: classic
          ? '$(remove) Remove classic sticky companion'
          : '$(add) Add classic as sticky companion (advanced)',
        description: classic ?? 'Pick aloraclassic folder → use --extra-roots',
        action: 'toggle' as const,
      },
    ],
    {
      title: 'Classic: mounts-first (sticky is advanced)',
      placeHolder: classic
        ? `Sticky classic present: ${classic}`
        : 'No sticky classic extra — mounts preferred',
    },
  );
  if (!choice) return;
  if (choice.action === 'mounts') {
    await openProductSetupTerminal();
    return;
  }
  if (classic) {
    const next = ctx.extraRoots.filter((r) => normalizeRootKey(r) !== normalizeRootKey(classic));
    await spawnUseWithExtras(output, ctx, next, 'vscode-classic-unstick');
    return;
  }
  const uris = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    canSelectMany: false,
    openLabel: 'Add classic sticky companion',
    title: 'Select aloraclassic root (advanced — prefer mounts)',
  });
  const picked = uris?.[0]?.fsPath;
  if (!picked) return;
  if (looksLikeDatabaseDboMountCandidate(picked)) {
    void vscode.window.showErrorMessage('Refusing dbo mount under plus.');
    return;
  }
  await spawnUseWithExtras(output, ctx, [...ctx.extraRoots, path.resolve(picked)], 'vscode-classic-sticky');
}
