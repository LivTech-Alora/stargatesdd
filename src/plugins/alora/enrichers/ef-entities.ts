/**
 * EF6 entity graph pass (ADR-0036): [Table]/[ForeignKey]/nav conventions/DbSet.
 * Remains source=code; joins to db table artifacts via maps-to-table target_name.
 */

import type { AloraPass } from './pass.js';
import { pushEdge } from './pass.js';
import { ALORA_RELATIONS } from './relations.js';

const PRIMITIVES = new Set([
  'bool',
  'boolean',
  'byte',
  'sbyte',
  'char',
  'decimal',
  'double',
  'float',
  'int',
  'uint',
  'long',
  'ulong',
  'short',
  'ushort',
  'string',
  'object',
  'dynamic',
  'datetime',
  'datetimeoffset',
  'timespan',
  'guid',
  'byte[]',
]);

const MARKER_BASES = new Set(['BaseEntity', 'BaseEntityNewSchema']);

const COLLECTION_TYPES = new Set([
  'list',
  'ilist',
  'icollection',
  'ienumerable',
  'hashset',
  'dictionary',
  'idictionary',
  'iqueryable',
  'observablecollection',
]);

interface ClassBlock {
  name: string;
  start: number;
  end: number;
  body: string;
  tableAttr: string | null;
  isContext: boolean;
}

function isEntityLikeType(typeName: string): boolean {
  const t = typeName.replace(/\?$/, '').trim();
  if (!t || PRIMITIVES.has(t.toLowerCase())) return false;
  if (COLLECTION_TYPES.has(t.toLowerCase())) return false;
  if (/^(List|IList|ICollection|IEnumerable|HashSet|Dictionary|IDictionary|IQueryable)</i.test(t)) {
    return false;
  }
  return /^[A-Z]/.test(t);
}

/** Skip collection navs in v1; otherwise return bare type name. */
function navTargetType(typeRaw: string): string | null {
  if (/^(?:List|IList|ICollection|IEnumerable|HashSet|IQueryable)\s*</i.test(typeRaw)) {
    return null;
  }
  const m = typeRaw.replace(/\?$/, '').trim().match(/^(\w+)/);
  return m ? m[1]! : null;
}

function findClassBlocks(content: string): ClassBlock[] {
  const blocks: ClassBlock[] = [];
  const classRe =
    /((?:\[[^\]]+\]\s*)*)(?:public\s+|internal\s+|protected\s+|private\s+)?(?:partial\s+)?(?:abstract\s+|sealed\s+)?class\s+(\w+)(?:\s*:\s*([^{\n]+))?/g;
  let m: RegExpExecArray | null;
  while ((m = classRe.exec(content))) {
    const attrBlock = m[1] ?? '';
    const name = m[2]!;
    const heritage = m[3] ?? '';
    const braceStart = content.indexOf('{', m.index + m[0].length);
    if (braceStart < 0) continue;
    let depth = 0;
    let end = braceStart;
    for (let i = braceStart; i < content.length; i++) {
      const ch = content[i];
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    const tableMatch = attrBlock.match(/\[\s*Table(?:Attribute)?\s*\(\s*"([^"]+)"\s*\)\s*\]/);
    blocks.push({
      name,
      start: m.index,
      end,
      body: content.slice(braceStart, end),
      tableAttr: tableMatch ? tableMatch[1]! : null,
      isContext: /Context$/i.test(name) || /\bDbContext\b/.test(heritage),
    });
  }
  return blocks;
}

function propertyHasNotMapped(propPrefix: string): boolean {
  return /\[\s*NotMapped(?:Attribute)?\s*(?:\([^)]*\))?\s*\]/.test(propPrefix);
}

function foreignKeyAttr(propPrefix: string): string | null {
  const m = propPrefix.match(/\[\s*ForeignKey(?:Attribute)?\s*\(\s*"([^"]+)"\s*\)\s*\]/);
  return m ? m[1]! : null;
}

interface PropInfo {
  typeName: string;
  propName: string;
  virtual: boolean;
  isScalar: boolean;
  hasFkAttr: boolean;
  notMapped: boolean;
}

function collectProperties(classBody: string): PropInfo[] {
  const props: PropInfo[] = [];
  // Attribute lists must not be absorbed into the type (exclude [ ] from type tokens).
  const propRe =
    /((?:\[[^\]]*\]\s*)*)(?:public\s+|internal\s+|protected\s+|private\s+)?(virtual\s+)?(\w+(?:\[\])?(?:<[^>]+>)?\??)\s+(\w+)\s*\{\s*get/g;
  let m: RegExpExecArray | null;
  while ((m = propRe.exec(classBody))) {
    const prefix = m[1] ?? '';
    const isVirtual = Boolean(m[2]);
    const typeRaw = m[3]!.trim();
    const propName = m[4]!;
    const typeName = navTargetType(typeRaw) ?? '';
    const notMapped = propertyHasNotMapped(prefix);
    const hasFkAttr = Boolean(foreignKeyAttr(prefix));
    const normalized = typeRaw.replace(/\?$/, '');
    const isScalar =
      !typeName ||
      PRIMITIVES.has(typeName.toLowerCase()) ||
      /^(int|long|short|byte|sbyte|uint|ulong|ushort|decimal|double|float|bool|string|Guid|DateTime|DateTimeOffset|TimeSpan|byte\[\])$/i.test(
        normalized,
      ) ||
      COLLECTION_TYPES.has(typeName.toLowerCase()) ||
      /^(List|IList|ICollection|IEnumerable|HashSet|IQueryable)\s*</i.test(typeRaw);
    props.push({
      typeName,
      propName,
      virtual: isVirtual,
      isScalar,
      hasFkAttr,
      notMapped,
    });
  }
  return props;
}

/**
 * Emit maps-to-table / references-entity / exposed-by-context for EF entity classes.
 */
export const runEfEntitiesPass: AloraPass = (ctx, output) => {
  if (ctx.languageId !== 'csharp') return;
  const underEntities = /\/Entities\//i.test(ctx.filePath.replace(/\\/g, '/'));
  const classes = findClassBlocks(ctx.content);

  for (const cls of classes) {
    if (MARKER_BASES.has(cls.name)) continue;

    // Phase 1 / convention table name: [Table] wins; Entities/ folder falls back to class name.
    if (cls.tableAttr) {
      pushEdge(output, ctx.filePath, cls.name, cls.tableAttr, ALORA_RELATIONS.mapsToTable);
    } else if (underEntities && !cls.isContext) {
      pushEdge(output, ctx.filePath, cls.name, cls.name, ALORA_RELATIONS.mapsToTable);
    }

    const props = collectProperties(cls.body);

    // Phase 4: DbSet<T> on *Context → exposed-by-context.
    if (cls.isContext) {
      const dbSetRe =
        /(?:public\s+|internal\s+)?DbSet\s*<\s*(\w+)\s*>\s+(\w+)\s*\{\s*get/g;
      let dm: RegExpExecArray | null;
      while ((dm = dbSetRe.exec(cls.body))) {
        const entityType = dm[1]!;
        pushEdge(
          output,
          ctx.filePath,
          cls.name,
          entityType,
          ALORA_RELATIONS.exposedByContext,
        );
      }
    }

    for (const prop of props) {
      if (!prop.typeName || prop.notMapped || prop.isScalar || !isEntityLikeType(prop.typeName)) {
        continue;
      }

      // Phase 1: explicit [ForeignKey] on nav → references-entity.
      if (prop.hasFkAttr) {
        pushEdge(
          output,
          ctx.filePath,
          cls.name,
          prop.typeName,
          ALORA_RELATIONS.referencesEntity,
        );
        continue;
      }

      // Phase 2: virtual entity nav (EF convention). Prefer scalar pairing when present;
      // still emit for unpaired virtual navs (Caregiver/CGNum-style still covered by adjacency
      // when scalars exist; virtual alone is enough for entity-typed navs).
      if (prop.virtual) {
        pushEdge(
          output,
          ctx.filePath,
          cls.name,
          prop.typeName,
          ALORA_RELATIONS.referencesEntity,
        );
      }
    }
  }
};
