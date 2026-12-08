/**
 * One-shot localhost pages (ADR-0057 §6, ADR-0062).
 * Bind 127.0.0.1, random port, random token. Apply is one POST, then the server shuts down.
 * Ticket init may also POST /pick-folder (same token) before Apply.
 * The repos command has its own localhost page (`repos-page.ts`). It does not use this server's folder dialog.
 * The setup page edits the same repo list as `repos` (shared rows script); Apply writes repos.json.
 *
 * - Machine `setup` configures clients, hooks, and the user auto-index policy.
 *   Copy prompt is the Claude Code fallback for that page only.
 * - Ticket `init` configures the product template and repo artifacts. No MCP config.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { AutoIndexPolicySchema, type AutoIndexPolicy } from '../../domain/auto-index-policy.js';
import {
  folderPickerResponseBody,
  pickFolderWithPowerShell,
  sanitizeFolderPickerInitialPath,
  type FolderPicker,
} from './folder-picker.js';
import { parsePickedFolderRequest, type ResolvePickedFolder } from './picked-folder.js';
import { buildSetupPrompt, parseSetupConfig, type SetupConfig } from './setup-config.js';
import { ALL_MCP_CLIENT_IDS, MCP_CLIENT_LABELS, type McpClientId } from './mcp-clients.js';
import { REPO_ROWS_CSS, REPO_ROWS_SCRIPT, repoKindOptions } from './repo-rows-script.js';
import { EXCLUDE_PICKER_CSS, EXCLUDE_PICKER_SCRIPT } from './exclude-picker-script.js';
import { exclusionsApi } from './text-exclude-setup.js';

export type SetupPageModel = {
  token: string;
  defaults: SetupConfig;
  detected: McpClientId[];
  /** Legacy project-scope entries found (display only). */
  projectEntries: string[];
  /** Where `current` points after the app install. */
  appTarget: string;
  nodePath: string;
  cliMain: string;
  version: string;
  /** Rows for "Folders to index", prefilled from `repos.json`. */
  repoRows: readonly { kind: string; path: string }[];
  /** Display path of `repos.json`. */
  repoRegistryLabel: string;
  /** True on Windows so the page folds case the same way as `normalizeRepoDirKey`. */
  caseInsensitive: boolean;
};

/** Claude Code deeplinks beyond this length are unreliable; copy only. */
export const DEEPLINK_MAX_CHARS = 5000;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** JSON for inline `<script>`: no `</script>` breakout. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function renderSetupPage(model: SetupPageModel): string {
  const clientRows = ALL_MCP_CLIENT_IDS.map((id) => {
    const checked = model.defaults.clients.includes(id) ? ' checked' : '';
    const badge = model.detected.includes(id) ? '<span class="badge">detected</span>' : '';
    return `<label class="row"><input type="checkbox" name="clients" value="${id}"${checked}> ${escapeHtml(
      MCP_CLIENT_LABELS[id],
    )} ${badge}</label>`;
  }).join('\n');
  const policies: Array<[string, string]> = [
    ['off', 'Never index on attach. You run index yourself.'],
    ['ask', 'Ask before indexing a repo that has no index yet.'],
    ['missing-text', 'Index the cheap text layer automatically when it is missing.'],
    ['missing-code', 'Index lexical + code graph automatically when missing (recommended).'],
  ];
  const policyRows = policies
    .map(([value, help]) => {
      const checked = model.defaults.autoIndex === value ? ' checked' : '';
      return `<label class="row"><input type="radio" name="autoIndex" value="${value}"${checked}> <code>${value}</code> <span class="muted">${escapeHtml(help)}</span></label>`;
    })
    .join('\n');
  const entries =
    model.projectEntries.length === 0
      ? '<p class="muted">No legacy project-scope entries found.</p>'
      : `<ul class="paths">${model.projectEntries
          .map((p) => `<li><code>${escapeHtml(p)}</code></li>`)
          .join('')}</ul>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>StarGate-SDD setup</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: light dark; --accent: #2f6fde; --ok: #1f8a4c; --err: #c0392b; }
  body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; max-width: 1080px; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 1.4rem; margin-bottom: .25rem; }
  section { border: 1px solid #8884; border-radius: 10px; padding: .75rem 1rem; margin: 1rem 0; }
  h2 { font-size: 1rem; margin: .25rem 0 .5rem; }
  .row { display: block; margin: .35rem 0; }
  .muted { opacity: .7; }
  .badge { font-size: .75rem; background: #2f6fde22; color: var(--accent); border-radius: 6px; padding: 0 .4rem; margin-left: .3rem; }
  .actions { display: flex; gap: .75rem; flex-wrap: wrap; margin: 1.25rem 0; }
  button, a.button { font: inherit; padding: .55rem 1rem; border-radius: 8px; border: 1px solid var(--accent); cursor: pointer; text-decoration: none; }
  button.primary { background: var(--accent); color: #fff; }
  button.secondary, a.button { background: transparent; color: var(--accent); }
  #status { white-space: pre-wrap; font-family: ui-monospace, Consolas, monospace; font-size: .85rem; }
  .ok { color: var(--ok); } .err { color: var(--err); }
  textarea { width: 100%; min-height: 14rem; font-family: ui-monospace, Consolas, monospace; font-size: .8rem; }
  ul.paths { margin: .25rem 0; padding-left: 1.2rem; font-size: .85rem; }
  code { font-size: .9em; }
${REPO_ROWS_CSS}
  .repo-row button { padding: .3rem .65rem; }
  #repoMessage { color: var(--err); }
${EXCLUDE_PICKER_CSS}
</style>
</head>
<body>
<h1>StarGate-SDD setup</h1>
<p class="muted">One install per machine. Version ${escapeHtml(model.version)} → <code>${escapeHtml(
    model.appTarget,
  )}</code>. The MCP server finds the repo from the folder your client opens — no per-repo configuration.</p>

<form id="setup">
<section>
  <h2>MCP clients (user level)</h2>
  ${clientRows}
</section>
<section>
  <h2>Claude Code hooks</h2>
  <label class="row"><input type="checkbox" name="hooks"${model.defaults.hooks ? ' checked' : ''}> Session briefing + tool telemetry in <code>~/.claude/settings.json</code></label>
</section>
<section>
  <h2>Auto-index policy</h2>
  ${policyRows}
</section>
<section>
  <h2>Folders to index</h2>
  <p class="muted">Machine list in <code>${escapeHtml(model.repoRegistryLabel)}</code>. The MCP server uses it when the folder your client opens has no <code>discovery.json</code> and no git repo. Apply replaces the list with these rows; empty paths are skipped. <b>Folders</b> opens the repo tree: checked folders are indexed, unchecked ones go to that repo's <code>.StarGate-SDD/text-exclude.json</code>.</p>
  <div class="ex-wrap">
    <div>
      <div id="repoRows"></div>
      <p id="repoMessage" hidden></p>
      <button type="button" class="secondary" id="addRepo">Add folder</button>
    </div>
    <div class="ex-pane" id="exPane" aria-live="polite"></div>
  </div>
</section>
<section>
  <h2>Legacy project entries</h2>
  <label class="row"><input type="checkbox" name="removeProjectEntries"${
    model.defaults.removeProjectEntries ? ' checked' : ''
  }> Remove project-scope <code>stargate-sdd</code> entries (a <code>.bak</code> is kept per file)</label>
  ${entries}
</section>
<section>
  <h2>Apply writes</h2>
  <div id="exSummary"></div>
</section>
</form>

<div class="actions">
  <button class="primary" id="apply">Apply</button>
  <button class="secondary" id="copy">Copy prompt</button>
  <a class="button" id="deeplink" href="#" hidden>Open in Claude Code</a>
</div>
<div id="status" class="muted">The terminal is waiting for Apply. If it was closed, use Copy prompt and paste it in Claude Code.</div>
<div id="fallback" hidden>
  <p>Copy blocked by the browser — select the text below and copy it manually:</p>
  <textarea id="prompt" readonly></textarea>
</div>

<script>
const MODEL = ${scriptJson({
    token: model.token,
    nodePath: model.nodePath,
    cliMain: model.cliMain,
    deeplinkMax: DEEPLINK_MAX_CHARS,
    repoRows: model.repoRows.map((row) => ({ kind: row.kind, path: row.path })),
    repoKinds: repoKindOptions(),
    caseInsensitive: model.caseInsensitive,
    repoRegistryLabel: model.repoRegistryLabel,
    clientLabels: MCP_CLIENT_LABELS,
  })};
const buildSetupPrompt = ${buildSetupPrompt.toString()};
${REPO_ROWS_SCRIPT}
${EXCLUDE_PICKER_SCRIPT}
const form = document.getElementById('setup');
const statusEl = document.getElementById('status');
const repoRowsEl = document.getElementById('repoRows');
for (let i = 0; i < MODEL.repoRows.length; i++) {
  addRepoRow(repoRowsEl, MODEL.repoKinds, MODEL.repoRows[i].kind, MODEL.repoRows[i].path, refreshDeeplink);
}
document.getElementById('addRepo').addEventListener('click', () => {
  const input = addRepoRow(repoRowsEl, MODEL.repoKinds, 'other-code', '', refreshDeeplink);
  exDecorateRow(input.parentElement);
  input.focus();
  refreshDeeplink();
});
form.addEventListener('input', refreshDeeplink);

function repoProblem(config) {
  const problem = repoPathProblem(config.repos, MODEL.caseInsensitive);
  const el = document.getElementById('repoMessage');
  el.hidden = !problem;
  el.textContent = problem;
  return problem;
}

function readBaseConfig() {
  const data = new FormData(form);
  return {
    clients: data.getAll('clients'),
    hooks: data.get('hooks') === 'on',
    autoIndex: data.get('autoIndex') || 'missing-code',
    removeProjectEntries: data.get('removeProjectEntries') === 'on',
    repos: readRepoRows(repoRowsEl),
  };
}

function readConfig() {
  const config = readBaseConfig();
  const edits = exTextExcludes(config.repos);
  if (edits.length) config.textExcludes = edits;
  return config;
}

function setStatus(text, cls) {
  statusEl.textContent = text;
  statusEl.className = cls || '';
}

function refreshDeeplink() {
  const config = readConfig();
  if (EX.summaryEl) exRenderSummary(config, MODEL.clientLabels);
  const prompt = buildSetupPrompt(config, MODEL);
  const link = document.getElementById('deeplink');
  const url = 'claude-cli://open?q=' + encodeURIComponent(prompt);
  link.hidden = url.length > MODEL.deeplinkMax;
  link.href = url;
}
form.addEventListener('change', refreshDeeplink);
exSetup(repoRowsEl, document.getElementById('exPane'), document.getElementById('exSummary'), refreshDeeplink);
refreshDeeplink();

document.getElementById('apply').addEventListener('click', async () => {
  const config = readConfig();
  if (config.clients.length === 0) { setStatus('Select at least one MCP client.', 'err'); return; }
  if (repoProblem(config)) { setStatus('Fix the folder list before Apply.', 'err'); return; }
  setStatus('Applying…', 'muted');
  try {
    const res = await fetch('/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: MODEL.token, config }),
    });
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error || ('HTTP ' + res.status));
    setStatus((body.log || []).join('\\n') + '\\n\\nDone. Restart your MCP clients. You can keep editing and Apply again, or close this tab.', 'ok');
    await exAfterApply(config.textExcludes || []);
    refreshDeeplink();
  } catch (e) {
    setStatus('Apply failed: ' + (e && e.message ? e.message : e) + '\\nUse Copy prompt and paste it in Claude Code.', 'err');
  }
});

document.getElementById('copy').addEventListener('click', async () => {
  const config = readConfig();
  if (config.clients.length === 0) { setStatus('Select at least one MCP client.', 'err'); return; }
  if (repoProblem(config)) { setStatus('Fix the folder list before Copy prompt.', 'err'); return; }
  const prompt = buildSetupPrompt(config, MODEL);
  try {
    await navigator.clipboard.writeText(prompt);
    setStatus('Prompt copied. Paste it in Claude Code.', 'ok');
  } catch {
    const box = document.getElementById('prompt');
    box.value = prompt;
    document.getElementById('fallback').hidden = false;
    box.focus();
    box.select();
    setStatus('Clipboard unavailable — copy the text below.', 'err');
  }
});
</script>
</body>
</html>
`;
}

export type SetupPageServer = {
  url: string;
  /** Resolves with the applied config's result, or rejects on timeout / close. */
  done: Promise<void>;
  close: () => void;
};

interface OneShotPageOptions<T> {
  readonly render: (token: string) => string;
  readonly parse: (raw: unknown) => T;
  readonly apply: (config: T) => Promise<string[]>;
  /**
   * When set, closes the HTTP server immediately after a successful Apply
   * instead of keeping the keep-alive grace window open.
   */
  readonly exitAfterApply?: boolean;
  /**
   * When set, POST /pick-folder opens a native folder dialog. Same token as Apply.
   */
  readonly pickFolder?: FolderPicker;
  /** When set, POST /resolve-folder maps a browser folder pick to absolute paths. No dialog. */
  readonly resolveFolder?: ResolvePickedFolder;
  /**
   * When set, POST /api/<route> answers read-only page data (same token as Apply).
   * Throwing answers 400 with the message.
   */
  readonly api?: (route: string, body: Record<string, unknown>) => unknown;
  readonly timeoutMs?: number;
  readonly timeoutMessage: string;
  readonly closedMessage: string;
}

function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return true;
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

/** Folder name and relative paths only. The browser does not upload file bytes. */
function handleResolveFolder(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  token: string,
  resolveFolder: ResolvePickedFolder,
): void {
  if (!isLoopbackAddress(req.socket.remoteAddress)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    if (res.writableEnded) return;
    size += chunk.length;
    if (size > 16 * 1024) {
      res.writeHead(413, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Request body is too large' }));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (res.writableEnded) return;
    void (async () => {
      const reply = (status: number, body: unknown) => {
        if (res.writableEnded) return;
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      let payload: { token?: unknown; folderName?: unknown; samples?: unknown };
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof payload;
      } catch {
        reply(400, { ok: false, error: 'Invalid JSON' });
        return;
      }
      if (payload.token !== token) {
        reply(403, { ok: false, error: 'Invalid token' });
        return;
      }
      let query;
      try {
        query = parsePickedFolderRequest({ folderName: payload.folderName, samples: payload.samples });
      } catch (e) {
        reply(400, { ok: false, error: e instanceof Error ? e.message : String(e) });
        return;
      }
      try {
        const result = await resolveFolder(query);
        const matches: string[] = [];
        for (const item of result.matches) {
          if (typeof item !== 'string') continue;
          const trimmed = item.trim();
          if (!trimmed || /[\u0000-\u001f]/.test(trimmed)) continue;
          matches.push(trimmed);
        }
        reply(200, { ok: true, matches });
      } catch (e) {
        reply(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    })();
  });
}

/**
 * Serve one page until one valid Apply arrives. `apply` runs inside the request
 * so the page shows the result log; the server closes right after.
 * `/pick-folder` may run any number of times before Apply. It uses the same
 * token and the listener stays on 127.0.0.1.
 */
function startOneShotPageServer<T>(options: OneShotPageOptions<T>): Promise<SetupPageServer> {
  const token = crypto.randomBytes(16).toString('hex');
  const html = options.render(token);
  let finish!: () => void;
  let fail!: (error: Error) => void;
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  let applying = false;
  let applied = false;
  /** Serializes dialogs. A pick must not answer 409 or set `applying`. */
  let pickQueue: Promise<void> = Promise.resolve();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/') {
      if (url.searchParams.get('t') !== token) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(html);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/apply') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      req.on('end', () => {
        void (async () => {
          const reply = (status: number, body: unknown) => {
            const headers: Record<string, string> = { 'content-type': 'application/json' };
            if (options.exitAfterApply && status === 200) headers.connection = 'close';
            res.writeHead(status, headers);
            res.end(JSON.stringify(body));
          };
          let payload: { token?: unknown; config?: unknown };
          try {
            payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof payload;
          } catch {
            reply(400, { ok: false, error: 'Invalid JSON' });
            return;
          }
          if (payload.token !== token) {
            reply(403, { ok: false, error: 'Invalid token' });
            return;
          }
          if (applying) {
            reply(409, { ok: false, error: 'Already applying' });
            return;
          }
          let config: T;
          try {
            config = options.parse(payload.config);
          } catch (e) {
            reply(400, { ok: false, error: e instanceof Error ? e.message : String(e) });
            return;
          }
          applying = true;
          try {
            const log = await options.apply(config);
            reply(200, { ok: true, log });
            if (!applied) {
              applied = true;
              finish();
            }
          } catch (e) {
            reply(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
          } finally {
            applying = false;
          }
        })();
      });
      return;
    }
    const api = options.api;
    if (req.method === 'POST' && url.pathname.startsWith('/api/') && api) {
      const route = url.pathname.slice('/api/'.length);
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      req.on('end', () => {
        const reply = (status: number, body: unknown) => {
          res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
          res.end(JSON.stringify(body));
        };
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
        } catch {
          reply(400, { ok: false, error: 'Invalid JSON' });
          return;
        }
        if (!payload || payload.token !== token) {
          reply(403, { ok: false, error: 'Invalid token' });
          return;
        }
        try {
          reply(200, { ok: true, data: api(route, payload) });
        } catch (e) {
          reply(400, { ok: false, error: e instanceof Error ? e.message : String(e) });
        }
      });
      return;
    }
    const pickFolder = options.pickFolder;
    if (req.method === 'POST' && url.pathname === '/pick-folder' && pickFolder) {
      if (!isLoopbackAddress(req.socket.remoteAddress)) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (chunk: Buffer) => {
        if (res.writableEnded) return;
        size += chunk.length;
        if (size > 64 * 1024) {
          res.writeHead(413, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Request body is too large' }));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (res.writableEnded) return;
        void (async () => {
          const reply = (status: number, body: unknown) => {
            if (res.writableEnded) return;
            res.writeHead(status, { 'content-type': 'application/json' });
            res.end(JSON.stringify(body));
          };
          let payload: { token?: unknown; initialPath?: unknown };
          try {
            payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof payload;
          } catch {
            reply(400, { ok: false, error: 'Invalid JSON' });
            return;
          }
          if (payload.token !== token) {
            reply(403, { ok: false, error: 'Invalid token' });
            return;
          }
          const initialPath = sanitizeFolderPickerInitialPath(payload.initialPath);
          const result = pickQueue.then(
            () => pickFolder({ initialPath }),
            () => pickFolder({ initialPath }),
          );
          pickQueue = result.then(
            () => undefined,
            () => undefined,
          );
          try {
            reply(200, folderPickerResponseBody(await result));
          } catch (e) {
            reply(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
          }
        })();
      });
      return;
    }
    const resolveFolder = options.resolveFolder;
    if (req.method === 'POST' && url.pathname === '/resolve-folder' && resolveFolder) {
      handleResolveFolder(req, res, token, resolveFolder);
      return;
    }
    res.writeHead(404).end('Not found');
  });

  let grace: ReturnType<typeof setTimeout> | undefined;
  const timeout = setTimeout(() => {
    server.close();
    server.closeAllConnections?.();
    fail(new Error(options.timeoutMessage));
  }, options.timeoutMs ?? 15 * 60_000);
  timeout.unref();
  void done
    .then(() => {
      clearTimeout(timeout);
      if (options.exitAfterApply) {
        server.close();
        server.closeIdleConnections?.();
        setTimeout(() => server.closeAllConnections?.(), 25).unref();
      } else {
        grace = setTimeout(() => server.close(), 5 * 60_000);
        grace.unref();
      }
    })
    .catch(() => clearTimeout(timeout));

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}/?t=${token}`,
        done,
        close: () => {
          clearTimeout(timeout);
          if (grace) clearTimeout(grace);
          server.close();
          server.closeIdleConnections?.();
          fail(new Error(options.closedMessage));
        },
      });
    });
  });
}

/**
 * Serve the machine setup page until one valid Apply arrives.
 */
export function startSetupPageServer(
  model: Omit<SetupPageModel, 'token'>,
  apply: (config: SetupConfig) => Promise<string[]>,
  opts: {
    timeoutMs?: number;
    exitAfterApply?: boolean;
    api?: (route: string, body: Record<string, unknown>) => unknown;
  } = {},
): Promise<SetupPageServer> {
  return startOneShotPageServer({
    render: (token) => renderSetupPage({ ...model, token }),
    parse: (raw) => parseSetupConfig(raw),
    apply,
    api: opts.api ?? exclusionsApi(),
    timeoutMs: opts.timeoutMs,
    exitAfterApply: opts.exitAfterApply,
    timeoutMessage: 'Setup page timed out without Apply.',
    closedMessage: 'Setup page closed.',
  });
}

export interface InitPageRowModel {
  readonly key: string;
  readonly path: string;
  readonly placeholder: string;
  readonly group: 'core' | 'companion' | 'optional';
  readonly enabled: boolean;
  readonly required: boolean;
  readonly roleLabel?: string;
  /** Classic companion: sticky opt-in, default off. */
  readonly stickyControl?: boolean;
}

/** Filled ticket form. Flags prefill it; the POST is what init writes. */
export interface InitPageModel {
  readonly templateOffered: boolean;
  readonly notice?: string;
  readonly rows: readonly InitPageRowModel[];
  readonly includeDb: boolean;
  readonly includeDbDetected: boolean;
  readonly indexNow: boolean;
  readonly autoIndex: AutoIndexPolicy;
  readonly connectEnabled: boolean;
  readonly connectPath: string;
  readonly connectLabel: string;
  readonly classicSticky: boolean;
}

export interface InitPageRowConfig {
  readonly key: string;
  readonly path: string;
  readonly enabled: boolean;
  readonly exclude: boolean;
}

/** One Apply from the ticket init page. Same outcomes as `init --yes` plus page-only edits. */
export interface InitPageConfig {
  readonly useTemplate: boolean;
  readonly rows: readonly InitPageRowConfig[];
  readonly classicSticky: boolean;
  readonly connectEnabled: boolean;
  readonly connectPath: string;
  readonly connectLabel: string;
  /** Extra directories from Add. Empty strings are ignored when the template runs. */
  readonly extraPaths: readonly string[];
  readonly includeDb: boolean;
  readonly indexNow: boolean;
  readonly autoIndex: AutoIndexPolicy;
}

const InitPageConfigSchema = z
  .object({
    useTemplate: z.boolean(),
    rows: z.array(
      z
        .object({
          key: z.string().min(1),
          path: z.string(),
          enabled: z.boolean(),
          exclude: z.boolean(),
        })
        .strict(),
    ),
    classicSticky: z.boolean(),
    connectEnabled: z.boolean(),
    connectPath: z.string(),
    connectLabel: z.string(),
    extraPaths: z.array(z.string()).default(() => []),
    includeDb: z.boolean(),
    indexNow: z.boolean(),
    autoIndex: AutoIndexPolicySchema,
  })
  .strict();

export class InitPageConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InitPageConfigError';
  }
}

export function parseInitPageConfig(raw: unknown): InitPageConfig {
  const parsed = InitPageConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
    throw new InitPageConfigError(`Invalid init config — ${issues.join('; ')}`);
  }
  return parsed.data;
}

/**
 * The POST an untouched page sends. Tests use it to prove Apply matches `--yes` / flags.
 * It mirrors the form controls in `renderInitPage`.
 */
export function defaultInitPageConfig(model: InitPageModel): InitPageConfig {
  return {
    useTemplate: model.templateOffered,
    rows: model.rows.map((row) => ({
      key: row.key,
      path: row.path,
      enabled: row.group === 'optional' ? row.enabled : true,
      exclude: false,
    })),
    classicSticky: model.classicSticky,
    connectEnabled: model.connectEnabled,
    connectPath: model.connectPath,
    connectLabel: model.connectLabel,
    extraPaths: [],
    includeDb: model.includeDb,
    indexNow: model.indexNow,
    autoIndex: model.autoIndex,
  };
}

function renderInitRow(row: InitPageRowModel, classicSticky: boolean): string {
  const role = row.roleLabel ? ` <span class="muted">${escapeHtml(row.roleLabel)}</span>` : '';
  const required = row.required ? ' <span class="badge">required</span>' : '';
  const enable =
    row.group === 'optional'
      ? `<label class="row"><input type="checkbox" class="enable"${row.enabled ? ' checked' : ''}> Enable</label>`
      : '';
  const exclude =
    row.group === 'companion'
      ? '<label class="row"><input type="checkbox" class="exclude"> Exclude from this ticket</label>'
      : '';
  const sticky = row.stickyControl
    ? `<label class="row"><input type="checkbox" id="classic-sticky"${
        classicSticky ? ' checked' : ''
      }> Sticky companion (index the whole classic repo). Default off.</label>`
    : '';
  return `<div class="unit" data-key="${escapeHtml(row.key)}" data-group="${row.group}"${
    row.required ? ' data-required="true"' : ''
  }>
  <h3><code>${escapeHtml(row.key)}</code>${role}${required}</h3>
  <div class="row path-line"><span>Path</span><input class="path" type="text" value="${escapeHtml(row.path)}" placeholder="${escapeHtml(
    row.placeholder,
  )}"><button type="button" class="browse">Browse</button></div>
  ${enable}
  ${exclude}
  ${sticky}
</div>`;
}

function renderInitRows(rows: readonly InitPageRowModel[], classicSticky: boolean): string {
  let html = '';
  let last = '';
  for (const row of rows) {
    if (row.group !== last) {
      const title = row.group === 'core' ? 'Core' : row.group === 'companion' ? 'Default companions' : 'Optional APIs';
      html += `<h2>${title}</h2>`;
      last = row.group;
    }
    html += renderInitRow(row, classicSticky);
  }
  return html;
}

const INIT_PAGE_POLICIES: ReadonlyArray<readonly [AutoIndexPolicy, string]> = [
  ['off', 'Never index on attach. You run index yourself.'],
  ['ask', 'Ask before indexing a repo that has no index yet.'],
  ['missing-text', 'Index the cheap text layer automatically when it is missing.'],
];

export function renderInitPage(model: InitPageModel & { readonly token: string }): string {
  const policyRows = INIT_PAGE_POLICIES.map(([value, help]) => {
    const checked = model.autoIndex === value ? ' checked' : '';
    return `<label class="row"><input type="radio" name="autoIndex" value="${value}"${checked}> <code>${value}</code> <span class="muted">${escapeHtml(
      help,
    )}</span></label>`;
  }).join('\n');
  const notice = model.notice ? `<p>${escapeHtml(model.notice)}</p>` : '';
  const template = model.templateOffered
    ? `<section>
  <h2>Alora product template</h2>
  <label class="row"><input type="checkbox" id="use-template" checked> Use the filled Alora product template</label>
  <p class="muted">Uncheck to skip the template and write only the generic init artifacts. Core is alora-plus. A path that does not exist is left out. Exclude drops a companion. Classic sticky stays off unless you opt in.</p>
  ${renderInitRows(model.rows, model.classicSticky)}
</section>
<section>
  <h2>Connect another repo</h2>
  <label class="row"><input type="checkbox" id="connect-enabled"${
    model.connectEnabled ? ' checked' : ''
  }> Add one more repo to this ticket</label>
  <div class="row path-line"><span>Path</span><input id="connect-path" type="text" value="${escapeHtml(
    model.connectPath,
  )}"><button type="button" class="browse">Browse</button></div>
  <label class="row">Label <input id="connect-label" type="text" value="${escapeHtml(
    model.connectLabel,
  )}" placeholder="optional label"></label>
</section>
<section>
  <h2>Extra directories</h2>
  <p class="muted">Add more directories to this ticket. Empty rows are ignored on Apply.</p>
  <div id="extra-roots"></div>
  <button type="button" id="add-extra">Add</button>
</section>
<section>
  <h2>Include db</h2>
  <label class="row"><input type="checkbox" id="include-db"${
    model.includeDb ? ' checked' : ''
  }> Add the db specialist on aloradatabase</label>
  <p class="muted">${
    model.includeDbDetected
      ? 'A SQL project layout was detected. Default is on when aloradatabase stays in the ticket.'
      : 'No SQL project layout detected. Default is off. Applies only when aloradatabase stays in the ticket.'
  }</p>
</section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>StarGate-SDD init</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: light dark; --accent: #2f6fde; --ok: #1f8a4c; --err: #c0392b; }
  body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; max-width: 760px; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 1.4rem; margin-bottom: .25rem; }
  h3 { font-size: .95rem; margin: .8rem 0 .25rem; }
  section { border: 1px solid #8884; border-radius: 10px; padding: .75rem 1rem; margin: 1rem 0; }
  h2 { font-size: 1rem; margin: .25rem 0 .5rem; }
  .row { display: block; margin: .35rem 0; }
  .muted { opacity: .7; }
  .badge { font-size: .75rem; background: #2f6fde22; color: var(--accent); border-radius: 6px; padding: 0 .4rem; margin-left: .3rem; }
  .actions { display: flex; gap: .75rem; flex-wrap: wrap; margin: 1.25rem 0; }
  button { font: inherit; padding: .55rem 1rem; border-radius: 8px; border: 1px solid var(--accent); cursor: pointer; }
  button.primary { background: var(--accent); color: #fff; }
  button.browse, button.remove, #add-extra { background: transparent; }
  input[type="text"] { width: 100%; box-sizing: border-box; font: inherit; }
  .path-line { display: flex; gap: .5rem; align-items: center; }
  .path-line input[type="text"] { flex: 1; min-width: 0; width: auto; }
  #status { white-space: pre-wrap; font-family: ui-monospace, Consolas, monospace; font-size: .85rem; }
  .ok { color: var(--ok); } .err { color: var(--err); }
  code { font-size: .9em; }
</style>
</head>
<body>
<h1>StarGate-SDD init</h1>
<p class="muted">Ticket artifacts only. Apply writes discovery.json when this folder has companions, text excludes, and the auto-index policy. It does not write MCP config or mounts.json.</p>
${notice}
<form id="init">
${template}
<section>
  <h2>Index now</h2>
  <label class="row"><input type="checkbox" id="index-now"${
    model.indexNow ? ' checked' : ''
  }> Run index after Apply (default off)</label>
</section>
<section>
  <h2>Auto-index policy</h2>
  ${policyRows}
</section>
</form>
<div class="actions">
  <button class="primary" id="apply" type="button">Apply</button>
</div>
<div id="status" class="muted">The terminal is waiting for Apply. If the browser did not open, use the URL printed in the terminal.</div>
<script>
const MODEL = ${scriptJson({ token: model.token })};
const form = document.getElementById('init');
const statusEl = document.getElementById('status');

function readConfig() {
  const useEl = document.getElementById('use-template');
  const rows = Array.from(document.querySelectorAll('[data-key]')).map(function (el) {
    const group = el.getAttribute('data-group');
    const enable = el.querySelector('.enable');
    const exclude = el.querySelector('.exclude');
    const pathInput = el.querySelector('.path');
    return {
      key: el.getAttribute('data-key'),
      path: pathInput ? pathInput.value.trim() : '',
      enabled: group === 'optional' ? Boolean(enable && enable.checked) : true,
      exclude: Boolean(exclude && exclude.checked),
    };
  });
  const auto = form.querySelector('input[name="autoIndex"]:checked');
  const connectPath = document.getElementById('connect-path');
  const connectLabel = document.getElementById('connect-label');
  return {
    useTemplate: useEl ? useEl.checked : false,
    rows: rows,
    classicSticky: Boolean(document.getElementById('classic-sticky') && document.getElementById('classic-sticky').checked),
    connectEnabled: Boolean(document.getElementById('connect-enabled') && document.getElementById('connect-enabled').checked),
    connectPath: connectPath ? connectPath.value.trim() : '',
    connectLabel: connectLabel ? connectLabel.value.trim() : '',
    includeDb: Boolean(document.getElementById('include-db') && document.getElementById('include-db').checked),
    indexNow: Boolean(document.getElementById('index-now') && document.getElementById('index-now').checked),
    autoIndex: auto ? auto.value : 'ask',
    extraPaths: Array.from(document.querySelectorAll('.extra-path')).map(function (el) { return el.value.trim(); }).filter(function (p) { return p.length > 0; }),
  };
}

function setStatus(text, cls) {
  statusEl.textContent = text;
  statusEl.className = cls || '';
}

function addExtraRow() {
  const roots = document.getElementById('extra-roots');
  if (!roots) return;
  const row = document.createElement('div');
  row.className = 'extra-row';
  const line = document.createElement('div');
  line.className = 'row path-line';
  const caption = document.createElement('span');
  caption.textContent = 'Path';
  const input = document.createElement('input');
  input.className = 'extra-path';
  input.type = 'text';
  const browse = document.createElement('button');
  browse.type = 'button';
  browse.className = 'browse';
  browse.textContent = 'Browse';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'remove';
  remove.textContent = 'Remove';
  line.appendChild(caption);
  line.appendChild(input);
  line.appendChild(browse);
  line.appendChild(remove);
  row.appendChild(line);
  roots.appendChild(row);
}

let browseBusy = false;
async function browseInto(input) {
  if (browseBusy) {
    setStatus('Folder dialog is already open.', 'muted');
    return;
  }
  browseBusy = true;
  setStatus('Opening folder dialog…', 'muted');
  try {
    const res = await fetch('/pick-folder', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: MODEL.token, initialPath: input.value.trim() }),
    });
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error || ('HTTP ' + res.status));
    if (body.path) {
      input.value = body.path;
      setStatus('Folder selected.', 'ok');
    } else {
      setStatus('Folder selection cancelled.', 'muted');
    }
  } catch (e) {
    setStatus('Browse failed: ' + (e && e.message ? e.message : e), 'err');
  } finally {
    browseBusy = false;
  }
}

const addExtra = document.getElementById('add-extra');
if (addExtra) addExtra.addEventListener('click', function () { addExtraRow(); });

form.addEventListener('click', function (ev) {
  const target = ev.target;
  if (!target || !target.closest) return;
  const browse = target.closest('.browse');
  if (browse) {
    ev.preventDefault();
    const line = browse.closest('.path-line');
    const input = line ? line.querySelector('input') : null;
    if (input) browseInto(input);
    return;
  }
  const remove = target.closest('.remove');
  if (remove) {
    const row = remove.closest('.extra-row');
    if (row && row.parentNode) row.parentNode.removeChild(row);
  }
});

document.getElementById('apply').addEventListener('click', async () => {
  const config = readConfig();
  if (config.useTemplate) {
    const required = document.querySelector('[data-required="true"] .path');
    if (required && !required.value.trim()) {
      setStatus('The core path is required.', 'err');
      return;
    }
  }
  setStatus('Applying…', 'muted');
  try {
    const res = await fetch('/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: MODEL.token, config: config }),
    });
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error || ('HTTP ' + res.status));
    setStatus((body.log || []).join('\\n') + '\\n\\nDone. You can close this tab.', 'ok');
    document.getElementById('apply').disabled = true;
  } catch (e) {
    setStatus('Apply failed: ' + (e && e.message ? e.message : e), 'err');
  }
});
</script>
</body>
</html>
`;
}

/**
 * Loopback page server. `/resolve-folder` may run any number of times before
 * the single Apply. The repos page uses this server without a folder dialog.
 */
export function startLoopbackPageServer<T>(options: OneShotPageOptions<T>): Promise<SetupPageServer> {
  return startOneShotPageServer(options);
}

/** Serve the ticket init page until one valid Apply arrives. */
export function startInitPageServer(
  model: InitPageModel,
  apply: (config: InitPageConfig) => Promise<string[]>,
  opts: { timeoutMs?: number; pickFolder?: FolderPicker } = {},
): Promise<SetupPageServer> {
  return startOneShotPageServer({
    render: (token) => renderInitPage({ ...model, token }),
    parse: (raw) => parseInitPageConfig(raw),
    apply,
    pickFolder: opts.pickFolder ?? pickFolderWithPowerShell,
    timeoutMs: opts.timeoutMs,
    timeoutMessage: 'Init page timed out without Apply.',
    closedMessage: 'Init page closed.',
  });
}

/**
 * `cmd.exe /c start` argv for one URL.
 * Node does not quote `?` or `&` on its own. With `windowsVerbatimArguments`,
 * the URL is one quoted argument, so cmd does not split it and `start` can open it.
 * The empty `""` is the window title `start` requires before a quoted command.
 */
export function windowsBrowserOpenArgs(url: string): readonly string[] {
  const quoted = `"${url.replace(/"/g, '')}"`;
  return ['/c', 'start', '""', quoted];
}

/** Open `url` in the default browser (best effort; returns false on failure). */
export function openInBrowser(url: string): boolean {
  try {
    const child =
      process.platform === 'win32'
        ? spawn('cmd.exe', windowsBrowserOpenArgs(url), {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            windowsVerbatimArguments: true,
          })
        : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], {
            detached: true,
            stdio: 'ignore',
          });
    child.on('error', () => undefined);
    child.unref();
    return true;
  } catch {
    return false;
  }
}
