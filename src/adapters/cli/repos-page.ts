/**
 * Localhost page for the machine repo list (`repos`).
 * Bind 127.0.0.1, random port, random token. Save is one POST, then the server shuts down.
 * Paths are typed. No folder dialog. Writes `repos.json` only.
 * Does not read or write `discovery.json`, and does not choose MCP roots.
 */
import { z } from 'zod';
import {
  parseRepoKind,
  RepoRegistryError,
  validateRepoPagePaths,
} from '../../domain/repo-registry.js';
import { REPO_ROWS_CSS, REPO_ROWS_SCRIPT, repoKindOptions } from './repo-rows-script.js';
import { startLoopbackPageServer, type SetupPageServer } from './setup-page.js';

export interface RepoPageRowInput {
  readonly kind: string;
  readonly path: string;
}

export interface ReposPageModel {
  readonly token: string;
  readonly rows: readonly RepoPageRowInput[];
  readonly registryLabel: string;
  /** True on Windows so the page folds case the same way as `normalizeRepoDirKey`. */
  readonly caseInsensitive: boolean;
}

const ReposPageBodySchema = z.array(
  z
    .object({
      kind: z.string(),
      path: z.string(),
    })
    .strict(),
);

/** POST body for Save. Same path rules as the page script. */
export function parseReposPageRows(
  raw: unknown,
  platform: NodeJS.Platform = process.platform,
): RepoPageRowInput[] {
  const parsed = ReposPageBodySchema.safeParse(raw);
  if (!parsed.success) throw new RepoRegistryError('Invalid repo list.');
  const problem = validateRepoPagePaths(
    parsed.data.map((row) => row.path),
    platform,
  );
  if (problem) throw new RepoRegistryError(problem);
  for (const row of parsed.data) {
    if (!row.path.trim()) continue;
    parseRepoKind(row.kind);
  }
  return parsed.data;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function renderReposPage(model: ReposPageModel): string {
  const kinds = repoKindOptions();
  const payload = {
    token: model.token,
    rows: model.rows.map((row) => ({ kind: row.kind, path: row.path })),
    kinds,
    caseInsensitive: model.caseInsensitive,
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>StarGate repos</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: light dark; --accent: #2f6fde; --ok: #1f8a4c; --err: #c0392b; }
  body { font: 15px/1.45 system-ui, "Segoe UI", sans-serif; max-width: 760px; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 1.35rem; margin-bottom: .25rem; }
  .muted { opacity: .72; }
${REPO_ROWS_CSS}  button { font: inherit; padding: .4rem .75rem; border-radius: 8px; border: 1px solid var(--accent); background: transparent; color: var(--accent); cursor: pointer; }
  button.primary { background: var(--accent); color: #fff; }
  .actions { display: flex; gap: .75rem; margin: 1rem 0; }
  .err { color: var(--err); }
  .ok { color: var(--ok); white-space: pre-wrap; }
</style>
</head>
<body>
<h1>StarGate repos</h1>
<p class="muted">Machine list at <code>${escapeHtml(model.registryLabel)}</code>. Type a path. Save writes that file only. Opening a folder still uses that folder's discovery.json.</p>
<div id="rows"></div>
<p id="message" class="err" hidden></p>
<div class="actions">
  <button type="button" id="add">Add project</button>
  <button type="button" id="save" class="primary">Save</button>
</div>
<noscript><p class="err">This page needs JavaScript.</p></noscript>
<script>
const MODEL = ${scriptJson(payload)};

${REPO_ROWS_SCRIPT}
function setMessage(text, kind) {
  var el = document.getElementById('message');
  el.hidden = !text;
  el.textContent = text || '';
  el.className = kind === 'ok' ? 'ok' : 'err';
}

var ROWS = document.getElementById('rows');
for (var r = 0; r < MODEL.rows.length; r++) addRepoRow(ROWS, MODEL.kinds, MODEL.rows[r].kind, MODEL.rows[r].path);

document.getElementById('add').addEventListener('click', function () {
  addRepoRow(ROWS, MODEL.kinds, 'alora-plus', '');
  setMessage('', 'err');
});

document.getElementById('save').addEventListener('click', function () {
  var rows = readRepoRows(ROWS);
  var problem = repoPathProblem(rows, MODEL.caseInsensitive);
  if (problem) {
    setMessage(problem, 'err');
    return;
  }
  var button = document.getElementById('save');
  button.disabled = true;
  setMessage('Saving…', 'err');
  fetch('/apply', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: MODEL.token, config: rows }),
  }).then(function (res) {
    return res.json().then(function (body) { return { res: res, body: body }; });
  }).then(function (result) {
    if (!result.res.ok || !result.body.ok) throw new Error(result.body.error || ('HTTP ' + result.res.status));
    setMessage((result.body.log || []).join('\\n') + '\\n\\nSaved. You can close this tab.', 'ok');
  }).catch(function (error) {
    button.disabled = false;
    setMessage(error && error.message ? error.message : String(error), 'err');
  });
});
</script>
</body>
</html>
`;
}

/** Serve the machine repo page until one valid Save arrives. */
export function startReposPageServer(
  input: {
    readonly rows: readonly RepoPageRowInput[];
    readonly registryLabel: string;
    readonly platform?: NodeJS.Platform;
    readonly timeoutMs?: number;
  },
  apply: (rows: readonly RepoPageRowInput[]) => Promise<string[]>,
): Promise<SetupPageServer> {
  const platform = input.platform ?? process.platform;
  return startLoopbackPageServer({
    render: (token) =>
      renderReposPage({
        token,
        rows: input.rows,
        registryLabel: input.registryLabel,
        caseInsensitive: platform === 'win32',
      }),
    parse: (raw) => parseReposPageRows(raw, platform),
    apply: (rows) => apply(rows),
    timeoutMs: input.timeoutMs,
    timeoutMessage: 'Repos page timed out without Save.',
    closedMessage: 'Repos page closed.',
  });
}
