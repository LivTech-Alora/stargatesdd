import path from 'node:path';
import { toPosix } from '../utils.js';

const DEFAULT_BODY_LIMIT = 3500;

export interface EmbeddingTextInput {
  repoName: string;
  path: string;
  type: string;
  name: string;
  description?: string;
  body: string;
  bodyLimit?: number;
}

/**
 * Build indexed / embedding text:
 * `repo | short path | type | symbol` header + docs + bounded body.
 */
export function buildEmbeddingText(input: EmbeddingTextInput): string {
  const shortPath = toPosix(input.path);
  const header = `${input.repoName} | ${shortPath} | ${input.type} | ${input.name}`;
  const docs = (input.description ?? '').trim();
  const limit = input.bodyLimit ?? DEFAULT_BODY_LIMIT;
  const body = input.body.slice(0, limit);
  const parts = [header];
  if (docs) parts.push(docs);
  if (body) parts.push(body);
  return parts.join('\n');
}

export function shortRepoName(repoPath: string): string {
  return path.basename(repoPath.replace(/\\/g, '/'));
}
