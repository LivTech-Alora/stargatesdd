import path from 'node:path';
import type { EdgeRecord } from '../../../../domain/types.js';
import type { ParseSourceResult } from '../types.js';

const BODY_MAX = 8000;

function viewBasename(ref: string): string {
  let s = String(ref || '').trim().replace(/\.cshtml$/i, '');
  const slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  if (slash >= 0) s = s.slice(slash + 1);
  return s;
}

function pushEdge(
  edges: EdgeRecord[],
  seen: Set<string>,
  sourcePath: string,
  sourceName: string,
  targetName: string,
  relation: string,
): void {
  if (!targetName) return;
  const key = `${relation}:${targetName}`;
  if (seen.has(key)) return;
  seen.add(key);
  edges.push({ sourcePath, sourceName, targetName, relation });
}

function firstQuotedArgs(argsText: string, n = 2): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(argsText)) && out.length < n) out.push(m[1]!);
  return out;
}

/** Custom Razor / .cshtml parser → view/partial-view + render-graph edges. */
export function parseRazor(content: string, filePath: string): ParseSourceResult {
  const base = path.basename(filePath).replace(/\.cshtml$/i, '');
  const isPartial = base.startsWith('_');
  const name = base;
  const type = isPartial ? 'partial-view' : 'view';
  const edges: EdgeRecord[] = [];
  const seen = new Set<string>();

  const model = content.match(/@model\s+([\w.<>,\[\]?]+)/);
  if (model?.[1]) {
    pushEdge(edges, seen, filePath, name, model[1].replace(/[<>[\]?].*$/, ''), 'uses-model');
  }

  const layout = content.match(/\bLayout\s*=\s*"([^"]+)"/);
  if (layout?.[1] && !/null/i.test(layout[1])) {
    pushEdge(edges, seen, filePath, name, viewBasename(layout[1]), 'uses-layout');
  }

  const partialRe =
    /@?(?:await\s+)?Html\.(?:Partial|RenderPartial|PartialAsync|RenderPartialAsync)\s*\(\s*"([^"]+)"/g;
  let pm: RegExpExecArray | null;
  while ((pm = partialRe.exec(content))) {
    pushEdge(edges, seen, filePath, name, viewBasename(pm[1]!), 'renders-partial');
  }
  const tagPartialRe = /<partial\s+[^>]*name\s*=\s*"([^"]+)"/g;
  while ((pm = tagPartialRe.exec(content))) {
    pushEdge(edges, seen, filePath, name, viewBasename(pm[1]!), 'renders-partial');
  }

  const actionRe =
    /(Url\.Action|Html\.ActionLink|Html\.RenderAction|Html\.Action|Html\.BeginForm)\s*\(([^;)]*)\)/g;
  let am: RegExpExecArray | null;
  while ((am = actionRe.exec(content))) {
    const helper = am[1]!;
    const args = firstQuotedArgs(am[2] ?? '', 3);
    let action: string | undefined;
    let controller: string | undefined;
    if (helper === 'Html.ActionLink') {
      action = args[1];
      controller = args[2];
    } else {
      action = args[0];
      controller = args[1];
    }
    if (action) {
      pushEdge(
        edges,
        seen,
        filePath,
        name,
        controller ? `${controller}.${action}` : action,
        'calls-action',
      );
    }
  }

  const lines = content.split(/\r?\n/);
  return {
    languageId: 'razor',
    symbols: [
      {
        name,
        type,
        startLine: 1,
        endLine: Math.max(lines.length, 1),
        body: content.slice(0, BODY_MAX),
        startIndex: 0,
        endIndex: content.length,
      },
    ],
    edges,
  };
}
