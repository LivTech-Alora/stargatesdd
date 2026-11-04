/**
 * Interactive machine setup page (ADR-0057 §6). A one-shot HTTP server on
 * 127.0.0.1 (random port + token) serves the page; **Apply** posts the choices
 * back to the waiting terminal. **Copy prompt** is the fallback: a Claude Code
 * prompt with the configuration and the exact command to apply it.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildSetupPrompt, parseSetupConfig, type SetupConfig } from './setup-config.js';
import { ALL_MCP_CLIENT_IDS, MCP_CLIENT_LABELS, type McpClientId } from './mcp-clients.js';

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
  body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; max-width: 760px; margin: 2rem auto; padding: 0 1rem; }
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
  <h2>Legacy project entries</h2>
  <label class="row"><input type="checkbox" name="removeProjectEntries"${
    model.defaults.removeProjectEntries ? ' checked' : ''
  }> Remove project-scope <code>stargate-sdd</code> entries (a <code>.bak</code> is kept per file)</label>
  ${entries}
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
const MODEL = ${scriptJson({ token: model.token, nodePath: model.nodePath, cliMain: model.cliMain, deeplinkMax: DEEPLINK_MAX_CHARS })};
const buildSetupPrompt = ${buildSetupPrompt.toString()};
const form = document.getElementById('setup');
const statusEl = document.getElementById('status');

function readConfig() {
  const data = new FormData(form);
  return {
    clients: data.getAll('clients'),
    hooks: data.get('hooks') === 'on',
    autoIndex: data.get('autoIndex') || 'ask',
    removeProjectEntries: data.get('removeProjectEntries') === 'on',
  };
}

function setStatus(text, cls) {
  statusEl.textContent = text;
  statusEl.className = cls || '';
}

function refreshDeeplink() {
  const prompt = buildSetupPrompt(readConfig(), MODEL);
  const link = document.getElementById('deeplink');
  const url = 'claude-cli://open?q=' + encodeURIComponent(prompt);
  link.hidden = url.length > MODEL.deeplinkMax;
  link.href = url;
}
form.addEventListener('change', refreshDeeplink);
refreshDeeplink();

document.getElementById('apply').addEventListener('click', async () => {
  const config = readConfig();
  if (config.clients.length === 0) { setStatus('Select at least one MCP client.', 'err'); return; }
  setStatus('Applying…', 'muted');
  try {
    const res = await fetch('/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: MODEL.token, config }),
    });
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error || ('HTTP ' + res.status));
    setStatus((body.log || []).join('\\n') + '\\n\\nDone. Restart your MCP clients. You can close this tab.', 'ok');
    document.getElementById('apply').disabled = true;
  } catch (e) {
    setStatus('Apply failed: ' + (e && e.message ? e.message : e) + '\\nUse Copy prompt and paste it in Claude Code.', 'err');
  }
});

document.getElementById('copy').addEventListener('click', async () => {
  const config = readConfig();
  if (config.clients.length === 0) { setStatus('Select at least one MCP client.', 'err'); return; }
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

/**
 * Serve the page until one valid Apply arrives. `apply` runs inside the request
 * so the page shows the result log; the server closes right after.
 */
export function startSetupPageServer(
  model: Omit<SetupPageModel, 'token'>,
  apply: (config: SetupConfig) => Promise<string[]>,
  opts: { timeoutMs?: number } = {},
): Promise<SetupPageServer> {
  const token = crypto.randomBytes(16).toString('hex');
  const html = renderSetupPage({ ...model, token });
  let finish!: () => void;
  let fail!: (e: Error) => void;
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  let applying = false;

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
      req.on('data', (c: Buffer) => {
        chunks.push(c);
      });
      req.on('end', () => {
        void (async () => {
          const reply = (status: number, body: unknown) => {
            res.writeHead(status, { 'content-type': 'application/json' });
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
          let config: SetupConfig;
          try {
            config = parseSetupConfig(payload.config);
          } catch (e) {
            reply(400, { ok: false, error: e instanceof Error ? e.message : String(e) });
            return;
          }
          applying = true;
          try {
            const log = await apply(config);
            reply(200, { ok: true, log });
            server.close();
            finish();
          } catch (e) {
            applying = false;
            reply(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
          }
        })();
      });
      return;
    }
    res.writeHead(404).end('Not found');
  });

  const timeout = setTimeout(() => {
    server.close();
    fail(new Error('Setup page timed out without Apply.'));
  }, opts.timeoutMs ?? 15 * 60_000);
  timeout.unref();
  void done.finally(() => clearTimeout(timeout)).catch(() => undefined);

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}/?t=${token}`,
        done,
        close: () => {
          server.close();
          fail(new Error('Setup page closed.'));
        },
      });
    });
  });
}

/** Open `url` in the default browser (best effort; returns false on failure). */
export function openInBrowser(url: string): boolean {
  try {
    const child =
      process.platform === 'win32'
        ? spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' })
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
