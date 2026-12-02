/**
 * ADR-0066 browser side: per-repo exclusion picker in the setup page "Folders to
 * index" section, and the "Apply writes" summary. Plain ES5 inline script, like
 * `repo-rows-script.ts`. Reads page data from POST /api/<route> (same token as Apply).
 *
 * Rules mirrored from the domain (`text-exclude-edit.ts`):
 * - checked = indexed; unchecking a folder adds its repo-relative path;
 * - children of an unchecked folder are excluded "via parent";
 * - built-in and indexer-ignored folders are locked and never written;
 * - entries the tree cannot show are kept unless removed on purpose;
 * - built-in duplicates are dropped when the option is checked (default).
 *
 * Needs `MODEL.token`, `MODEL.caseInsensitive`, and `MODEL.repoRegistryLabel` from the page.
 */

/** CSS for the picker. Scoped by the `ex-` classes. */
export const EXCLUDE_PICKER_CSS = String.raw`
  .ex-wrap { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr); gap: 1rem; align-items: start; }
  @media (max-width: 860px) { .ex-wrap { grid-template-columns: 1fr; } }
  .ex-wrap .repo-row { flex-wrap: wrap; border-radius: 8px; padding: .25rem .35rem; }
  .ex-wrap .repo-row.ex-selected { background: #2f6fde1a; outline: 1px solid #2f6fde66; }
  .ex-badge { flex-basis: 100%; font-size: .8rem; opacity: .75; padding-left: .2rem; }
  .ex-badge.ex-dirty { color: var(--accent); opacity: 1; }
  .ex-pane { border: 1px solid #8884; border-radius: 8px; padding: .6rem .75rem; min-height: 6rem; }
  .ex-pane h3 { font-size: .95rem; margin: 0 0 .35rem; word-break: break-all; }
  .ex-tree, .ex-tree ul { list-style: none; margin: 0; padding-left: 1.1rem; }
  .ex-tree { padding-left: 0; max-height: 26rem; overflow: auto; }
  .ex-tree li { margin: .1rem 0; }
  .ex-node { display: inline-flex; gap: .35rem; align-items: center; }
  .ex-toggle { font: inherit; border: 0; background: transparent; padding: 0 .2rem; cursor: pointer; width: 1.2rem; color: inherit; }
  .ex-spacer { display: inline-block; width: 1.2rem; }
  .ex-count, .ex-note { font-size: .78rem; opacity: .7; }
  .ex-locked { opacity: .55; }
  .ex-tools { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin: .4rem 0; }
  .ex-tools button { padding: .3rem .65rem; }
  .ex-more li, .ex-summary li { font-size: .85rem; }
  .ex-more button { padding: .1rem .5rem; font-size: .8rem; margin-left: .4rem; }
  .ex-preview pre { font-size: .78rem; max-height: 14rem; overflow: auto; margin: .3rem 0 0; }
  .ex-report { font-size: .82rem; }
  .ex-report summary { cursor: pointer; }
  .ex-report ul { margin: .15rem 0 .3rem; padding-left: 1.2rem; }
  .ex-report li { font-size: .78rem; opacity: .85; }
`;

/**
 * Defines `exSetup(repoRowsEl, paneEl, summaryEl, onChange)`, `exDecorateRow(row)`,
 * `exTextExcludes(rows)`, `exAfterApply(edits)`, and `exRenderSummary(config)`.
 */
export const EXCLUDE_PICKER_SCRIPT = String.raw`
var EX = { repos: {}, selected: '', rowsEl: null, paneEl: null, summaryEl: null, onChange: null, rendered: {} };

function exRepoKey(p) {
  var v = String(p || '').trim().replace(/[\\/]+$/, '');
  return MODEL.caseInsensitive ? v.toLowerCase() : v;
}
function exNorm(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '').replace(/\/+$/, '');
}
function exKey(p) { return exNorm(p).toLowerCase(); }
function exEl(tag, cls, text) {
  var el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function exApi(route, body) {
  body.token = MODEL.token;
  return fetch('/api/' + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then(function (res) {
    return res.json().then(function (out) {
      if (!res.ok || !out.ok) throw new Error(out.error || ('HTTP ' + res.status));
      return out.data;
    });
  });
}

function exChanged() {
  exDecorateAll();
  exRenderPane();
  if (EX.onChange) EX.onChange();
}

// Loads the saved entries of one repo (once per path text).
function exEnsure(path) {
  var key = exRepoKey(path);
  if (!key) return null;
  var st = EX.repos[key];
  if (st) return st;
  st = {
    path: String(path).trim(), status: 'loading', error: '', saved: [], savedKeys: {},
    treeKeys: {}, hiddenReason: {}, builtinDuplicates: [], dropDuplicates: true,
    excluded: {}, removed: {}, children: {}, expanded: {}, total: null, counts: {}, report: '', reportData: null,
  };
  EX.repos[key] = st;
  exLoadSaved(st);
  return st;
}

// (Re)reads the saved entries from disk; keeps the loaded tree and expansion.
function exLoadSaved(st) {
  return exApi('exclusions', { repo: st.path }).then(function (data) {
    var savedKeys = {}, treeKeys = {}, hiddenReason = {}, excluded = {};
    for (var i = 0; i < data.saved.length; i++) savedKeys[exKey(data.saved[i])] = true;
    for (var t = 0; t < data.inTree.length; t++) {
      treeKeys[exKey(data.inTree[t])] = true;
      excluded[exKey(data.inTree[t])] = { path: exNorm(data.inTree[t]), origin: 'tree' };
    }
    for (var h = 0; h < data.hidden.length; h++) {
      var hk = exKey(data.hidden[h].path);
      hiddenReason[hk] = data.hidden[h].reason;
      excluded[hk] = { path: exNorm(data.hidden[h].path), origin: 'hidden' };
    }
    st.saved = data.saved.slice();
    st.savedKeys = savedKeys;
    st.treeKeys = treeKeys;
    st.hiddenReason = hiddenReason;
    st.excluded = excluded;
    st.builtinDuplicates = data.builtinDuplicates.slice();
    st.dropDuplicates = true;
    st.status = 'ready';
    st.error = '';
    exChanged();
  }, function (e) {
    st.status = 'error';
    st.error = e && e.message ? e.message : String(e);
    exChanged();
  });
}

// After Apply: re-read the files that were written so the badges show the saved state.
function exAfterApply(edits) {
  var jobs = [];
  for (var i = 0; i < edits.length; i++) {
    var st = EX.repos[exRepoKey(edits[i].repo)];
    if (!st) continue;
    st.report = '';
    st.reportData = null;
    jobs.push(exLoadSaved(st));
  }
  return Promise.all(jobs);
}

function exLoadDir(st, dir) {
  var dk = exKey(dir);
  if (st.children[dk]) return;
  st.children[dk] = 'loading';
  exApi('tree', { repo: st.path, dir: dir }).then(function (data) {
    st.children[dk] = data.children;
    st.total = data.total;
    for (var k in data.counts) if (!(k in st.counts)) st.counts[k] = data.counts[k];
    for (var i = 0; i < data.children.length; i++) {
      var c = data.children[i];
      st.counts[exKey(c.path)] = c.files;
    }
    exRenderPane();
  }, function (e) {
    st.children[dk] = null;
    st.report = 'Could not read ' + (dir || 'the repo') + ': ' + (e && e.message ? e.message : e);
    exRenderPane();
  });
}

// The entries the file will hold after Apply.
function exFinal(st) {
  var out = [];
  for (var k in st.excluded) out.push(st.excluded[k].path);
  if (!st.dropDuplicates) out = out.concat(st.builtinDuplicates);
  var seen = {};
  var unique = [];
  for (var i = 0; i < out.length; i++) {
    var key = exKey(out[i]);
    if (!key || seen[key]) continue;
    seen[key] = true;
    unique.push(exNorm(out[i]));
  }
  unique.sort(function (a, b) { var x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
  return unique;
}

// Same classification as planExclusionWrite on the server.
function exDiff(st) {
  var after = {};
  var final = exFinal(st);
  for (var i = 0; i < final.length; i++) after[exKey(final[i])] = true;
  var d = { excluded: 0, reIncluded: 0, removed: 0, duplicatesDropped: 0 };
  for (var k in after) if (!st.savedKeys[k]) d.excluded++;
  var dupKeys = {};
  for (var j = 0; j < st.builtinDuplicates.length; j++) dupKeys[exKey(st.builtinDuplicates[j])] = true;
  for (var s in st.savedKeys) {
    if (after[s]) continue;
    if (dupKeys[s]) d.duplicatesDropped++;
    else if (st.treeKeys[s] || st.hiddenReason[s] === 'deep') d.reIncluded++;
    else d.removed++;
  }
  return d;
}
function exDiffText(d) {
  var parts = [];
  if (d.excluded) parts.push('+' + d.excluded + ' excluded');
  if (d.reIncluded) parts.push(d.reIncluded + ' re-included');
  if (d.removed) parts.push(d.removed + ' entries removed');
  if (d.duplicatesDropped) parts.push(d.duplicatesDropped + ' duplicates dropped');
  return parts.length ? parts.join(', ') : 'unchanged';
}
function exDirty(st) {
  if (!st || st.status !== 'ready') return false;
  return exDiffText(exDiff(st)) !== 'unchanged';
}

// Excluded through itself or a parent folder.
function exCoveredBy(st, key) {
  var parts = key.split('/');
  for (var i = 1; i <= parts.length; i++) {
    var p = parts.slice(0, i).join('/');
    if (st.excluded[p]) return p;
  }
  return '';
}

function exIndexed(st) {
  if (st.total === null) return null;
  var gone = 0;
  for (var k in st.excluded) {
    var parent = k.lastIndexOf('/') > 0 ? exCoveredBy(st, k.slice(0, k.lastIndexOf('/'))) : '';
    if (parent) continue;
    gone += st.counts[k] || 0;
  }
  return Math.max(0, st.total - gone);
}

function exRowPath(row) { return row.querySelector('input').value; }

function exDecorateRow(row) {
  if (row.getAttribute('data-ex')) return;
  row.setAttribute('data-ex', '1');
  var pick = exEl('button', 'secondary', 'Folders');
  pick.type = 'button';
  pick.title = 'Choose the folders the index skips in this repo';
  pick.addEventListener('click', function () {
    var p = exRowPath(row);
    if (!p.trim()) return;
    EX.selected = exRepoKey(p);
    exEnsure(p);
    exChanged();
  });
  row.insertBefore(pick, row.querySelector('button'));
  row.appendChild(exEl('span', 'ex-badge'));
}

function exDecorateAll() {
  var rows = EX.rowsEl.querySelectorAll('.repo-row');
  for (var i = 0; i < rows.length; i++) {
    exDecorateRow(rows[i]);
    var p = exRowPath(rows[i]);
    var st = p.trim() ? exEnsure(p) : null;
    var badge = rows[i].querySelector('.ex-badge');
    rows[i].classList.toggle('ex-selected', Boolean(st) && exRepoKey(p) === EX.selected);
    if (!st) { badge.textContent = ''; continue; }
    if (st.status === 'loading') badge.textContent = 'reading exclusions...';
    else if (st.status === 'error') badge.textContent = 'exclusions: ' + st.error;
    else if (exDirty(st)) badge.textContent = 'unsaved changes';
    else badge.textContent = Object.keys(st.excluded).length + ' excluded';
    badge.classList.toggle('ex-dirty', st.status === 'ready' && exDirty(st));
  }
}

function exToggleNode(st, child, checked) {
  var key = exKey(child.path);
  if (checked) delete st.excluded[key];
  else {
    st.excluded[key] = { path: exNorm(child.path), origin: st.treeKeys[key] ? 'tree' : (st.hiddenReason[key] ? 'hidden' : 'new') };
    st.counts[key] = child.files;
  }
  exChanged();
}

function exRenderLevel(st, dir) {
  var list = st.children[exKey(dir)];
  var ul = exEl('ul');
  if (list === 'loading') { ul.appendChild(exEl('li', 'ex-note', 'Loading...')); return ul; }
  if (!list) return ul;
  if (!list.length && !dir) ul.appendChild(exEl('li', 'ex-note', 'No folders.'));
  for (var i = 0; i < list.length; i++) {
    (function (child) {
      var key = exKey(child.path);
      EX.rendered[key] = true;
      var li = exEl('li');
      var line = exEl('span', 'ex-node');
      if (child.hasChildren && !child.locked) {
        var tog = exEl('button', 'ex-toggle', st.expanded[key] ? '▾' : '▸');
        tog.type = 'button';
        tog.setAttribute('aria-label', (st.expanded[key] ? 'Collapse ' : 'Expand ') + child.name);
        tog.addEventListener('click', function () {
          st.expanded[key] = !st.expanded[key];
          if (st.expanded[key]) exLoadDir(st, child.path);
          exRenderPane();
        });
        line.appendChild(tog);
      } else {
        line.appendChild(exEl('span', 'ex-spacer'));
      }
      var box = exEl('input');
      box.type = 'checkbox';
      var label = exEl('label', '', child.name);
      var via = key.indexOf('/') > 0 ? exCoveredBy(st, key.slice(0, key.lastIndexOf('/'))) : '';
      if (child.locked) {
        box.checked = false;
        box.disabled = true;
        line.className += ' ex-locked';
        line.appendChild(box);
        line.appendChild(label);
        line.appendChild(exEl('span', 'ex-note', 'built in'));
      } else {
        box.checked = !st.excluded[key] && !via;
        box.disabled = Boolean(via);
        box.addEventListener('change', function () { exToggleNode(st, child, box.checked); });
        line.appendChild(box);
        line.appendChild(label);
        line.appendChild(exEl('span', 'ex-count', child.files + ' files'));
        if (via) line.appendChild(exEl('span', 'ex-note', 'via parent'));
      }
      label.addEventListener('click', function () { if (!box.disabled) { box.checked = !box.checked; box.dispatchEvent(new Event('change')); } });
      li.appendChild(line);
      if (st.expanded[key] && !child.locked) li.appendChild(exRenderLevel(st, child.path));
      ul.appendChild(li);
    })(list[i]);
  }
  return ul;
}

var EX_REASONS = { deep: 'deeper folder', file: 'file', ignored: 'under an ignored folder', missing: 'not on disk' };

function exReportSection(label, items) {
  if (!items.length) return null;
  var det = exEl('details', '');
  det.appendChild(exEl('summary', '', label + ' (' + items.length + ')'));
  var ul = exEl('ul');
  for (var i = 0; i < items.length; i++) ul.appendChild(exEl('li', '', items[i]));
  det.appendChild(ul);
  return det;
}

function exRenderReport(rd) {
  var wrap = exEl('div', 'ex-report');
  var added = rd.added.length ? rd.added.length + ' added' : 'nothing added';
  var skipped = rd.builtIn.length + rd.alreadyExcluded.length + rd.notOnDisk.length;
  wrap.appendChild(exEl('p', '', '.gitignore: ' + added + (skipped ? ', ' + skipped + ' skipped' : '')));
  var sec;
  sec = exReportSection('Added', rd.added);
  if (sec) wrap.appendChild(sec);
  sec = exReportSection('Skipped, built in', rd.builtIn);
  if (sec) wrap.appendChild(sec);
  sec = exReportSection('Skipped, already excluded', rd.alreadyExcluded);
  if (sec) wrap.appendChild(sec);
  sec = exReportSection('Skipped, not on disk', rd.notOnDisk);
  if (sec) wrap.appendChild(sec);
  return wrap;
}

function exRenderPane() {
  var pane = EX.paneEl;
  pane.textContent = '';
  var st = EX.selected ? EX.repos[EX.selected] : null;
  if (!st) {
    pane.appendChild(exEl('p', 'muted', 'Press Folders on a row to choose which folders the index skips in that repo.'));
    return;
  }
  pane.appendChild(exEl('h3', '', st.path));
  if (st.status === 'loading') { pane.appendChild(exEl('p', 'muted', 'Reading exclusions...')); return; }
  if (st.status === 'error') { pane.appendChild(exEl('p', 'err', st.error)); return; }
  if (!st.children['']) exLoadDir(st, '');

  var indexed = exIndexed(st);
  pane.appendChild(exEl('p', 'muted', indexed === null
    ? 'Counting files...'
    : indexed + ' of ' + st.total + ' tracked files will be indexed.'));

  var tools = exEl('div', 'ex-tools');
  var imp = exEl('button', 'secondary', 'Import from .gitignore');
  imp.type = 'button';
  imp.addEventListener('click', function () {
    exApi('gitignore', { repo: st.path, excluded: exFinal(st) }).then(function (data) {
      for (var i = 0; i < data.added.length; i++) {
        var k = exKey(data.added[i]);
        st.excluded[k] = { path: exNorm(data.added[i]), origin: st.treeKeys[k] ? 'tree' : 'new' };
      }
      for (var c in data.counts) st.counts[c] = data.counts[c];
      var sk = data.skipped;
      st.reportData = {
        added: data.added.slice(),
        builtIn: sk.builtIn.slice(),
        alreadyExcluded: sk.alreadyExcluded.slice(),
        notOnDisk: sk.notOnDisk.slice(),
      };
      exChanged();
    }, function (e) {
      st.report = 'Import failed: ' + (e && e.message ? e.message : e);
      exRenderPane();
    });
  });
  tools.appendChild(imp);
  if (st.builtinDuplicates.length) {
    var dup = exEl('label');
    var dupBox = exEl('input');
    dupBox.type = 'checkbox';
    dupBox.checked = st.dropDuplicates;
    dupBox.addEventListener('change', function () { st.dropDuplicates = dupBox.checked; exChanged(); });
    dup.appendChild(dupBox);
    dup.appendChild(document.createTextNode(' Drop ' + st.builtinDuplicates.length + ' saved entries that the built-in list already covers'));
    tools.appendChild(dup);
  }
  pane.appendChild(tools);
  if (st.report) pane.appendChild(exEl('p', 'ex-report', st.report));
  if (st.reportData) pane.appendChild(exRenderReport(st.reportData));

  EX.rendered = {};
  var tree = exRenderLevel(st, '');
  tree.className = 'ex-tree';
  pane.appendChild(tree);

  var more = [];
  for (var k in st.excluded) {
    if (st.excluded[k].origin === 'hidden' && !EX.rendered[k]) more.push({ key: k, path: st.excluded[k].path, removed: false });
  }
  for (var r in st.removed) more.push({ key: r, path: st.removed[r].path, removed: true });
  if (more.length) {
    var det = exEl('details', 'ex-more');
    det.appendChild(exEl('summary', '', more.length + ' more saved entries'));
    var ul = exEl('ul');
    for (var m = 0; m < more.length; m++) {
      (function (entry) {
        var li = exEl('li');
        var code = exEl('code', '', entry.path);
        if (entry.removed) code.style.textDecoration = 'line-through';
        li.appendChild(code);
        li.appendChild(exEl('span', 'ex-note', ' ' + (EX_REASONS[st.hiddenReason[entry.key]] || '')));
        var btn = exEl('button', 'secondary', entry.removed ? 'Undo' : 'Remove');
        btn.type = 'button';
        btn.addEventListener('click', function () {
          if (entry.removed) { st.excluded[entry.key] = st.removed[entry.key]; delete st.removed[entry.key]; }
          else { st.removed[entry.key] = st.excluded[entry.key]; delete st.excluded[entry.key]; }
          exChanged();
        });
        li.appendChild(btn);
        ul.appendChild(li);
      })(more[m]);
    }
    det.appendChild(ul);
    pane.appendChild(det);
  }

  var prev = exEl('details', 'ex-preview');
  prev.appendChild(exEl('summary', '', 'Preview text-exclude.json'));
  prev.appendChild(exEl('pre', '', JSON.stringify({ pathPrefixes: exFinal(st) }, null, 2)));
  pane.appendChild(prev);
}

// Changed repos among the rows: [{ repo, pathPrefixes }].
function exTextExcludes(rows) {
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var st = EX.repos[exRepoKey(rows[i].path)];
    if (st && exDirty(st)) out.push({ repo: st.path, pathPrefixes: exFinal(st) });
  }
  return out;
}

function exRenderSummary(config, labels) {
  var el = EX.summaryEl;
  el.textContent = '';
  var ul = exEl('ul', 'ex-summary');
  var add = function (text) { ul.appendChild(exEl('li', '', text)); };
  add('MCP config: ' + (config.clients.length ? config.clients.map(function (c) { return labels[c] || c; }).join(', ') : 'none selected'));
  add('~/.claude/settings.json: StarGate hooks ' + (config.hooks ? 'installed' : 'removed'));
  add('Auto-index policy: ' + config.autoIndex);
  var paths = config.repos.filter(function (r) { return r.path.trim(); });
  add(MODEL.repoRegistryLabel + ': ' + paths.length + ' folder' + (paths.length === 1 ? '' : 's'));
  for (var i = 0; i < paths.length; i++) {
    var st = EX.repos[exRepoKey(paths[i].path)];
    var what = !st || st.status === 'error' ? 'unchanged' : st.status === 'loading' ? 'checking...' : exDiffText(exDiff(st));
    add('text-exclude.json in ' + paths[i].path.trim() + ': ' + what);
  }
  el.appendChild(ul);
}

function exSetup(rowsEl, paneEl, summaryEl, onChange) {
  EX.rowsEl = rowsEl;
  EX.paneEl = paneEl;
  EX.summaryEl = summaryEl;
  EX.onChange = onChange;
  rowsEl.addEventListener('change', exChanged);
  exDecorateAll();
  exRenderPane();
}
`;
