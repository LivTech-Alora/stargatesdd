/**
 * MVC5 concept classifiers — post-visit enrichment on a tree-sitter AST.
 * Pure / synchronous; only depends on a minimal TsNode shape.
 */

import type { TsNode } from './ast-shape.js';
import type { AloraPass } from './pass.js';
import { pushEdge } from './pass.js';
import { ALORA_RELATIONS } from './relations.js';

export type ClassConcept =
  | 'controller'
  | 'service'
  | 'repository'
  | 'entity-viewmodel'
  | 'test-class';

export interface EndpointDef {
  classNode: TsNode;
  methodNode: TsNode;
  className: string;
  methodName: string;
}

export interface SynthesizedEndpoint {
  url: string;
  verb: string;
  area: string | null;
  controller: string;
  action: string;
}

export interface ConstructorDependency {
  className: string;
  interfaceName: string;
}

export interface ClassifyTreeResult {
  classConcepts: Map<number, ClassConcept>;
  endpoints: EndpointDef[];
  enclosingNamespace: (node: TsNode) => string;
}

const CONTROLLER_SUFFIX = /Controller$/;
const SERVICE_SUFFIX = /(Service|DataService)$/;
const REPOSITORY_SUFFIX = /Repository$/;
const TEST_CLASS_SUFFIX = /Tests$/;
const VIEWMODEL_SUFFIX = /(ViewModel|VM)$/;
const ENTITY_NAMESPACE = /\b(Models|ViewModels|Entities|EntityModels|Domain)\b/i;

const HTTP_VERB_ATTRS: Record<string, string> = {
  HttpGet: 'GET',
  HttpPost: 'POST',
  HttpPut: 'PUT',
  HttpDelete: 'DELETE',
  HttpPatch: 'PATCH',
  HttpHead: 'HEAD',
  HttpOptions: 'OPTIONS',
};

interface AttrInfo {
  name: string;
  args: string[];
}

function collectAttributes(declNode: TsNode): AttrInfo[] {
  const attrs: AttrInfo[] = [];
  for (let i = 0; i < declNode.namedChildCount; i++) {
    const child = declNode.namedChild(i);
    if (!child || child.type !== 'attribute_list') continue;
    for (let j = 0; j < child.namedChildCount; j++) {
      const attr = child.namedChild(j);
      if (!attr || attr.type !== 'attribute') continue;
      const nameNode = attr.namedChild(0);
      const name = nameNode ? nameNode.text : '';
      const args: string[] = [];
      for (let k = 0; k < attr.namedChildCount; k++) {
        const c = attr.namedChild(k);
        if (!c || c.type !== 'attribute_argument_list') continue;
        for (let m = 0; m < c.namedChildCount; m++) {
          const argNode = c.namedChild(m);
          if (!argNode) continue;
          const strMatch = argNode.text.match(/"([^"]*)"/);
          args.push(strMatch ? strMatch[1] : argNode.text);
        }
      }
      attrs.push({ name, args });
    }
  }
  return attrs;
}

function enclosingClass(node: TsNode): TsNode | null {
  let n = node.parent;
  while (n) {
    if (n.type === 'class_declaration') return n;
    n = n.parent;
  }
  return null;
}

function classHeritageNames(classNode: TsNode): string[] {
  const names: string[] = [];
  for (let i = 0; i < classNode.namedChildCount; i++) {
    const child = classNode.namedChild(i);
    if (!child || child.type !== 'base_list') continue;
    for (let j = 0; j < child.namedChildCount; j++) {
      const h = child.namedChild(j);
      if (h) names.push(h.text);
    }
  }
  return names;
}

function classNameOf(classNode: TsNode): string | null {
  for (let i = 0; i < classNode.namedChildCount; i++) {
    const child = classNode.namedChild(i);
    if (child && child.type === 'identifier') return child.text;
  }
  return null;
}

function isPublicMethod(methodNode: TsNode): boolean {
  for (let i = 0; i < methodNode.namedChildCount; i++) {
    const child = methodNode.namedChild(i);
    if (child && child.type === 'modifier' && child.text === 'public') return true;
  }
  return false;
}

function enclosingNamespace(node: TsNode): string {
  let n = node.parent;
  while (n) {
    if (n.type === 'namespace_declaration') {
      const nameNode = n.namedChild(0);
      return nameNode ? nameNode.text : '';
    }
    n = n.parent;
  }
  return '';
}

function classifyClass(classNode: TsNode, filePath: string): ClassConcept | null {
  const name = classNameOf(classNode);
  if (!name) return null;

  const heritage = classHeritageNames(classNode);
  const isController =
    CONTROLLER_SUFFIX.test(name) && heritage.some((h) => /Controller|ApiController/.test(h));
  if (isController) return 'controller';

  if (
    TEST_CLASS_SUFFIX.test(name) &&
    /\.Tests\.(Unit|Integration|E2E)\b/i.test(filePath.replace(/\\/g, '/'))
  ) {
    return 'test-class';
  }

  if (SERVICE_SUFFIX.test(name)) return 'service';
  if (REPOSITORY_SUFFIX.test(name)) return 'repository';
  if (VIEWMODEL_SUFFIX.test(name) || ENTITY_NAMESPACE.test(filePath)) return 'entity-viewmodel';

  return null;
}

/** "UserServiceTests" -> "UserService"; null if not a *Tests name. */
export function subjectClassName(testClassName: string): string | null {
  if (!TEST_CLASS_SUFFIX.test(testClassName)) return null;
  const subject = testClassName.slice(0, -'Tests'.length);
  return subject || null;
}

/**
 * Synthesize endpoint URL + verb from controller class + public action method.
 */
export function synthesizeEndpoint(
  classNode: TsNode,
  methodNode: TsNode,
  className: string,
  methodName: string,
): SynthesizedEndpoint {
  const controllerName = className.replace(CONTROLLER_SUFFIX, '');
  const classAttrs = collectAttributes(classNode);
  const methodAttrs = collectAttributes(methodNode);

  const areaAttr =
    classAttrs.find((a) => a.name === 'Area') || methodAttrs.find((a) => a.name === 'Area');
  const area = areaAttr && areaAttr.args[0] ? areaAttr.args[0] : null;

  const verbAttr = methodAttrs.find((a) => HTTP_VERB_ATTRS[a.name]);
  const verb = verbAttr ? HTTP_VERB_ATTRS[verbAttr.name] : 'GET';

  const routeAttr = methodAttrs.find((a) => a.name === 'Route');
  let url: string;
  if (routeAttr && routeAttr.args[0]) {
    const raw = routeAttr.args[0].replace(/^\/+/, '');
    url = `/${raw}`;
  } else {
    const parts: string[] = [];
    if (area) parts.push(area);
    parts.push(controllerName, methodName);
    url = `/${parts.join('/')}`;
  }

  return { url, verb, area, controller: controllerName, action: methodName };
}

function nodeKey(node: TsNode): number {
  return node.startIndex;
}

/**
 * Walk the tree once; return class concepts + controller public actions.
 */
export function classifyTree(rootNode: TsNode, filePath: string): ClassifyTreeResult {
  const classConcepts = new Map<number, ClassConcept>();
  const endpoints: EndpointDef[] = [];

  function visit(node: TsNode): void {
    if (node.type === 'class_declaration') {
      const concept = classifyClass(node, filePath);
      if (concept) classConcepts.set(nodeKey(node), concept);
    }
    if (node.type === 'method_declaration') {
      const cls = enclosingClass(node);
      if (cls && classConcepts.get(nodeKey(cls)) === 'controller' && isPublicMethod(node)) {
        const className = classNameOf(cls);
        let methodName: string | null = null;
        for (let i = 0; i < node.namedChildCount; i++) {
          const child = node.namedChild(i);
          const next = node.namedChild(i + 1);
          if (child && child.type === 'identifier' && next && next.type === 'parameter_list') {
            methodName = child.text;
            break;
          }
        }
        if (className && methodName) {
          endpoints.push({ classNode: cls, methodNode: node, className, methodName });
        }
      }
    }
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i);
      if (child) visit(child);
    }
  }
  visit(rootNode);

  return { classConcepts, endpoints, enclosingNamespace };
}

const INTERFACE_PARAM_TYPE = /^I[A-Z]/;

function constructorInterfaceParams(ctorNode: TsNode): string[] {
  const out: string[] = [];
  for (let i = 0; i < ctorNode.namedChildCount; i++) {
    const child = ctorNode.namedChild(i);
    if (!child || child.type !== 'parameter_list') continue;
    for (let j = 0; j < child.namedChildCount; j++) {
      const param = child.namedChild(j);
      if (!param || param.type !== 'parameter') continue;
      const typeNode = param.namedChild(0);
      if (!typeNode) continue;
      const typeName =
        typeNode.type === 'identifier' ? typeNode.text : typeNode.text.replace(/<.*$/, '');
      if (INTERFACE_PARAM_TYPE.test(typeName)) out.push(typeName);
    }
  }
  return out;
}

/** Collect I*-typed constructor parameters on any class (depends-on edges). */
export function collectConstructorDependencies(rootNode: TsNode): ConstructorDependency[] {
  const deps: ConstructorDependency[] = [];
  function visit(node: TsNode): void {
    if (node.type === 'constructor_declaration') {
      const cls = enclosingClass(node);
      const className = cls ? classNameOf(cls) : null;
      if (className) {
        for (const iface of constructorInterfaceParams(node)) {
          deps.push({ className, interfaceName: iface });
        }
      }
    }
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i);
      if (child) visit(child);
    }
  }
  visit(rootNode);
  return deps;
}

function lineAt(content: string, index: number): number {
  let line = 1;
  const end = Math.min(index, content.length);
  for (let i = 0; i < end; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

/** Add MVC endpoints, constructor dependencies, and test-subject edges. */
export const runMvc5Pass: AloraPass = (ctx, output) => {
  if (ctx.languageId !== 'csharp' || !ctx.treeRoot) return;

  const { classConcepts, endpoints } = classifyTree(ctx.treeRoot, ctx.filePath);
  for (const endpoint of endpoints) {
    const synthesized = synthesizeEndpoint(
      endpoint.classNode,
      endpoint.methodNode,
      endpoint.className,
      endpoint.methodName,
    );
    const endpointName =
      synthesized.url || `${synthesized.controller}.${synthesized.action}`;
    const already = output.symbols.some(
      (symbol) => symbol.type === 'endpoint' && symbol.name === endpointName,
    );
    if (!already) {
      const methodSymbol = output.symbols.find(
        (symbol) =>
          (symbol.type === 'method' || symbol.type === 'function') &&
          symbol.name === endpoint.methodName &&
          symbol.startIndex === endpoint.methodNode.startIndex,
      );
      const startIndex = methodSymbol?.startIndex ?? endpoint.methodNode.startIndex;
      const endIndex = methodSymbol?.endIndex ?? endpoint.methodNode.startIndex;
      output.symbols.push({
        name: endpointName,
        type: 'endpoint',
        startLine: methodSymbol?.startLine ?? lineAt(ctx.content, startIndex),
        endLine: methodSymbol?.endLine ?? lineAt(ctx.content, endIndex),
        body: `${synthesized.verb} ${synthesized.url}\n${synthesized.controller}.${synthesized.action}`,
        startIndex,
        endIndex,
      });
    }
    pushEdge(
      output,
      ctx.filePath,
      endpoint.methodName,
      endpointName,
      ALORA_RELATIONS.exposesEndpoint,
    );
  }

  for (const dependency of collectConstructorDependencies(ctx.treeRoot)) {
    pushEdge(
      output,
      ctx.filePath,
      dependency.className,
      dependency.interfaceName,
      ALORA_RELATIONS.dependsOn,
    );
  }

  for (const symbol of output.symbols) {
    if (symbol.type !== 'class' || classConcepts.get(symbol.startIndex) !== 'test-class') {
      continue;
    }
    const subject = subjectClassName(symbol.name);
    if (subject) {
      pushEdge(output, ctx.filePath, symbol.name, subject, ALORA_RELATIONS.tests);
    }
  }
};
