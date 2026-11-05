/**
 * Installer contract commands for the alora-method orchestrator (ADR-0059,
 * alora-method ADR-082): `version --json`, `doctor --json`, `settings-schema`.
 * Output is one JSON document on stdout; nothing else is printed.
 */
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { readCurrentTarget, runningPackageRoot } from './app-install.js';
import { runDoctor, type DoctorDeps, type DoctorReport } from './doctor.js';
import { readSavedSetupConfig, setupSettingsSchema } from './setup-config.js';

export type VersionInfo = {
  tool: 'stargate-sdd';
  version: string;
  installed: boolean;
  installedId?: string;
  appDir?: string;
  configured: boolean;
};

export function versionInfo(homedir: () => string = os.homedir, packageRoot = runningPackageRoot()): VersionInfo {
  const pkg = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8')) as { version?: string };
  const appDir = readCurrentTarget(homedir);
  return {
    tool: 'stargate-sdd',
    version: pkg.version ?? '0.0.0',
    installed: appDir !== undefined,
    installedId: appDir ? path.basename(appDir) : undefined,
    appDir: appDir?.replace(/\\/g, '/'),
    configured: readSavedSetupConfig(homedir()) !== undefined,
  };
}

export function doctorJson(deps: DoctorDeps = {}): DoctorReport {
  return runDoctor({ ...deps, log: () => undefined });
}

/** Returns the exit code. */
export function runContractCommand(cmd: string, rest: string[], out: (s: string) => void = console.log): number {
  const json = rest.includes('--json');
  if (cmd === 'version') {
    const info = versionInfo();
    out(json ? JSON.stringify(info) : info.version);
    return 0;
  }
  if (cmd === 'settings-schema') {
    out(JSON.stringify(setupSettingsSchema()));
    return 0;
  }
  if (cmd === 'doctor' && json) {
    const report = doctorJson();
    out(JSON.stringify(report));
    return report.ok ? 0 : 1;
  }
  return -1;
}
