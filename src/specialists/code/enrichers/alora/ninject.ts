/**
 * Ninject DI-wiring extractor.
 *
 * Captures:
 *   1. `kernel.Bind<IFoo>().To<Foo>()` in wiring files → interface-binding
 *   2. `[Inject] public IFoo Prop { get; set; }` → setter injection
 */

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
