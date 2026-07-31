/**
 * Lightweight index progress events for CLI / MCP stderr (ADR-0025 ops UX).
 * No new MCP tools — shared callback from IndexOrchestrator.
 */

export type IndexProgressPhase =
  | 'start'
  | 'walk'
  | 'parse'
  | 'write'
  | 'backfill'
  | 'embeddings'
  | 'done';

export type IndexProgressReport = {
  phase: IndexProgressPhase;
  repoPath: string;
  filesDone?: number;
  filesTotal?: number;
  currentPath?: string;
  specialistId?: string;
  message: string;
};

export function formatIndexProgressLine(report: IndexProgressReport): string {
  const pct =
    report.filesTotal != null &&
    report.filesTotal > 0 &&
    report.filesDone != null
      ? ` ${Math.min(100, Math.floor((100 * report.filesDone) / report.filesTotal))}%`
      : '';
  return `[StarGate index]${pct} ${report.message}`;
}

/**
 * Throttle walk noise; always emit phase transitions and completion.
 */
export function createThrottledProgressReporter(
  emit: (line: string) => void,
  opts: { everyFiles?: number; everyMs?: number } = {},
): (report: IndexProgressReport) => void {
  const everyFiles = opts.everyFiles ?? 200;
  const everyMs = opts.everyMs ?? 2000;
  let lastEmitAt = 0;
  let lastFilesDone = 0;

  return (report: IndexProgressReport) => {
    const now = Date.now();
    const filesDone = report.filesDone ?? 0;
    const isPhaseBoundary = report.phase !== 'walk';
    const enoughFiles = filesDone - lastFilesDone >= everyFiles;
    const enoughTime = now - lastEmitAt >= everyMs;
    if (!isPhaseBoundary && !enoughFiles && !enoughTime) {
      return;
    }
    lastEmitAt = now;
    lastFilesDone = filesDone;
    emit(formatIndexProgressLine(report));
  };
}
