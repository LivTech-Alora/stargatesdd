import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Parser, Language, Query } from 'web-tree-sitter';
import type { EdgeRecord } from '../../../domain/types.js';
import type { CodeEnricher } from '../enrichers/types.js';
import {
  resolveLanguage,
  type LanguageConfig,
  type WasmLanguageConfig,
} from './languages.js';
import type { ParsedSymbol, ParseSourceResult } from './types.js';

export type { ParsedSymbol, ParseSourceResult } from './types.js';

const BODY_MAX = 8000;
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));

interface CachedLang {
  language: Language;
  query: Query;
}

interface DefCapture {
  name: string;
  type: string;
  startIndex: number;
  endIndex: number;
  startRow: number;
  endRow: number;
}

let initPromise: Promise<void> | null = null;
const langCache = new Map<string, CachedLang>();

function wasmOutDir(): string {
  return path.dirname(require.resolve('tree-sitter-wasms/out/tree-sitter-javascript.wasm'));
}

function webTreeSitterDir(): string {
  return path.dirname(require.resolve('web-tree-sitter'));
}

function ensureInit(): Promise<void> {
  if (!initPromise) {
    const dir = webTreeSitterDir();
    initPromise = Parser.init({
      locateFile: (file: string) => path.join(dir, file),
    });
  }
  return initPromise;
}

async function loadLanguage(cfg: WasmLanguageConfig): Promise<CachedLang> {
  const cached = langCache.get(cfg.id);
  if (cached) return cached;

  await ensureInit();
  const language = await Language.load(path.join(wasmOutDir(), cfg.wasmFile));
  const queryPath = path.join(HERE, 'queries', cfg.queryFile);
  const querySource = fs.readFileSync(queryPath, 'utf8');
  const query = new Query(language, querySource);
  const entry = { language, query };
  langCache.set(cfg.id, entry);
  return entry;
}

function kindToType(captureName: string): string {
  const kind = captureName.slice('definition.'.length);
  return kind || 'symbol';
}

function refRelation(captureName: string): string {
  const kind = captureName.slice('reference.'.length);
  if (kind === 'class') return 'extends';
  if (kind === 'interface') return 'implements';
  return 'calls';
}

/** C# base_list mixes bases + interfaces; I-prefix → implements. */
function reclassifyHeritage(langId: string, relation: string, targetName: string): string {
  if (langId === 'csharp' && relation === 'extends' && /^I[A-Z]/.test(targetName)) {
    return 'implements';
  }
  return relation;
}

function boundBody(content: string, start: number, end: number): string {
  return content.slice(start, Math.min(end, start + BODY_MAX));
}

function findInnermostDef(defs: DefCapture[], start: number, end: number): DefCapture | null {
  let best: DefCapture | null = null;
  let bestSpan = Number.POSITIVE_INFINITY;
  for (const d of defs) {
    if (d.startIndex <= start && d.endIndex >= end) {
      const span = d.endIndex - d.startIndex;
      if (span < bestSpan) {
        best = d;
        bestSpan = span;
      }
    }
  }
  return best;
}

export interface ParseSourceOptions {
  /** Extension → language map for enabled languages. */
  extMap?: Map<string, LanguageConfig>;
  enrichers?: CodeEnricher[];
}

/**
 * Parse source with tree-sitter tags or a custom parser.
 * Unknown / disabled extensions → empty result.
 * File-level symbol only when there are no named definitions (wasm path).
 */
export async function parseSource(
  content: string,
  filePath: string,
  options: ParseSourceOptions = {},
): Promise<ParseSourceResult> {
  const cfg = resolveLanguage(filePath, options.extMap);
  if (!cfg) return { symbols: [], edges: [] };

  if (cfg.kind === 'custom') {
    let result = await cfg.parse(content, filePath);
    result = { ...result, languageId: result.languageId ?? cfg.id };
    return runEnrichers(result, content, filePath, options.enrichers);
  }

  const { language, query } = await loadLanguage(cfg);
  const parser = new Parser();
  parser.setLanguage(language);
  const tree = parser.parse(content);
  if (!tree) {
    parser.delete();
    return { symbols: [], edges: [], languageId: cfg.id };
  }

  try {
    const defs: DefCapture[] = [];
    const refs: Array<{
      targetName: string;
      relation: string;
      startIndex: number;
      endIndex: number;
    }> = [];

    for (const match of query.matches(tree.rootNode)) {
      let defCapture: {
        name: string;
        node: {
          startIndex: number;
          endIndex: number;
          startPosition: { row: number };
          endPosition: { row: number };
        };
      } | null = null;
      let nameText: string | null = null;
      let refCapture: {
        name: string;
        node: { startIndex: number; endIndex: number; text: string };
      } | null = null;

      for (const cap of match.captures) {
        if (cap.name.startsWith('definition.')) {
          defCapture = { name: cap.name, node: cap.node };
        } else if (cap.name === 'name') {
          nameText = cap.node.text;
        } else if (cap.name.startsWith('reference.')) {
          refCapture = { name: cap.name, node: cap.node };
        }
      }

      if (defCapture && nameText) {
        if (kindToType(defCapture.name) === 'method' && nameText === 'constructor') continue;
        defs.push({
          name: nameText,
          type: kindToType(defCapture.name),
          startIndex: defCapture.node.startIndex,
          endIndex: defCapture.node.endIndex,
          startRow: defCapture.node.startPosition.row,
          endRow: defCapture.node.endPosition.row,
        });
      } else if (refCapture) {
        const target = nameText ?? refCapture.node.text;
        if (!target) continue;
        const relation = reclassifyHeritage(cfg.id, refRelation(refCapture.name), target);
        refs.push({
          targetName: target,
          relation,
          startIndex: refCapture.node.startIndex,
          endIndex: refCapture.node.endIndex,
        });
      }
    }

    if (defs.length === 0) {
      const lines = content.split(/\r?\n/);
      let result: ParseSourceResult = {
        languageId: cfg.id,
        treeRoot: tree.rootNode,
        symbols: [
          {
            name: path.basename(filePath),
            type: 'file',
            startLine: 1,
            endLine: Math.max(lines.length, 1),
            body: content.slice(0, BODY_MAX),
            startIndex: 0,
            endIndex: content.length,
          },
        ],
        edges: [],
      };
      result = await runEnrichers(result, content, filePath, options.enrichers);
      return { ...result, treeRoot: undefined };
    }

    const symbols: ParsedSymbol[] = defs.map((d) => ({
      name: d.name,
      type: d.type,
      startLine: d.startRow + 1,
      endLine: d.endRow + 1,
      body: boundBody(content, d.startIndex, d.endIndex),
      startIndex: d.startIndex,
      endIndex: d.endIndex,
    }));

    const edges: EdgeRecord[] = [];
    const seen = new Set<string>();
    for (const ref of refs) {
      const enclosing = findInnermostDef(defs, ref.startIndex, ref.endIndex);
      if (!enclosing) continue;
      const key = `${ref.relation}\0${enclosing.name}\0${ref.targetName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        sourcePath: filePath,
        sourceName: enclosing.name,
        targetName: ref.targetName,
        relation: ref.relation,
      });
    }

    let result: ParseSourceResult = {
      languageId: cfg.id,
      treeRoot: tree.rootNode,
      symbols,
      edges,
    };
    result = await runEnrichers(result, content, filePath, options.enrichers);
    return { ...result, treeRoot: undefined };
  } finally {
    tree.delete();
    parser.delete();
  }
}

async function runEnrichers(
  result: ParseSourceResult,
  content: string,
  filePath: string,
  enrichers: CodeEnricher[] | undefined,
): Promise<ParseSourceResult> {
  if (!enrichers?.length) return result;
  let ctx: import('../enrichers/types.js').EnrichContext = {
    filePath,
    content,
    languageId: result.languageId ?? '',
    symbols: result.symbols,
    edges: result.edges,
    treeRoot: result.treeRoot,
  };
  for (const e of enrichers) {
    ctx = await e.enrich(ctx);
  }
  return {
    ...result,
    symbols: ctx.symbols,
    edges: ctx.edges,
  };
}
