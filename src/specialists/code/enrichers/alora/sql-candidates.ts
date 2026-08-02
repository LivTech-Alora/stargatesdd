/**
 * Alora SQL object name extraction.
 *
 * Prefer AST call-sites (C#) or regex API-first (VB.NET) for CommandSolver /
 * SqlCommand / execute helpers + string literals.
 * Known execute APIs promote SQL-looking literals to strong (API-first).
 * Weak path: high-signal PRC_/FN_/RPT_* literals still in method bodies.
 * SP_* is never strong-by-prefix; weak body skips SP_ (API-first covers execute sites).
 * Never opens a second DB; edges stay dangling (target_id null when absent).
 */

import type { TsNode } from './ast-shape.js';
import type { AloraPass } from './pass.js';
import { findInnermostSymbol, pushEdge } from './pass.js';
import { ALORA_RELATIONS } from './relations.js';

/** Candidate SQL object names in a C# body (legacy / weak scan). */
export function sqlCandidates(body: string): string[] {
  return sqlCandidatesWithConfidence(body).map((c) => c.name);
}

/** Alora procedures are PRC_[SECTION]_*; functions FN_*; reports RPT_*. */
const PRC_RE = /^PRC_([A-Z0-9]+)_/;
const FN_RE = /^FN_/;
const RPT_RE = /^RPT_/;
/** Obvious non-SQL identifiers that share underscore style. */
const REJECT_PREFIX = /^(FK_|PK_|IX_|UX_|DF_|CK_|AK_)/i;

/** Known execute / command APIs that pass SQL object names as string args. */
const KNOWN_SQL_CALLEES =
  /^(CommandSolver|ExecuteNonQuery|ExecuteReader|ExecuteScalar|ExecuteSql|ExecuteSqlCommand|ExecuteSqlRaw|ExecuteProcedure|SqlCommand|CreateCommand|FromSqlRaw|FromSqlInterpolated)$/i;

export type SqlConfidence = 'strong' | 'weak';

export interface SqlCandidateConfidence {
  confidence: SqlConfidence;
  section: string | null;
}

export function sqlCandidateConfidence(name: string): SqlCandidateConfidence {
  const n = String(name || '').toUpperCase();
  if (REJECT_PREFIX.test(n)) return { confidence: 'weak', section: null };
  const prcMatch = n.match(PRC_RE);
  if (prcMatch) return { confidence: 'strong', section: prcMatch[1]! };
  if (FN_RE.test(n)) return { confidence: 'strong', section: null };
  if (RPT_RE.test(n)) return { confidence: 'strong', section: null };
  // SP_* is not strong-by-prefix (ambiguous vs SQL Server sp_*); API-first may still promote.
  return { confidence: 'weak', section: null };
}

export interface SqlCandidateWithConfidence extends SqlCandidateConfidence {
  name: string;
}

export interface SqlCallSite extends SqlCandidateWithConfidence {
  /** Callee method/type when extracted from an invocation. */
  callee?: string;
  /** Raw string literal (or fragment) that produced the name. */
  literal?: string;
  startIndex: number;
}

/**
 * Normalize `[dbo].[Payer_Delete]` / `dbo.Payer_Delete` / bare names → `Payer_Delete`.
 * Returns null when the token is empty or a rejected prefix.
 */
export function normalizeSqlObjectName(raw: string): string | null {
  let s = String(raw || '').trim();
  if (!s) return null;
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1);
  }
  if (s.startsWith('@')) s = s.slice(1);
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1);
  }
  s = s.trim();

  const schemaObj = s.match(/^\[([^\]]+)\]\.\[([^\]]+)\]$/);
  if (schemaObj) {
    const name = schemaObj[2]!;
    return REJECT_PREFIX.test(name) ? null : name;
  }
  const bracketed = s.match(/^\[([^\]]+)\]$/);
  if (bracketed) {
    const name = bracketed[1]!;
    return REJECT_PREFIX.test(name) ? null : name;
  }
  const dotted = s.match(/^(?:dbo\.)?([A-Za-z][A-Za-z0-9_]*)$/i);
  if (dotted) {
    const name = dotted[1]!;
    return REJECT_PREFIX.test(name) ? null : name;
  }
  return null;
}

/** Pull SQL object names from a string literal (bracketed, EXEC, or bare token). */
export function extractSqlNamesFromLiteral(literal: string): string[] {
  const text = String(literal || '');
  const out: string[] = [];
  const seen = new Set<string>();

  const push = (name: string | null) => {
    if (!name || seen.has(name) || REJECT_PREFIX.test(name)) return;
    if (!/_/.test(name) && !/^(PRC_|FN_|RPT_)/i.test(name)) return;
    if (name.length < 5) return;
    seen.add(name);
    out.push(name);
  };

  const whole = normalizeSqlObjectName(text);
  push(whole);

  const bracketRe = /\[([^\]]+)\]\.\[([^\]]+)\]|\[([^\]]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = bracketRe.exec(text))) {
    push(m[2] || m[3] || null);
  }

  const execRe =
    /\b(?:EXEC(?:UTE)?)\s+(?:(?:\[[^\]]+\]|[A-Za-z]\w*)\.)?(?:\[([^\]]+)\]|([A-Za-z][A-Za-z0-9_]*))/gi;
  while ((m = execRe.exec(text))) {
    push(m[1] || m[2] || null);
  }

  return out;
}

function calleeName(fnNode: TsNode): string | null {
  if (fnNode.type === 'identifier') return fnNode.text;
  if (fnNode.type === 'member_access_expression') {
    for (let i = fnNode.namedChildCount - 1; i >= 0; i--) {
      const c = fnNode.namedChild(i);
      if (c && c.type === 'identifier') return c.text;
    }
  }
  return null;
}

function collectStringLiterals(node: TsNode, out: Array<{ text: string; startIndex: number }>): void {
  if (node.type === 'string_literal' || node.type === 'verbatim_string_literal') {
    out.push({ text: node.text, startIndex: node.startIndex });
    return;
  }
  for (let i = 0; i < node.namedChildCount; i++) {
    const child = node.namedChild(i);
    if (child) collectStringLiterals(child, out);
  }
}

function isKnownSqlCallee(name: string): boolean {
  return KNOWN_SQL_CALLEES.test(name);
}

/**
 * Walk a C# tree-sitter root for SQL call-sites and high-signal string literals.
 *
 * Confidence:
 * - `calls-sql-strong` / strong: known execute API + SQL-looking literal (API-first),
 *   or strong-by-prefix PRC_* / FN_* / RPT_*
 * - `calls-sql` / weak: reserved for non-API paths that are not strong-by-prefix
 * Weak body path (no known callee): PRC_/FN_/RPT_* only — skip SP_*; reject FK_* noise.
 */
export function extractSqlCallSites(root: TsNode): SqlCallSite[] {
  const out: SqlCallSite[] = [];
  const seen = new Set<string>();

  const pushSite = (site: SqlCallSite) => {
    const key = `${site.name}\0${site.startIndex}\0${site.callee ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(site);
  };

  const visit = (node: TsNode): void => {
    if (node.type === 'invocation_expression' || node.type === 'object_creation_expression') {
      const fn = node.namedChild(0);
      const callee = fn ? calleeName(fn) : null;
      if (callee && isKnownSqlCallee(callee)) {
        const literals: Array<{ text: string; startIndex: number }> = [];
        collectStringLiterals(node, literals);
        for (const lit of literals) {
          for (const name of extractSqlNamesFromLiteral(lit.text)) {
            const conf = sqlCandidateConfidence(name);
            // API-first: execute call-site + SQL-looking name → strong.
            pushSite({
              name,
              confidence: 'strong',
              section: conf.section,
              callee,
              literal: lit.text,
              startIndex: lit.startIndex,
            });
          }
        }
      }
    }

    // High-signal bracketed / EXEC literals anywhere (strong-by-prefix only).
    if (node.type === 'string_literal' || node.type === 'verbatim_string_literal') {
      for (const name of extractSqlNamesFromLiteral(node.text)) {
        const conf = sqlCandidateConfidence(name);
        if (conf.confidence !== 'strong') continue;
        pushSite({
          name,
          confidence: conf.confidence,
          section: conf.section,
          literal: node.text,
          startIndex: node.startIndex,
        });
      }
    }

    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i);
      if (child) visit(child);
    }
  };

  visit(root);
  return out;
}

/**
 * Strip line (`//`) and block comments while preserving string / char literals.
 * Used by the weak body path so doc mentions are not treated as SQL calls.
 */
export function stripCsharpCommentsForSqlScan(body: string): string {
  const s = String(body || '');
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    const n = s[i + 1];

    if (c === '@' && n === '"') {
      out += '@"';
      i += 2;
      while (i < s.length) {
        if (s[i] === '"' && s[i + 1] === '"') {
          out += '""';
          i += 2;
          continue;
        }
        out += s[i]!;
        if (s[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (c === '"' || c === "'") {
      const quote = c;
      out += c;
      i += 1;
      while (i < s.length) {
        if (s[i] === '\\' && i + 1 < s.length) {
          out += s[i]! + s[i + 1]!;
          i += 2;
          continue;
        }
        out += s[i]!;
        if (s[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (c === '/' && n === '/') {
      while (i < s.length && s[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i + 1 < s.length && !(s[i] === '*' && s[i + 1] === '/')) i += 1;
      i += 2;
      out += ' ';
      continue;
    }

    out += c;
    i += 1;
  }
  return out;
}

/**
 * Weak path: method-body scan for remaining PRC_/FN_/RPT_* tokens only.
 * Skips SP_* (v1), FK_/PK_ constraint noise, comment-only mentions, and other underscore names.
 */
export function sqlCandidatesWithConfidence(body: string): SqlCandidateWithConfidence[] {
  const out: SqlCandidateWithConfidence[] = [];
  const seen = new Set<string>();
  const scanBody = stripCsharpCommentsForSqlScan(body);

  for (const name of extractSqlNamesFromLiteral(scanBody)) {
    const conf = sqlCandidateConfidence(name);
    if (conf.confidence !== 'strong') continue;
    if (seen.has(name)) continue;
    seen.add(name);
    out.push({ name, ...conf });
  }

  // Bare PRC_/FN_/RPT_* identifiers not wrapped in brackets (not SP_*).
  const re = /\b((?:PRC|FN|RPT)_[A-Za-z0-9_]+)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(scanBody))) {
    const name = m[1]!;
    if (seen.has(name) || REJECT_PREFIX.test(name)) continue;
    const conf = sqlCandidateConfidence(name);
    if (conf.confidence !== 'strong') continue;
    seen.add(name);
    out.push({ name, ...conf });
  }

  return out;
}

/**
 * Strip VB line comments (`'` / `Rem`) while preserving string literals.
 * Used by the VB text API-first path so comment-only mentions are not call-sites.
 */
export function stripVbCommentsForSqlScan(body: string): string {
  const s = String(body || '');
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;

    if (c === '"') {
      out += c;
      i += 1;
      while (i < s.length) {
        if (s[i] === '"' && s[i + 1] === '"') {
          out += '""';
          i += 2;
          continue;
        }
        out += s[i]!;
        if (s[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (c === "'") {
      while (i < s.length && s[i] !== '\n') i += 1;
      continue;
    }

    const atLineStart = i === 0 || s[i - 1] === '\n';
    if (atLineStart && /^\s*Rem\b/i.test(s.slice(i))) {
      while (i < s.length && s[i] !== '\n') i += 1;
      continue;
    }

    out += c;
    i += 1;
  }
  return out;
}

/**
 * Regex API-first sites for languages without tree-sitter (VB.NET).
 * Matches SqlCommand construction / known execute helpers with a string literal arg.
 * Same confidence contract as AST extractSqlCallSites: API + SQL-looking name → strong.
 */
export function extractSqlApiSitesFromText(text: string): SqlCallSite[] {
  const out: SqlCallSite[] = [];
  const seen = new Set<string>();
  const scan = stripVbCommentsForSqlScan(stripCsharpCommentsForSqlScan(text));

  const pushSite = (site: SqlCallSite) => {
    const key = `${site.name}\0${site.startIndex}\0${site.callee ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(site);
  };

  const emitFromLiteral = (callee: string, literal: string, startIndex: number) => {
    if (!isKnownSqlCallee(callee)) return;
    for (const name of extractSqlNamesFromLiteral(literal)) {
      const conf = sqlCandidateConfidence(name);
      pushSite({
        name,
        confidence: 'strong',
        section: conf.section,
        callee,
        literal,
        startIndex,
      });
    }
  };

  // New SqlCommand("…") / SqlCommand("…")
  const sqlCmdRe = /\b(?:New\s+)?(SqlCommand)\s*\(\s*("([^"]*)"|'([^']*)')/gi;
  let m: RegExpExecArray | null;
  while ((m = sqlCmdRe.exec(scan))) {
    const literal = m[2]!;
    emitFromLiteral(m[1]!, literal, m.index);
  }

  // Known execute / command helpers: Foo("name") or Foo(conn, "name")
  const execRe =
    /\b(CommandSolver|ExecuteNonQuery|ExecuteReader|ExecuteScalar|ExecuteSql|ExecuteSqlCommand|ExecuteSqlRaw|ExecuteProcedure|CreateCommand|FromSqlRaw|FromSqlInterpolated)\s*\((?:[^"'()]*?,\s*)*?("([^"]*)"|'([^']*)')/gi;
  while ((m = execRe.exec(scan))) {
    const literal = m[2]!;
    emitFromLiteral(m[1]!, literal, m.index);
  }

  return out;
}

function emitSqlEdge(
  output: Parameters<AloraPass>[1],
  filePath: string,
  sourceName: string,
  targetName: string,
  confidence: SqlConfidence,
  seenCalls: Set<string>,
): void {
  const key = `${sourceName}\0${targetName}`;
  if (seenCalls.has(key)) return;
  const relation =
    confidence === 'strong' ? ALORA_RELATIONS.callsSqlStrong : ALORA_RELATIONS.callsSql;
  pushEdge(output, filePath, sourceName, targetName, relation);
  seenCalls.add(key);
}

/** Add SQL call edges from AST call-sites (C#), text API-first (VB), then weak body scan. */
export const runSqlPass: AloraPass = (ctx, output) => {
  if (ctx.languageId !== 'csharp' && ctx.languageId !== 'vbnet') return;

  const seenCalls = new Set<string>();
  if (ctx.languageId === 'csharp' && ctx.treeRoot) {
    for (const site of extractSqlCallSites(ctx.treeRoot)) {
      const enclosing = findInnermostSymbol(output.symbols, site.startIndex);
      if (!enclosing || (enclosing.type !== 'method' && enclosing.type !== 'function')) {
        continue;
      }
      emitSqlEdge(
        output,
        ctx.filePath,
        enclosing.name,
        site.name,
        site.confidence,
        seenCalls,
      );
    }
  }

  // VB has no tree-sitter root; regex API-first on method/function bodies (ADR-0038).
  if (ctx.languageId === 'vbnet') {
    for (const symbol of output.symbols) {
      if (symbol.type !== 'method' && symbol.type !== 'function') continue;
      for (const site of extractSqlApiSitesFromText(symbol.body)) {
        emitSqlEdge(
          output,
          ctx.filePath,
          symbol.name,
          site.name,
          site.confidence,
          seenCalls,
        );
      }
    }
  }

  for (const symbol of output.symbols) {
    if (symbol.type !== 'method' && symbol.type !== 'function') continue;
    for (const candidate of sqlCandidatesWithConfidence(symbol.body)) {
      emitSqlEdge(
        output,
        ctx.filePath,
        symbol.name,
        candidate.name,
        candidate.confidence,
        seenCalls,
      );
    }
  }
};
