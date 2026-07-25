import path from 'node:path';
import type { EdgeRecord } from '../../../../domain/types.js';
import type { ParsedSymbol, ParseSourceResult } from '../types.js';

const BODY_MAX = 8000;

const TYPE_KIND: Record<string, string> = {
  Class: 'class',
  Module: 'module',
  Structure: 'struct',
  Interface: 'interface',
  Enum: 'enum',
};

function joinContinuations(text: string): string {
  return String(text || '').replace(/_[ \t]*\r?\n[ \t]*/g, ' ');
}

function stripComments(text: string): string {
  return text.replace(/'[^\r\n]*/g, '').replace(/^\s*Rem\b[^\r\n]*/gim, '');
}

function pushEdge(
  edges: EdgeRecord[],
  seen: Set<string>,
  sourcePath: string,
  sourceName: string,
  targetName: string,
  relation: string,
): void {
  if (!sourceName || !targetName) return;
  const key = `${relation}:${sourceName}->${targetName}`;
  if (seen.has(key)) return;
  seen.add(key);
  edges.push({ sourcePath, sourceName, targetName, relation });
}

interface DefRec {
  name: string;
  type: string;
  startIndex: number;
  bodyEnd: number;
  signature: string;
  edges: EdgeRecord[];
}

/** Custom VB.NET parser (no ABI-compatible WASM in tree-sitter-wasms). */
export function parseVbnet(content: string, filePath: string): ParseSourceResult {
  const raw = String(content || '');
  const srcText = stripComments(joinContinuations(raw));
  const records = new Map<string, DefRec>();
  const edgeSeen = new Set<string>();

  const ensure = (name: string, type: string, startIndex: number, signature: string): DefRec => {
    const existing = records.get(name);
    if (existing) return existing;
    const rec: DefRec = {
      name,
      type,
      startIndex,
      signature: signature.slice(0, 200),
      bodyEnd: srcText.length,
      edges: [],
    };
    records.set(name, rec);
    return rec;
  };

  const typeRe =
    /^[ \t]*(?:(?:Public|Private|Friend|Protected|Partial|NotInheritable|MustInherit|Shadows|Shared)\b[ \t]*)*(Class|Module|Structure|Interface|Enum)[ \t]+([A-Za-z_][\w]*)/gim;
  let m: RegExpExecArray | null;
  while ((m = typeRe.exec(srcText))) {
    ensure(m[2]!, TYPE_KIND[m[1]!] || 'class', m.index, m[0]!.trim());
  }

  const methodRe =
    /^[ \t]*(?:(?:Public|Private|Friend|Protected|Shared|Overloads|Overrides|Overridable|NotOverridable|MustOverride|Shadows|Partial|Async|Iterator)\b[ \t]*)*(Sub|Function)[ \t]+(New|[A-Za-z_][\w]*)[ \t]*(?:\(|$)/gim;
  while ((m = methodRe.exec(srcText))) {
    const kind = m[1]!.toLowerCase() === 'function' ? 'function' : 'method';
    const lineEnd = srcText.indexOf('\n', m.index);
    const signature = srcText.slice(m.index, lineEnd < 0 ? m.index + 180 : lineEnd).trim();
    ensure(m[2]!, kind, m.index, signature);
  }

  const propRe =
    /^[ \t]*(?:(?:Public|Private|Friend|Protected|Shared|ReadOnly|WriteOnly|Default|Overloads|Overrides|Overridable|Shadows)\b[ \t]*)*Property[ \t]+([A-Za-z_][\w]*)/gim;
  while ((m = propRe.exec(srcText))) {
    const lineEnd = srcText.indexOf('\n', m.index);
    const signature = srcText.slice(m.index, lineEnd < 0 ? m.index + 160 : lineEnd).trim();
    ensure(m[1]!, 'property', m.index, signature);
  }

  if (records.size === 0) {
    const lines = raw.split(/\r?\n/);
    return {
      languageId: 'vbnet',
      symbols: [
        {
          name: path.basename(filePath),
          type: 'file',
          startLine: 1,
          endLine: Math.max(lines.length, 1),
          body: raw.slice(0, BODY_MAX),
          startIndex: 0,
          endIndex: raw.length,
        },
      ],
      edges: [],
    };
  }

  const ordered = [...records.values()].sort((a, b) => a.startIndex - b.startIndex);
  for (let i = 0; i < ordered.length; i++) {
    ordered[i]!.bodyEnd = i + 1 < ordered.length ? ordered[i + 1]!.startIndex : srcText.length;
  }

  const ownerAt = (index: number): DefRec | null => {
    let best: DefRec | null = null;
    for (const d of ordered) {
      if (index >= d.startIndex && index < d.bodyEnd) {
        if (!best || d.bodyEnd - d.startIndex < best.bodyEnd - best.startIndex) best = d;
      }
    }
    return best;
  };

  const inheritsRe = /^[ \t]*Inherits[ \t]+([A-Za-z_][\w.]*)/gim;
  while ((m = inheritsRe.exec(srcText))) {
    const owner = ownerAt(m.index);
    if (!owner || (owner.type !== 'class' && owner.type !== 'interface' && owner.type !== 'module')) {
      continue;
    }
    pushEdge(owner.edges, edgeSeen, filePath, owner.name, m[1]!.split('.').pop()!, 'extends');
  }

  const implementsRe = /^[ \t]*Implements[ \t]+(.+?)\s*$/gim;
  while ((m = implementsRe.exec(srcText))) {
    const owner = ownerAt(m.index);
    if (!owner || (owner.type !== 'class' && owner.type !== 'struct' && owner.type !== 'module')) {
      continue;
    }
    for (const part of m[1]!.split(',')) {
      const iface = part.trim().split('.').pop();
      if (iface && /^[A-Za-z_]/.test(iface)) {
        pushEdge(owner.edges, edgeSeen, filePath, owner.name, iface, 'implements');
      }
    }
  }

  const callRe = /\b(?:([A-Za-z_][\w]*)\.)?([A-Za-z_][\w]*)\s*\(/g;
  while ((m = callRe.exec(srcText))) {
    const callee = m[2]!;
    if (
      /^(If|While|For|Select|Catch|Using|With|SyncLock|CType|DirectCast|TryCast|GetType|AddressOf|New)$/i.test(
        callee,
      )
    ) {
      continue;
    }
    const before = srcText.slice(Math.max(0, m.index - 24), m.index);
    if (/\b(Sub|Function|Property)\s+$/i.test(before)) continue;
    const owner = ownerAt(m.index);
    if (
      !owner ||
      owner.type === 'class' ||
      owner.type === 'module' ||
      owner.type === 'struct' ||
      owner.type === 'interface' ||
      owner.type === 'enum'
    ) {
      continue;
    }
    if (callee === owner.name) continue;
    pushEdge(owner.edges, edgeSeen, filePath, owner.name, callee, 'calls');
  }

  const lineOf = (index: number): number => {
    let line = 1;
    for (let i = 0; i < index && i < raw.length; i++) {
      if (raw.charCodeAt(i) === 10) line++;
    }
    return line;
  };

  const symbols: ParsedSymbol[] = [];
  const edges: EdgeRecord[] = [];
  for (const d of ordered) {
    const body = srcText.slice(d.startIndex, d.bodyEnd);
    symbols.push({
      name: d.name,
      type: d.type,
      startLine: lineOf(Math.min(d.startIndex, Math.max(raw.length - 1, 0))),
      endLine: lineOf(Math.min(d.bodyEnd - 1, Math.max(raw.length - 1, 0))),
      body: body.slice(0, BODY_MAX),
      startIndex: d.startIndex,
      endIndex: d.bodyEnd,
    });
    edges.push(...d.edges);
  }

  return { languageId: 'vbnet', symbols, edges };
}
