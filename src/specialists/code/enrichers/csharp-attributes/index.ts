import type { CodeEnricher, EnrichContext } from '../types.js';

const OBSOLETE_ATTRIBUTE = /\[\s*Obsolete(?:Attribute)?(?:\s*\([^)]*\))?\s*\]/g;
const ANNOTATED_WITH = 'annotated-with';
const OBSOLETE_TARGET = 'System.ObsoleteAttribute';

/**
 * Minimal in-repo enricher example: connect C# symbols carrying [Obsolete]
 * to the framework attribute. It is opt-in through the normal code registry.
 */
export function createCsharpAttributesEnricher(): CodeEnricher {
  return {
    id: 'csharp-attributes',
    enrich(ctx: EnrichContext): EnrichContext {
      if (ctx.languageId !== 'csharp') return ctx;

      const edges = [...ctx.edges];
      const seen = new Set(
        edges.map((edge) => `${edge.relation}\0${edge.sourceName}\0${edge.targetName}`),
      );
      OBSOLETE_ATTRIBUTE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = OBSOLETE_ATTRIBUTE.exec(ctx.content))) {
        const symbol = ctx.symbols
          .filter((candidate) => candidate.startIndex >= match!.index)
          .sort((a, b) => a.startIndex - b.startIndex)[0];
        if (!symbol) continue;

        const key = `${ANNOTATED_WITH}\0${symbol.name}\0${OBSOLETE_TARGET}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({
          sourcePath: ctx.filePath,
          sourceName: symbol.name,
          targetName: OBSOLETE_TARGET,
          relation: ANNOTATED_WITH,
        });
      }
      return { ...ctx, edges };
    },
  };
}
