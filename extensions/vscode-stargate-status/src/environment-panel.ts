/**
 * StarGate Environment webview HTML + plain-text report (generated in-extension; no React).
 * Panel dump shape is intentional: at-a-glance / MCP / index roots / doctor / index /
 * honest metrics / tools. Status CLI or telemetry failures often mean better-sqlite3 ABI
 * mismatch (NODE_MODULE_VERSION) — rebuild native module with the Node used to spawn CLI,
 * not empty product metrics.
 */
import type { EnvironmentSnapshot, FolderStatusView, IndexUnitView } from './environment';
import {
  MCP_SERVER_KEY,
  SETUP_COMMAND,
  abiMismatchHint,
  formatCliNodeHeader,
  formatIndexRootsPlain,
  formatIndexTotalsLine,
  formatMcpHitLabel,
} from './environment';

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

function nonce(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) {
    out += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return out;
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
  const rows: Array<[string, string]> = [
    ['Traffic', esc(trafficLabel(snap.traffic))],
    ['Checked', esc(snap.resolvedAt)],
    ['StarGate home', esc(snap.home ?? '(not resolved)')],
    ['CLI Node', esc(formatCliNodeHeader(snap.cliNode).replace(/^CLI Node:\s*/, ''))],
    ['MCP registered', snap.registered ? 'yes' : 'no'],
    [
      'Doctor',
      esc(
        `${snap.doctorOk === null ? 'n/a' : snap.doctorOk ? 'OK' : 'FAIL'} — ${snap.doctorDetail}`,
      ),
    ],
  ];
  return (
    `<p class="lead">Explained StarGate operator config. This panel never claims Claude MCP is running.</p>` +
    dl(rows)
  );
}

function buildMcp(snap: EnvironmentSnapshot): string {
  if (snap.mcpHits.length === 0) {
    return `<p class="muted">No <code>${esc(MCP_SERVER_KEY)}</code> entry in user-level MCP config (Claude Code <code>~/.claude.json</code>, VS Code user <code>mcp.json</code>, Cursor <code>~/.cursor/mcp.json</code>). Run <code>${esc(SETUP_COMMAND)}</code>.</p>`;
  }
  const list = snap.mcpHits
    .map((h) =>
      h.scope === 'user'
        ? `<li><strong>user</strong> — <code>${esc(h.path)}</code> (<code>${esc(h.bagKey)}.${esc(MCP_SERVER_KEY)}</code>)</li>`
        : `<li><span class="warn"><strong>legacy project</strong></span> — <code>${esc(h.path)}</code> (<code>${esc(h.bagKey)}.${esc(MCP_SERVER_KEY)}</code>) — run <code>${esc(SETUP_COMMAND)}</code> to remove</li>`,
    )
    .join('');
  return `<ul>${list}</ul><p class="hint">Registration means the client config points at StarGate — not that a session is live. Index roots come from where the client stands, never from this config.</p>`;
}

function rootsBlock(view: FolderStatusView): string {
  const rows: Array<[string, string]> = [];
  if (view.roots) {
    rows.push(
      ['Tier', `<span class="badge badge-tier">${esc(view.roots.tier)}</span>`],
      ['Reason', esc(view.roots.reason || '(none)')],
      ['Anchor', `<code>${esc(view.roots.anchor || '(n/a)')}</code>`],
    );
    if (view.roots.discoveryPath) {
      rows.push(['discovery.json', `<code>${esc(view.roots.discoveryPath)}</code>`]);
    }
  } else {
    rows.push([
      'Roots',
      `<span class="warn">${esc(view.statusError ? `status failed: ${view.statusError}` : 'not reported by status')}</span>`,
    ]);
  }
  if (view.workspaceRoot) {
    rows.push(['workspaceRoot', `<code>${esc(view.workspaceRoot)}</code>`]);
  }
  rows.push([
    'Units',
    view.unitRoots.length
      ? `<ul>${view.unitRoots.map((r) => `<li><code>${esc(r)}</code></li>`).join('')}</ul>`
      : '<span class="muted">(none returned)</span>',
  ]);
  return `<div class="card"><div class="card-title"><code>${esc(view.folder)}</code></div>${dl(rows)}</div>`;
}

function buildIndexRoots(snap: EnvironmentSnapshot): string {
  if (snap.folderStatuses.length === 0) {
    return `<p class="muted">No workspace folders open.</p>`;
  }
  return (
    `<p class="lead">Index roots are derived from location: <code>stargate-sdd status</code> runs once per workspace folder with that folder as cwd (<code>.StarGate-SDD/discovery.json</code> walking up, then git toplevel, then the folder).</p>` +
    snap.folderStatuses.map(rootsBlock).join('')
  );
}

function buildDoctor(snap: EnvironmentSnapshot): string {
  const result =
    snap.doctorOk === true ? 'OK' : snap.doctorOk === false ? 'FAIL' : 'n/a';
  return dl([['Result', esc(result)]]) + pre(snap.doctorFull ?? snap.doctorDetail);
}

function indexMembershipNote(u: IndexUnitView): string {
  if (u.inScope) {
    return `<p class="membership in">Returned by status for: ${(u.scopeFolders ?? [])
      .map((f) => `<code>${esc(f)}</code>`)
      .join(', ')}</p>`;
  }
  return `<p class="membership out">Not returned by any status run — probe of a workspace folder only.</p>`;
}

function mountsBlock(u: IndexUnitView): string {
  if (!u.mounts || u.mounts.length === 0) {
    return '';
  }
  return `<div class="mount-box">
  <div class="mount-title">Satellite mounts (${u.mounts.length}) — indexed into <em>this</em> unit’s sqlite</div>
  <ul>${u.mounts
    .map((m) => {
      const excl =
        m.excludePathPrefixes && m.excludePathPrefixes.length
          ? `<br/><span class="hint">excludePathPrefixes: ${m.excludePathPrefixes
              .map((p) => `<code>${esc(p)}</code>`)
              .join(', ')}</span>`
          : '';
      return `<li><span class="badge badge-mount">MOUNT</span> <strong>${esc(m.id)}</strong><br/><code>${esc(m.path)}</code><br/><span class="hint">Search paths look like <code>mount/${esc(m.id)}/…</code></span>${excl}</li>`;
    })
    .join('')}</ul>
</div>`;
}

function excludesBlock(u: IndexUnitView): string {
  const ex = u.excludes;
  if (!ex) return '';
  const builtins = ex.builtins.map((b) => `<code>${esc(b)}</code>`).join(', ');
  let textEx: string;
  if (!ex.textExclude.present) {
    textEx = `<span class="muted">(missing)</span> <code>${esc(ex.textExclude.path)}</code>`;
  } else if (ex.textExclude.invalid) {
    textEx = `<span class="warn">(invalid)</span> <code>${esc(ex.textExclude.path)}</code>`;
  } else if (ex.textExclude.pathPrefixes.length === 0) {
    textEx = `<code>${esc(ex.textExclude.path)}</code> — empty pathPrefixes`;
  } else {
    textEx = `<code>${esc(ex.textExclude.path)}</code> → ${ex.textExclude.pathPrefixes
      .map((p) => `<code>${esc(p)}</code>`)
      .join(', ')}`;
  }
  const mountsFile = ex.mountsFile.present
    ? `<li>mounts.json: <code>${esc(ex.mountsFile.path)}</code>${
        ex.mountsFile.globalExcludePathPrefixes.length
          ? ` — global excludes: ${ex.mountsFile.globalExcludePathPrefixes
              .map((p) => `<code>${esc(p)}</code>`)
              .join(', ')}`
          : ''
      }</li>`
    : `<li class="muted">mounts.json: (none)</li>`;
  return `<div class="exclude-box">
  <div class="mount-title">Indexing excludes</div>
  <ul>
    <li><strong>Built-ins (not editable)</strong>: ${builtins}</li>
    <li><strong>text-exclude.json</strong>: ${textEx}</li>
    ${mountsFile}
  </ul>
</div>`;
}

function buildIndex(snap: EnvironmentSnapshot): string {
  if (snap.indexUnits.length === 0) {
    return `<p class="muted">No workspace folders to probe for <code>.StarGate-SDD/index.sqlite</code>.</p>`;
  }
  const legend = `<div class="legend">
  <p><strong>There is no global shared index.</strong> Each repo keeps its own <code>.StarGate-SDD/index.sqlite</code> on disk.</p>
  <ul>
    <li><span class="badge badge-scope">IN SCOPE</span> = returned by a per-folder <code>status</code> run (see Index roots).</li>
    <li><span class="badge badge-probe">PROBE</span> = workspace folder whose status run returned no units.</li>
    <li><span class="badge badge-mount">MOUNT</span> = folder walked into the <em>parent</em> index (not its own companion unit).</li>
    <li>Companions come from <code>.StarGate-SDD/discovery.json</code> in the epic folder; MCP registration does not choose roots.</li>
  </ul>
</div>`;
  const cards = snap.indexUnits
    .map((u) => {
      const ready =
        u.lexicalReady === true
          ? 'lexicalReady'
          : u.present
            ? 'sqlite present'
            : 'missing';
      const badges = u.inScope
        ? `<span class="badge badge-scope">IN SCOPE</span>`
        : `<span class="badge badge-probe">PROBE</span>`;
      const cardClass = [
        'card',
        u.inScope ? 'card-in-scope' : 'card-outside',
        u.mounts && u.mounts.length ? 'card-has-mounts' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<div class="${cardClass}">
  <div class="card-title">${badges} <code>${esc(u.root)}</code></div>
  ${indexMembershipNote(u)}
  <ul>
    <li>Index: <code>${esc(u.indexSqlite)}</code> — <strong>${esc(ready)}</strong></li>
    <li>fileCount: ${u.fileCount ?? 'n/a'}</li>
    <li>artifactCount: ${u.artifactCount ?? 'n/a'}</li>
    <li>lexicalReady: ${u.lexicalReady ?? 'n/a'}</li>
  </ul>
  ${mountsBlock(u)}
  ${excludesBlock(u)}
</div>`;
    })
    .join('');
  const totals = `<p class="totals"><strong>${esc(formatIndexTotalsLine(snap.indexUnits))}</strong></p>`;
  const statusFolds = snap.folderStatuses
    .map((view) => {
      if (view.statusRaw) {
        return section(`Raw status JSON — ${view.folder}`, pre(view.statusRaw), false);
      }
      const abi = abiMismatchHint(view.statusError, snap.cliNode);
      return (
        `<p class="muted">Status CLI (${esc(view.folder)}): ${esc(view.statusError ?? 'unavailable')}</p>` +
        (abi ? `<p class="warn">${esc(abi)}</p>` : '')
      );
    })
    .join('');
  return legend + cards + totals + statusFolds;
}

function buildManage(): string {
  return `<p class="lead">Mutations go through StarGate CLI (or open known JSON files). This panel is <strong>not</strong> a second source of truth — never silent-index.</p>
<div class="btn-row">
  <button type="button" class="btn" data-action="refresh">Refresh</button>
  <button type="button" class="btn" data-action="openDiscovery">Open discovery.json</button>
  <button type="button" class="btn" data-action="indexUnits">Index selected unit(s)</button>
</div>
<div class="btn-row">
  <button type="button" class="btn secondary" data-action="openSetup">Open / run product setup</button>
  <button type="button" class="btn secondary" data-action="manageMounts">Manage mounts</button>
  <button type="button" class="btn secondary" data-action="manageExcludes">Manage excludes</button>
</div>
<p class="hint">Companions are units in the epic's <code>discovery.json</code>. Classic: prefer <code>mounts.json</code> (AloraBP/AloraDL under plus). Never mount <code>aloradatabase/dbo</code> under plus.</p>`;
}

function buildTelemetry(snap: EnvironmentSnapshot): string {
  const t = snap.telemetry;
  if (t.state === 'missing') {
    return `<p class="empty"><strong>No telemetry yet</strong></p>
<p class="muted">No <code>telemetry.sqlite</code> under any resolved <code>workspaceRoot</code>/<code>.StarGate-SDD/</code>. This is not zero activity pretending to be metrics.</p>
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

/**
 * Markdown-ish plain-text twin of the Environment panel (same snapshot as HTML).
 * Used by Copy report button and `StarGate: Copy Environment Report`.
 */
export function buildPlainTextReport(snap: EnvironmentSnapshot): string {
  const lines: string[] = [
    `# StarGate Environment report`,
    `Checked: ${snap.resolvedAt}`,
    ``,
    `## At a glance`,
    `- Traffic: ${trafficLabel(snap.traffic)}`,
    `- StarGate home: ${snap.home ?? '(not resolved)'}`,
    `- CLI Node: ${formatCliNodeHeader(snap.cliNode).replace(/^CLI Node:\s*/, '')}`,
    `- MCP registered: ${snap.registered ? 'yes' : 'no'}`,
    `- Doctor: ${snap.doctorOk === null ? 'n/a' : snap.doctorOk ? 'OK' : 'FAIL'} — ${snap.doctorDetail}`,
    ``,
    `## MCP registration`,
  ];

  if (snap.mcpHits.length === 0) {
    lines.push(`(none — no ${MCP_SERVER_KEY} entry in user-level MCP config; run ${SETUP_COMMAND})`);
  } else {
    for (const h of snap.mcpHits) {
      lines.push(`- ${formatMcpHitLabel(h)}`);
    }
  }

  lines.push(``, `## Index roots (status per workspace folder, cwd = folder)`);
  lines.push(...formatIndexRootsPlain(snap.folderStatuses));

  lines.push(``, `## Doctor`);
  lines.push(
    `Result: ${snap.doctorOk === true ? 'OK' : snap.doctorOk === false ? 'FAIL' : 'n/a'}`,
  );
  lines.push(snap.doctorFull ?? snap.doctorDetail);

  lines.push(``, `## Index / status`);
  lines.push(
    `Note: no global shared index — each root has its own .StarGate-SDD/index.sqlite. IN SCOPE = returned by a per-folder status run; MOUNT = walked into parent sqlite.`,
  );
  if (snap.indexUnits.length === 0) {
    lines.push(`(no workspace folders to probe)`);
  } else {
    for (const u of snap.indexUnits) {
      const ready =
        u.lexicalReady === true ? 'lexicalReady' : u.present ? 'sqlite present' : 'missing';
      const scope = u.inScope ? 'IN SCOPE' : 'PROBE';
      const membership = u.inScope
        ? `returned by status for ${(u.scopeFolders ?? []).join(', ')}`
        : 'not returned by any status run';
      lines.push(
        `- [${scope}] \`${u.root}\` (${membership})`,
        `  - Index: \`${u.indexSqlite}\` — ${ready}`,
        `  - fileCount: ${u.fileCount ?? 'n/a'}`,
        `  - artifactCount: ${u.artifactCount ?? 'n/a'}`,
        `  - lexicalReady: ${u.lexicalReady ?? 'n/a'}`,
      );
      if (u.mounts?.length) {
        lines.push(`  - Mounts (into this unit's sqlite):`);
        for (const m of u.mounts) {
          const excl =
            m.excludePathPrefixes && m.excludePathPrefixes.length
              ? ` excludes=[${m.excludePathPrefixes.join(', ')}]`
              : '';
          lines.push(`    - MOUNT \`${m.id}\` → \`${m.path}\` (paths: mount/${m.id}/…)${excl}`);
        }
      }
      if (u.excludes) {
        lines.push(`  - Built-in excludes (not editable): ${u.excludes.builtins.join(', ')}`);
        if (!u.excludes.textExclude.present) {
          lines.push(`  - text-exclude.json: (missing) \`${u.excludes.textExclude.path}\``);
        } else if (u.excludes.textExclude.invalid) {
          lines.push(`  - text-exclude.json: (invalid) \`${u.excludes.textExclude.path}\``);
        } else {
          lines.push(
            `  - text-exclude.json: \`${u.excludes.textExclude.path}\` → ${
              u.excludes.textExclude.pathPrefixes.length
                ? u.excludes.textExclude.pathPrefixes.map((p) => `\`${p}\``).join(', ')
                : '(empty)'
            }`,
          );
        }
        if (u.excludes.mountsFile.present) {
          lines.push(`  - mounts.json: \`${u.excludes.mountsFile.path}\``);
          if (u.excludes.mountsFile.globalExcludePathPrefixes.length) {
            lines.push(
              `    - global excludePathPrefixes: ${u.excludes.mountsFile.globalExcludePathPrefixes
                .map((p) => `\`${p}\``)
                .join(', ')}`,
            );
          }
        }
      }
    }
    lines.push(formatIndexTotalsLine(snap.indexUnits));
  }
  for (const view of snap.folderStatuses) {
    if (view.statusRaw) {
      lines.push(``, `### Raw status JSON — ${view.folder}`, '```', view.statusRaw, '```');
    } else {
      lines.push(`Status CLI (${view.folder}): ${view.statusError ?? 'unavailable'}`);
      const abi = abiMismatchHint(view.statusError, snap.cliNode);
      if (abi) {
        lines.push(abi);
      }
    }
  }

  lines.push(``, `## Honest metrics`);
  const t = snap.telemetry;
  if (t.state === 'missing') {
    lines.push(`**No telemetry yet** — ${t.message}`);
    lines.push(`Tried: ${t.pathsTried.length ? t.pathsTried.join(' | ') : '(no roots)'}`);
  } else {
    lines.push(
      `- Telemetry DB: \`${t.path}\``,
      `- Event count: ${t.eventCount}`,
      `- Retrieval events (report search): ${t.retrievalEventCount}`,
      `- Avg durationMs: ${t.avgDurationMs !== null ? Math.round(t.avgDurationMs * 10) / 10 : 'n/a'}`,
      `- Total resultBytes: ${t.totalResultBytes ?? 'n/a'}`,
    );
    if (t.approxTokensEstimate !== null) {
      lines.push(
        `- Approx tokens: ${t.approxTokensEstimate} _(estimate only = resultBytes ÷ 4)_`,
      );
    }
    lines.push(`- Source: ${t.source}`);
    if (t.note) {
      lines.push(`- Note: ${t.note}`);
    }
    const specialists = Object.entries(t.bySpecialist);
    if (specialists.length > 0) {
      lines.push(`- By specialist:`);
      for (const [k, v] of specialists) {
        lines.push(`  - ${k}: ${v}`);
      }
    } else {
      lines.push(`- By specialist: (none yet)`);
    }
  }

  lines.push(``, `## MCP tools (6)`);
  for (const tool of snap.tools) {
    lines.push(`- ${tool.emoji} \`${tool.id}\` — ${tool.label}: ${tool.description}`);
  }

  lines.push(``, `---`, `End of StarGate Environment report`);
  return lines.join('\n');
}

export function renderEnvironmentHtml(snap: EnvironmentSnapshot): string {
  const scriptNonce = nonce();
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
  --btn-bg: var(--vscode-button-background);
  --btn-fg: var(--vscode-button-foreground);
  --btn-hover: var(--vscode-button-hoverBackground);
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
}
body { margin: 0; padding: 16px 20px 40px; background: var(--bg); color: var(--fg); line-height: 1.45; }
h1 { font-size: 1.35rem; margin: 0 0 4px; }
.header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 4px; }
.sub { color: var(--muted); margin: 0 0 16px; }
.lead { margin-top: 0; }
.btn {
  appearance: none; border: none; border-radius: 4px; cursor: pointer;
  background: var(--btn-bg); color: var(--btn-fg);
  padding: 6px 12px; font: inherit; font-weight: 600;
}
.btn:hover { background: var(--btn-hover); }
.btn.secondary { background: transparent; color: var(--fg); border: 1px solid var(--border); }
.btn.secondary:hover { border-color: var(--accent); }
.btn-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 10px; }
.exclude-box {
  margin: 10px 0 4px; padding: 10px 12px; border-radius: 6px;
  border: 1px solid var(--border); background: rgba(127,127,127,.06);
}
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
.card-title { margin-bottom: 4px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.card-in-scope { border-style: solid; border-width: 2px; border-color: var(--accent); }
.card-has-mounts { box-shadow: inset 3px 0 0 var(--accent); }
.card-outside { opacity: 0.88; }
.legend { border: 1px solid var(--border); border-radius: 6px; padding: 10px 12px; margin: 0 0 12px; background: rgba(127,127,127,.06); }
.legend ul { margin: 6px 0 0; }
.badge {
  display: inline-block; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.03em;
  padding: 2px 6px; border-radius: 3px; vertical-align: middle; white-space: nowrap;
  color: #fff;
}
.badge-scope { background: #388a34; }
.badge-probe { background: #8a6d3b; }
.badge-tier { background: #0e639c; }
.badge-mount { background: #c27c0e; color: #1a1a1a; }
.mount-box {
  margin: 10px 0 4px; padding: 10px 12px; border-radius: 6px;
  border: 2px solid #c27c0e; background: rgba(194, 124, 14, 0.12);
}
.mount-title { font-weight: 700; margin-bottom: 6px; }
.membership { font-size: 0.92em; margin: 4px 0 8px; }
.membership.in { color: var(--accent); }
.membership.out { color: var(--warn); }
ul { padding-left: 1.2rem; }
code { font-family: var(--vscode-editor-font-family, Consolas, monospace); }
`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${scriptNonce}';" />
<title>StarGate Environment</title>
<style>${css}</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>StarGate Environment</h1>
      <p class="sub">Operator panel (ADR-0045 / 0049) — lexical + graph product cut; no messIA / answer.</p>
    </div>
    <button type="button" class="btn" id="copyReport" title="Copy at-a-glance report to clipboard">Copy report</button>
  </div>
  ${section('At a glance', buildOverview(snap), true)}
  ${section('Manage indexing', buildManage(), true)}
  ${section('MCP registration', buildMcp(snap), true)}
  ${section('Index roots', buildIndexRoots(snap), true)}
  ${section('Doctor', buildDoctor(snap), false)}
  ${section('Index / status', buildIndex(snap), true)}
  ${section('Honest metrics', buildTelemetry(snap), true)}
  ${section('MCP tools (6)', buildTools(snap), true)}
  <script nonce="${scriptNonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById('copyReport').addEventListener('click', () => {
      vscode.postMessage({ type: 'copyReport' });
    });
    document.querySelectorAll('[data-action]').forEach((el) => {
      el.addEventListener('click', () => {
        const action = el.getAttribute('data-action');
        if (action) vscode.postMessage({ type: action });
      });
    });
  </script>
</body>
</html>`;
}
