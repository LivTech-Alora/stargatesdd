/** Minimal tree-sitter node shape consumed by Alora passes. */
export interface TsNode {
  type: string;
  text: string;
  startIndex: number;
  namedChildCount: number;
  namedChild(i: number): TsNode | null;
  parent: TsNode | null;
}

export function asTsNode(root: unknown): TsNode | null {
  if (!root || typeof root !== 'object') return null;
  const node = root as Partial<TsNode>;
  if (typeof node.type !== 'string' || typeof node.namedChild !== 'function') return null;
  return root as TsNode;
}
