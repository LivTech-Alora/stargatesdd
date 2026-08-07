import path from 'node:path';
import { INDEX_DIR, INDEX_DB, MANIFEST_FILE } from '../domain/config.js';

export { INDEX_DIR, INDEX_DB, MANIFEST_FILE };

export function resolveRepoPath(p: string): string {
  return path.resolve(p);
}

export function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

export function repoName(repoPath: string): string {
  return path.basename(resolveRepoPath(repoPath));
}

/** Case-insensitive dir-name match (Windows-safe; matches walk + watcher). */
export function isIgnoredDir(name: string, ignoreDirs: string[]): boolean {
  const lower = name.toLowerCase();
  return ignoreDirs.some((d) => d.toLowerCase() === lower);
}

export function hashContent(content: string): string {
  // Lightweight deterministic hash for v1 (not crypto-grade; sufficient for change detection)
  let h = 2166136261;
  for (let i = 0; i < content.length; i++) {
    h ^= content.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** True when the buffer looks like text (no NUL in the first 8 KiB). Shared with walk + text collect. */
export function isProbablyText(buf: Buffer): boolean {
  const len = Math.min(buf.length, 8000);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return false;
  }
  return true;
}

export function vectorToBlob(vec: number[]): Buffer {
  const buf = Buffer.alloc(vec.length * 4);
  for (let i = 0; i < vec.length; i++) {
    buf.writeFloatLE(vec[i], i * 4);
  }
  return buf;
}

export function blobToVector(blob: Buffer, dim: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < dim; i++) {
    out.push(blob.readFloatLE(i * 4));
  }
  return out;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}
