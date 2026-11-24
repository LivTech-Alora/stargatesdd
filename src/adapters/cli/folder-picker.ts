/**
 * Native folder dialog for the one-shot init page.
 * The browser cannot return a real filesystem path, so the init page asks this
 * process (bound to 127.0.0.1, same token as Apply) to open the dialog.
 * Windows uses FolderBrowserDialog. Tests inject a picker and never spawn it.
 * The repos page does not use this dialog. Paths there are typed.
 */
import { spawn } from 'node:child_process';

export interface FolderPickerRequest {
  readonly initialPath?: string;
}

export interface FolderPickerResult {
  readonly cancelled: boolean;
  readonly path?: string;
}

export type FolderPicker = (request: FolderPickerRequest) => Promise<FolderPickerResult>;

/** PowerShell single-quoted literal. Internal quotes are doubled. */
export function quotePowerShellSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Drop values that must not be embedded in the picker command.
 * A missing or unsafe value opens the dialog at its default location.
 */
export function sanitizeFolderPickerInitialPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return undefined;
  if (/[\u0000-\u001f]/.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * One `-Command` script. Paths are single-quoted so they cannot break out.
 * Do not hide the PowerShell window. `ShowWindow(hwnd, 0)` and CreateProcess
 * SW_HIDE (`windowsHide: true`) hide FolderBrowserDialog with the process, so
 * ShowDialog never returns and later Browse calls look stuck.
 */
export function windowsFolderBrowserCommand(initialPath?: string): string {
  const initial = sanitizeFolderPickerInitialPath(initialPath);
  const lines = [
    "$ProgressPreference = 'SilentlyContinue'",
    'Add-Type -AssemblyName System.Windows.Forms | Out-Null',
    '[System.Windows.Forms.Application]::EnableVisualStyles()',
    "$OutputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false",
    '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
    "$dialog.Description = 'Select a folder'",
    '$dialog.ShowNewFolderButton = $true',
  ];
  if (initial) {
    lines.push(
      '$initial = ' +
        quotePowerShellSingleQuoted(initial) +
        '; if ($initial -and (Test-Path -LiteralPath $initial)) { $dialog.SelectedPath = $initial }',
    );
  }
  lines.push(
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$owner.ShowInTaskbar = $true',
    '$null = $owner.Handle',
    '$owner.Show()',
    '$owner.Activate()',
    '$result = $dialog.ShowDialog($owner)',
    '$owner.Dispose()',
    "if ($result -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.WriteLine($dialog.SelectedPath) }",
  );
  return lines.join('; ');
}

/**
 * Spawn options for the folder dialog.
 * `windowsHide` must stay false: Node maps it to STARTUPINFO SW_HIDE, and
 * WinForms then creates the dialog already hidden.
 */
export function windowsFolderBrowserSpawnOptions(): { readonly windowsHide: false; readonly shell: false } {
  return { windowsHide: false, shell: false };
}

/** `powershell.exe` argv. `-STA` is required for WinForms. The script is one argument. */
export function windowsFolderBrowserArgs(initialPath?: string): readonly string[] {
  return ['-NoProfile', '-STA', '-Command', windowsFolderBrowserCommand(initialPath)];
}

/** Empty output is cancel. The last non-empty line is the selected path. */
export function parseFolderPickerStdout(stdout: string): FolderPickerResult {
  const lines = stdout
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const selected = lines.at(-1) ?? '';
  if (!selected) return { cancelled: true };
  return { cancelled: false, path: selected };
}

export function folderPickerResponseBody(
  result: FolderPickerResult,
): { ok: true; cancelled: true } | { ok: true; path: string } {
  const selected = result.cancelled ? '' : (result.path ?? '').trim();
  if (!selected) return { ok: true, cancelled: true };
  return { ok: true, path: selected };
}

function collectStream(stream: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', reject);
  });
}

/** Open the Windows folder dialog. Other platforms fail closed (tests inject a picker). */
export async function pickFolderWithPowerShell(request: FolderPickerRequest = {}): Promise<FolderPickerResult> {
  if (process.platform !== 'win32') {
    throw new Error('Native folder dialog is only available on Windows.');
  }
  const child = spawn('powershell.exe', [...windowsFolderBrowserArgs(request.initialPath)], {
    ...windowsFolderBrowserSpawnOptions(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.once('error', () => {
    child.stdout?.destroy();
    child.stderr?.destroy();
  });
  const stdoutPromise = collectStream(child.stdout);
  const stderrPromise = collectStream(child.stderr);
  const closed = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  const [stdout, stderr, exitCode] = await Promise.all([stdoutPromise, stderrPromise, closed]);
  if (exitCode !== 0) {
    const detail = stderr.trim().slice(0, 300);
    throw new Error(
      detail ? `Folder dialog failed (exit ${exitCode}): ${detail}` : `Folder dialog failed (exit ${exitCode}).`,
    );
  }
  return parseFolderPickerStdout(stdout);
}
