import type { EdgeRecord } from '../../../domain/types.js';
import type { ParsedSymbol } from '../parsers/types.js';

/** Input/output for optional domain enrichers (post structural parse). */
export interface EnrichContext {
  filePath: string;
  content: string;
  languageId: string;
  symbols: ParsedSymbol[];
  edges: EdgeRecord[];
  treeRoot?: unknown;
}

export interface CodeEnricher {
  readonly id: string;
  enrich(ctx: EnrichContext): EnrichContext | Promise<EnrichContext>;
}
