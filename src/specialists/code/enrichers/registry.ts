import type { CodeEnricher } from './types.js';
import { createAloraEnricher } from './alora/index.js';

const FACTORIES: Record<string, () => CodeEnricher> = {
  alora: createAloraEnricher,
};

/** Resolve enricher ids to instances; unknown ids are ignored. */
export function resolveEnrichers(ids: string[]): CodeEnricher[] {
  const out: CodeEnricher[] = [];
  for (const id of ids) {
    const factory = FACTORIES[id];
    if (factory) out.push(factory());
  }
  return out;
}
