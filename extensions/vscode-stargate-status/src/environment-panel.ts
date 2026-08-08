/**
 * StarGate Environment webview HTML (generated in-extension; no React).
 */
import type { EnvironmentSnapshot } from './environment';
import { MCP_SERVER_KEY } from './environment';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function trafficLabel(t: EnvironmentSnapshot['traffic']): string {
  switch (t) {
    case 'green':
      return '🟢⚫⚫ OK';
    case 'yellow':
      return '⚫🟡⚫ warn';
    case 'red':
      return '⚫⚫🔴 err';
  }
}

function section(title: string, bodyHtml: string, open = true): string {
  return `<details class="sec" ${open ? 'open' : ''}>
  <summary>${esc(title)}</summary>
  <div class="body">${bodyHtml}</div>
</details>`;
}

/** `valueHtml` must already be escaped or composed of escaped fragments. */
function dl(rows: Array<[string, string]>): string {
  const items = rows
    .map(([k, valueHtml]) => `<div class="row"><dt>${esc(k)}</dt><dd>${valueHtml}</dd></div>`)
    .join('\n');
  return `<dl class="kv">${items}</dl>`;
}

function pre(text: string): string {
  return `<pre class="raw">${esc(text)}</pre>`;
}

function buildOverview(snap: EnvironmentSnapshot): string {
  return (
    `<p class="lead">Explained StarGate operator config. This panel never claims Claude MCP is running.</p>` +
    dl([
      ['Traffic', esc(trafficLabel(snap.traffic))],
      ['Checked', esc(snap.resolvedAt)],
      ['StarGate home', esc(snap.home ?? '(not resolved)')],
      ['MCP registered', snap.registered ? 'yes' : 'no'],
      [
        'Doctor',
        esc(
          `${snap.doctorOk === null ? 'n/a' : snap.doctorOk ? 'OK' : 'FAIL'} — ${snap.doctorDetail}`,
        ),
      ],
    ])
  );
}

function buildMcp(snap: EnvironmentSnapshot): string {
  if (snap.mcpHits.length === 0) {
    return `<p class="muted">No <code>${esc(MCP_SERVER_KEY)}</code> entry found in project or global MCP JSON.</p>`;
  }
  const list = snap.mcpHits
    .map(
      (h) =>
        `<li><strong>${esc(h.scope)}</strong> — <code>${esc(h.path)}</code> (<code>${esc(h.bagKey)}.${esc(MCP_SERVER_KEY)}</code>)</li>`,
    )
    .join('');
  return `<ul>${list}</ul><p class="hint">Registration means the client config points at StarGate — not that a session is live.</p>`;
}

function buildActiveContext(snap: EnvironmentSnapshot): string {
  const ctx = snap.activeContext;
  if (!ctx) {
    return `<p class="muted">No active-context file. Global MCP without project pin needs <code>stargate-sdd use</code> / verify-stargate activate.</p>`;
  }
  const extras =
    ctx.extraRoots.length === 0
      ? '(none)'
      : `<ul>${ctx.extraRoots.map((r) => `<li><code>${esc(r)}</code></li>`).join('')}</ul>`;
  return (
    dl([
      ['File', `<code>${esc(ctx.path)}</code>`],
      ['Epic', `<code>${esc(ctx.epicRoot)}</code>`],
      ['Primary', `<code>${esc(ctx.primaryRoot)}</code>`],
      ['Extras', extras],
      ['Activated', `${esc(ctx.activatedAt)} (${esc(ctx.ageLabel)})`],
      ['Source', ctx.source ? esc(ctx.source) : '(unset)'],
      ['Code profile', ctx.codeProfile ? esc(ctx.codeProfile) : '(unset)'],
    ]) +
    section(
      'Raw active-context JSON',
      pre(JSON.stringify(ctx.raw ?? {}, null, 2)),
      false,
    )
  );
}

function buildDoctor(snap: EnvironmentSnapshot): string {
  const result =
    snap.doctorOk === true ? 'OK' : snap.doctorOk === false ? 'FAIL' : 'n/a';
  return dl([['Result', esc(result)]]) + pre(snap.doctorFull ?? snap.doctorDetail);
}

function buildIndex(snap: EnvironmentSnapshot): string {
  if (snap.indexUnits.length === 0) {
    return `<p class="muted">No workspace folders or primaryRoot to probe for <code>.StarGate-SDD/index.sqlite</code>.</p>`;
  }
  const cards = snap.indexUnits
    .map((u) => {
      const ready =
        u.lexicalReady === true
          ? 'lexicalReady'
          : u.present
            ? 'sqlite present'
            : 'missing';
      return `<div class="card">
  <div class="card-title"><code>${esc(u.root)}</code></div>
  <ul>
    <li>Index: <code>${esc(u.indexSqlite)}</code> — <strong>${esc(ready)}</strong></li>
    <li>fileCount: ${u.fileCount ?? 'n/a'}</li>
    <li>artifactCount: ${u.artifactCount ?? 'n/a'}</li>
    <li>lexicalReady: ${u.lexicalReady ?? 'n/a'}</li>
  </ul>
</div>`;
    })
    .join('');
  const statusFold = snap.statusRaw
    ? section('Raw status JSON', pre(snap.statusRaw), false)
    : `<p class="muted">Status CLI: ${esc(snap.statusError ?? 'unavailable')}</p>`;
  return cards + statusFold;
}

function buildTelemetry(snap: EnvironmentSnapshot): string {
  const t = snap.telemetry;
  if (t.state === 'missing') {
    return `<p class="empty"><strong>No telemetry yet</strong></p>
<p class="muted">No <code>telemetry.sqlite</code> under active primary / workspace <code>.StarGate-SDD/</code>. This is not zero activity pretending to be metrics.</p>
<p class="hint">Tried: ${t.pathsTried.length ? t.pathsTried.map((p) => `<code>${esc(p)}</code>`).join('<br/>') : '(no roots)'}</p>`;
  }

  const specialistRows = Object.entries(t.bySpecialist)
    .map(([k, v]) => `<li>${esc(k)}: ${v}</li>`)
    .join('');

  const tokenRow: [string, string] | null =
    t.approxTokensEstimate !== null
      ? [
          'Approx tokens',
          `<em>${t.approxTokensEstimate}</em> <span class="warn">(estimate only = resultBytes ÷ 4 — not a real token counter)</span>`,
        ]
      : null;

  const rows: Array<[string, string]> = [
    ['Telemetry DB', `<code>${esc(t.path)}</code>`],
    ['Event count', esc(String(t.eventCount))],
    ['Retrieval events (report search)', esc(String(t.retrievalEventCount))],
    [
      'Avg durationMs',
      esc(
        t.avgDurationMs !== null ? String(Math.round(t.avgDurationMs * 10) / 10) : 'n/a',
      ),
    ],
    [
      'Total resultBytes',
      esc(t.totalResultBytes !== null ? String(t.totalResultBytes) : 'n/a'),
    ],
  ];
  if (tokenRow) {
    rows.push(tokenRow);
  }
  rows.push(['Source', esc(t.source)]);

  return (
    dl(rows) +
    (t.note ? `<p class="hint">${esc(t.note)}</p>` : '') +
    (specialistRows
      ? `<p><strong>By specialist (retrieval sample)</strong></p><ul>${specialistRows}</ul>`
      : `<p class="muted">No retrieval specialist breakdown yet.</p>`) +
    `<p class="warn">Honest metrics only. No invented token KPIs.</p>`
  );
}

function buildTools(snap: EnvironmentSnapshot): string {
  return snap.tools
    .map((tool) => {
      const cli = tool.cliExample
        ? `<p><strong>CLI</strong></p>${pre(tool.cliExample)}`
        : `<p class="muted">No direct CLI equivalent for this tool.</p>`;
      return `<details class="tool">
  <summary>${esc(tool.emoji)} ${esc(tool.id)} — ${esc(tool.label)}</summary>
  <div class="body">
    <p>${esc(tool.description)}</p>
    <p class="hint">This extension does not call Claude Code MCP. Paste the example in your MCP client.</p>
    <p><strong>MCP example</strong></p>
    ${pre(tool.mcpExample)}
    ${cli}
  </div>
</details>`;
    })
    .join('\n');
}

export function renderEnvironmentHtml(snap: EnvironmentSnapshot): string {
  const css = `
:root {
  color-scheme: light dark;
  --bg: var(--vscode-editor-background);
  --fg: var(--vscode-editor-foreground);
  --muted: var(--vscode-descriptionForeground);
  --border: var(--vscode-panel-border, rgba(127,127,127,.35));
  --accent: var(--vscode-textLink-foreground);
  --warn: var(--vscode-editorWarning-foreground, #c9a227);
  --card: var(--vscode-sideBar-background, transparent);
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
}
body { margin: 0; padding: 16px 20px 40px; background: var(--bg); color: var(--fg); line-height: 1.45; }
h1 { font-size: 1.35rem; margin: 0 0 4px; }
.sub { color: var(--muted); margin: 0 0 16px; }
.lead { margin-top: 0; }
.sec, .tool { border: 1px solid var(--border); border-radius: 6px; margin: 0 0 10px; padding: 0 10px; background: var(--card); }
.sec > summary, .tool > summary { cursor: pointer; font-weight: 600; padding: 10px 4px; list-style: none; }
.sec > summary::-webkit-details-marker, .tool > summary::-webkit-details-marker { display: none; }
.sec > summary::before, .tool > summary::before { content: '▸ '; color: var(--accent); }
.sec[open] > summary::before, .tool[open] > summary::before { content: '▾ '; }
.body { padding: 0 4px 12px; }
.kv { margin: 0; }
.row { display: grid; grid-template-columns: minmax(120px, 180px) 1fr; gap: 6px 12px; padding: 4px 0; border-bottom: 1px solid var(--border); }
.row:last-child { border-bottom: none; }
dt { color: var(--muted); font-weight: 500; }
dd { margin: 0; word-break: break-word; }
.raw { white-space: pre-wrap; word-break: break-word; background: rgba(127,127,127,.08); padding: 10px; border-radius: 4px; overflow: auto; font-size: 0.92em; }
.muted { color: var(--muted); }
.hint { color: var(--muted); font-size: 0.92em; }
.warn { color: var(--warn); font-size: 0.92em; }
.empty { font-size: 1.05rem; }
.card { border: 1px dashed var(--border); border-radius: 6px; padding: 8px 10px; margin: 0 0 8px; }
.card-title { margin-bottom: 4px; }
ul { padding-left: 1.2rem; }
code { font-family: var(--vscode-editor-font-family, Consolas, monospace); }
`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
<title>StarGate Environment</title>
<style>${css}</style>
</head>
<body>
  <h1>StarGate Environment</h1>
  <p class="sub">Operator panel (ADR-0045) — lexical + graph product cut; no messIA / answer.</p>
  ${section('At a glance', buildOverview(snap), true)}
  ${section('MCP registration', buildMcp(snap), true)}
  ${section('Active context', buildActiveContext(snap), true)}
  ${section('Doctor', buildDoctor(snap), false)}
  ${section('Index / status', buildIndex(snap), true)}
  ${section('Honest metrics', buildTelemetry(snap), true)}
  ${section('MCP tools (6)', buildTools(snap), true)}
</body>
</html>`;
}
