import type { StarGateConfig } from '../../domain/config.js';
import type { NormalizedQuery } from '../../domain/types.js';
import type { QueryNormalizer, TranslateProvider } from '../../domain/ports.js';
import { detectLanguage } from './language-detect.js';

function collapseWhitespace(s: string): string {
  return String(s || '').trim().replace(/\s+/g, ' ');
}

function isIdentifier(token: string): boolean {
  return (
    /[a-z][A-Z]/.test(token) ||
    /[A-Za-z]_[A-Za-z]/.test(token) ||
    /[A-Za-z]\.[A-Za-z]/.test(token)
  );
}

function expandIdentifier(token: string): string {
  return token
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * QueryNormalizer: cheap preprocess + optional TranslateGemma for search.
 */
export class DefaultQueryNormalizer implements QueryNormalizer {
  constructor(
    private cfg: StarGateConfig['search']['translateQuery'],
    private translator?: TranslateProvider,
  ) {}

  async normalize(
    query: string,
    opts: { applyTranslation?: boolean } = {},
  ): Promise<NormalizedQuery> {
    const original = collapseWhitespace(query);
    if (!original) {
      return { original: '', lexicalQueries: [], embedText: '' };
    }

    const tokens = original.split(' ');
    const lexicalTokens: string[] = [];
    const embedTokens: string[] = [];

    for (const tok of tokens) {
      lexicalTokens.push(tok);
      if (isIdentifier(tok)) {
        const expanded = expandIdentifier(tok);
        embedTokens.push(expanded || tok);
      } else {
        embedTokens.push(tok);
      }
    }

    let embedText = embedTokens.join(' ');
    const lexicalQueries = [original];
    const detectedLanguage = detectLanguage(original);

    const applyTranslation = opts.applyTranslation !== false;
    const shouldTranslate =
      applyTranslation &&
      this.cfg.enabled &&
      this.cfg.applyTo.includes('search') &&
      Boolean(this.translator) &&
      this.cfg.sourceLanguages.includes(detectedLanguage);

    if (shouldTranslate && this.translator) {
      try {
        const result = await this.translator.translate({ text: original });
        const translatedText = collapseWhitespace(result.text);
        if (translatedText && translatedText.toLowerCase() !== original.toLowerCase()) {
          lexicalQueries.push(translatedText);
          embedText = translatedText;
          return {
            original,
            lexicalQueries: [...new Set(lexicalQueries)],
            embedText,
            translated: true,
            detectedLanguage,
            translatedText,
          };
        }
      } catch {
        // Fall through with original query when translator is unavailable.
      }
    }

    return {
      original,
      lexicalQueries,
      embedText,
      translated: false,
      detectedLanguage,
    };
  }
}
