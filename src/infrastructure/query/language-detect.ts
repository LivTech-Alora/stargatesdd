/**
 * Cheap heuristic language detection (no LLM, no extra deps).
 * Tuned for Spanish vs English search queries.
 */

const SPANISH_MARKERS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas',
  'de', 'del', 'al', 'en', 'con', 'por', 'para', 'sobre',
  'que', 'qué', 'como', 'cómo', 'donde', 'dónde', 'cuando', 'cuándo',
  'cual', 'cuál', 'quien', 'quién', 'porque', 'porque',
  'y', 'o', 'pero', 'si', 'sí', 'no', 'más', 'menos',
  'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'eso',
  'su', 'sus', 'mi', 'mis', 'tu', 'tus',
  'buscar', 'encontrar', 'función', 'funcion', 'archivo', 'código', 'codigo',
  'cómo', 'dónde', 'está', 'estan', 'están', 'hacer', 'puede', 'quiero',
]);

const ENGLISH_MARKERS = new Set([
  'the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'with', 'from',
  'and', 'or', 'but', 'if', 'not', 'is', 'are', 'was', 'were',
  'this', 'that', 'these', 'those', 'how', 'where', 'when', 'what', 'which', 'who',
  'find', 'search', 'function', 'file', 'code', 'class', 'method',
]);

const SPANISH_CHARS = /[áéíóúñü¿¡]/i;

export type DetectedLanguage = 'spanish' | 'english' | 'unknown';

export function detectLanguage(text: string): DetectedLanguage {
  if (!text || typeof text !== 'string') return 'unknown';
  const trimmed = text.trim();
  if (!trimmed) return 'unknown';

  if (SPANISH_CHARS.test(trimmed)) return 'spanish';

  const tokens = trimmed
    .toLowerCase()
    .split(/[^a-zA-ZáéíóúñüÁÉÍÓÚÑÜ]+/)
    .filter((t) => t.length > 1);

  if (!tokens.length) return 'unknown';

  let es = 0;
  let en = 0;
  for (const t of tokens) {
    if (SPANISH_MARKERS.has(t)) es += 1;
    if (ENGLISH_MARKERS.has(t)) en += 1;
  }

  if (es === 0 && en === 0) return 'unknown';
  if (es > en) return 'spanish';
  if (en > es) return 'english';
  return 'unknown';
}
