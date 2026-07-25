import path from 'node:path';
import { parseRazor } from './custom/razor.js';
import { parseXml } from './custom/xml.js';
import { parseVbnet } from './custom/vbnet.js';
import type { ParseSourceResult } from './types.js';

export type LanguageId =
  | 'javascript'
  | 'typescript'
  | 'tsx'
  | 'csharp'
  | 'html'
  | 'css'
  | 'vbnet'
  | 'razor'
  | 'xml';

export interface WasmLanguageConfig {
  id: LanguageId;
  kind: 'wasm';
  wasmFile: string;
  queryFile: string;
}

export interface CustomLanguageConfig {
  id: LanguageId;
  kind: 'custom';
  parse: (content: string, filePath: string) => ParseSourceResult | Promise<ParseSourceResult>;
}

export type LanguageConfig = WasmLanguageConfig | CustomLanguageConfig;

export const LANGUAGES: Record<string, { extensions: string[]; config: LanguageConfig }> = {
  javascript: {
    extensions: ['.js', '.jsx', '.mjs', '.cjs'],
    config: {
      id: 'javascript',
      kind: 'wasm',
      wasmFile: 'tree-sitter-javascript.wasm',
      queryFile: 'javascript.scm',
    },
  },
  typescript: {
    extensions: ['.ts', '.mts', '.cts'],
    config: {
      id: 'typescript',
      kind: 'wasm',
      wasmFile: 'tree-sitter-typescript.wasm',
      queryFile: 'typescript.scm',
    },
  },
  tsx: {
    extensions: ['.tsx'],
    config: {
      id: 'tsx',
      kind: 'wasm',
      wasmFile: 'tree-sitter-tsx.wasm',
      queryFile: 'tsx.scm',
    },
  },
  csharp: {
    extensions: ['.cs'],
    config: {
      id: 'csharp',
      kind: 'wasm',
      wasmFile: 'tree-sitter-c_sharp.wasm',
      queryFile: 'csharp.scm',
    },
  },
  html: {
    extensions: ['.html', '.htm'],
    config: {
      id: 'html',
      kind: 'wasm',
      wasmFile: 'tree-sitter-html.wasm',
      queryFile: 'html.scm',
    },
  },
  css: {
    extensions: ['.css'],
    config: {
      id: 'css',
      kind: 'wasm',
      wasmFile: 'tree-sitter-css.wasm',
      queryFile: 'css.scm',
    },
  },
  vbnet: {
    extensions: ['.vb'],
    config: { id: 'vbnet', kind: 'custom', parse: parseVbnet },
  },
  razor: {
    extensions: ['.cshtml'],
    config: { id: 'razor', kind: 'custom', parse: parseRazor },
  },
  xml: {
    extensions: ['.xml', '.csproj', '.vbproj', '.fsproj', '.props', '.targets', '.config'],
    config: { id: 'xml', kind: 'custom', parse: parseXml },
  },
};

/** Build ext → config map for enabled language ids only. */
export function buildExtMap(enabledIds: string[]): Map<string, LanguageConfig> {
  const map = new Map<string, LanguageConfig>();
  for (const id of enabledIds) {
    const entry = LANGUAGES[id];
    if (!entry) continue;
    for (const ext of entry.extensions) map.set(ext, entry.config);
  }
  return map;
}

export function resolveLanguage(
  filePath: string,
  extMap?: Map<string, LanguageConfig>,
): LanguageConfig | null {
  const ext = path.extname(filePath).toLowerCase();
  if (extMap) return extMap.get(ext) ?? null;
  // Fallback: all registered languages (tests).
  for (const entry of Object.values(LANGUAGES)) {
    if (entry.extensions.includes(ext)) return entry.config;
  }
  return null;
}
