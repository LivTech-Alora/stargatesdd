import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * `cmd.exe /c start` argv for one URL.
 */
export function windowsBrowserOpenArgs(url: string): readonly string[] {
  const quoted = `"${url.replace(/"/g, '')}"`;
  return ['/c', 'start', '""', quoted];
}

/** Open `url` in the default browser (best effort; returns false on failure). */
export function openInBrowser(url: string): boolean {
  try {
    const child =
      process.platform === 'win32'
        ? spawn('cmd.exe', windowsBrowserOpenArgs(url), {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            windowsVerbatimArguments: true,
          })
        : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], {
            detached: true,
            stdio: 'ignore',
          });
    child.on('error', () => undefined);
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/**
 * True when Alora MrFusion drives this run and owns MCP registration.
 * ALORA_MANAGED_BY_CEREBRO is the pre-ADR-193 name; still read until ADR-194.
 */
export function isManagedByMrFusion(env: NodeJS.ProcessEnv): boolean {
  return env.ALORA_MANAGED_BY_MRFUSION === '1' || env.ALORA_MANAGED_BY_CEREBRO === '1';
}

export interface MrFusionDeepLinkOptions {
  homedir?: () => string;
  env?: NodeJS.ProcessEnv;
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code === 'EPERM';
  }
}

export function resolveMrFusionDeepLink(
  hashRoute: string,
  opts: MrFusionDeepLinkOptions = {},
): string | null {
  const env = opts.env ?? process.env;
  const home = (opts.homedir ?? os.homedir)();
  const methodHome = env.ALORA_METHOD_HOME?.trim() || path.join(home, '.alora-method');
  const lockFile = path.join(methodHome, 'daemon.lock.json');
  if (!fs.existsSync(lockFile)) return null;

  try {
    const parsed = JSON.parse(fs.readFileSync(lockFile, 'utf8').replace(/^\uFEFF/, '')) as {
      pid?: unknown;
      port?: unknown;
      token?: unknown;
    };
    const pid = Number(parsed?.pid);
    const port = Number(parsed?.port);
    const token = typeof parsed?.token === 'string' ? parsed.token.trim() : '';
    if (!Number.isInteger(port) || port <= 0 || port > 65535 || !token) return null;

    const trustLock = env.ALORA_TRUST_DAEMON_LOCK === '1';
    if (!trustLock && !isProcessAlive(pid)) return null;

    const normalizedRoute = hashRoute.startsWith('/') ? hashRoute : `/${hashRoute}`;
    return `http://127.0.0.1:${port}/?token=${encodeURIComponent(token)}#${normalizedRoute}`;
  } catch {
    return null;
  }
}
