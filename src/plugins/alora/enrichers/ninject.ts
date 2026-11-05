/**
 * Ninject DI-wiring extractor.
 *
 * Captures:
 *   1. `kernel.Bind<IFoo>().To<Foo>()` in wiring files → interface-binding
 *   2. `[Inject] public IFoo Prop { get; set; }` → setter injection
 */

import type { AloraPass } from './pass.js';
import { findInnermostSymbol, pushEdge } from './pass.js';
import { ALORA_RELATIONS } from './relations.js';

const NINJECT_FILE_PATTERNS = [/NinjectDependencyResolver/i, /NinjectModule/i, /Bootstrapper/i];

export function isNinjectWiringFile(filePath: string): boolean {
  const base = String(filePath || '').replace(/\\/g, '/');
  return NINJECT_FILE_PATTERNS.some((re) => re.test(base));
}

const BIND_TO_RE =
  /Bind\s*<\s*([\w.]+(?:<[^<>]*>)?)\s*>\s*\(\s*\)\s*\.\s*To\s*<\s*([\w.]+(?:<[^<>]*>)?)\s*>/g;

const INJECT_PROPERTY_RE =
  /\[Inject\]\s*(?:public\s+)?(I[A-Z]\w*)\s+(\w+)\s*\{\s*get;\s*set;\s*\}/g;

export interface NinjectBinding {
  startIndex: number;
  iface: string;
  impl: string;
}

export interface InjectProperty {
  startIndex: number;
  iface: string;
  propertyName: string;
}

/** Extract `Bind<IFoo>().To<Foo>()` bindings from file text. */
export function extractNinjectBindings(text: string): NinjectBinding[] {
  const out: NinjectBinding[] = [];
  const src = String(text || '');
  let m: RegExpExecArray | null;
  BIND_TO_RE.lastIndex = 0;
  while ((m = BIND_TO_RE.exec(src))) {
    out.push({ startIndex: m.index, iface: stripGeneric(m[1]), impl: stripGeneric(m[2]) });
  }
  return out;
}

/** Extract `[Inject]` setter-injected properties from file text. */
export function extractInjectProperties(text: string): InjectProperty[] {
  const out: InjectProperty[] = [];
  const src = String(text || '');
  let m: RegExpExecArray | null;
  INJECT_PROPERTY_RE.lastIndex = 0;
  while ((m = INJECT_PROPERTY_RE.exec(src))) {
    out.push({ startIndex: m.index, iface: m[1], propertyName: m[2] });
  }
  return out;
}

function stripGeneric(name: string): string {
  return String(name).replace(/<.*$/, '');
}

function lineAt(text: string, index: number): number {
  return text.slice(0, index).split(/\r?\n/).length;
}

/** Add Ninject binding and injected-property edges for wiring files. */
export const runNinjectPass: AloraPass = (ctx, output) => {
  if (ctx.languageId !== 'csharp' || !isNinjectWiringFile(ctx.filePath)) return;

  for (const binding of extractNinjectBindings(ctx.content)) {
    if (!output.symbols.some((symbol) => symbol.type === 'binding' && symbol.name === binding.iface)) {
      const line = lineAt(ctx.content, binding.startIndex);
      output.symbols.push({
        name: binding.iface,
        type: 'binding',
        startLine: line,
        endLine: line,
        body: `${binding.iface} -> ${binding.impl}`,
        startIndex: binding.startIndex,
        endIndex: binding.startIndex,
      });
    }
    pushEdge(
      output,
      ctx.filePath,
      binding.iface,
      binding.impl,
      ALORA_RELATIONS.interfaceBinding,
    );
  }
  for (const property of extractInjectProperties(ctx.content)) {
    const enclosing = findInnermostSymbol(output.symbols, property.startIndex);
    pushEdge(
      output,
      ctx.filePath,
      enclosing?.name ?? property.iface,
      property.iface,
      ALORA_RELATIONS.dependsOn,
    );
  }
};
