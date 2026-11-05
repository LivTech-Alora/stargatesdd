import type { EdgeRecord } from '../../../domain/types.js';
import type { ParsedSymbol } from '../../../specialists/code/parsers/types.js';
import type { EnrichContext } from '../../../specialists/code/enrichers/types.js';
import type { TsNode } from './ast-shape.js';
import type { AloraRelation } from './relations.js';

export interface AloraPassContext extends EnrichContext {
  treeRoot?: TsNode;
}

export interface AloraPassOutput {
  symbols: ParsedSymbol[];
  edges: EdgeRecord[];
  seenEdges: Set<string>;
}

export type AloraPass = (ctx: AloraPassContext, output: AloraPassOutput) => void;

export function edgeKey(
  edge: Pick<EdgeRecord, 'relation' | 'sourceName' | 'targetName'>,
): string {
  return `${edge.relation}\0${edge.sourceName}\0${edge.targetName}`;
}

export function dedupeEdges(edges: EdgeRecord[]): EdgeRecord[] {
  const seen = new Set<string>();
  return edges.filter((edge) => {
    const key = edgeKey(edge);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function pushEdge(
  output: AloraPassOutput,
  filePath: string,
  sourceName: string,
  targetName: string,
  relation: AloraRelation,
): void {
  const key = `${relation}\0${sourceName}\0${targetName}`;
  if (output.seenEdges.has(key)) return;
  output.seenEdges.add(key);
  output.edges.push({ sourcePath: filePath, sourceName, targetName, relation });
}

export function findInnermostSymbol(
  symbols: ParsedSymbol[],
  startIndex: number,
): ParsedSymbol | null {
  let best: ParsedSymbol | null = null;
  let bestSpan = Number.POSITIVE_INFINITY;
  for (const symbol of symbols) {
    if (startIndex >= symbol.startIndex && startIndex < symbol.endIndex) {
      const span = symbol.endIndex - symbol.startIndex;
      if (span < bestSpan) {
        best = symbol;
        bestSpan = span;
      }
    }
  }
  return best;
}
