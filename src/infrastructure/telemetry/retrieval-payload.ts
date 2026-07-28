import type { RankedHit } from '../../domain/types.js';

export const TOP_HITS_LIMIT = 5;
export const OPERATOR_NOTE_MAX = 200;

export interface RetrievalTrainingTags {
  runLabel?: string;
  goldenId?: string;
  expectedPath?: string;
  operatorNote?: string;
}

export interface RetrievalTopHit {
  path: string;
  name: string;
  type: string;
  score: number;
  rankChannel?: RankedHit['rankChannel'];
  matchedBy?: string;
  line?: number;
}

export interface RankChannelCounts {
  lexical: number;
  semantic: number;
  fused: number;
}

export interface BuildRetrievalPayloadInput {
  ok: boolean;
  mode: string;
  query: string;
  originalQuery?: string;
  translatedQuery?: string;
  translated?: boolean;
  detectedLanguage?: string;
  limit: number;
  hits: RankedHit[];
  semanticSkipped?: boolean;
  embeddingsCoverage?: number;
  tags?: RetrievalTrainingTags;
}

export function truncateOperatorNote(
  note: string | undefined,
  max = OPERATOR_NOTE_MAX,
): string | undefined {
  if (note == null || note === '') return undefined;
  if (note.length <= max) return note;
  return note.slice(0, max);
}

export function countRankChannels(hits: RankedHit[]): RankChannelCounts {
  const counts: RankChannelCounts = { lexical: 0, semantic: 0, fused: 0 };
  for (const h of hits) {
    if (h.rankChannel === 'lexical') counts.lexical += 1;
    else if (h.rankChannel === 'semantic') counts.semantic += 1;
    else if (h.rankChannel === 'fused') counts.fused += 1;
  }
  return counts;
}

export function countHitTypes(hits: RankedHit[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const h of hits) {
    out[h.type] = (out[h.type] ?? 0) + 1;
  }
  return out;
}

export function buildTopHits(hits: RankedHit[], limit = TOP_HITS_LIMIT): RetrievalTopHit[] {
  return hits.slice(0, limit).map((h) => {
    const hit: RetrievalTopHit = {
      path: h.path,
      name: h.name,
      type: h.type,
      score: h.score,
    };
    if (h.rankChannel) hit.rankChannel = h.rankChannel;
    if (h.matchedBy) hit.matchedBy = h.matchedBy;
    if (h.line != null) hit.line = h.line;
    return hit;
  });
}

/** Lean retrieval telemetry payload (events.payload_json). No hit bodies. */
export function buildRetrievalPayload(input: BuildRetrievalPayloadInput): Record<string, unknown> {
  const tags = input.tags ?? {};
  const operatorNote = truncateOperatorNote(tags.operatorNote);
  const payload: Record<string, unknown> = {
    stage: 'search',
    ok: input.ok,
    mode: input.mode,
    limit: input.limit,
    resultCount: input.hits.length,
    query: input.query,
    originalQuery: input.originalQuery ?? input.query,
    translatedQuery: input.translatedQuery,
    translated: Boolean(input.translated),
    detectedLanguage: input.detectedLanguage,
    semanticSkipped: input.semanticSkipped,
    embeddingsCoverage: input.embeddingsCoverage,
    topHits: buildTopHits(input.hits),
    rankChannelCounts: countRankChannels(input.hits),
    hitTypes: countHitTypes(input.hits),
  };
  if (tags.runLabel) payload.runLabel = tags.runLabel;
  if (tags.goldenId) payload.goldenId = tags.goldenId;
  if (tags.expectedPath) payload.expectedPath = tags.expectedPath;
  if (operatorNote) payload.operatorNote = operatorNote;
  return payload;
}
