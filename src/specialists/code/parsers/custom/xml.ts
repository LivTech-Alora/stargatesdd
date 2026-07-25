import path from 'node:path';
import type { EdgeRecord } from '../../../../domain/types.js';
import type { ParseSourceResult } from '../types.js';

const BODY_MAX = 8000;

function pushEdge(
  edges: EdgeRecord[],
  seen: Set<string>,
  sourcePath: string,
  sourceName: string,
  targetName: string,
  relation: string,
): void {
  if (!targetName) return;
  const key = `${relation}:${targetName}`;
  if (seen.has(key)) return;
  seen.add(key);
  edges.push({ sourcePath, sourceName, targetName, relation });
}

function projBasename(ref: string): string {
  let s = String(ref || '').trim().replace(/\\/g, '/');
  s = s.replace(/\.(csproj|vbproj|fsproj)$/i, '');
  const slash = s.lastIndexOf('/');
  if (slash >= 0) s = s.slice(slash + 1);
  return s;
}

/** Custom XML / project / config parser → dependency graph edges. */
export function parseXml(content: string, filePath: string): ParseSourceResult {
  const file = path.basename(filePath);
  const lower = file.toLowerCase();
  const edges: EdgeRecord[] = [];
  const seen = new Set<string>();

  let name = file;
  let type = 'xml';

  const isProj = /\.(csproj|vbproj|fsproj|props|targets)$/i.test(lower);
  const isPackagesConfig = lower === 'packages.config';
  const isConfig = !isProj && /\.config$/i.test(lower);

  if (isProj) {
    type = 'project';
    name = projBasename(file);
    const pkgRe =
      /<PackageReference\s+[^>]*Include\s*=\s*"([^"]+)"(?:[^>]*Version\s*=\s*"([^"]+)")?/gi;
    let m: RegExpExecArray | null;
    while ((m = pkgRe.exec(content))) {
      pushEdge(edges, seen, filePath, name, m[1]!, 'depends-on-package');
    }
    const projRe = /<ProjectReference\s+[^>]*Include\s*=\s*"([^"]+)"/gi;
    while ((m = projRe.exec(content))) {
      pushEdge(edges, seen, filePath, name, projBasename(m[1]!), 'references-project');
    }
  } else if (isPackagesConfig) {
    type = 'config';
    const re = /<package\s+[^>]*id\s*=\s*"([^"]+)"(?:[^>]*version\s*=\s*"([^"]+)")?/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(content))) {
      pushEdge(edges, seen, filePath, name, m[1]!, 'depends-on-package');
    }
  } else if (isConfig) {
    type = 'config';
  } else {
    const root = content.match(/<([A-Za-z_][\w.:-]*)/);
    if (root?.[1]) name = `${file} (${root[1]})`;
  }

  const lines = content.split(/\r?\n/);
  return {
    languageId: 'xml',
    symbols: [
      {
        name,
        type,
        startLine: 1,
        endLine: Math.max(lines.length, 1),
        body: content.slice(0, BODY_MAX),
        startIndex: 0,
        endIndex: content.length,
      },
    ],
    edges,
  };
}
