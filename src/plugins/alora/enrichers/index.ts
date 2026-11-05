import type { CodeEnricher, EnrichContext } from '../../../specialists/code/enrichers/types.js';
import { asTsNode } from './ast-shape.js';
import { runEfEntitiesPass } from './ef-entities.js';
import { runJsActionsPass } from './js-actions.js';
import { runMvc5Pass } from './mvc5.js';
import { runNinjectPass } from './ninject.js';
import { dedupeEdges, edgeKey, type AloraPass } from './pass.js';
import { runSqlPass } from './sql-candidates.js';

const PASSES: readonly AloraPass[] = [
  runMvc5Pass,
  runSqlPass,
  runNinjectPass,
  runJsActionsPass,
  runEfEntitiesPass,
];

/**
 * Alora domain enricher: MVC5 endpoints, SQL candidates, Ninject DI, JS actions.
 */
export function createAloraEnricher(): CodeEnricher {
  return {
    id: 'alora',
    enrich(ctx: EnrichContext): EnrichContext {
      const passContext = { ...ctx, treeRoot: asTsNode(ctx.treeRoot) ?? undefined };
      const edges = dedupeEdges(ctx.edges);
      const output = {
        symbols: [...ctx.symbols],
        edges,
        seenEdges: new Set(edges.map(edgeKey)),
      };
      for (const pass of PASSES) pass(passContext, output);

      return {
        ...ctx,
        symbols: output.symbols,
        edges: output.edges,
      };
    },
  };
}
