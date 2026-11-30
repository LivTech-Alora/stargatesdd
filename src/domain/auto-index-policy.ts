import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

/** Auto-index policy levels (ADR-0019). */
export const AutoIndexPolicySchema = z.enum(['off', 'ask', 'missing-text', 'missing-code']);
export type AutoIndexPolicy = z.infer<typeof AutoIndexPolicySchema>;

export const StarGateUserConfigSchema = z.object({
  autoIndex: AutoIndexPolicySchema.optional(),
});
export type StarGateUserConfig = z.infer<typeof StarGateUserConfigSchema>;

export const StarGateWorkspaceConfigSchema = z.object({
  autoIndex: AutoIndexPolicySchema.optional(),
});
export type StarGateWorkspaceConfig = z.infer<typeof StarGateWorkspaceConfigSchema>;

/** Implicit default when neither workspace nor user file sets a policy. */
export const DEFAULT_AUTO_INDEX_POLICY: AutoIndexPolicy = 'missing-code';

export type AutoIndexPolicySource = 'workspace' | 'user' | 'default';

export interface ResolvedAutoIndexPolicy {
  policy: AutoIndexPolicy;
  source: AutoIndexPolicySource;
  workspaceConfigPath?: string;
  userConfigPath?: string;
}

export function userConfigDir(): string {
  return path.join(os.homedir(), '.stargate-sdd');
}

export function userConfigPath(): string {
  return path.join(userConfigDir(), 'config.json');
}

/**
 * Workspace policy file next to the opened workspace root or `.code-workspace`
 * directory (ADR-0019 Phase 1 anchor).
 */
export function workspaceConfigPath(workspaceRoot: string): string {
  return path.join(workspaceRoot.replace(/[/\\]+$/, ''), '.stargate-sdd.json');
}

function readJsonFile(filePath: string): unknown | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function loadUserConfig(filePath: string = userConfigPath()): StarGateUserConfig | null {
  const raw = readJsonFile(filePath);
  if (raw == null) return null;
  const parsed = StarGateUserConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function loadWorkspaceConfig(
  filePath: string,
): StarGateWorkspaceConfig | null {
  const raw = readJsonFile(filePath);
  if (raw == null) return null;
  const parsed = StarGateWorkspaceConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Resolve effective auto-index policy.
 * Precedence: **workspace > user > off** (ADR-0019).
 */
export function resolveAutoIndexPolicy(options: {
  workspaceRoot?: string;
  /** Test override for workspace `.stargate-sdd.json`. */
  workspaceConfigFile?: string;
  /** Test override for `~/.stargate-sdd/config.json`. */
  userConfigFile?: string;
} = {}): ResolvedAutoIndexPolicy {
  const wsPath =
    options.workspaceConfigFile ??
    (options.workspaceRoot ? workspaceConfigPath(options.workspaceRoot) : undefined);
  const userPath = options.userConfigFile ?? userConfigPath();

  if (wsPath) {
    const ws = loadWorkspaceConfig(wsPath);
    if (ws?.autoIndex) {
      return {
        policy: ws.autoIndex,
        source: 'workspace',
        workspaceConfigPath: wsPath,
        userConfigPath: userPath,
      };
    }
  }

  const user = loadUserConfig(userPath);
  if (user?.autoIndex) {
    return {
      policy: user.autoIndex,
      source: 'user',
      workspaceConfigPath: wsPath,
      userConfigPath: userPath,
    };
  }

  return {
    policy: DEFAULT_AUTO_INDEX_POLICY,
    source: 'default',
    workspaceConfigPath: wsPath,
    userConfigPath: userPath,
  };
}

function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

/**
 * Persist workspace auto-index policy to `.stargate-sdd.json` (ADR-0019 Phase 5).
 * Merges with existing JSON object when present (preserves unknown keys).
 */
export function writeWorkspaceAutoIndexPolicy(
  workspaceRoot: string,
  policy: AutoIndexPolicy,
): string {
  const filePath = workspaceConfigPath(workspaceRoot);
  const raw = readJsonFile(filePath);
  const existing =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  writeJsonFile(filePath, { ...existing, autoIndex: policy });
  return filePath;
}

/**
 * Persist user auto-index policy to `~/.stargate-sdd/config.json` (ADR-0019 Phase 5).
 * Merges with existing JSON object when present (preserves unknown keys).
 */
export function writeUserAutoIndexPolicy(
  policy: AutoIndexPolicy,
  filePath: string = userConfigPath(),
): string {
  const raw = readJsonFile(filePath);
  const existing =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  writeJsonFile(filePath, { ...existing, autoIndex: policy });
  return filePath;
}
