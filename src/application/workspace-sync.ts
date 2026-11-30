import type { IndexProgress } from '../domain/types.js';
import type { ResolvedAutoIndexPolicy } from '../domain/auto-index-policy.js';
import type { IndexUseCase } from './index.js';
import type { WorkspacePlanUseCase, WorkspacePlanUnit } from './workspace-plan.js';

export interface WorkspaceSyncOptions {
  /**
   * Non-interactive confirm for `ask` policy (ADR-0019 Phase 4).
   * Without `--yes`, `ask` refuses to index.
   */
  yes?: boolean;
}

export type WorkspaceSyncAction = 'indexed' | 'skipped' | 'already-indexed';

export interface WorkspaceSyncUnitResult {
  path: string;
  name: string;
  action: WorkspaceSyncAction;
  reason?: string;
  progress?: IndexProgress;
}

export interface WorkspaceSyncResult {
  workspaceFile: string;
  policy: ResolvedAutoIndexPolicy;
  /** True when `ask` was confirmed via `--yes`. */
  confirmed: boolean;
  units: WorkspaceSyncUnitResult[];
}

export class WorkspaceSyncNeedsConfirmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceSyncNeedsConfirmError';
  }
}

/**
 * Apply auto-index policy to a `.code-workspace` plan (ADR-0019 Phase 4).
 * Indexes **lexical text** (`missing-text`) or **lexical + code** (`missing-code`);
 * sequential (concurrency 1) via IndexUseCase + ADR-0020 job lock.
 */
export class WorkspaceSyncUseCase {
  constructor(
    private plan: WorkspacePlanUseCase,
    private index: IndexUseCase,
  ) {}

  async execute(
    workspaceArg: string,
    options: WorkspaceSyncOptions = {},
  ): Promise<WorkspaceSyncResult> {
    const plan = this.plan.execute(workspaceArg);
    const level = plan.policy.policy;

    if (level === 'off') {
      return {
        workspaceFile: plan.workspaceFile,
        policy: plan.policy,
        confirmed: false,
        units: plan.units.map((u) => skipped(u, 'policy=off')),
      };
    }

    if (level === 'ask' && !options.yes) {
      throw new WorkspaceSyncNeedsConfirmError(
        'Auto-index policy is ask; re-run with --yes to confirm indexing, ' +
          'or set policy to missing-text/missing-code/off via workspace enable.',
      );
    }

    const confirmed = level === 'ask';
    const units: WorkspaceSyncUnitResult[] = [];
    const specialists = level === 'missing-code' ? ['code', 'text'] : ['text'];

    // Concurrency 1: one unit at a time (ADR-0019 / ADR-0020).
    for (const unit of plan.units) {
      if (!unit.missingText) {
        units.push({
          path: unit.path,
          name: unit.name,
          action: 'already-indexed',
        });
        continue;
      }

      const [progress] = await this.index.execute(unit.path, {
        repos: [unit.path],
        specialistIds: specialists,
      });
      units.push({
        path: unit.path,
        name: unit.name,
        action: 'indexed',
        progress,
      });
    }

    return {
      workspaceFile: plan.workspaceFile,
      policy: plan.policy,
      confirmed,
      units,
    };
  }
}

function skipped(unit: WorkspacePlanUnit, reason: string): WorkspaceSyncUnitResult {
  return {
    path: unit.path,
    name: unit.name,
    action: 'skipped',
    reason,
  };
}
