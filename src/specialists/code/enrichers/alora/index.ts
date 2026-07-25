import type { EdgeRecord } from '../../../../domain/types.js';
import type { ParsedSymbol } from '../../parsers/types.js';
import type { CodeEnricher, EnrichContext } from '../types.js';
import { extractAloraActionCalls, extractWeakUrlLiterals } from './js-actions.js';
import {
  classifyTree,
  collectConstructorDependencies,
  subjectClassName,
  synthesizeEndpoint,
  type TsNode,
} from './mvc5.js';
import {
  extractInjectProperties,
  extractNinjectBindings,
  isNinjectWiringFile,
} from './ninject.js';
import { extractSqlCallSites, sqlCandidatesWithConfidence } from './sql-candidates.js';

function edgeKey(e: Pick<EdgeRecord, 'relation' | 'sourceName' | 'targetName'>): string {
  return `${e.relation}\0${e.sourceName}\0${e.targetName}`;
}

function dedupeEdges(edges: EdgeRecord[]): EdgeRecord[] {
  const seen = new Set<string>();
  const out: EdgeRecord[] = [];
  for (const e of edges) {
    const k = edgeKey(e);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}

function lineAt(content: string, index: number): number {
  let line = 1;
  const end = Math.min(index, content.length);
  for (let i = 0; i < end; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

function findInnermostSymbol(symbols: ParsedSymbol[], startIndex: number): ParsedSymbol | null {
  let best: ParsedSymbol | null = null;
  let bestSpan = Number.POSITIVE_INFINITY;
  for (const s of symbols) {
    if (startIndex >= s.startIndex && startIndex < s.endIndex) {
      const span = s.endIndex - s.startIndex;
      if (span < bestSpan) {
        best = s;
        bestSpan = span;
      }
    }
  }
  return best;
}

function asTsNode(root: unknown): TsNode | null {
  if (!root || typeof root !== 'object') return null;
  const n = root as Partial<TsNode>;
  if (typeof n.type !== 'string' || typeof n.namedChild !== 'function') return null;
  return root as TsNode;
}

function pushEdge(
  edges: EdgeRecord[],
  seen: Set<string>,
  filePath: string,
  sourceName: string,
  targetName: string,
  relation: string,
): void {
  const k = `${relation}\0${sourceName}\0${targetName}`;
  if (seen.has(k)) return;
  seen.add(k);
  edges.push({ sourcePath: filePath, sourceName, targetName, relation });
}

/**
 * Alora domain enricher: MVC5 endpoints, SQL candidates, Ninject DI, JS actions.
 */
export function createAloraEnricher(): CodeEnricher {
  return {
    id: 'alora',
    enrich(ctx: EnrichContext): EnrichContext {
      const { filePath, content, languageId } = ctx;
      const symbols = [...ctx.symbols];
      const edges = [...ctx.edges];
      const seen = new Set(edges.map(edgeKey));

      if (languageId === 'csharp') {
        const root = asTsNode(ctx.treeRoot);
        if (root) {
          const { classConcepts, endpoints } = classifyTree(root, filePath);

          for (const ep of endpoints) {
            const syn = synthesizeEndpoint(ep.classNode, ep.methodNode, ep.className, ep.methodName);
            const endpointName = syn.url || `${syn.controller}.${syn.action}`;
            const already = symbols.some((s) => s.type === 'endpoint' && s.name === endpointName);
            if (!already) {
              const methodSym = symbols.find(
                (s) =>
                  (s.type === 'method' || s.type === 'function') &&
                  s.name === ep.methodName &&
                  s.startIndex === ep.methodNode.startIndex,
              );
              const startIndex = methodSym?.startIndex ?? ep.methodNode.startIndex;
              const endIndex = methodSym?.endIndex ?? ep.methodNode.startIndex;
              symbols.push({
                name: endpointName,
                type: 'endpoint',
                startLine: methodSym?.startLine ?? lineAt(content, startIndex),
                endLine: methodSym?.endLine ?? lineAt(content, endIndex),
                body: `${syn.verb} ${syn.url}\n${syn.controller}.${syn.action}`,
                startIndex,
                endIndex,
              });
            }
            pushEdge(edges, seen, filePath, ep.methodName, endpointName, 'exposes-endpoint');
          }

          for (const dep of collectConstructorDependencies(root)) {
            pushEdge(edges, seen, filePath, dep.className, dep.interfaceName, 'depends-on');
          }

          for (const sym of symbols) {
            if (sym.type !== 'class') continue;
            if (classConcepts.get(sym.startIndex) !== 'test-class') continue;
            const subject = subjectClassName(sym.name);
            if (subject) {
              pushEdge(edges, seen, filePath, sym.name, subject, 'tests');
            }
          }

          // Prefer AST call-site extraction (CommandSolver / execute helpers + literals).
          const sqlSeen = new Set<string>();
          for (const site of extractSqlCallSites(root)) {
            const enclosing = findInnermostSymbol(symbols, site.startIndex);
            if (!enclosing || (enclosing.type !== 'method' && enclosing.type !== 'function')) {
              continue;
            }
            const relation = site.confidence === 'strong' ? 'calls-sql-strong' : 'calls-sql';
            pushEdge(edges, seen, filePath, enclosing.name, site.name, relation);
            sqlSeen.add(`${enclosing.name}\0${site.name}`);
          }

          // Weak path: remaining high-signal PRC_/FN_* tokens in method bodies.
          for (const sym of symbols) {
            if (sym.type !== 'method' && sym.type !== 'function') continue;
            for (const cand of sqlCandidatesWithConfidence(sym.body)) {
              const k = `${sym.name}\0${cand.name}`;
              if (sqlSeen.has(k)) continue;
              const relation = cand.confidence === 'strong' ? 'calls-sql-strong' : 'calls-sql';
              pushEdge(edges, seen, filePath, sym.name, cand.name, relation);
              sqlSeen.add(k);
            }
          }
        } else {
          // No tree: weak body scan only (PRC_/FN_*).
          for (const sym of symbols) {
            if (sym.type !== 'method' && sym.type !== 'function') continue;
            for (const cand of sqlCandidatesWithConfidence(sym.body)) {
              const relation = cand.confidence === 'strong' ? 'calls-sql-strong' : 'calls-sql';
              pushEdge(edges, seen, filePath, sym.name, cand.name, relation);
            }
          }
        }

        if (isNinjectWiringFile(filePath)) {
          for (const binding of extractNinjectBindings(content)) {
            pushEdge(edges, seen, filePath, binding.iface, binding.impl, 'interface-binding');
          }
          for (const prop of extractInjectProperties(content)) {
            const enclosing = findInnermostSymbol(symbols, prop.startIndex);
            const src = enclosing?.name ?? prop.iface;
            pushEdge(edges, seen, filePath, src, prop.iface, 'depends-on');
          }
        }
      }

      if (languageId === 'javascript' || languageId === 'typescript' || languageId === 'tsx') {
        for (const call of extractAloraActionCalls(content)) {
          const enclosing = findInnermostSymbol(symbols, call.startIndex);
          if (!enclosing) continue;
          const targetName = `${call.controller}.${call.action}`;
          pushEdge(edges, seen, filePath, enclosing.name, targetName, 'calls-action');
        }
        for (const weak of extractWeakUrlLiterals(content)) {
          const enclosing = findInnermostSymbol(symbols, weak.startIndex);
          if (!enclosing) continue;
          pushEdge(edges, seen, filePath, enclosing.name, weak.url, 'references-weak');
        }
      }

      return {
        ...ctx,
        symbols,
        edges: dedupeEdges(edges),
      };
    },
  };
}
