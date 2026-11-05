/**
 * JS extractor for Alora AJAX wrapper patterns.
 *
 * Mandated: `$.url("Controller", "Action", {...})` as the URL builder.
 * Also captures SignatureHandler / DocumentValidator constructor options and
 * weak plain URL literals (`/Controller/Action`-shaped strings).
 */

import type { AloraPass } from './pass.js';
import { findInnermostSymbol, pushEdge } from './pass.js';
import { ALORA_RELATIONS } from './relations.js';

const URL_BUILDER_RE = /\$\.url\s*\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']/g;

const CTOR_WITH_OPTS_RE = /new\s+(SignatureHandler|DocumentValidator)\s*\(\s*\{([^}]{0,400})\}/g;
const OPT_CONTROLLER_RE = /controller\s*:\s*["']([^"']+)["']/;
const OPT_ACTION_RE = /action\s*:\s*["']([^"']+)["']/;

const URL_LITERAL_RE = /["'](\/[A-Za-z0-9_\-\/]+\/[A-Za-z0-9_\-]+)["']/g;

export interface AloraActionCall {
  startIndex: number;
  controller: string;
  action: string;
  kind: string;
}

export interface WeakUrlLiteral {
  startIndex: number;
  url: string;
}

/**
 * Extract high-confidence `calls-action` candidates from JS/TS source.
 */
export function extractAloraActionCalls(text: string): AloraActionCall[] {
  const out: AloraActionCall[] = [];
  const src = String(text || '');

  let m: RegExpExecArray | null;
  URL_BUILDER_RE.lastIndex = 0;
  while ((m = URL_BUILDER_RE.exec(src))) {
    out.push({ startIndex: m.index, controller: m[1], action: m[2], kind: 'url-builder' });
  }

  CTOR_WITH_OPTS_RE.lastIndex = 0;
  while ((m = CTOR_WITH_OPTS_RE.exec(src))) {
    const body = m[2];
    const c = body.match(OPT_CONTROLLER_RE);
    const a = body.match(OPT_ACTION_RE);
    if (c && a) {
      out.push({ startIndex: m.index, controller: c[1], action: a[1], kind: m[1] });
    }
  }

  return out;
}

/**
 * Extract weak URL literals that look like `/Controller/Action`.
 */
export function extractWeakUrlLiterals(text: string): WeakUrlLiteral[] {
  const out: WeakUrlLiteral[] = [];
  const src = String(text || '');
  let m: RegExpExecArray | null;
  URL_LITERAL_RE.lastIndex = 0;
  while ((m = URL_LITERAL_RE.exec(src))) {
    out.push({ startIndex: m.index, url: m[1] });
  }
  return out;
}

/** Add high-confidence action calls and weak URL-reference edges. */
export const runJsActionsPass: AloraPass = (ctx, output) => {
  if (
    ctx.languageId !== 'javascript' &&
    ctx.languageId !== 'typescript' &&
    ctx.languageId !== 'tsx'
  ) {
    return;
  }

  for (const call of extractAloraActionCalls(ctx.content)) {
    const enclosing = findInnermostSymbol(output.symbols, call.startIndex);
    if (!enclosing) continue;
    pushEdge(
      output,
      ctx.filePath,
      enclosing.name,
      `${call.controller}.${call.action}`,
      ALORA_RELATIONS.callsAction,
    );
  }
  for (const weak of extractWeakUrlLiterals(ctx.content)) {
    const enclosing = findInnermostSymbol(output.symbols, weak.startIndex);
    if (!enclosing) continue;
    pushEdge(
      output,
      ctx.filePath,
      enclosing.name,
      weak.url,
      ALORA_RELATIONS.referencesWeak,
    );
  }
};
