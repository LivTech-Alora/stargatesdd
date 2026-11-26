import path from 'node:path';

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

export type TextEncoding = 'utf8' | 'utf8-bom' | 'utf16le' | 'utf16be';

export interface DecodedText {
  text: string;
  encoding: TextEncoding;
}

const NUL_SCAN_BYTES = 8000;

/**
 * ADR-0064: stored in index `meta` as `text_decoder`. A different value makes the next
 * index re-hash every file once, so files whose decoded text changed are re-parsed.
 * Bump it whenever `decodeText` output changes for existing files.
 */
export const TEXT_DECODER_VERSION = '2';

/** UTF-16 body after a 2-byte BOM, trimmed to whole code units. */
function utf16Body(buf: Buffer): Buffer {
  const len = (buf.length - 2) & ~1;
  return buf.subarray(2, 2 + len);
}

/**
 * ADR-0064: the one decoder for indexing (walk hash and every specialist).
 * A BOM picks the encoding and is dropped from the text. Without a BOM, a NUL byte in the
 * first 8000 bytes means binary (null); otherwise UTF-8. No guessing beyond the BOM.
 */
export function decodeText(buf: Buffer): DecodedText | null {
  // Some files carry the BOM twice; drop every leading U+FEFF, not just the encoded one.
  const stripBoms = (text: string) => text.replace(/^﻿+/, '');
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    // FF FE 00 00 is a UTF-32 LE BOM, which is not supported.
    if (buf.length >= 4 && buf[2] === 0 && buf[3] === 0) return null;
    return { text: stripBoms(utf16Body(buf).toString('utf16le')), encoding: 'utf16le' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const body = Buffer.from(utf16Body(buf));
    body.swap16();
    return { text: stripBoms(body.toString('utf16le')), encoding: 'utf16be' };
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: stripBoms(buf.subarray(3).toString('utf8')), encoding: 'utf8-bom' };
  }
  const len = Math.min(buf.length, NUL_SCAN_BYTES);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return null;
  }
  return { text: buf.toString('utf8'), encoding: 'utf8' };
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
