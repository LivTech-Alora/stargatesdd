import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MCP_SERVER_KEY } from '../../src/adapters/cli/init.js';
import {
  buildMcpKeepPaths,
  collectDuplicateMcpScanPaths,
  defaultPurgeDuplicateMcpForSetup,
  normalizeMcpPath,
  purgeDuplicateMcpRegistrations,
  stripStargateFromMcpDoc,
  stripStargateFromMcpFile,
} from '../../src/adapters/cli/purge-duplicate-mcp.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stargate-purge-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('stripStargateFromMcpDoc', () => {
  it('removes stargate-sdd from servers and keeps other servers', () => {
    const result = stripStargateFromMcpDoc({
      servers: {
        [MCP_SERVER_KEY]: { command: 'node', args: ['a'] },
        other: { command: 'x' },
      },
    });
    expect(result.status).toBe('updated');
    expect(result.doc?.servers).toEqual({ other: { command: 'x' } });
  });

  it('removes from mcpServers bag', () => {
    const result = stripStargateFromMcpDoc({
      mcpServers: { [MCP_SERVER_KEY]: { command: 'npx' } },
    });
    expect(result.status).toBe('delete_file');
  });

  it('returns not_found when absent', () => {
    expect(stripStargateFromMcpDoc({ servers: { other: {} } }).status).toBe('not_found');
  });

  it('strips both bags if both present', () => {
    const result = stripStargateFromMcpDoc({
      servers: { [MCP_SERVER_KEY]: { command: 'a' }, keep: { command: 'b' } },
      mcpServers: { [MCP_SERVER_KEY]: { command: 'c' } },
    });
    expect(result.status).toBe('updated');
    expect(result.doc?.servers).toEqual({ keep: { command: 'b' } });
    expect(result.doc?.mcpServers).toBeUndefined();
  });
});

describe('stripStargateFromMcpFile', () => {
  it('updates file in place when other servers remain', () => {
    const dir = makeTempDir();
    const file = path.join(dir, '.mcp.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        mcpServers: {
          [MCP_SERVER_KEY]: { command: 'node' },
          keepme: { command: 'echo' },
        },
      }),
      'utf8',
    );
    const result = stripStargateFromMcpFile(file);
    expect(result.status).toBe('updated');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      mcpServers: Record<string, unknown>;
    };
    expect(doc.mcpServers[MCP_SERVER_KEY]).toBeUndefined();
    expect(doc.mcpServers.keepme).toEqual({ command: 'echo' });
  });

  it('deletes file when only stargate-sdd remained', () => {
    const dir = makeTempDir();
    const file = path.join(dir, '.vscode', 'mcp.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({ servers: { [MCP_SERVER_KEY]: { command: 'node' } } }),
      'utf8',
    );
    expect(stripStargateFromMcpFile(file).status).toBe('delete_file');
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe('purgeDuplicateMcpRegistrations', () => {
  it('keeps ticket MCP paths and cleans companion dual-writes + undotted mcp.json', () => {
    const home = makeTempDir();
    const ticket = path.join(home, 'ticket');
    const plus = path.join(home, 'alora-plus');
    const checkout = path.join(home, 'stargatesdd');
    for (const root of [ticket, plus, checkout]) {
      fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
    }

    const ticketClaude = path.join(ticket, '.mcp.json');
    const ticketVscode = path.join(ticket, '.vscode', 'mcp.json');
    const plusVscode = path.join(plus, '.vscode', 'mcp.json');
    const undotted = path.join(plus, 'mcp.json');
    const checkoutCursor = path.join(checkout, '.cursor', 'mcp.json');
    fs.mkdirSync(path.dirname(checkoutCursor), { recursive: true });

    const entry = { command: 'node', args: ['server.js'] };
    fs.writeFileSync(
      ticketClaude,
      JSON.stringify({ mcpServers: { [MCP_SERVER_KEY]: entry } }),
      'utf8',
    );
    fs.writeFileSync(
      ticketVscode,
      JSON.stringify({ servers: { [MCP_SERVER_KEY]: entry } }),
      'utf8',
    );
    fs.writeFileSync(
      plusVscode,
      JSON.stringify({
        servers: { [MCP_SERVER_KEY]: entry, other: { command: 'x' } },
      }),
      'utf8',
    );
    fs.writeFileSync(
      undotted,
      JSON.stringify({ mcpServers: { [MCP_SERVER_KEY]: entry } }),
      'utf8',
    );
    fs.writeFileSync(
      checkoutCursor,
      JSON.stringify({ mcpServers: { [MCP_SERVER_KEY]: entry } }),
      'utf8',
    );

    const keep = [ticketClaude, ticketVscode];
    const report = purgeDuplicateMcpRegistrations(
      {
        scanRoots: [ticket, plus, checkout],
        keepPaths: keep,
        scanGlobals: false,
      },
      {},
    );

    expect(fs.existsSync(ticketClaude)).toBe(true);
    expect(fs.existsSync(ticketVscode)).toBe(true);
    expect(JSON.parse(fs.readFileSync(plusVscode, 'utf8')).servers[MCP_SERVER_KEY]).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(plusVscode, 'utf8')).servers.other).toEqual({ command: 'x' });
    expect(fs.existsSync(undotted)).toBe(false);
    expect(fs.existsSync(checkoutCursor)).toBe(false);
    expect(report.cleaned.length + report.deleted.length).toBeGreaterThanOrEqual(2);
    expect(report.skipped.some((s) => s.includes('(keep)'))).toBe(true);
  });
});

describe('buildMcpKeepPaths', () => {
  it('keeps ticket project claude and optional vscode global when vscode is global', () => {
    const ticket = 'C:/tmp/ticket';
    const keep = buildMcpKeepPaths({
      mcpWriteRoots: [ticket],
      selectedClients: ['vscode', 'claude-code'],
      perClientGlobal: new Map([
        ['vscode', true],
        ['claude-code', false],
      ]),
      homedir: 'C:/Users/op',
      deps: {
        platform: 'win32',
        env: { APPDATA: 'C:/Users/op/AppData/Roaming' },
        homedir: () => 'C:/Users/op',
      },
    });
    const norms = keep.map(normalizeMcpPath);
    expect(norms).toContain(normalizeMcpPath(path.join(ticket, '.mcp.json')));
    expect(norms).not.toContain(normalizeMcpPath(path.join(ticket, '.vscode', 'mcp.json')));
    expect(norms.some((p) => p.endsWith('/code/user/mcp.json'))).toBe(true);
  });
});

describe('defaultPurgeDuplicateMcpForSetup', () => {
  it('defaults on for workspace / Alora', () => {
    expect(defaultPurgeDuplicateMcpForSetup({ workspaceFile: 'x.code-workspace' })).toBe(true);
    expect(defaultPurgeDuplicateMcpForSetup({ usingAloraTemplate: true })).toBe(true);
    expect(defaultPurgeDuplicateMcpForSetup({})).toBe(false);
  });
});

describe('collectDuplicateMcpScanPaths', () => {
  it('includes project candidates and undotted mcp.json', () => {
    const paths = collectDuplicateMcpScanPaths(
      { scanRoots: ['C:/Repo/alora-plus'], keepPaths: [], scanGlobals: false },
      {},
    );
    const norms = paths.map(normalizeMcpPath);
    expect(norms.some((p) => p.endsWith('/alora-plus/.vscode/mcp.json'))).toBe(true);
    expect(norms.some((p) => p.endsWith('/alora-plus/mcp.json'))).toBe(true);
    expect(norms.some((p) => p.endsWith('/alora-plus/.mcp.json'))).toBe(true);
  });
});