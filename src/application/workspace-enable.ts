import {
  writeUserAutoIndexPolicy,
  writeWorkspaceAutoIndexPolicy,
  type AutoIndexPolicy,
  type ResolvedAutoIndexPolicy,
  resolveAutoIndexPolicy,
} from '../domain/auto-index-policy.js';
import { workspacePolicyRoot } from './workspace-plan.js';

export interface WorkspaceEnableOptions {
  /** When true, write user config instead of workspace `.stargate-sdd.json`. */
  user?: boolean;
  /** Test override for user config path. */
  userConfigFile?: string;
}

export interface WorkspaceEnableResult {
  policy: AutoIndexPolicy;
  path: string;
  scope: 'workspace' | 'user';
  resolved: ResolvedAutoIndexPolicy;
}

/**
 * Persist auto-index policy (ADR-0019 Phase 5).
 * Default: workspace file next to `.code-workspace` or folder root.
 * `--user`: `~/.stargate-sdd/config.json`.
 */
export class WorkspaceEnableUseCase {
  execute(
    policy: AutoIndexPolicy,
    workspaceArg: string,
    options: WorkspaceEnableOptions = {},
  ): WorkspaceEnableResult {
    if (options.user) {
      const path = writeUserAutoIndexPolicy(policy, options.userConfigFile);
      const resolved = resolveAutoIndexPolicy({
        workspaceRoot: workspacePolicyRoot(workspaceArg),
        userConfigFile: options.userConfigFile ?? path,
      });
      return { policy, path, scope: 'user', resolved };
    }

    const root = workspacePolicyRoot(workspaceArg);
    const path = writeWorkspaceAutoIndexPolicy(root, policy);
    const resolved = resolveAutoIndexPolicy({
      workspaceRoot: root,
      workspaceConfigFile: path,
      userConfigFile: options.userConfigFile,
    });
    return { policy, path, scope: 'workspace', resolved };
  }
}
