/**
 * Parse `STARGATE_EXTRA_ROOTS` from process env.
 *
 * Accepted formats (trim + drop empties):
 * - CSV of absolute paths: `c:/Repo/a,c:/Repo/b`
 * - JSON array of strings: `["c:/Repo/a","c:/Repo/b"]`
 *
 * Prefer CSV for `.mcp.json` `env` blocks (no escaping). JSON is for
 * operators who already store a JSON array string.
 */
export function parseExtraRootsEnv(raw: string | undefined | null): string[] {
  if (raw == null) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((entry) => String(entry).trim())
          .filter((p) => p.length > 0);
      }
    } catch {
      // Fall through to CSV (e.g. malformed JSON).
    }
  }

  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter((p) => p.length > 0);
}

/**
 * Format companion roots for MCP `env.STARGATE_EXTRA_ROOTS` (CSV, forward slashes).
 */
export function formatExtraRootsCsv(paths: string[]): string {
  return paths
    .map((p) => String(p).trim().replace(/\\/g, '/'))
    .filter((p) => p.length > 0)
    .join(',');
}
