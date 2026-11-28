import { readFileSync } from 'node:fs';

/** Test helper only: reads a frozen vector file of `packages/fairness/vectors/` as untyped JSON. */
export function loadVectorJson(fileName: string): unknown {
  const url = new URL(`../../vectors/${fileName}`, import.meta.url);
  const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'));
  return parsed;
}
