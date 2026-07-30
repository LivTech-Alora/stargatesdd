import fs from 'node:fs';
import path from 'node:path';
import type { RepoDiscovery } from '../domain/ports.js';
import {
  resolveAutoIndexPolicy,
  type ResolvedAutoIndexPolicy,
} from '../domain/auto-index-policy.js';
import { resolveCodeWorkspaceFolders } from '../domain/code-workspace.js';
import { resolveRepoPath } from '../infrastructure/utils.js';

export interface WorkspacePlanUnit {
  path: string;
  name: string;
  hasIndex: boolean;
  /** True when lexical text index is absent (sync candidate under `missing-text`). */
  missingText: boolean;
  specialists: string[];
}

export interface WorkspacePlan {
  workspaceFile: string;
  policy: ResolvedAutoIndexPolicy;
  units: WorkspacePlanUnit[];
}

/** Resolve a `.code-workspace` file from an explicit path or a directory containing one. */
export function findWorkspaceFile(arg: string): string {
  const abs = path.resolve(arg);
  if (abs.toLowerCase().endsWith('.code-workspace')) {
    return abs;
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new Error(`Workspace path not found: ${abs}`);
  }
  const matches = fs
    .readdirSync(abs)
    .filter((f) => f.toLowerCase().endsWith('.code-workspace'));
  if (matches.length === 0) {
    throw new Error(`No .code-workspace file in directory: ${abs}`);
  }
  if (matches.length > 1) {
    throw new Error(
      `Multiple .code-workspace files in ${abs}; pass the file path explicitly`,
    );
  }
  return path.join(abs, matches[0]!);
}

/** Directory that anchors `.stargate-sdd.json` for a workspace file or folder. */
export function workspacePolicyRoot(workspaceArg: string): string {
  const abs = path.resolve(workspaceArg);
  if (abs.toLowerCase().endsWith('.code-workspace')) {
    return path.dirname(abs);
  }
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
    try {
      return path.dirname(findWorkspaceFile(abs));
    } catch {
      return abs;
    }
  }
  return path.dirname(findWorkspaceFile(abs));
}

export class WorkspacePlanUseCase {
  constructor(private discovery: RepoDiscovery) {}

  execute(workspaceArg: string): WorkspacePlan {
    const workspaceFile = findWorkspaceFile(workspaceArg);
    const folderPaths = resolveCodeWorkspaceFolders(workspaceFile);
    const policyRoot = path.dirname(workspaceFile);
    const policy = resolveAutoIndexPolicy({ workspaceRoot: policyRoot });

    const units: WorkspacePlanUnit[] = folderPaths.map((folder) => {
      const key = resolveRepoPath(folder).toLowerCase();
      const discovered = this.discovery.discover(folder, []);
      const match =
        discovered.find((d) => resolveRepoPath(d.path).toLowerCase() === key) ??
        discovered[0];
      const specialists = match?.specialists.map((s) => s.id) ?? [];
      const hasIndex = match?.hasIndex ?? false;
      // Text corpus is always desired for grep; missing when no index yet.
      // (Manifest specialist list refinement can come in Phase 4 sync.)
      const missingText = !hasIndex;
      return {
        path: match?.path ?? folder,
        name: match?.name ?? path.basename(folder),
        hasIndex,
        missingText,
        specialists,
      };
    });

    return { workspaceFile, policy, units };
  }
}
