/**
 * Lightweight index progress events for CLI / MCP stderr (ADR-0025 / ADR-0050 ops UX).
 * No new MCP tools — shared callback from IndexOrchestrator.
 */

export type IndexProgressPhase =
  | 'start'
  | 'walk'
  | 'parse'
  | 'write'
  | 'backfill'
  | 'embeddings'
  | 'done'
  | 'heartbeat';

export type IndexProgressReport = {
  phase: IndexProgressPhase;
  repoPath: string;
  filesDone?: number;
  filesTotal?: number;
  currentPath?: string;
  specialistId?: string;
  message: string;
};

/** Braille spinner frames for TTY heartbeat (ADR-0050). */
export const INDEX_SPIN_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const;

export function nextSpinFrame(tick: number): string {
  const frames = INDEX_SPIN_FRAMES;
  return frames[((tick % frames.length) + frames.length) % frames.length]!;
}

export function formatIndexProgressLine(report: IndexProgressReport): string {
  const pct =
    report.filesTotal != null &&
    report.filesTotal > 0 &&
    report.filesDone != null
      ? ` ${Math.min(100, Math.floor((100 * report.filesDone) / report.filesTotal))}%`
      : '';
  const specialist = report.specialistId ? ` [${report.specialistId}]` : '';
  return `[StarGate index]${pct}${specialist} ${report.message}`;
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
    const isPhaseBoundary = report.phase !== 'walk' && report.phase !== 'heartbeat';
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

export type IndexProgressUi = {
  onProgress: (report: IndexProgressReport) => void;
  /** Stop heartbeat timer; emit trailing newline when overwrite mode was used. */
  stop: () => void;
};

/**
 * CLI/setup progress UI: TTY single-line spinner when overwrite=true; else newline throttle.
 * When concurrency > 1, callers should pass overwrite=false so roots do not fight over `\r`.
 */
export function createIndexProgressUi(
  opts: {
    write?: (chunk: string) => void;
    isTTY?: boolean;
    /** Use `\r` + spinner (single unit). Default: isTTY. */
    overwrite?: boolean;
    everyFiles?: number;
    everyMs?: number;
    heartbeatMs?: number;
  } = {},
): IndexProgressUi {
  const write = opts.write ?? ((chunk: string) => process.stderr.write(chunk));
  const isTTY = opts.isTTY ?? Boolean(process.stderr.isTTY);
  const overwrite = opts.overwrite ?? isTTY;
  const heartbeatMs = opts.heartbeatMs ?? 750;

  let tick = 0;
  let lastLine = '[StarGate index] waiting…';
  let usedOverwrite = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  const paintOverwrite = (line: string) => {
    usedOverwrite = true;
    const spin = nextSpinFrame(tick++);
    // Pad lightly so shorter lines clear remnants on some terminals.
    write(`\r${spin} ${line}   `);
  };

  const emitNewline = createThrottledProgressReporter(
    (line) => {
      write(`${line}\n`);
    },
    { everyFiles: opts.everyFiles, everyMs: opts.everyMs },
  );

  const onProgress = (report: IndexProgressReport) => {
    lastLine = formatIndexProgressLine(report);
    if (overwrite) {
      paintOverwrite(lastLine);
      if (report.phase === 'done' || report.phase === 'start') {
        // Keep a durable line for phase boundaries.
        write(`\n${lastLine}\n`);
        usedOverwrite = false;
      }
    } else {
      emitNewline(report);
    }
  };

  if (overwrite && heartbeatMs > 0) {
    timer = setInterval(() => {
      paintOverwrite(lastLine);
    }, heartbeatMs);
    // Unref so heartbeat alone does not keep the process alive.
    timer.unref?.();
  }

  return {
    onProgress,
    stop: () => {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
      if (usedOverwrite) {
        write('\n');
        usedOverwrite = false;
      }
    },
  };
}
