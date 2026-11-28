/**
 * Walks a Valibot schema from the outside and lists everything it lets through: every leaf
 * field at any depth, the shape of every container, and anything opaque.
 *
 * It reads the public, documented structure of the schema objects (`type`, `entries`,
 * `options`, `wrapped`, `item`, `pipe`). It imports nothing from the packages under test and
 * it THROWS on a schema type it does not know: nothing is ever skipped silently.
 */

export type LeafType = 'string' | 'number' | 'boolean' | 'literal' | 'picklist';

export interface SchemaLeaf {
  /** `/`-separated path. `[]` marks an array item, `<X>` the variant whose discriminator is X. */
  readonly path: string;
  /** Name of the field (last named segment of the path). */
  readonly name: string;
  readonly type: LeafType;
  readonly nullable: boolean;
  /** The leaf schema itself, so that a test can probe it with real values. */
  readonly schema: unknown;
}

export interface SchemaFinding {
  readonly path: string;
  /**
   * - `LOOSE_OBJECT`: an object that accepts or drops unknown fields;
   * - `OPAQUE`: a value the schema does not describe (`custom`, `any`, `unknown`, `record`);
   * - `OPTIONAL`: a field that may be omitted.
   */
  readonly kind: 'LOOSE_OBJECT' | 'OPAQUE' | 'OPTIONAL';
  readonly detail: string;
}

export interface SchemaWalk {
  readonly leaves: readonly SchemaLeaf[];
  readonly findings: readonly SchemaFinding[];
  /** Every field name met, at any depth, container fields included. */
  readonly fieldNames: readonly string[];
}

type Node = Readonly<Record<string, unknown>>;

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;

const typeOf = (schema: unknown, path: string): string => {
  if (!isNode(schema) || typeof schema['type'] !== 'string') {
    throw new Error(`schema-walk: not a schema at "${path}"`);
  }
  return schema['type'];
};

const discriminatorLabel = (option: unknown, key: string): string => {
  if (!isNode(option) || !isNode(option['entries'])) {
    return '?';
  }
  const discriminator = option['entries'][key];
  if (!isNode(discriminator)) {
    return '?';
  }
  if (discriminator['type'] === 'literal') {
    return String(discriminator['literal']);
  }
  if (discriminator['type'] === 'picklist' && Array.isArray(discriminator['options'])) {
    return discriminator['options'].map(String).join('|');
  }
  return '?';
};

const lastName = (path: string): string => {
  const segments = path.split('/').filter((segment) => !segment.startsWith('<') && segment !== '[]');
  return segments[segments.length - 1] ?? '';
};

/** Lists what `schema` accepts. `root` is the label used as the first path segment. */
export function walkSchema(schema: unknown, root: string): SchemaWalk {
  const leaves: SchemaLeaf[] = [];
  const findings: SchemaFinding[] = [];
  const fieldNames = new Set<string>();

  const visit = (node: unknown, path: string, nullable: boolean): void => {
    const type = typeOf(node, path);
    if (!isNode(node)) {
      return;
    }
    switch (type) {
      case 'strict_object':
      case 'object':
      case 'loose_object':
      case 'object_with_rest': {
        if (type !== 'strict_object') {
          findings.push({ path, kind: 'LOOSE_OBJECT', detail: type });
        }
        const entries = node['entries'];
        if (!isNode(entries)) {
          throw new Error(`schema-walk: object without entries at "${path}"`);
        }
        for (const [name, child] of Object.entries(entries)) {
          fieldNames.add(name);
          visit(child, `${path}/${name}`, false);
        }
        return;
      }
      case 'variant': {
        const key = node['key'];
        const options = node['options'];
        if (typeof key !== 'string' || !Array.isArray(options)) {
          throw new Error(`schema-walk: malformed variant at "${path}"`);
        }
        for (const option of options) {
          visit(option, `${path}<${discriminatorLabel(option, key)}>`, false);
        }
        return;
      }
      case 'union': {
        const options = node['options'];
        if (!Array.isArray(options)) {
          throw new Error(`schema-walk: malformed union at "${path}"`);
        }
        options.forEach((option, index) => {
          visit(option, `${path}<#${String(index)}>`, nullable);
        });
        return;
      }
      case 'nullable':
        visit(node['wrapped'], path, true);
        return;
      case 'optional':
      case 'nullish':
      case 'exact_optional':
      case 'undefinedable':
        findings.push({ path, kind: 'OPTIONAL', detail: type });
        visit(node['wrapped'], path, nullable || type === 'nullish');
        return;
      case 'array':
        visit(node['item'], `${path}/[]`, false);
        return;
      case 'string':
      case 'number':
      case 'boolean':
      case 'literal':
      case 'picklist':
        leaves.push({ path, name: lastName(path), type, nullable, schema: node });
        return;
      case 'custom':
      case 'any':
      case 'unknown':
      case 'record':
      case 'map':
      case 'tuple':
      case 'loose_tuple':
      case 'tuple_with_rest':
      case 'lazy':
      case 'instance':
        findings.push({ path, kind: 'OPAQUE', detail: type });
        return;
      default:
        throw new Error(`schema-walk: unknown schema type "${type}" at "${path}"`);
    }
  };

  visit(schema, root, false);
  return { leaves, findings, fieldNames: [...fieldNames].sort() };
}

/** Compact, sorted description of the leaves: `path: type` (`?` when nullable). */
export function describeLeaves(walk: SchemaWalk): readonly string[] {
  return walk.leaves.map((leaf) => `${leaf.path}: ${leaf.type}${leaf.nullable ? '?' : ''}`).sort();
}

/** Splits a camelCase, snake_case or dotted name into lower-case words. */
export function wordsOf(name: string): readonly string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word.length > 0)
    .map((word) => word.toLowerCase());
}

/**
 * Words that, in a field name, designate the outcome of a round or something it can be derived
 * from: the crash point itself, the seed, the HMAC or draw, the planned duration or end time of
 * the run, the position in a secret sequence. A reviewer decides on each hit; nothing here is
 * allowed by default.
 */
export const OUTCOME_WORDS: readonly string[] = [
  'crash',
  'crashed',
  'bust',
  'busted',
  'stop',
  'seed',
  'secret',
  'hmac',
  'digest',
  'draw',
  'outcome',
  'result',
  'point',
  'final',
  'end',
  'ends',
  'ending',
  'until',
  'remaining',
  'duration',
  'eta',
  'planned',
  'expected',
  'next',
  'future',
  'preview',
  'hint',
  'chain',
  'index',
];

/** Outcome words found in a field name. */
export function outcomeWordsIn(name: string): readonly string[] {
  return wordsOf(name).filter((word) => OUTCOME_WORDS.includes(word));
}
