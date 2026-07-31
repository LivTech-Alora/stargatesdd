/**
 * KISS SQL object extraction from SSDT / T-SQL scripts (ADR-0035 Phase 1–2).
 * Phase 2: FK edges via FOREIGN KEY … REFERENCES (inline + ALTER TABLE).
 * Types policy: include when CREATE TYPE parses; skip script-only under Types/.
 */

export type SqlObjectKind =
  | 'table'
  | 'procedure'
  | 'function'
  | 'view'
  | 'type'
  | 'sql-script';

export interface ParsedSqlObject {
  name: string;
  type: SqlObjectKind;
  /** Object text or whole file for FTS body. */
  body: string;
}

export interface ParsedForeignKey {
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
}

/** Strip [dbo].[Name] / dbo.Name / [Name] → Name. */
export function stripSqlBrackets(raw: string): string {
  let s = String(raw || '').trim();
  if (!s) return '';
  const schemaObj = s.match(/^\[([^\]]+)\]\.\[([^\]]+)\]$/);
  if (schemaObj) return schemaObj[2]!;
  const dotted = s.match(/^(?:\[?dbo\]?\.)?\[?([A-Za-z_][\w]*)\]?$/i);
  if (dotted) return dotted[1]!;
  const bracketed = s.match(/^\[([^\]]+)\]$/);
  if (bracketed) return bracketed[1]!;
  return s.replace(/^\[|\]$/g, '');
}

const CREATE_RE =
  /\bCREATE\s+(?:OR\s+ALTER\s+)?(PROC(?:EDURE)?|FUNCTION|VIEW|TABLE|TYPE)\s+([\w.\[\]]+)/gi;

/** Inline or ALTER: FOREIGN KEY ([col]) REFERENCES [schema].[table] ([col]) */
const FK_RE =
  /FOREIGN\s+KEY\s*\(\s*\[?([\w]+)\]?\s*\)\s*REFERENCES\s+([\w.\[\]]+)\s*\(\s*\[?([\w]+)\]?\s*\)/gi;

function kindFromKeyword(kw: string): SqlObjectKind {
  const k = kw.toUpperCase();
  if (k === 'TABLE') return 'table';
  if (k === 'VIEW') return 'view';
  if (k === 'FUNCTION') return 'function';
  if (k === 'TYPE') return 'type';
  return 'procedure';
}

/**
 * Extract the first CREATE … object from a script; else one sql-script named from the file.
 */
export function parseSqlScript(
  content: string,
  fileBaseName: string,
): ParsedSqlObject {
  CREATE_RE.lastIndex = 0;
  const match = CREATE_RE.exec(content);
  if (match) {
    const type = kindFromKeyword(match[1]!);
    const name = stripSqlBrackets(match[2]!) || fileBaseName.replace(/\.sql$/i, '');
    return { name, type, body: content };
  }
  const name = fileBaseName.replace(/\.sql$/i, '') || fileBaseName;
  return { name, type: 'sql-script', body: content };
}

/**
 * Extract FK pairs from a table script. `defaultFromTable` used when CREATE TABLE
 * embeds CONSTRAINT FOREIGN KEY without ALTER TABLE.
 */
export function parseForeignKeys(
  content: string,
  defaultFromTable: string,
): ParsedForeignKey[] {
  const out: ParsedForeignKey[] = [];
  const seen = new Set<string>();

  const pushFk = (
    fromTable: string,
    fromColumn: string,
    toTableRaw: string,
    toColumn: string,
  ) => {
    const toTable = stripSqlBrackets(toTableRaw);
    const from = stripSqlBrackets(fromTable) || defaultFromTable;
    if (!from || !toTable || !fromColumn || !toColumn) return;
    const key = `${from}\0${fromColumn}\0${toTable}\0${toColumn}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ fromTable: from, fromColumn, toTable, toColumn });
  };

  // ALTER TABLE [dbo].[Child] … FOREIGN KEY … (may appear after CREATE)
  const alterRe = /ALTER\s+TABLE\s+([\w.\[\]]+)/gi;
  let alterMatch: RegExpExecArray | null;
  const alterStarts: Array<{ fromTable: string; index: number }> = [];
  while ((alterMatch = alterRe.exec(content))) {
    alterStarts.push({
      fromTable: stripSqlBrackets(alterMatch[1]!),
      index: alterMatch.index,
    });
  }
  for (let i = 0; i < alterStarts.length; i++) {
    const start = alterStarts[i]!;
    const end = alterStarts[i + 1]?.index ?? content.length;
    const chunk = content.slice(start.index, end);
    FK_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = FK_RE.exec(chunk))) {
      pushFk(start.fromTable, m[1]!, m[2]!, m[3]!);
    }
  }

  // Inline CONSTRAINT … FOREIGN KEY inside CREATE TABLE body
  FK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FK_RE.exec(content))) {
    pushFk(defaultFromTable, m[1]!, m[2]!, m[3]!);
  }

  return out;
}

/** Folder hint under dbo/ (SSDT layout). */
export function typeHintFromPath(repoRelativePath: string): SqlObjectKind | null {
  const p = repoRelativePath.replace(/\\/g, '/').toLowerCase();
  if (p.includes('/tables/') || /\/tables\/[^/]+\.sql$/.test(p)) {
    return 'table';
  }
  if (p.includes('/stored procedures/') || p.includes('/storedprocedures/')) {
    return 'procedure';
  }
  if (p.includes('/functions/')) return 'function';
  if (p.includes('/views/')) return 'view';
  if (p.includes('/types/')) return 'type';
  return null;
}

export function resolveSqlObjectType(
  parsed: ParsedSqlObject,
  repoRelativePath: string,
): SqlObjectKind {
  if (parsed.type !== 'sql-script') return parsed.type;
  return typeHintFromPath(repoRelativePath) ?? 'sql-script';
}

/**
 * ADR-0035 Types policy: keep CREATE TYPE artifacts; drop noisy script-only
 * files under dbo/Types (no CREATE TYPE / no typed folder promotion).
 */
export function shouldIndexSqlArtifact(
  type: SqlObjectKind,
  repoRelativePath: string,
): boolean {
  const p = repoRelativePath.replace(/\\/g, '/').toLowerCase();
  const underTypes = p.includes('/types/');
  if (!underTypes) return true;
  return type === 'type';
}
