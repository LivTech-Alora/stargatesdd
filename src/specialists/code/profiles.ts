/** Named presets: expand to languages + enrichers (sugar only). */
export interface CodeProfile {
  languages: string[];
  enrichers: string[];
}

export const CODE_PROFILES: Record<string, CodeProfile> = {
  alora: {
    languages: ['javascript', 'typescript', 'tsx', 'csharp', 'vbnet', 'razor', 'xml'],
    enrichers: ['alora'],
  },
};

/** Default when no profile / languages override. */
export const DEFAULT_CODE_LANGUAGES = ['javascript', 'typescript', 'tsx'] as const;

export interface ResolvedCodeOptions {
  languages: string[];
  enrichers: string[];
}

/**
 * Resolve profile → languages/enrichers.
 * Explicit `languages` / `enrichers` replace profile defaults when provided.
 */
export function resolveCodeOptions(input: {
  profile?: string;
  languages?: string[];
  enrichers?: string[];
}): ResolvedCodeOptions {
  const profile = input.profile ? CODE_PROFILES[input.profile] : undefined;
  const languages =
    input.languages ??
    profile?.languages ??
    [...DEFAULT_CODE_LANGUAGES];
  const enrichers = input.enrichers ?? profile?.enrichers ?? [];
  return { languages, enrichers };
}
