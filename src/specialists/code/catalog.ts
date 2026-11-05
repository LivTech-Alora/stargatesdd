import type { CodeEnricher } from './enrichers/types.js';
import { createCsharpAttributesEnricher } from './enrichers/csharp-attributes/index.js';
import type { CodeProfile } from './profiles.js';

/** Enricher factories and profiles the code specialist can resolve by id (ADR-0058). */
export interface CodeCatalog {
  createEnricher(id: string): CodeEnricher | undefined;
  profile(id: string): CodeProfile | undefined;
}

/** What one plugin adds to the code catalog. */
export interface CodeCatalogContribution {
  readonly enrichers?: Readonly<Record<string, () => CodeEnricher>>;
  readonly profiles?: Readonly<Record<string, CodeProfile>>;
}

/** Generic enrichers that ship with the core. */
const CORE_ENRICHERS: Readonly<Record<string, () => CodeEnricher>> = {
  'csharp-attributes': createCsharpAttributesEnricher,
};

/** Core catalog plus plugin contributions; later contributions win on id clashes. */
export function buildCodeCatalog(contributions: readonly CodeCatalogContribution[] = []): CodeCatalog {
  const enrichers: Record<string, () => CodeEnricher> = { ...CORE_ENRICHERS };
  const profiles: Record<string, CodeProfile> = {};
  for (const c of contributions) {
    Object.assign(enrichers, c.enrichers ?? {});
    Object.assign(profiles, c.profiles ?? {});
  }
  return {
    createEnricher: (id) => (Object.hasOwn(enrichers, id) ? enrichers[id]!() : undefined),
    profile: (id) => (Object.hasOwn(profiles, id) ? profiles[id] : undefined),
  };
}
