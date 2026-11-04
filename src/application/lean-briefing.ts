import type { StatusReport } from '../domain/types.js';

export const LEAN_BRIEFING_MAX_CHARS = 500;

export type LeanBriefingInput = {
  status?: StatusReport | null;
  doctorOk?: boolean | null;
  /** Override tip text (tests). */
  tip?: string;
};

/**
 * Build a tiny SessionStart briefing for Claude Code hooks (ADR-0046 O1).
 * Plain text, capped at LEAN_BRIEFING_MAX_CHARS — no transcripts, no rankings.
 */
export function buildLeanBriefing(input: LeanBriefingInput = {}): string {
  const tip = input.tip ?? 'Tip: discover→search→neighbors';
  const roots = input.status?.roots;
  const repos = input.status?.repos ?? [];
  const lexicalReady =
    repos.length === 0 ? undefined : repos.some((r) => r.lexicalReady === true);
  const primary = input.status?.workspaceRoot ?? (repos.length === 1 ? repos[0]?.path : undefined);

  const parts: string[] = ['StarGate:'];
  if (lexicalReady === true) parts.push('lexicalReady=yes');
  else if (lexicalReady === false) parts.push('lexicalReady=no');
  else parts.push('lexicalReady=?');

  if (primary) {
    const short = shortenPath(primary, 80);
    parts.push(`primary=${short}`);
  }

  if (roots) {
    parts.push(`roots=${roots.tier}`);
    if (repos.length > 1) parts.push(`units=${repos.length}`);
  }

  if (input.doctorOk === true) parts.push('doctor=ok');
  else if (input.doctorOk === false) parts.push('doctor=fail');

  parts.push(tip);

  let out = parts.join(' ');
  if (out.length <= LEAN_BRIEFING_MAX_CHARS) return out;
  return `${out.slice(0, LEAN_BRIEFING_MAX_CHARS - 1)}…`;
}

function shortenPath(p: string, max: number): string {
  const norm = p.replace(/\\/g, '/');
  if (norm.length <= max) return norm;
  return `…${norm.slice(-(max - 1))}`;
}
