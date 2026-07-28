import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const CodeWorkspaceFolderSchema = z.object({
  path: z.string().min(1),
  name: z.string().optional(),
});

const CodeWorkspaceSchema = z.object({
  folders: z.array(CodeWorkspaceFolderSchema).min(1),
});

export type CodeWorkspaceFolder = z.infer<typeof CodeWorkspaceFolderSchema>;

export interface ParsedCodeWorkspace {
  folders: CodeWorkspaceFolder[];
}

/**
 * Strip JSONC line and block comments while preserving string contents.
 * Sufficient for VS Code / Cursor `.code-workspace` files (ADR-0019 Phase 2).
 */
export function stripJsonc(input: string): string {
  let out = '';
  let i = 0;
  let inString = false;
  let stringQuote: '"' | "'" | null = null;
  let escape = false;

  while (i < input.length) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === stringQuote) {
        inString = false;
        stringQuote = null;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = true;
      stringQuote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n' && input[i] !== '\r') i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function parseCodeWorkspaceJsonc(content: string): ParsedCodeWorkspace {
  const raw = JSON.parse(stripJsonc(content).replace(/^\uFEFF/, '')) as unknown;
  const parsed = CodeWorkspaceSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid .code-workspace: ${parsed.error.message}`);
  }
  return { folders: parsed.data.folders };
}

/**
 * Read a `.code-workspace` file and resolve folder paths to absolute paths
 * relative to the workspace file directory.
 */
export function resolveCodeWorkspaceFolders(workspaceFilePath: string): string[] {
  const absFile = path.resolve(workspaceFilePath);
  if (!fs.existsSync(absFile)) {
    throw new Error(`Workspace file not found: ${absFile}`);
  }
  const content = fs.readFileSync(absFile, 'utf8');
  const parsed = parseCodeWorkspaceJsonc(content);
  const baseDir = path.dirname(absFile);
  return parsed.folders.map((f) => path.resolve(baseDir, f.path));
}
