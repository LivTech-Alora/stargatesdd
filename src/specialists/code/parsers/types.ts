import type { EdgeRecord } from '../../../domain/types.js';

export interface ParsedSymbol {
  name: string;
  type: string;
  startLine: number;
  endLine: number;
  body: string;
  startIndex: number;
  endIndex: number;
}

export interface ParseSourceResult {
  symbols: ParsedSymbol[];
  edges: EdgeRecord[];
  /** Present when structural parse used tree-sitter (for enrichers). */
  treeRoot?: unknown;
  languageId?: string;
}
