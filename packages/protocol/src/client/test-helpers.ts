/**
 * Helpers for the tests of this folder only (not exported by the package).
 */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Collects every field name a valibot schema allows, at any depth. */
export function collectFieldNames(
  schema: unknown,
  names: Set<string> = new Set(),
  seen: Set<unknown> = new Set(),
): Set<string> {
  if (typeof schema !== 'object' || schema === null || seen.has(schema)) return names;
  seen.add(schema);
  const { entries, options, wrapped, item, items, pipe, rest } = schema as Record<string, unknown>;
  if (isRecord(entries)) {
    for (const [name, child] of Object.entries(entries)) {
      names.add(name);
      collectFieldNames(child, names, seen);
    }
  }
  for (const group of [options, items, pipe]) {
    if (Array.isArray(group)) {
      for (const child of group) collectFieldNames(child, names, seen);
    }
  }
  for (const child of [wrapped, item, rest]) collectFieldNames(child, names, seen);
  return names;
}

/** Returns a copy of `value` without the key `key`. */
export function omitKey(value: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}
