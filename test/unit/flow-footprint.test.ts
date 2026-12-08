import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exportFlowFootprint } from '../../src/application/flow-footprint.js';
import { indexDirForRepo } from '../../src/domain/config.js';
import type { ArtifactRecord, EdgeRecord } from '../../src/domain/types.js';
import { SqliteArtifactStore } from '../../src/infrastructure/sqlite/artifact-store.js';
import { ALORA_RELATIONS } from '../../src/plugins/alora/enrichers/relations.js';
import { tempDir } from '../helpers.js';

const createdDirs: string[] = [];

function trackTempDir(prefix: string): string {
  const dir = tempDir(prefix);
  createdDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (createdDirs.length > 0) {
    const dir = createdDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function codeArt(
  name: string,
  relPath: string,
  type: string,
  hash: string,
  opts: { body?: string; startLine?: number; endLine?: number } = {},
): ArtifactRecord {
  return {
    name,
    type,
    source: 'code',
    path: relPath,
    body: opts.body ?? `${type} ${name}`,
    contentHash: hash,
    ...(opts.startLine != null && opts.endLine != null
      ? { metadata: { startLine: opts.startLine, endLine: opts.endLine } }
      : {}),
  };
}

function dbArt(name: string, relPath: string, type: 'table' | 'procedure', hash: string): ArtifactRecord {
  return {
    name,
    type,
    source: 'db',
    path: relPath,
    body: `CREATE ${type.toUpperCase()} ${name}`,
    contentHash: hash,
  };
}

function edge(
  sourcePath: string,
  sourceName: string,
  targetName: string,
  relation: string,
  targetPath?: string,
): EdgeRecord {
  return { sourcePath, sourceName, targetName, relation, ...(targetPath ? { targetPath } : {}) };
}

describe('STU-027: exportFlowFootprint', () => {
  it('resolves hop-2 Ninject -> Service -> PRC_* and maps-to-table with symbol isolation', () => {
    const store = new SqliteArtifactStore();
    const codeRepo = trackTempDir('sg-footprint-code-');
    const dbRepo = trackTempDir('sg-footprint-db-');
    store.open(codeRepo);
    store.open(dbRepo);

    const controllerPath = 'AloraWebApp.WebUI/Controllers/SchedulerController.cs';
    const jsPath = 'AloraWebApp.WebUI/Scripts/views/js/Scheduler/calendar.js';
    const ifacePath = 'AloraWebApp.WebUI/Services/IVisitSplitService.cs';
    const svcPath = 'AloraWebApp.WebUI/Services/VisitSplitService.cs';
    const entityPath = 'AloraWebApp.WebUI/Domain/Entities/Visit.cs';
    const ninjectPath = 'AloraWebApp.WebUI/App_Start/NinjectWebCommon.cs';

    store.writeBatch(codeRepo, {
      artifacts: [
        codeArt('saveVisit', jsPath, 'function', 'h-js'),
        codeArt('SchedulerController', controllerPath, 'class', 'h-ctrl', {
          startLine: 1,
          endLine: 80,
        }),
        codeArt('CreateVisit', controllerPath, 'method', 'h-create', {
          startLine: 10,
          endLine: 30,
        }),
        codeArt('/Scheduler/CreateVisit', controllerPath, 'endpoint', 'h-ep-create', {
          body: 'POST /Scheduler/CreateVisit\nScheduler.CreateVisit',
          startLine: 10,
          endLine: 30,
        }),
        codeArt('DeleteVisit', controllerPath, 'method', 'h-delete', {
          startLine: 40,
          endLine: 60,
        }),
        codeArt('/Scheduler/DeleteVisit', controllerPath, 'endpoint', 'h-ep-delete', {
          body: 'POST /Scheduler/DeleteVisit\nScheduler.DeleteVisit',
          startLine: 40,
          endLine: 60,
        }),
        // Both interface and Ninject binding share the same name -> depends-on target_id stays NULL.
        codeArt('IVisitSplitService', ifacePath, 'interface', 'h-iface'),
        codeArt('IVisitSplitService', ninjectPath, 'binding', 'h-bind'),
        codeArt('VisitSplitService', svcPath, 'class', 'h-svc', { startLine: 1, endLine: 50 }),
        codeArt('SplitVisit', svcPath, 'method', 'h-svc-m', { startLine: 12, endLine: 40 }),
        codeArt('Visit', entityPath, 'class', 'h-ent', { startLine: 1, endLine: 30 }),
      ],
      edges: [
        edge(jsPath, 'saveVisit', 'Scheduler.CreateVisit', ALORA_RELATIONS.callsAction),
        edge(controllerPath, 'CreateVisit', '/Scheduler/CreateVisit', ALORA_RELATIONS.exposesEndpoint),
        edge(controllerPath, 'DeleteVisit', '/Scheduler/DeleteVisit', ALORA_RELATIONS.exposesEndpoint),
        edge(controllerPath, 'DeleteVisit', 'PRC_SCHED_DeleteVisit', ALORA_RELATIONS.callsSqlStrong),
        edge(controllerPath, 'SchedulerController', 'IVisitSplitService', ALORA_RELATIONS.dependsOn),
        edge(ninjectPath, 'IVisitSplitService', 'VisitSplitService', ALORA_RELATIONS.interfaceBinding),
        edge(svcPath, 'SplitVisit', 'PRC_SCHED_InsertVisit', ALORA_RELATIONS.callsSqlStrong),
        edge(svcPath, 'VisitSplitService', 'Visit', ALORA_RELATIONS.dependsOn, entityPath),
        edge(entityPath, 'Visit', 'Visit', ALORA_RELATIONS.mapsToTable),
      ],
    });

    store.writeBatch(dbRepo, {
      artifacts: [
        dbArt('PRC_SCHED_InsertVisit', 'dbo/Stored Procedures/PRC_SCHED_InsertVisit.sql', 'procedure', 'h-prc'),
        dbArt('PRC_SCHED_DeleteVisit', 'dbo/Stored Procedures/PRC_SCHED_DeleteVisit.sql', 'procedure', 'h-del-prc'),
        dbArt('Visit', 'dbo/Tables/Visit.sql', 'table', 'h-tbl'),
      ],
      edges: [],
    });

    store.close(codeRepo);
    store.close(dbRepo);

    const footprint = exportFlowFootprint(codeRepo, ['POST /Scheduler/CreateVisit'], {
      repoName: 'alora-plus',
      companionRepos: [dbRepo],
      loadedScripts: ['/Scripts/views/js/Scheduler/calendar.js'],
    });

    const dbSlug = path.basename(dbRepo);
    expect(footprint).toEqual(
      expect.arrayContaining([
        { repo: 'alora-plus', path: jsPath, symbol: 'saveVisit', layer: 'ui' },
        { repo: 'alora-plus', path: controllerPath, symbol: 'CreateVisit', layer: 'entry' },
        { repo: 'alora-plus', path: svcPath, symbol: 'VisitSplitService', layer: 'domain' },
        { repo: 'alora-plus', path: svcPath, symbol: 'SplitVisit', layer: 'domain' },
        { repo: 'alora-plus', path: entityPath, symbol: 'Visit', layer: 'domain' },
        {
          repo: dbSlug,
          path: 'dbo/Stored Procedures/PRC_SCHED_InsertVisit.sql',
          symbol: 'PRC_SCHED_InsertVisit',
          layer: 'sql',
        },
        { repo: dbSlug, path: 'dbo/Tables/Visit.sql', symbol: 'Visit', layer: 'sql' },
      ]),
    );

    // Sibling action and its SQL procedure must be excluded (symbol-level granularity).
    expect(footprint.some((e) => e.symbol === 'DeleteVisit')).toBe(false);
    expect(footprint.some((e) => e.symbol === 'PRC_SCHED_DeleteVisit')).toBe(false);
    // Ninject wiring files and bindings must never appear in the footprint.
    expect(footprint.some((e) => e.path.includes('NinjectWebCommon'))).toBe(false);
  });

  it('excludes shared infrastructure with controller fan-out > 25 while preserving <= 25', () => {
    const store = new SqliteArtifactStore();
    const codeRepo = trackTempDir('sg-footprint-fanout-');
    store.open(codeRepo);

    const artifacts: ArtifactRecord[] = [
      codeArt('ISessionHelper', 'Services/ISessionHelper.cs', 'interface', 'h-ish'),
      codeArt('ISessionHelper', 'App_Start/NinjectWebCommon.cs', 'binding', 'h-bind-sh'),
      codeArt('SessionHelper', 'Services/SessionHelper.cs', 'class', 'h-sh', {
        startLine: 1,
        endLine: 40,
      }),
      codeArt('LoadSession', 'Services/SessionHelper.cs', 'method', 'h-sh-m', {
        startLine: 5,
        endLine: 30,
      }),
      codeArt('IFeatureService', 'Services/IFeatureService.cs', 'interface', 'h-ifs'),
      codeArt('IFeatureService', 'App_Start/NinjectWebCommon.cs', 'binding', 'h-bind-fs'),
      codeArt('FeatureService', 'Services/FeatureService.cs', 'class', 'h-fs', {
        startLine: 1,
        endLine: 40,
      }),
      codeArt('RunFeature', 'Services/FeatureService.cs', 'method', 'h-fs-m', {
        startLine: 5,
        endLine: 30,
      }),
      codeArt('globalNavHelper', 'Scripts/shared/global-nav.js', 'function', 'h-gnav'),
      codeArt('featureView', 'Scripts/views/feature.js', 'function', 'h-fview'),
    ];

    const edges: EdgeRecord[] = [
      edge('App_Start/NinjectWebCommon.cs', 'ISessionHelper', 'SessionHelper', ALORA_RELATIONS.interfaceBinding),
      edge('App_Start/NinjectWebCommon.cs', 'IFeatureService', 'FeatureService', ALORA_RELATIONS.interfaceBinding),
      edge('Services/SessionHelper.cs', 'LoadSession', 'PRC_SYS_LoadSession', ALORA_RELATIONS.callsSqlStrong),
      edge('Services/FeatureService.cs', 'RunFeature', 'PRC_FEAT_Save', ALORA_RELATIONS.callsSqlStrong),
    ];

    // Seed 26 distinct controllers depending on ISessionHelper and called by globalNavHelper.
    for (let i = 1; i <= 26; i += 1) {
      const num = String(i).padStart(2, '0');
      const ctrlName = `Ctrl${num}Controller`;
      const ctrlPath = `Controllers/${ctrlName}.cs`;
      artifacts.push(
        codeArt(ctrlName, ctrlPath, 'class', `h-c-${num}`, { startLine: 1, endLine: 40 }),
        codeArt('Index', ctrlPath, 'method', `h-m-${num}`, { startLine: 10, endLine: 25 }),
        codeArt(`/Ctrl${num}/Index`, ctrlPath, 'endpoint', `h-ep-${num}`, {
          body: `GET /Ctrl${num}/Index\nCtrl${num}.Index`,
          startLine: 10,
          endLine: 25,
        }),
      );
      edges.push(
        edge(ctrlPath, 'Index', `/Ctrl${num}/Index`, ALORA_RELATIONS.exposesEndpoint),
        edge(ctrlPath, ctrlName, 'ISessionHelper', ALORA_RELATIONS.dependsOn),
        edge('Scripts/shared/global-nav.js', 'globalNavHelper', `Ctrl${num}.Index`, ALORA_RELATIONS.callsAction),
      );
      if (i === 1) {
        edges.push(
          edge(ctrlPath, ctrlName, 'IFeatureService', ALORA_RELATIONS.dependsOn),
          edge('Scripts/views/feature.js', 'featureView', `Ctrl${num}.Index`, ALORA_RELATIONS.callsAction),
        );
      }
    }

    store.writeBatch(codeRepo, { artifacts, edges });
    store.close(codeRepo);

    const footprint = exportFlowFootprint(codeRepo, ['/Ctrl01/Index'], { repoName: 'alora-plus' });
    const symbols = footprint.map((e) => e.symbol);

    expect(symbols).toContain('Index');
    expect(symbols).toContain('featureView');
    expect(symbols).toContain('FeatureService');
    expect(symbols).toContain('RunFeature');
    expect(symbols).toContain('PRC_FEAT_Save');

    expect(symbols).not.toContain('ISessionHelper');
    expect(symbols).not.toContain('SessionHelper');
    expect(symbols).not.toContain('LoadSession');
    expect(symbols).not.toContain('PRC_SYS_LoadSession');
    expect(symbols).not.toContain('globalNavHelper');
  });

  it('caps traversal strictly at hop 2', () => {
    const store = new SqliteArtifactStore();
    const codeRepo = trackTempDir('sg-footprint-hops-');
    store.open(codeRepo);

    store.writeBatch(codeRepo, {
      artifacts: [
        codeArt('OrdersController', 'Controllers/OrdersController.cs', 'class', 'h-o-cls', {
          startLine: 1,
          endLine: 40,
        }),
        codeArt('Create', 'Controllers/OrdersController.cs', 'method', 'h-o-m', {
          startLine: 10,
          endLine: 25,
        }),
        codeArt('/Orders/Create', 'Controllers/OrdersController.cs', 'endpoint', 'h-o-ep', {
          body: 'POST /Orders/Create\nOrders.Create',
          startLine: 10,
          endLine: 25,
        }),
        codeArt('Hop1Service', 'Services/Hop1Service.cs', 'class', 'h-1', {
          startLine: 1,
          endLine: 30,
        }),
        codeArt('Hop2Service', 'Services/Hop2Service.cs', 'class', 'h-2', {
          startLine: 1,
          endLine: 30,
        }),
        codeArt('Hop3Service', 'Services/Hop3Service.cs', 'class', 'h-3', {
          startLine: 1,
          endLine: 30,
        }),
        codeArt('ExecuteHop3', 'Services/Hop3Service.cs', 'method', 'h-3-m', {
          startLine: 5,
          endLine: 20,
        }),
      ],
      edges: [
        edge('Controllers/OrdersController.cs', 'Create', '/Orders/Create', ALORA_RELATIONS.exposesEndpoint),
        edge('Controllers/OrdersController.cs', 'OrdersController', 'Hop1Service', ALORA_RELATIONS.dependsOn),
        edge('Services/Hop1Service.cs', 'Hop1Service', 'Hop2Service', ALORA_RELATIONS.dependsOn),
        edge('Services/Hop2Service.cs', 'Hop2Service', 'Hop3Service', ALORA_RELATIONS.dependsOn),
        edge('Services/Hop3Service.cs', 'ExecuteHop3', 'PRC_HOP3_Proc', ALORA_RELATIONS.callsSqlStrong),
      ],
    });
    store.close(codeRepo);

    const footprint = exportFlowFootprint(codeRepo, ['POST /Orders/Create'], {
      repoName: 'alora-plus',
      maxHops: 2,
    });
    const symbols = footprint.map((e) => e.symbol);

    expect(symbols).toContain('Create');
    expect(symbols).toContain('Hop1Service');
    expect(symbols).toContain('Hop2Service');
    expect(symbols).not.toContain('Hop3Service');
    expect(symbols).not.toContain('ExecuteHop3');
    expect(symbols).not.toContain('PRC_HOP3_Proc');
  });

  it('stays strictly read-only and returns [] when .StarGate-SDD index is absent', () => {
    const emptyRepo = trackTempDir('sg-footprint-empty-');
    const footprint = exportFlowFootprint(emptyRepo, ['POST /Scheduler/CreateVisit']);
    expect(footprint).toEqual([]);
    expect(fs.existsSync(indexDirForRepo(emptyRepo))).toBe(false);
  });
});
