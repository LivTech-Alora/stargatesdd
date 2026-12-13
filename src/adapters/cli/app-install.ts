/**
 * User-level app install (ADR-0057): one copy of StarGate per machine under
 * `~/.stargate/app/<version>-<hash>`, with `~/.stargate/app/current` (a
 * directory junction / symlink) pointing at the active copy. MCP entries and
 * hooks reference `current`, so updating is re-running `setup`.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STARGATE_HOME_DIR } from '../../domain/plugin-selection.js';

/** Package entries copied into the app folder (mirrors package.json `files`). */
export const APP_PAYLOAD = ['dist', 'adapters/claude-code', 'README.md', 'package.json', 'package-lock.json'];

export const RELATIVE_MCP_SERVER = 'dist/adapters/mcp/server.js';
export const RELATIVE_CLI_MAIN = 'dist/adapters/cli/main.js';

const COMPLETE_MARKER = '.stargate-install-complete';

export class AppInstallError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppInstallError';
  }
}

export type AppInstallDeps = {
  homedir?: () => string;
  /** Run `npm install --omit=dev` in a folder (injected in tests). */
  installRuntimeDeps?: (appDir: string, log: (message: string) => void) => void;
  /** Test hooks for simulating Windows file locks on running MCP servers. */
  rmDirSync?: (target: string) => void;
  renamePathSync?: (from: string, to: string) => void;
  log?: (message: string) => void;
};

function isLockError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
}

/** `~/.stargate` — machine-local StarGate home. */
export function stargateHome(homedir: () => string = os.homedir): string {
  return path.join(homedir(), STARGATE_HOME_DIR);
}

export function appRoot(homedir: () => string = os.homedir): string {
  return path.join(stargateHome(homedir), 'app');
}

/** Stable path every client entry and hook points at. */
export function appCurrentPath(homedir: () => string = os.homedir): string {
  return path.join(appRoot(homedir), 'current');
}

export function appServerScript(homedir: () => string = os.homedir): string {
  return path.join(appCurrentPath(homedir), RELATIVE_MCP_SERVER);
}

export function appCliMain(homedir: () => string = os.homedir): string {
  return path.join(appCurrentPath(homedir), RELATIVE_CLI_MAIN);
}

/** Root of the package this code runs from (src/ or dist/ adapters/cli → ../../..). */
export function runningPackageRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
}

type PackageJson = {
  name?: string;
  version?: string;
  dependencies?: Record<string, string>;
  [key: string]: unknown;
};

function readPackageJson(root: string): PackageJson {
  const file = path.join(root, 'package.json');
  if (!fs.existsSync(file)) {
    throw new AppInstallError(`No package.json at ${root.replace(/\\/g, '/')}.`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8')) as PackageJson;
}

/** Throws unless `root` is a built stargate-sdd package. */
export function assertBuiltPackage(root: string): PackageJson {
  const pkg = readPackageJson(root);
  if (pkg.name !== 'stargate-sdd') {
    throw new AppInstallError(`${root.replace(/\\/g, '/')} is not the stargate-sdd package.`);
  }
  if (!fs.existsSync(path.join(root, RELATIVE_MCP_SERVER))) {
    throw new AppInstallError(
      `${RELATIVE_MCP_SERVER} is missing under ${root.replace(/\\/g, '/')}. Run npm run build first.`,
    );
  }
  return pkg;
}

function walkFiles(abs: string, rel: string, out: string[]): void {
  const stat = fs.statSync(abs);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(abs).sort()) {
      walkFiles(path.join(abs, name), `${rel}/${name}`, out);
    }
    return;
  }
  out.push(rel);
}

/** Content hash of the payload (8 hex): same build → same app folder. */
export function payloadHash(root: string): string {
  const hash = crypto.createHash('sha256');
  const files: string[] = [];
  for (const entry of APP_PAYLOAD) {
    const abs = path.join(root, entry);
    if (fs.existsSync(abs)) walkFiles(abs, entry, files);
  }
  for (const rel of files) {
    hash.update(rel);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(root, rel)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 8);
}

function copyPayload(sourceRoot: string, targetDir: string): void {
  for (const entry of APP_PAYLOAD) {
    const from = path.join(sourceRoot, entry);
    if (!fs.existsSync(from)) continue;
    const to = path.join(targetDir, entry);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { recursive: true });
  }
  // Runtime-only manifest: no scripts (no `prepare` build) and no devDependencies.
  // `bin` stays, so a tool that runs the app folder as a local package finds the CLI (alora-method ADR-204).
  // `allowScripts` is the project-scoped npm policy for install scripts; the
  // better-sqlite3 native binding needs its `install` script.
  const pkg = readPackageJson(sourceRoot);
  const runtime: PackageJson = {
    name: pkg.name,
    version: pkg.version,
    type: pkg.type,
    bin: pkg.bin,
    private: true,
    dependencies: pkg.dependencies,
    allowScripts: RUNTIME_ALLOW_SCRIPTS,
  };
  fs.writeFileSync(path.join(targetDir, 'package.json'), `${JSON.stringify(runtime, null, 2)}\n`);
}

/** Install-script policy written into the app folder's package.json. */
export const RUNTIME_ALLOW_SCRIPTS: Readonly<Record<string, boolean>> = { 'better-sqlite3': true };

/**
 * Environment for the nested `npm install`. `npx --allow-scripts=...` exports
 * `npm_config_allow_scripts` to the child; npm >= 11.18 reads that as a CLI
 * flag and fails a project-scoped install with EALLOWSCRIPTS. The app folder
 * carries its own `allowScripts`, so the inherited value is dropped.
 */
export function runtimeInstallEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (/^npm_config_allow[-_]scripts$/i.test(key)) continue;
    out[key] = value;
  }
  return out;
}

/**
 * `npm install --omit=dev` with the node running setup, so native modules
 * (better-sqlite3) match the node the MCP entry launches.
 */
export function defaultInstallRuntimeDeps(appDir: string, log: (message: string) => void): void {
  const npmCli = process.env.npm_execpath;
  const args = ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error'];
  const env = runtimeInstallEnv(process.env);
  log('  installing runtime dependencies (npm install --omit=dev)…');
  const result =
    npmCli && /npm-cli\.js$/i.test(npmCli)
      ? spawnSync(process.execPath, [npmCli, ...args], { cwd: appDir, stdio: 'inherit', env })
      : spawnSync('npm', args, {
          cwd: appDir,
          stdio: 'inherit',
          env,
          shell: process.platform === 'win32',
        });
  if (result.status !== 0) {
    throw new AppInstallError(
      `npm install failed in ${appDir.replace(/\\/g, '/')} (exit ${result.status ?? 'unknown'}).`,
    );
  }
}

function unlinkOrRmdirLink(linkPath: string): void {
  try {
    fs.unlinkSync(linkPath);
  } catch {
    fs.rmdirSync(linkPath);
  }
}

/** Point `current` at `target` (junction on Windows, dir symlink elsewhere). */
export function switchCurrent(current: string, target: string): void {
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  const resolved = path.resolve(target);
  const tmp = `${current}.next`;
  if (isLink(tmp)) unlinkOrRmdirLink(tmp);
  else if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  fs.symlinkSync(resolved, tmp, linkType);
  if (isLink(current)) {
    unlinkOrRmdirLink(current);
  } else if (fs.existsSync(current)) {
    fs.renameSync(current, `${current}.legacy-${Date.now()}`);
  }
  try {
    fs.renameSync(tmp, current);
  } catch (err) {
    if (!isLockError(err)) throw err;
    if (isLink(tmp)) unlinkOrRmdirLink(tmp);
    fs.symlinkSync(resolved, current, linkType);
  }
}

function isLink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Where `current` points (resolved), if it exists. */
export function readCurrentTarget(homedir: () => string = os.homedir): string | undefined {
  const current = appCurrentPath(homedir);
  try {
    return path.resolve(fs.realpathSync(current));
  } catch {
    return undefined;
  }
}

/** Remove app copies other than `keep` (best effort: a running server may hold files). */
function pruneOldCopies(root: string, keep: string[], log: (message: string) => void): void {
  const keepKeys = new Set(keep.map((k) => path.resolve(k).toLowerCase()));
  for (const name of fs.readdirSync(root)) {
    if (name === 'current' || name.startsWith('current.')) continue;
    const dir = path.join(root, name);
    if (keepKeys.has(path.resolve(dir).toLowerCase())) continue;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      log(`  removed old app copy ${name}`);
    } catch {
      // Locked by a running MCP server; the next setup retries.
    }
  }
}

export type AppInstallResult = {
  /** Folder `current` points at. */
  target: string;
  current: string;
  mode: 'copy' | 'link';
  /** False when an identical copy was already installed. */
  changed: boolean;
};

/**
 * Install the running package as the machine's StarGate app.
 * `link: true` points `current` at `sourceRoot` (developer checkout) instead of copying.
 */
export function installApp(
  opts: { sourceRoot: string; link?: boolean },
  deps: AppInstallDeps = {},
): AppInstallResult {
  const homedir = deps.homedir ?? os.homedir;
  const log = deps.log ?? console.log;
  const sourceRoot = path.resolve(opts.sourceRoot);
  const pkg = assertBuiltPackage(sourceRoot);
  const root = appRoot(homedir);
  const current = appCurrentPath(homedir);
  fs.mkdirSync(root, { recursive: true });
  const previous = readCurrentTarget(homedir);

  if (opts.link) {
    const changed = previous?.toLowerCase() !== sourceRoot.toLowerCase();
    if (changed) switchCurrent(current, sourceRoot);
    pruneOldCopies(root, [], log);
    return { target: sourceRoot, current, mode: 'link', changed };
  }

  const rmDir = deps.rmDirSync ?? ((p: string) => fs.rmSync(p, { recursive: true, force: true }));
  const renamePath = deps.renamePathSync ?? ((a: string, b: string) => fs.renameSync(a, b));
  const id = `${pkg.version ?? '0.0.0'}-${payloadHash(sourceRoot)}`;
  const target = path.join(root, id);
  const complete = fs.existsSync(path.join(target, COMPLETE_MARKER));
  let effectiveTarget = target;
  if (!complete) {
    log(`  copying StarGate ${id} → ${target.replace(/\\/g, '/')}`);
    const staging = `${target}.staging-${process.pid}`;
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { recursive: true });
    try {
      copyPayload(sourceRoot, staging);
      (deps.installRuntimeDeps ?? defaultInstallRuntimeDeps)(staging, log);
      fs.writeFileSync(path.join(staging, COMPLETE_MARKER), `${new Date().toISOString()}\n`);
      try {
        rmDir(target);
        renamePath(staging, target);
      } catch (err) {
        if (!isLockError(err)) throw err;
        // An active MCP process holds better_sqlite3.node in `target`: stage in a sibling slot.
        let suffix = Date.now();
        let slot = path.join(root, `${id}-${suffix}`);
        while (fs.existsSync(slot)) slot = path.join(root, `${id}-${++suffix}`);
        fs.renameSync(staging, slot);
        effectiveTarget = slot;
        log(`  previous copy ${id} is locked by a running process; activated ${path.basename(slot)}`);
      }
    } catch (e) {
      fs.rmSync(staging, { recursive: true, force: true });
      throw e;
    }
  }
  const changed = previous?.toLowerCase() !== path.resolve(effectiveTarget).toLowerCase();
  if (changed) switchCurrent(current, effectiveTarget);
  pruneOldCopies(root, [effectiveTarget, ...(previous ? [previous] : [])], log);
  return { target: effectiveTarget, current, mode: 'copy', changed: changed || !complete };
}

/** `~/.stargate/bin`: CLI shims so `stargate-sdd` works without npx after setup. */
export function binDir(homedir: () => string = os.homedir): string {
  return path.join(stargateHome(homedir), 'bin');
}

/**
 * Write `stargate-sdd` shims (`.cmd` + POSIX sh) that run the installed CLI
 * with the node that ran setup. Returns the shim paths.
 */
export function writeCliShims(nodePath: string, homedir: () => string = os.homedir): string[] {
  const dir = binDir(homedir);
  fs.mkdirSync(dir, { recursive: true });
  const main = appCliMain(homedir);
  const cmdPath = path.join(dir, 'stargate-sdd.cmd');
  fs.writeFileSync(cmdPath, `@echo off\r\n"${nodePath}" "${main}" %*\r\n`);
  const shPath = path.join(dir, 'stargate-sdd');
  const posix = (p: string) => p.split(path.sep).join('/');
  fs.writeFileSync(shPath, `#!/bin/sh\nexec "${posix(nodePath)}" "${posix(main)}" "$@"\n`);
  try {
    fs.chmodSync(shPath, 0o755);
  } catch {
    // Windows: mode bits are not meaningful.
  }
  return [cmdPath, shPath];
}

/** True when `dir` is on PATH (case-insensitive on Windows). */
export function isOnPath(dir: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.PATH ?? env.Path ?? '';
  const want = path.resolve(dir).toLowerCase();
  return raw
    .split(path.delimiter)
    .filter(Boolean)
    .some((p) => path.resolve(p).toLowerCase() === want);
}
