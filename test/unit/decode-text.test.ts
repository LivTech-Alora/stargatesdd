import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, it, expect } from 'vitest';
import { indexDbPath } from '../../src/domain/config.js';
import { decodeText, hashContent, TEXT_DECODER_VERSION } from '../../src/infrastructure/utils.js';
import { createTestContext, tempDir } from '../helpers.js';

const JS = 'function decodedProbe() { return "ñandú"; }\n';

function utf16le(text: string): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
}

function utf16be(text: string): Buffer {
  const body = Buffer.from(text, 'utf16le');
  body.swap16();
  return Buffer.concat([Buffer.from([0xfe, 0xff]), body]);
}

function utf8Bom(text: string): Buffer {
  return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
}

describe('decodeText (ADR-0064)', () => {
  it('decodes UTF-16 LE and drops the BOM', () => {
    expect(decodeText(utf16le(JS))).toEqual({ text: JS, encoding: 'utf16le' });
  });

  it('decodes UTF-16 BE and drops the BOM', () => {
    expect(decodeText(utf16be(JS))).toEqual({ text: JS, encoding: 'utf16be' });
  });

  it('drops a UTF-8 BOM', () => {
    expect(decodeText(utf8Bom(JS))).toEqual({ text: JS, encoding: 'utf8-bom' });
  });

  it('drops a repeated leading BOM but keeps one inside the text', () => {
    const doubled = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), utf8Bom('a﻿b')]);
    expect(decodeText(doubled)).toEqual({ text: 'a﻿b', encoding: 'utf8-bom' });
  });

  it('reads plain UTF-8 as is', () => {
    expect(decodeText(Buffer.from(JS, 'utf8'))).toEqual({ text: JS, encoding: 'utf8' });
  });

  it('returns null for a binary buffer without a BOM', () => {
    expect(decodeText(Buffer.from([0x4d, 0x5a, 0x00, 0x01, 0x02]))).toBeNull();
  });

  it('returns null for a UTF-32 LE BOM', () => {
    expect(decodeText(Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00]))).toBeNull();
  });

  it('reads an empty buffer as empty UTF-8', () => {
    expect(decodeText(Buffer.alloc(0))).toEqual({ text: '', encoding: 'utf8' });
  });

  it('ignores a trailing odd byte in UTF-16', () => {
    const le = Buffer.concat([utf16le('ab'), Buffer.from([0x63])]);
    const be = Buffer.concat([utf16be('ab'), Buffer.from([0x63])]);
    expect(decodeText(le)?.text).toBe('ab');
    expect(decodeText(be)?.text).toBe('ab');
  });
});

interface IndexRows {
  artifacts: Array<{ path: string; name: string; source: string; type: string; body: string; content_hash: string }>;
  edges: string[];
  fileState: Array<{ path: string; content_hash: string }>;
  text: Array<{ path: string; content: string }>;
}

function readRows(repo: string): IndexRows {
  const db = new Database(indexDbPath(repo), { readonly: true });
  try {
    const artifacts = db
      .prepare('SELECT id, path, name, source, type, body, content_hash FROM artifacts ORDER BY path, name, source')
      .all() as Array<IndexRows['artifacts'][number] & { id: number }>;
    const key = new Map(artifacts.map((a) => [a.id, `${a.path}|${a.name}|${a.source}`]));
    const edges = (
      db.prepare('SELECT source_id, target_id, target_name, relation FROM edges').all() as Array<{
        source_id: number;
        target_id: number | null;
        target_name: string;
        relation: string;
      }>
    )
      .map((e) => `${key.get(e.source_id)}>${e.target_id == null ? '' : key.get(e.target_id)}>${e.target_name}>${e.relation}`)
      .sort();
    return {
      // The body starts with the clone folder name; compare what follows it.
      artifacts: artifacts.map(({ id: _id, ...a }) => ({ ...a, body: a.body.replace(/^[^|]+\|/, '') })),
      edges,
      fileState: db.prepare('SELECT path, content_hash FROM file_state ORDER BY path').all() as IndexRows['fileState'],
      text: db.prepare('SELECT path, content FROM text_fts ORDER BY path').all() as IndexRows['text'],
    };
  } finally {
    db.close();
  }
}

function writeEncodingFixture(repo: string): void {
  const dir = path.join(repo, 'Scripts');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'le.js'), utf16le('function leProbe() { return 1; }\n'));
  fs.writeFileSync(path.join(dir, 'be.js'), utf16be('function beProbe() { return 2; }\n'));
  fs.writeFileSync(path.join(dir, 'bom.js'), utf8Bom('function bomProbe() { return 3; }\n'));
  fs.writeFileSync(path.join(dir, 'plain.js'), 'function plainProbe() { return 4; }\n');
  fs.writeFileSync(path.join(dir, 'binary.js'), Buffer.from([0x4d, 0x5a, 0x00, 0x90, 0x00, 0x03]));
}

describe('upgrade of an index built before ADR-0064', () => {
  it('re-hashes once and re-parses only files whose decoded text changed', async () => {
    const repo = tempDir('stargate-decode-upgrade-');
    writeEncodingFixture(repo);
    const ctx = createTestContext({ workspaceRoot: repo, embeddingsEnabled: false });
    const run = () =>
      ctx.index.execute(repo, { repos: [repo], specialistIds: ['code', 'text'], resumeEmbeddings: false });
    await run();
    const expected = readRows(repo);

    // Rebuild what the old reader stored: BOM kept in text, UTF-16 stamped binary and absent.
    const raw = new Database(indexDbPath(repo));
    const bomText = '﻿function bomProbe() { return 3; }\n';
    raw.prepare("UPDATE file_state SET content_hash = ? WHERE path = 'Scripts/bom.js'").run(hashContent(bomText));
    raw.prepare("UPDATE text_fts SET content = ? WHERE path = 'Scripts/bom.js'").run(bomText);
    raw.prepare("UPDATE file_state SET content_hash = '__stargate_binary__' WHERE path = 'Scripts/le.js'").run();
    raw.prepare("DELETE FROM artifacts WHERE path = 'Scripts/le.js'").run();
    raw.prepare("DELETE FROM meta WHERE key = 'text_decoder'").run();
    raw.close();

    const progress = await run();
    expect(progress[0]?.filesDeleted ?? 0).toBe(0);
    expect(readRows(repo)).toEqual(expected);

    const db = new Database(indexDbPath(repo), { readonly: true });
    try {
      expect(db.prepare("SELECT value FROM meta WHERE key = 'text_decoder'").get()).toEqual({
        value: TEXT_DECODER_VERSION,
      });
    } finally {
      db.close();
    }
  });
});

describe('encoding parity between full and incremental passes (ADR-0064)', () => {
  it('gives identical rows and readable UTF-16 artifacts', async () => {
    const fullRepo = tempDir('stargate-decode-full-');
    const incRepo = tempDir('stargate-decode-inc-');
    writeEncodingFixture(fullRepo);
    writeEncodingFixture(incRepo);

    const opts = { specialistIds: ['code', 'text'] as Array<'code' | 'text'>, resumeEmbeddings: false };
    await createTestContext({ workspaceRoot: fullRepo, embeddingsEnabled: false }).index.execute(fullRepo, {
      ...opts,
      repos: [fullRepo],
      full: true,
    });
    await createTestContext({ workspaceRoot: incRepo, embeddingsEnabled: false }).index.execute(incRepo, {
      ...opts,
      repos: [incRepo],
    });

    const full = readRows(fullRepo);
    const inc = readRows(incRepo);
    expect(inc).toEqual(full);

    const names = full.artifacts.map((a) => a.name);
    for (const probe of ['leProbe', 'beProbe', 'bomProbe', 'plainProbe']) expect(names).toContain(probe);
    expect(full.artifacts.some((a) => a.path === 'Scripts/binary.js')).toBe(false);
    expect(full.text.map((t) => t.path)).not.toContain('Scripts/binary.js');
    expect(full.text.find((t) => t.path === 'Scripts/le.js')?.content).toBe('function leProbe() { return 1; }\n');
    for (const a of full.artifacts) expect(a.body).not.toContain('﻿');
    for (const t of full.text) expect(t.content.startsWith('﻿')).toBe(false);
  });
});
