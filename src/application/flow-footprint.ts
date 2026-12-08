import fs from 'node:fs';
import Database from 'better-sqlite3';
import { indexDbPath } from '../domain/config.js';
import { resolveUnambiguousDbArtifactId } from '../infrastructure/sqlite/artifact-store.js';
import { repoName as deriveRepoName, resolveRepoPath, toPosix } from '../infrastructure/utils.js';
import { isNinjectWiringFile } from '../plugins/alora/enrichers/ninject.js';
import { ALORA_RELATIONS } from '../plugins/alora/enrichers/relations.js';

export type FlowFootprintLayer = 'ui' | 'entry' | 'domain' | 'sql';

export interface FlowFootprintEntry {
  repo: string;
  path: string;
  symbol: string;
  layer: FlowFootprintLayer;
}

export type EntryEndpointSeed = string | { method?: string; routePath: string };

export interface FlowFootprintOptions {
  /** Maximum logical hops from entry action/controller (default 2, clamped to 1..2). */
  maxHops?: number;
  /** Exclude shared-infrastructure nodes referenced by > maxControllerFanOut distinct controllers (default 25). */
  maxControllerFanOut?: number;
  /** Repository slug override for `repo` (defaults to repoName(repoPath), e.g. "alora-plus"). */
  repoName?: string;
  /** Optional companion StarGate-indexed repositories for SQL/table artifact resolution (e.g. aloradatabase). */
  companionRepos?: string[];
  /** Optional runtime script route paths observed by Playwright (e.g. ["/Scripts/views/js/Scheduler/calendar.js"]). */
  loadedScripts?: string[];
}

interface ArtifactRow {
  id: number;
  name: string;
  type: string;
  source: string;
  path: string;
  body: string;
  metadata: string | null;
}

interface EdgeRow {
  sourceId: number;
  targetId: number | null;
  targetName: string;
  relation: string;
}

interface ParsedSeed {
  verb?: string;
  routePath: string;
  controller: string;
  controllerClass: string;
  action: string;
  controllerAction: string;
}

interface CompanionDbHandle {
  repoSlug: string;
  db: Database.Database;
}

const LAYER_ORDER: Record<FlowFootprintLayer, number> = {
  ui: 0,
  entry: 1,
  domain: 2,
  sql: 3,
};

const TRAVERSED_RELATIONS = new Set<string>([
  ALORA_RELATIONS.callsAction,
  ALORA_RELATIONS.exposesEndpoint,
  ALORA_RELATIONS.dependsOn,
  ALORA_RELATIONS.interfaceBinding,
  ALORA_RELATIONS.callsSqlStrong,
  ALORA_RELATIONS.mapsToTable,
]);

const DEFAULT_MAX_HOPS = 2;
const DEFAULT_MAX_CONTROLLER_FANOUT = 25;

function isWiringPath(filePath: string): boolean {
  const posix = toPosix(filePath);
  return isNinjectWiringFile(posix) || /NinjectWebCommon/i.test(posix);
}

function parseLineRange(metadata: string | null): { startLine: number; endLine: number } | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as { startLine?: unknown; endLine?: unknown };
    if (typeof parsed.startLine === 'number' && typeof parsed.endLine === 'number') {
      return { startLine: parsed.startLine, endLine: parsed.endLine };
    }
  } catch {
    // Ignore malformed metadata JSON
  }
  return null;
}

function normalizeRouteSeed(seed: EntryEndpointSeed): ParsedSeed | null {
  let verb: string | undefined;
  let raw = '';
  if (typeof seed === 'string') {
    raw = seed.trim();
  } else if (seed && typeof seed.routePath === 'string') {
    raw = seed.routePath.trim();
    if (seed.method) verb = seed.method.trim().toUpperCase();
  }
  if (!raw) return null;

  const verbPrefix = raw.match(/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+(.+)$/i);
  if (verbPrefix) {
    verb = verb ?? verbPrefix[1]!.toUpperCase();
    raw = verbPrefix[2]!.trim();
  }

  // Strip scheme/origin/query/hash if an absolute URL was passed.
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      raw = u.pathname || '/';
    } catch {
      return null;
    }
  } else {
    raw = raw.split(/[?#]/, 1)[0] ?? raw;
  }

  // Support "Controller.Action" or "ControllerClass.Action" shorthand.
  if (!raw.startsWith('/') && raw.includes('.')) {
    const parts = raw.split('.').filter(Boolean);
    if (parts.length >= 2) {
      const rawController = parts[parts.length - 2]!;
      const action = parts[parts.length - 1]!;
      const controller = rawController.replace(/Controller$/i, '');
      const controllerClass = `${controller}Controller`;
      const routePath = `/${controller}/${action}`;
      return {
        verb,
        routePath,
        controller,
        controllerClass,
        action,
        controllerAction: `${controller}.${action}`,
      };
    }
  }

  const normalizedRoute = raw.startsWith('/') ? raw : `/${raw}`;
  const segments = normalizedRoute.split('/').filter(Boolean);
  if (segments.length < 2) return null;

  const rawController = segments[segments.length - 2]!;
  const action = segments[segments.length - 1]!;
  const controller = rawController.replace(/Controller$/i, '');
  const controllerClass = `${controller}Controller`;

  return {
    verb,
    routePath: normalizedRoute,
    controller,
    controllerClass,
    action,
    controllerAction: `${controller}.${action}`,
  };
}

function extractControllerFromActionTarget(targetName: string): string | null {
  const trimmed = targetName.trim();
  if (!trimmed) return null;
  if (trimmed.includes('.')) {
    const ctrl = trimmed.split('.')[0]!.replace(/Controller$/i, '').toLowerCase();
    return ctrl || null;
  }
  if (trimmed.startsWith('/')) {
    const segs = trimmed.split('/').filter(Boolean);
    if (segs.length >= 2) {
      return segs[segs.length - 2]!.replace(/Controller$/i, '').toLowerCase();
    }
  }
  return null;
}

function deriveControllerKey(
  artifact: ArtifactRow,
  endpointFiles: ReadonlySet<string>,
): string | null {
  if (artifact.source !== 'code') return null;
  if (artifact.type === 'class' && /Controller$/i.test(artifact.name)) {
    return artifact.name.replace(/Controller$/i, '').toLowerCase();
  }
  const posix = toPosix(artifact.path);
  const pathMatch =
    posix.match(/(?:^|\/)Controllers\/([^/]+)\.(?:cs|vb)$/i) ??
    posix.match(/(?:^|\/)([^/]+Controller)\.(?:cs|vb)$/i);
  if (pathMatch) {
    return pathMatch[1]!.replace(/Controller$/i, '').toLowerCase();
  }
  if (endpointFiles.has(posix.toLowerCase())) {
    const base = posix.split('/').pop() ?? posix;
    return base.replace(/\.(?:cs|vb)$/i, '').replace(/Controller$/i, '').toLowerCase();
  }
  return null;
}

function findUnambiguousDbArtifactReadOnly(
  db: Database.Database,
  name: string,
  preferTable = false,
): { id: number; name: string; type: string; path: string } | null {
  if (!name) return null;
  const rows = db
    .prepare(
      `SELECT id, name, type, path FROM artifacts
       WHERE source = 'db' AND name = ? COLLATE NOCASE`,
    )
    .all(name) as Array<{ id: number; name: string; type: string; path: string }>;
  if (rows.length === 0) return null;
  if (preferTable) {
    const tables = rows.filter((r) => r.type === 'table');
    if (tables.length === 1) return tables[0]!;
  }
  const id = resolveUnambiguousDbArtifactId(rows);
  if (id == null) return null;
  return rows.find((r) => r.id === id) ?? null;
}

function normalizeScriptSuffix(rawScript: string): string | null {
  let s = rawScript.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    try {
      s = new URL(s).pathname;
    } catch {
      return null;
    }
  }
  s = s.split(/[?#]/, 1)[0] ?? s;
  s = toPosix(s).replace(/^\/+/, '').toLowerCase();
  return s || null;
}

/**
 * Read-only StarGate footprint extractor (`STU-027`).
 *
 * Traverses indexed Alora graph `edges` (`calls-action`, `exposes-endpoint`,
 * `depends-on`, `interface-binding`, `calls-sql-strong`, `maps-to-table`) up to
 * hop 2 starting from observed runtime or static entry endpoints, while
 * excluding shared infrastructure referenced by > `maxControllerFanOut` (25)
 * distinct controllers. Never opens or writes `.StarGate-SDD/` if missing.
 */
export function exportFlowFootprint(
  repoPath: string,
  entryEndpoints: ReadonlyArray<EntryEndpointSeed>,
  options: FlowFootprintOptions = {},
): FlowFootprintEntry[] {
  if (!repoPath || !entryEndpoints || entryEndpoints.length === 0) {
    return [];
  }

  const root = resolveRepoPath(repoPath);
  const dbFile = indexDbPath(root);
  if (!fs.existsSync(dbFile)) {
    return [];
  }

  const seeds = entryEndpoints
    .map(normalizeRouteSeed)
    .filter((s): s is ParsedSeed => s !== null);
  if (seeds.length === 0) {
    return [];
  }

  const maxHops = Math.min(2, Math.max(1, Math.trunc(options.maxHops ?? DEFAULT_MAX_HOPS)));
  const maxFanOut = Math.max(
    1,
    Math.trunc(options.maxControllerFanOut ?? DEFAULT_MAX_CONTROLLER_FANOUT),
  );
  const repoSlug = options.repoName?.trim() || deriveRepoName(root);

  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  const companions: CompanionDbHandle[] = [];

  try {
    for (const compPath of options.companionRepos ?? []) {
      const compRoot = resolveRepoPath(compPath);
      if (compRoot.toLowerCase() === root.toLowerCase()) continue;
      const compDbFile = indexDbPath(compRoot);
      if (!fs.existsSync(compDbFile)) continue;
      companions.push({
        repoSlug: deriveRepoName(compRoot),
        db: new Database(compDbFile, { readonly: true, fileMustExist: true }),
      });
    }

    const artifacts = db
      .prepare('SELECT id, name, type, source, path, body, metadata FROM artifacts')
      .all() as ArtifactRow[];

    if (artifacts.length === 0) {
      return [];
    }

    const artifactById = new Map<number, ArtifactRow>();
    const codeByLowerName = new Map<string, ArtifactRow[]>();
    const codeByPath = new Map<string, ArtifactRow[]>();
    const endpointsByLowerName = new Map<string, ArtifactRow[]>();
    const endpointFiles = new Set<string>();

    for (const art of artifacts) {
      artifactById.set(art.id, art);
      const posixPath = toPosix(art.path);
      if (art.source === 'code') {
        const nameKey = art.name.toLowerCase();
        const byName = codeByLowerName.get(nameKey);
        if (byName) byName.push(art);
        else codeByLowerName.set(nameKey, [art]);

        const pathKey = posixPath.toLowerCase();
        const byPath = codeByPath.get(pathKey);
        if (byPath) byPath.push(art);
        else codeByPath.set(pathKey, [art]);

        if (art.type === 'endpoint') {
          endpointFiles.add(pathKey);
          const epList = endpointsByLowerName.get(nameKey);
          if (epList) epList.push(art);
          else endpointsByLowerName.set(nameKey, [art]);
        }
      }
    }

    const relationList = [...TRAVERSED_RELATIONS].map(() => '?').join(', ');
    const allEdges = db
      .prepare(
        `SELECT source_id as sourceId, target_id as targetId, target_name as targetName, relation
         FROM edges
         WHERE relation IN (${relationList})`,
      )
      .all(...TRAVERSED_RELATIONS) as EdgeRow[];

    const outgoingBySourceId = new Map<number, EdgeRow[]>();
    const inboundByTargetId = new Map<number, EdgeRow[]>();
    const inboundByTargetName = new Map<string, EdgeRow[]>();

    for (const edge of allEdges) {
      const outList = outgoingBySourceId.get(edge.sourceId);
      if (outList) outList.push(edge);
      else outgoingBySourceId.set(edge.sourceId, [edge]);

      if (edge.targetId != null) {
        const inId = inboundByTargetId.get(edge.targetId);
        if (inId) inId.push(edge);
        else inboundByTargetId.set(edge.targetId, [edge]);
      }

      const tNameKey = edge.targetName.toLowerCase();
      const inName = inboundByTargetName.get(tNameKey);
      if (inName) inName.push(edge);
      else inboundByTargetName.set(tNameKey, [edge]);

      if (edge.relation === ALORA_RELATIONS.exposesEndpoint) {
        const src = artifactById.get(edge.sourceId);
        if (src) endpointFiles.add(toPosix(src.path).toLowerCase());
      }
    }

    // 1. Compute controller fan-out per target id/name and propagate through interface-binding.
    const controllersByTargetId = new Map<number, Set<string>>();
    const controllersByTargetName = new Map<string, Set<string>>();
    const jsCalledControllersBySourceId = new Map<number, Set<string>>();

    const addControllerHit = (
      targetId: number | null,
      targetName: string,
      controllerKey: string,
    ): boolean => {
      let changed = false;
      if (targetId != null) {
        let set = controllersByTargetId.get(targetId);
        if (!set) {
          set = new Set();
          controllersByTargetId.set(targetId, set);
        }
        if (!set.has(controllerKey)) {
          set.add(controllerKey);
          changed = true;
        }
      }
      const key = targetName.toLowerCase();
      let nameSet = controllersByTargetName.get(key);
      if (!nameSet) {
        nameSet = new Set();
        controllersByTargetName.set(key, nameSet);
      }
      if (!nameSet.has(controllerKey)) {
        nameSet.add(controllerKey);
        changed = true;
      }
      return changed;
    };

    for (const edge of allEdges) {
      const src = artifactById.get(edge.sourceId);
      if (!src) continue;

      if (edge.relation === ALORA_RELATIONS.callsAction) {
        const targetArt = edge.targetId != null ? artifactById.get(edge.targetId) : undefined;
        const targetCtrl =
          (targetArt ? deriveControllerKey(targetArt, endpointFiles) : null) ??
          extractControllerFromActionTarget(edge.targetName);
        if (targetCtrl) {
          let jsSet = jsCalledControllersBySourceId.get(src.id);
          if (!jsSet) {
            jsSet = new Set();
            jsCalledControllersBySourceId.set(src.id, jsSet);
          }
          jsSet.add(targetCtrl);
        }
        continue;
      }

      if (edge.relation === ALORA_RELATIONS.interfaceBinding) {
        continue;
      }

      const srcController = deriveControllerKey(src, endpointFiles);
      if (srcController) {
        addControllerHit(edge.targetId, edge.targetName, srcController);
      }
    }

    // Propagate controller fan-out across Ninject interface-binding edges (IFoo -> Foo).
    const bindingEdges = allEdges.filter((e) => e.relation === ALORA_RELATIONS.interfaceBinding);
    let propagated = true;
    let passCount = 0;
    while (propagated && passCount < 4) {
      propagated = false;
      passCount += 1;
      for (const edge of bindingEdges) {
        const src = artifactById.get(edge.sourceId);
        if (!src) continue;
        const fromId = controllersByTargetId.get(src.id);
        const fromName = controllersByTargetName.get(src.name.toLowerCase());
        if (fromId) {
          for (const ctrl of fromId) {
            if (addControllerHit(edge.targetId, edge.targetName, ctrl)) propagated = true;
          }
        }
        if (fromName) {
          for (const ctrl of fromName) {
            if (addControllerHit(edge.targetId, edge.targetName, ctrl)) propagated = true;
          }
        }
      }
    }

    const isSharedInfraNode = (targetId: number | null | undefined, targetName?: string): boolean => {
      if (targetId != null) {
        const idSet = controllersByTargetId.get(targetId);
        if (idSet && idSet.size > maxFanOut) return true;
      }
      if (targetName) {
        const nameSet = controllersByTargetName.get(targetName.toLowerCase());
        if (nameSet && nameSet.size > maxFanOut) return true;
      }
      return false;
    };

    const isSharedJsCaller = (artifactId: number): boolean => {
      const set = jsCalledControllersBySourceId.get(artifactId);
      return Boolean(set && set.size > maxFanOut);
    };

    // 2. Helper lookups for symbol containment, bindings, and SQL resolution.
    const footprintMap = new Map<string, FlowFootprintEntry>();
    const addFootprint = (entry: FlowFootprintEntry): void => {
      const normalizedPath = toPosix(entry.path);
      const key = `${entry.layer}\0${entry.repo}\0${normalizedPath}\0${entry.symbol}`;
      if (!footprintMap.has(key)) {
        footprintMap.set(key, {
          repo: entry.repo,
          path: normalizedPath,
          symbol: entry.symbol,
          layer: entry.layer,
        });
      }
    };

    const resolveCodeCandidates = (targetId: number | null, targetName: string): ArtifactRow[] => {
      const results: ArtifactRow[] = [];
      const seen = new Set<number>();
      if (targetId != null) {
        const exact = artifactById.get(targetId);
        if (exact && exact.source === 'code' && exact.type !== 'binding' && !isWiringPath(exact.path)) {
          seen.add(exact.id);
          results.push(exact);
        }
      }
      const byName = codeByLowerName.get(targetName.toLowerCase()) ?? [];
      for (const cand of byName) {
        if (seen.has(cand.id)) continue;
        if (cand.type === 'binding' || isWiringPath(cand.path)) continue;
        seen.add(cand.id);
        results.push(cand);
      }
      if (results.length <= 1) return results;
      const nonInterfaces = results.filter((c) => c.type !== 'interface');
      return nonInterfaces.length > 0 ? nonInterfaces : results;
    };

    const resolveInterfaceBindings = (ifaceId: number | null, ifaceName: string): ArtifactRow[] => {
      const out: ArtifactRow[] = [];
      const seen = new Set<number>();
      const bindingSources = (codeByLowerName.get(ifaceName.toLowerCase()) ?? []).filter(
        (a) => a.type === 'binding' || a.type === 'interface' || a.id === ifaceId,
      );
      if (ifaceId != null) {
        const direct = artifactById.get(ifaceId);
        if (direct && !bindingSources.some((b) => b.id === direct.id)) {
          bindingSources.push(direct);
        }
      }

      for (const src of bindingSources) {
        for (const edge of outgoingBySourceId.get(src.id) ?? []) {
          if (edge.relation !== ALORA_RELATIONS.interfaceBinding) continue;
          if (isSharedInfraNode(edge.targetId, edge.targetName)) continue;
          for (const impl of resolveCodeCandidates(edge.targetId, edge.targetName)) {
            if (seen.has(impl.id)) continue;
            seen.add(impl.id);
            out.push(impl);
          }
        }
      }
      return out;
    };

    const resolveEnclosingControllerClass = (
      method: ArtifactRow,
      preferredClassName: string,
    ): ArtifactRow | null => {
      const sameFile = (codeByPath.get(toPosix(method.path).toLowerCase()) ?? []).filter(
        (a) => a.type === 'class',
      );
      if (sameFile.length === 0) return null;

      const methodRange = parseLineRange(method.metadata);
      if (methodRange) {
        const containing = sameFile.filter((cls) => {
          const r = parseLineRange(cls.metadata);
          return r != null && r.startLine <= methodRange.startLine && methodRange.endLine <= r.endLine;
        });
        if (containing.length === 1) return containing[0]!;
        if (containing.length > 1) {
          const matched = containing.find(
            (c) => c.name.toLowerCase() === preferredClassName.toLowerCase(),
          );
          if (matched) return matched;
        }
      }

      const byName = sameFile.find((c) => c.name.toLowerCase() === preferredClassName.toLowerCase());
      if (byName) return byName;

      const controllers = sameFile.filter((c) => /Controller$/i.test(c.name));
      return controllers.length === 1 ? controllers[0]! : sameFile[0]!;
    };

    const resolveDomainClassMembers = (domainClass: ArtifactRow): ArtifactRow[] => {
      if (domainClass.type !== 'class') return [];
      const sameFile = (codeByPath.get(toPosix(domainClass.path).toLowerCase()) ?? []).filter(
        (a) => a.type === 'method' || a.type === 'function',
      );
      if (sameFile.length === 0) return [];

      const classRange = parseLineRange(domainClass.metadata);
      if (classRange) {
        return sameFile.filter((m) => {
          const r = parseLineRange(m.metadata);
          return r != null && classRange.startLine <= r.startLine && r.endLine <= classRange.endLine;
        });
      }

      const classesInFile = (codeByPath.get(toPosix(domainClass.path).toLowerCase()) ?? []).filter(
        (a) => a.type === 'class',
      );
      if (classesInFile.length <= 1) {
        return sameFile;
      }
      return [];
    };

    const resolveSqlTarget = (
      targetId: number | null,
      targetName: string,
      preferTable: boolean,
    ): { repo: string; path: string; symbol: string } => {
      if (targetId != null) {
        const localArt = artifactById.get(targetId);
        if (localArt && localArt.source === 'db') {
          return {
            repo: repoSlug,
            path: toPosix(localArt.path),
            symbol: localArt.name,
          };
        }
      }

      const localDb = findUnambiguousDbArtifactReadOnly(db, targetName, preferTable);
      if (localDb) {
        return {
          repo: repoSlug,
          path: toPosix(localDb.path),
          symbol: localDb.name,
        };
      }

      for (const comp of companions) {
        const compDb = findUnambiguousDbArtifactReadOnly(comp.db, targetName, preferTable);
        if (compDb) {
          return {
            repo: comp.repoSlug,
            path: toPosix(compDb.path),
            symbol: compDb.name,
          };
        }
      }

      return {
        repo: companions[0]?.repoSlug ?? repoSlug,
        path: `sql/${targetName}.sql`,
        symbol: targetName,
      };
    };

    // 3. Hop 0 — Resolve Entry actions + UI callers + optional loadedScripts.
    const hop1Sources: ArtifactRow[] = [];
    const seenHop1SourceIds = new Set<number>();
    const addHop1Source = (art: ArtifactRow): void => {
      if (seenHop1SourceIds.has(art.id)) return;
      seenHop1SourceIds.add(art.id);
      hop1Sources.push(art);
    };

    for (const seed of seeds) {
      const endpointMatches: ArtifactRow[] = [];
      const exactRouteHits = endpointsByLowerName.get(seed.routePath.toLowerCase()) ?? [];
      endpointMatches.push(...exactRouteHits);

      if (endpointMatches.length === 0) {
        for (const art of artifacts) {
          if (art.source !== 'code' || art.type !== 'endpoint') continue;
          if (art.body.toLowerCase().includes(seed.controllerAction.toLowerCase())) {
            endpointMatches.push(art);
          }
        }
      }

      const filteredEndpoints =
        seed.verb && endpointMatches.length > 1
          ? (() => {
              const verbPrefix = `${seed.verb.toLowerCase()} `;
              const verbHits = endpointMatches.filter((ep) =>
                ep.body.toLowerCase().startsWith(verbPrefix),
              );
              return verbHits.length > 0 ? verbHits : endpointMatches;
            })()
          : endpointMatches;

      const entryMethods: ArtifactRow[] = [];
      const seenEntryMethodIds = new Set<number>();
      const pushEntryMethod = (art: ArtifactRow): void => {
        if (seenEntryMethodIds.has(art.id)) return;
        if (isSharedInfraNode(art.id, art.name)) return;
        seenEntryMethodIds.add(art.id);
        entryMethods.push(art);
      };

      const entryTargetIds = new Set<number>();
      for (const ep of filteredEndpoints) {
        entryTargetIds.add(ep.id);
        const inbound = [
          ...(inboundByTargetId.get(ep.id) ?? []),
          ...(inboundByTargetName.get(ep.name.toLowerCase()) ?? []).filter(
            (e) => e.targetId == null,
          ),
        ];
        for (const edge of inbound) {
          if (edge.relation !== ALORA_RELATIONS.exposesEndpoint) continue;
          const caller = artifactById.get(edge.sourceId);
          if (caller && caller.source === 'code' && caller.type !== 'endpoint') {
            pushEntryMethod(caller);
          }
        }
      }

      // Fallback to controller class + action name if no endpoint artifact was found.
      if (entryMethods.length === 0) {
        const actionMatches = codeByLowerName.get(seed.action.toLowerCase()) ?? [];
        for (const cand of actionMatches) {
          if (cand.type !== 'method' && cand.type !== 'function') continue;
          const posix = toPosix(cand.path).toLowerCase();
          if (
            posix.endsWith(`/${seed.controllerClass.toLowerCase()}.cs`) ||
            posix.endsWith(`/${seed.controllerClass.toLowerCase()}.vb`) ||
            posix === `${seed.controllerClass.toLowerCase()}.cs` ||
            posix === `${seed.controllerClass.toLowerCase()}.vb`
          ) {
            pushEntryMethod(cand);
          }
        }
      }

      for (const method of entryMethods) {
        entryTargetIds.add(method.id);
        addFootprint({
          repo: repoSlug,
          path: toPosix(method.path),
          symbol: method.name,
          layer: 'entry',
        });
        addHop1Source(method);

        const controllerCls = resolveEnclosingControllerClass(method, seed.controllerClass);
        if (controllerCls && !isSharedInfraNode(controllerCls.id, controllerCls.name)) {
          addHop1Source(controllerCls);
        }
      }

      // UI callers (`calls-action` targeting Controller.Action or /Controller/Action or endpoint id).
      const uiEdgeCandidates: EdgeRow[] = [
        ...(inboundByTargetName.get(seed.controllerAction.toLowerCase()) ?? []),
        ...(inboundByTargetName.get(seed.routePath.toLowerCase()) ?? []),
      ];
      for (const id of entryTargetIds) {
        uiEdgeCandidates.push(...(inboundByTargetId.get(id) ?? []));
      }

      const seenUiEdgeSources = new Set<number>();
      for (const edge of uiEdgeCandidates) {
        if (edge.relation !== ALORA_RELATIONS.callsAction) continue;
        if (seenUiEdgeSources.has(edge.sourceId)) continue;
        seenUiEdgeSources.add(edge.sourceId);
        const caller = artifactById.get(edge.sourceId);
        if (!caller || caller.source !== 'code' || caller.type === 'binding') continue;
        if (isWiringPath(caller.path)) continue;
        if (isSharedJsCaller(caller.id) || isSharedInfraNode(caller.id, caller.name)) continue;

        addFootprint({
          repo: repoSlug,
          path: toPosix(caller.path),
          symbol: caller.name,
          layer: 'ui',
        });
      }
    }

    // Optional runtime loaded scripts observed by Playwright.
    for (const rawScript of options.loadedScripts ?? []) {
      const suffix = normalizeScriptSuffix(rawScript);
      if (!suffix) continue;
      for (const [pathKey, fileArtifacts] of codeByPath.entries()) {
        if (pathKey !== suffix && !pathKey.endsWith(`/${suffix}`)) continue;
        const primary =
          fileArtifacts.find((a) => a.type === 'function' || a.type === 'method') ??
          fileArtifacts.find((a) => a.type === 'class') ??
          fileArtifacts[0];
        if (!primary) continue;
        if (isSharedJsCaller(primary.id) || isSharedInfraNode(primary.id, primary.name)) continue;
        addFootprint({
          repo: repoSlug,
          path: toPosix(primary.path),
          symbol: primary.name,
          layer: 'ui',
        });
      }
    }

    // 4. Hop 1..maxHops traversal (`depends-on`, `interface-binding`, `calls-sql-strong`, `maps-to-table`).
    const visitedDomainIds = new Set<number>();
    let currentSources: ArtifactRow[] = hop1Sources;

    for (let hop = 1; hop <= maxHops && currentSources.length > 0; hop += 1) {
      const nextFrontier: ArtifactRow[] = [];
      const nextFrontierIds = new Set<number>();

      const enqueueDomain = (art: ArtifactRow): void => {
        if (visitedDomainIds.has(art.id) || nextFrontierIds.has(art.id)) return;
        nextFrontierIds.add(art.id);
        nextFrontier.push(art);
      };

      for (const src of currentSources) {
        const edges = outgoingBySourceId.get(src.id) ?? [];
        for (const edge of edges) {
          if (edge.relation === ALORA_RELATIONS.callsSqlStrong) {
            if (isSharedInfraNode(edge.targetId, edge.targetName)) continue;
            const sqlHit = resolveSqlTarget(edge.targetId, edge.targetName, false);
            addFootprint({
              repo: sqlHit.repo,
              path: sqlHit.path,
              symbol: sqlHit.symbol,
              layer: 'sql',
            });
            if (hop >= 2 && (src.type === 'method' || src.type === 'function')) {
              addFootprint({
                repo: repoSlug,
                path: toPosix(src.path),
                symbol: src.name,
                layer: 'domain',
              });
            }
            continue;
          }

          if (edge.relation === ALORA_RELATIONS.mapsToTable) {
            if (isSharedInfraNode(edge.targetId, edge.targetName)) continue;
            const tableHit = resolveSqlTarget(edge.targetId, edge.targetName, true);
            addFootprint({
              repo: tableHit.repo,
              path: tableHit.path,
              symbol: tableHit.symbol,
              layer: 'sql',
            });
            continue;
          }

          if (
            edge.relation === ALORA_RELATIONS.dependsOn ||
            edge.relation === ALORA_RELATIONS.interfaceBinding
          ) {
            if (isSharedInfraNode(edge.targetId, edge.targetName)) continue;

            const boundImpls =
              edge.relation === ALORA_RELATIONS.dependsOn
                ? resolveInterfaceBindings(edge.targetId, edge.targetName)
                : [];

            const targets =
              boundImpls.length > 0
                ? boundImpls
                : resolveCodeCandidates(edge.targetId, edge.targetName);

            for (const target of targets) {
              if (isSharedInfraNode(target.id, target.name)) continue;
              addFootprint({
                repo: repoSlug,
                path: toPosix(target.path),
                symbol: target.name,
                layer: 'domain',
              });
              // Entity -> SQL table mapping is a 1:1 schema binding (does not consume an extra code hop).
              for (const tEdge of outgoingBySourceId.get(target.id) ?? []) {
                if (tEdge.relation !== ALORA_RELATIONS.mapsToTable) continue;
                if (isSharedInfraNode(tEdge.targetId, tEdge.targetName)) continue;
                const tableHit = resolveSqlTarget(tEdge.targetId, tEdge.targetName, true);
                addFootprint({
                  repo: tableHit.repo,
                  path: tableHit.path,
                  symbol: tableHit.symbol,
                  layer: 'sql',
                });
              }
              enqueueDomain(target);
            }
          }
        }
      }

      if (hop >= maxHops) break;

      const expandedNextSources: ArtifactRow[] = [];
      const expandedSeen = new Set<number>();
      for (const dom of nextFrontier) {
        visitedDomainIds.add(dom.id);
        if (!expandedSeen.has(dom.id)) {
          expandedSeen.add(dom.id);
          expandedNextSources.push(dom);
        }
        for (const member of resolveDomainClassMembers(dom)) {
          if (isSharedInfraNode(member.id, member.name)) continue;
          if (!expandedSeen.has(member.id)) {
            expandedSeen.add(member.id);
            expandedNextSources.push(member);
          }
        }
      }
      currentSources = expandedNextSources;
    }

    return [...footprintMap.values()].sort((a, b) => {
      const layerDiff = LAYER_ORDER[a.layer] - LAYER_ORDER[b.layer];
      if (layerDiff !== 0) return layerDiff;
      const repoDiff = a.repo.localeCompare(b.repo);
      if (repoDiff !== 0) return repoDiff;
      const pathDiff = a.path.localeCompare(b.path);
      if (pathDiff !== 0) return pathDiff;
      return a.symbol.localeCompare(b.symbol);
    });
  } finally {
    db.close();
    for (const comp of companions) {
      comp.db.close();
    }
  }
}
