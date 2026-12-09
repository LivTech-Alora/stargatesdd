import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const VALID_KINDS = new Set(['artifacts', 'scratch']);
const VALID_PROMOTE_TO = new Set(['adr', 'docs', 'flow-hub', 'none']);
const VALID_STATUS = new Set(['kept', 'promoted', 'dropped']);
const TOOL_RX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEGMENT_RX = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function assertSegment(value, label) {
  if (typeof value !== 'string' || !SEGMENT_RX.test(value) || value.includes('..')) {
    throw new Error(`Invalid ${label} "${value}": expected [A-Za-z0-9][A-Za-z0-9._-]* without "..".`);
  }
}

export function findGitRoot(cwd = process.cwd()) {
  let start = path.resolve(cwd || process.cwd());
  while (!fs.existsSync(start)) {
    const parent = path.dirname(start);
    if (parent === start) {
      throw new Error(`Working directory does not exist: ${path.resolve(cwd || process.cwd())}`);
    }
    start = parent;
  }
  let out;
  try {
    out = execFileSync('git', ['-C', start, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const msg = err && err.stderr ? String(err.stderr).trim() : (err && err.message) || '';
    throw new Error(`Not inside a Git repository (${start})${msg ? `: ${msg}` : ''}`);
  }
  const trimmed = (out || '').trim();
  if (!trimmed) {
    throw new Error(`Unable to determine Git root from ${start}`);
  }
  return path.resolve(trimmed);
}

export function formatRunId(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}

export function ensureAgentOutputGitignore(gitRoot) {
  const baseDir = path.join(gitRoot, 'agent-output');
  fs.mkdirSync(baseDir, { recursive: true });
  const ignorePath = path.join(baseDir, '.gitignore');
  if (!fs.existsSync(ignorePath)) {
    fs.writeFileSync(ignorePath, '*\n', 'utf8');
  }
  return ignorePath;
}

export function resolveOutputPath(opts) {
  if (!opts || typeof opts !== 'object') {
    throw new Error('resolveOutputPath requires an options object.');
  }
  const { kind, tool, id, runId, cwd = process.cwd(), create = true } = opts;
  if (!VALID_KINDS.has(kind)) {
    throw new Error(`Invalid kind "${kind}": expected "artifacts" or "scratch".`);
  }
  if (typeof tool !== 'string' || !TOOL_RX.test(tool)) {
    throw new Error(`Invalid tool "${tool}": expected kebab-case [a-z0-9-]+.`);
  }

  const gitRoot = findGitRoot(cwd);
  let target;
  if (kind === 'artifacts') {
    assertSegment(id, 'id');
    target = path.join(gitRoot, 'agent-output', 'artifacts', tool, id);
  } else {
    const resolvedRunId = runId == null || runId === '' ? formatRunId() : runId;
    assertSegment(resolvedRunId, 'runId');
    if (id != null && id !== '') {
      assertSegment(id, 'id');
      target = path.join(gitRoot, 'agent-output', 'scratch', tool, id, resolvedRunId);
    } else {
      target = path.join(gitRoot, 'agent-output', 'scratch', tool, resolvedRunId);
    }
  }

  if (create !== false) {
    ensureAgentOutputGitignore(gitRoot);
    fs.mkdirSync(target, { recursive: true });
  }
  return target;
}

export function registerArtifact(opts) {
  const {
    tool,
    id,
    path: artifactPath,
    ticket,
    promoteTo = 'none',
    status = 'kept',
    targetPath,
    reason,
    cwd = process.cwd(),
  } = opts || {};

  if (typeof tool !== 'string' || !TOOL_RX.test(tool)) {
    throw new Error(`Invalid tool "${tool}": expected kebab-case [a-z0-9-]+.`);
  }
  assertSegment(id, 'id');
  if (!VALID_PROMOTE_TO.has(promoteTo)) {
    throw new Error(`Invalid promoteTo "${promoteTo}": expected adr, docs, flow-hub, or none.`);
  }
  if (!VALID_STATUS.has(status)) {
    throw new Error(`Invalid status "${status}": expected kept, promoted, or dropped.`);
  }
  if (typeof artifactPath !== 'string' || !artifactPath.trim()) {
    throw new Error('registerArtifact requires a non-empty path.');
  }

  const gitRoot = findGitRoot(cwd);
  const agentOutDir = path.join(gitRoot, 'agent-output');
  const normIn = artifactPath.replace(/\\/g, '/').replace(/^\.\//, '');
  let absPath;
  if (path.isAbsolute(artifactPath)) {
    absPath = path.resolve(artifactPath);
  } else if (normIn === 'artifacts' || normIn.startsWith('artifacts/') || normIn === 'scratch' || normIn.startsWith('scratch/')) {
    absPath = path.resolve(agentOutDir, artifactPath);
  } else {
    const fromCwd = path.resolve(cwd || gitRoot, artifactPath);
    const relFromCwd = path.relative(agentOutDir, fromCwd);
    absPath = !relFromCwd.startsWith('..') && !path.isAbsolute(relFromCwd)
      ? fromCwd
      : path.resolve(gitRoot, artifactPath);
  }

  const rel = path.relative(agentOutDir, absPath).replace(/\\/g, '/');
  if (!rel || rel === '.' || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) {
    throw new Error(`Artifact path "${artifactPath}" escapes agent-output/ at ${agentOutDir}.`);
  }
  if (rel === 'scratch' || rel.startsWith('scratch/')) {
    throw new Error(`Artifact path "${rel}" cannot point inside scratch/.`);
  }

  ensureAgentOutputGitignore(gitRoot);
  const artifactsDir = path.join(agentOutDir, 'artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });

  const entry = {
    tool,
    id,
    path: rel,
    createdAt: new Date().toISOString(),
    ...(ticket ? { ticket } : {}),
    promoteTo,
    status,
    ...(targetPath ? { targetPath } : {}),
    ...(reason ? { reason } : {}),
  };

  fs.appendFileSync(path.join(artifactsDir, 'index.jsonl'), `${JSON.stringify(entry)}\n`, 'utf8');
  return entry;
}
