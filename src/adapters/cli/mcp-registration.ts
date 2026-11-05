/**
 * User-level MCP registration (ADR-0057). One `stargate-sdd` entry per client,
 * no `env`: the server derives its roots from where the client starts it.
 *
 * Also finds and strips legacy project-scope entries (`.mcp.json`,
 * `.vscode/mcp.json`, `.cursor/mcp.json`, `~/.claude.json` `projects[*]`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { stripJsonc } from '../../domain/code-workspace.js';
import {
  ALL_MCP_CLIENT_IDS,
  MCP_SERVER_KEY,
  projectMcpConfigPaths,
  serversBagKey,
  userClaudeJsonPath,
  userMcpConfigPath,
  type McpClientId,
  type McpClientPathDeps,
} from './mcp-clients.js';

export type JsonObject = Record<string, unknown>;

export type McpServerEntry = {
  type?: 'stdio';
  command: string;
  args: string[];
  env?: Record<string, string>;
};

export type RegistrationFsDeps = McpClientPathDeps & {
  existsSync?: (p: string) => boolean;
  readFileSync?: (p: string, encoding: BufferEncoding) => string;
  writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
  mkdirSync?: (p: string, opts: { recursive: boolean }) => void;
  renameSync?: (from: string, to: string) => void;
  copyFileSync?: (from: string, to: string) => void;
  unlinkSync?: (p: string) => void;
  now?: () => Date;
  log?: (message: string) => void;
};

export class McpRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpRegistrationError';
  }
}

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Read a JSON / JSONC object file. Missing or empty → null; unparsable → throws. */
export function readJsonObject(filePath: string, deps: RegistrationFsDeps = {}): JsonObject | null {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readFileSync = deps.readFileSync ?? fs.readFileSync;
  if (!existsSync(filePath)) return null;
  const raw = readFileSync(filePath, 'utf8').replace(/^﻿/, '');
  if (!raw.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonc(raw));
  } catch (e) {
    throw new McpRegistrationError(
      `Cannot parse ${filePath.replace(/\\/g, '/')}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  if (!isObject(parsed)) {
    throw new McpRegistrationError(`${filePath.replace(/\\/g, '/')} is not a JSON object.`);
  }
  return parsed;
}

function backupStamp(now: Date): string {
  return now.toISOString().replace(/[:.]/g, '-');
}

/** Copy `filePath` to `<filePath>.stargate-<stamp>.bak`; returns the backup path. */
export function backupFile(filePath: string, deps: RegistrationFsDeps = {}): string | undefined {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const copyFileSync = deps.copyFileSync ?? fs.copyFileSync;
  if (!existsSync(filePath)) return undefined;
  const backup = `${filePath}.stargate-${backupStamp((deps.now ?? (() => new Date()))())}.bak`;
  copyFileSync(filePath, backup);
  return backup;
}

/** Atomic write (temp file + rename) of a JSON object. */
export function writeJsonObject(
  filePath: string,
  doc: JsonObject,
  deps: RegistrationFsDeps = {},
): void {
  const mkdirSync = deps.mkdirSync ?? fs.mkdirSync;
  const writeFileSync = deps.writeFileSync ?? fs.writeFileSync;
  const renameSync = deps.renameSync ?? fs.renameSync;
  mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.stargate-${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  renameSync(tmp, filePath);
}

/** Server entry for a client: absolute node + the installed MCP server script, no env. */
export function buildUserServerEntry(
  client: McpClientId,
  opts: { nodePath: string; serverScript: string },
): McpServerEntry {
  const command = opts.nodePath.replace(/\\/g, '/');
  const args = [opts.serverScript.replace(/\\/g, '/')];
  return client === 'cursor' ? { command, args } : { type: 'stdio', command, args };
}

function serverBag(doc: JsonObject, client: McpClientId): JsonObject {
  const key = serversBagKey(client);
  const bag = doc[key];
  return isObject(bag) ? bag : {};
}

/** Current user-level StarGate entry for a client, if any. */
export function readUserRegistration(
  client: McpClientId,
  deps: RegistrationFsDeps = {},
): McpServerEntry | undefined {
  const doc = readJsonObject(userMcpConfigPath(client, deps), deps);
  if (!doc) return undefined;
  const entry = serverBag(doc, client)[MCP_SERVER_KEY];
  if (!isObject(entry) || typeof entry.command !== 'string' || !Array.isArray(entry.args)) {
    return undefined;
  }
  return entry as McpServerEntry;
}

/**
 * Upsert the user-level StarGate entry (other servers and keys untouched).
 * Re-reads the file right before writing to keep the race window small
 * (`~/.claude.json` is also written by Claude Code).
 */
export function registerUserClient(
  client: McpClientId,
  entry: McpServerEntry,
  deps: RegistrationFsDeps = {},
): string {
  const filePath = userMcpConfigPath(client, deps);
  const doc = readJsonObject(filePath, deps) ?? {};
  const bagKey = serversBagKey(client);
  const bag = serverBag(doc, client);
  const current = bag[MCP_SERVER_KEY];
  if (JSON.stringify(current) === JSON.stringify(entry)) return filePath;
  if (client !== 'claude-code') backupFile(filePath, deps);
  writeJsonObject(filePath, { ...doc, [bagKey]: { ...bag, [MCP_SERVER_KEY]: entry } }, deps);
  return filePath;
}

/** Remove the user-level StarGate entry for a client. Returns the path when changed. */
export function unregisterUserClient(
  client: McpClientId,
  deps: RegistrationFsDeps = {},
): string | undefined {
  const filePath = userMcpConfigPath(client, deps);
  const doc = readJsonObject(filePath, deps);
  if (!doc) return undefined;
  const bagKey = serversBagKey(client);
  const bag = serverBag(doc, client);
  if (!(MCP_SERVER_KEY in bag)) return undefined;
  const nextBag = { ...bag };
  delete nextBag[MCP_SERVER_KEY];
  writeJsonObject(filePath, { ...doc, [bagKey]: nextBag }, deps);
  return filePath;
}

// --- Legacy project-scope entries (Phase 4) ---------------------------------

export type ProjectRegistration =
  | { kind: 'file'; path: string }
  /** `~/.claude.json` → `projects[<project>].mcpServers['stargate-sdd']` (Claude local scope). */
  | { kind: 'claude-local'; path: string; project: string };

/** Project folders Claude Code knows about (`~/.claude.json` `projects` keys). */
export function knownClaudeProjects(deps: RegistrationFsDeps = {}): string[] {
  let doc: JsonObject | null;
  try {
    doc = readJsonObject(userClaudeJsonPath(deps), deps);
  } catch {
    return [];
  }
  const projects = doc?.projects;
  return isObject(projects) ? Object.keys(projects) : [];
}

function fileHasStargate(filePath: string, deps: RegistrationFsDeps): boolean {
  let doc: JsonObject | null;
  try {
    doc = readJsonObject(filePath, deps);
  } catch {
    return false;
  }
  if (!doc) return false;
  return ['servers', 'mcpServers'].some((key) => {
    const bag = doc![key];
    return isObject(bag) && MCP_SERVER_KEY in bag;
  });
}

/**
 * Legacy project-scope StarGate entries under `roots` (plus every project
 * Claude Code knows about, and Claude local-scope entries).
 */
export function findProjectRegistrations(
  roots: string[],
  deps: RegistrationFsDeps = {},
): ProjectRegistration[] {
  const seen = new Set<string>();
  const hits: ProjectRegistration[] = [];
  const claudeProjects = knownClaudeProjects(deps);
  for (const root of [...roots, ...claudeProjects]) {
    for (const filePath of projectMcpConfigPaths(root)) {
      const key = path.resolve(filePath).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (fileHasStargate(filePath, deps)) hits.push({ kind: 'file', path: path.resolve(filePath) });
    }
  }
  const claudeJson = userClaudeJsonPath(deps);
  let doc: JsonObject | null = null;
  try {
    doc = readJsonObject(claudeJson, deps);
  } catch {
    doc = null;
  }
  const projects = doc?.projects;
  if (isObject(projects)) {
    for (const [project, value] of Object.entries(projects)) {
      if (isObject(value) && isObject(value.mcpServers) && MCP_SERVER_KEY in value.mcpServers) {
        hits.push({ kind: 'claude-local', path: claudeJson, project });
      }
    }
  }
  return hits;
}

function stripFromBags(doc: JsonObject): JsonObject {
  const next: JsonObject = { ...doc };
  for (const key of ['servers', 'mcpServers']) {
    const bag = next[key];
    if (!isObject(bag) || !(MCP_SERVER_KEY in bag)) continue;
    const copy = { ...bag };
    delete copy[MCP_SERVER_KEY];
    if (Object.keys(copy).length === 0) delete next[key];
    else next[key] = copy;
  }
  return next;
}

export type RemovedRegistration = ProjectRegistration & {
  /** Backup of the file before the change (file kind only). */
  backup?: string;
  /** True when the project file became empty and was deleted. */
  deletedFile?: boolean;
};

/** Strip every given legacy entry; one `.bak` per project file. */
export function removeProjectRegistrations(
  hits: ProjectRegistration[],
  deps: RegistrationFsDeps = {},
): RemovedRegistration[] {
  const unlinkSync = deps.unlinkSync ?? fs.unlinkSync;
  const removed: RemovedRegistration[] = [];
  for (const hit of hits.filter((h) => h.kind === 'file')) {
    const doc = readJsonObject(hit.path, deps);
    if (!doc) continue;
    const backup = backupFile(hit.path, deps);
    const next = stripFromBags(doc);
    if (Object.keys(next).length === 0) {
      unlinkSync(hit.path);
      removed.push({ ...hit, backup, deletedFile: true });
    } else {
      writeJsonObject(hit.path, next, deps);
      removed.push({ ...hit, backup });
    }
  }
  const local = hits.filter(
    (h): h is Extract<ProjectRegistration, { kind: 'claude-local' }> => h.kind === 'claude-local',
  );
  if (local.length > 0) {
    const claudeJson = local[0]!.path;
    const doc = readJsonObject(claudeJson, deps);
    const projects = doc?.projects;
    if (doc && isObject(projects)) {
      const nextProjects: JsonObject = { ...projects };
      for (const hit of local) {
        const project = nextProjects[hit.project];
        if (!isObject(project) || !isObject(project.mcpServers)) continue;
        const servers = { ...project.mcpServers };
        delete servers[MCP_SERVER_KEY];
        nextProjects[hit.project] = { ...project, mcpServers: servers };
        removed.push(hit);
      }
      writeJsonObject(claudeJson, { ...doc, projects: nextProjects }, deps);
    }
  }
  return removed;
}

/** Every user-level registration currently present (doctor). */
export function listUserRegistrations(
  deps: RegistrationFsDeps = {},
): Array<{ client: McpClientId; path: string; entry: McpServerEntry }> {
  const out: Array<{ client: McpClientId; path: string; entry: McpServerEntry }> = [];
  for (const client of ALL_MCP_CLIENT_IDS) {
    let entry: McpServerEntry | undefined;
    try {
      entry = readUserRegistration(client, deps);
    } catch {
      entry = undefined;
    }
    if (entry) out.push({ client, path: userMcpConfigPath(client, deps), entry });
  }
  return out;
}
