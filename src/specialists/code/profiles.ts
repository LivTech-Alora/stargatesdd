/** Named presets: expand to languages + enrichers (sugar only). Plugins contribute them (ADR-0058). */
export interface CodeProfile {
  languages: string[];
  enrichers: string[];
}

/** Default when no profile / languages override. */
export const DEFAULT_CODE_LANGUAGES = ['javascript', 'typescript', 'tsx'] as const;

export interface ResolvedCodeOptions {
  languages: string[];
  enrichers: string[];
  /** Requested profile id that no enabled plugin provides. */
  missingProfile?: string;
}

/**
 * Resolve profile → languages/enrichers.
 * Explicit `languages` / `enrichers` replace profile defaults when provided.
 */
export function resolveCodeOptions(
  input: { profile?: string; languages?: string[]; enrichers?: string[] },
  lookupProfile: (id: string) => CodeProfile | undefined,
): ResolvedCodeOptions {
  const profile = input.profile ? lookupProfile(input.profile) : undefined;
  const languages = input.languages ?? profile?.languages ?? [...DEFAULT_CODE_LANGUAGES];
  const enrichers = input.enrichers ?? profile?.enrichers ?? [];
  return {
    languages,
    enrichers,
    ...(input.profile && !profile ? { missingProfile: input.profile } : {}),
  };
}
