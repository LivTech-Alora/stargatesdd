/**
 * Browser script shared by the pages that edit the machine repo list
 * (`repos` page and the "Folders to index" section of the setup page).
 * Plain ES5 so it runs inline without a build step. Same path rules as
 * `validateRepoPagePaths` in the domain.
 */
import { REPO_KIND_LABELS, REPO_KINDS, type RepoKind } from '../../domain/repo-registry.js';

export interface RepoKindOption {
  readonly id: RepoKind;
  readonly label: string;
}

export function repoKindOptions(): RepoKindOption[] {
  return REPO_KINDS.map((id) => ({ id, label: REPO_KIND_LABELS[id] }));
}

/** CSS for the editable rows. Scoped by the `repo-row` class. */
export const REPO_ROWS_CSS = `
  .repo-row { display: flex; gap: .5rem; align-items: center; margin: .4rem 0; }
  .repo-row select { font: inherit; min-width: 9.5rem; }
  .repo-row input[type="text"] { font: inherit; flex: 1; min-width: 0; padding: .35rem .5rem; }
`;

/**
 * Defines `repoDirKey`, `repoPathProblem`, `addRepoRow`, and `readRepoRows`.
 * Each row is a `.repo-row` with one `select` (kind) and one text input (path).
 */
export const REPO_ROWS_SCRIPT = `
function repoDirKey(raw, caseInsensitive) {
  var value = String(raw).trim().split('\\\\').join('/');
  while (value.length > 1 && value.charAt(value.length - 1) === '/') value = value.slice(0, -1);
  if (caseInsensitive) value = value.toLowerCase();
  return value;
}

function repoPathProblem(rows, caseInsensitive) {
  var seen = {};
  for (var i = 0; i < rows.length; i++) {
    var text = String(rows[i].path);
    if (!text.trim()) continue;
    for (var c = 0; c < text.length; c++) {
      var code = text.charCodeAt(c);
      var ch = text.charAt(c);
      if (code < 32 || code === 127 || ch === '<' || ch === '>' || ch === '"' || ch === '|' || ch === '?' || ch === '*') {
        return 'Path contains a character that is not allowed.';
      }
    }
    var key = repoDirKey(text, caseInsensitive);
    if (seen[key]) return 'That directory is already in the list.';
    seen[key] = true;
  }
  return '';
}

function addRepoRow(container, kinds, kind, pathValue, onChange) {
  var row = document.createElement('div');
  row.className = 'repo-row';
  var select = document.createElement('select');
  select.setAttribute('aria-label', 'Kind');
  var matched = false;
  for (var i = 0; i < kinds.length; i++) {
    var option = document.createElement('option');
    option.value = kinds[i].id;
    option.textContent = kinds[i].label;
    if (kinds[i].id === kind) {
      option.selected = true;
      matched = true;
    }
    select.appendChild(option);
  }
  if (!matched && select.options.length) select.selectedIndex = 0;
  var input = document.createElement('input');
  input.type = 'text';
  input.value = pathValue || '';
  input.placeholder = 'C:\\\\Repo\\\\my-repo';
  input.setAttribute('aria-label', 'Folder path');
  input.spellcheck = false;
  input.autocomplete = 'off';
  var remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'secondary';
  remove.textContent = 'Remove';
  remove.addEventListener('click', function () {
    row.remove();
    if (onChange) onChange();
  });
  row.appendChild(select);
  row.appendChild(input);
  row.appendChild(remove);
  container.appendChild(row);
  return input;
}

function readRepoRows(container) {
  var nodes = container.querySelectorAll('.repo-row');
  var rows = [];
  for (var i = 0; i < nodes.length; i++) {
    rows.push({
      kind: nodes[i].querySelector('select').value,
      path: nodes[i].querySelector('input').value,
    });
  }
  return rows;
}
`;
