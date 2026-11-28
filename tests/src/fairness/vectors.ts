/**
 * Loading and validation of frozen crash point vectors (JSON files).
 *
 * Two sources: the oracle's own vectors (tests/vectors/reference-vectors.json) and the vectors
 * frozen by the owner of @shivala/fairness (packages/fairness/vectors/*.json, PLAN J1-K1).
 * A vector that cannot be understood is an error, never a silent skip.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseMultiplierToCents, type HouseEdgeInput } from './reference.js';

export interface SeedVector {
  readonly name: string;
  readonly seed: string;
  readonly publicSalt: string;
  readonly houseEdge: string;
  readonly maxMultiplierCents: number;
  readonly digest: string;
  readonly draw: string;
  readonly rawCents: string;
  readonly crashPointCents: number;
}

export interface DrawVector {
  readonly name: string;
  readonly draw: string;
  readonly houseEdge: string;
  readonly maxMultiplierCents: number;
  readonly rawCents: string;
  readonly crashPointCents: number;
}

export interface ChainVector {
  readonly seed: string;
  readonly seedHash: string;
}

export interface ReferenceVectors {
  readonly seedVectors: readonly SeedVector[];
  readonly drawVectors: readonly DrawVector[];
  readonly chainVectors: readonly ChainVector[];
}

/** A vector published by another implementation, normalised to the oracle's units. */
export interface ForeignVector {
  readonly origin: string;
  readonly seed: string;
  readonly publicSalt: string;
  readonly houseEdge: HouseEdgeInput;
  readonly maxMultiplierCents: number;
  readonly crashPointCents: number;
}

const REFERENCE_VECTORS_PATH = fileURLToPath(new URL('../../vectors/reference-vectors.json', import.meta.url));
/** Where PLAN J1-K1 says the owner of @shivala/fairness freezes its vectors. */
export const FAIRNESS_VECTORS_DIRECTORY = fileURLToPath(
  new URL('../../../packages/fairness/vectors/', import.meta.url),
);

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(source: JsonObject, key: string, origin: string): string {
  const value = source[key];
  if (typeof value !== 'string') {
    throw new TypeError(`${origin}: field "${key}" must be a string`);
  }
  return value;
}

function requireInteger(source: JsonObject, key: string, origin: string): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new TypeError(`${origin}: field "${key}" must be a safe integer`);
  }
  return value;
}

function requireArray(source: JsonObject, key: string, origin: string): readonly JsonObject[] {
  const value = source[key];
  if (!Array.isArray(value) || !value.every(isObject)) {
    throw new TypeError(`${origin}: field "${key}" must be an array of objects`);
  }
  return value;
}

export function loadReferenceVectors(): ReferenceVectors {
  const origin = 'reference-vectors.json';
  const parsed: unknown = JSON.parse(readFileSync(REFERENCE_VECTORS_PATH, 'utf8'));
  if (!isObject(parsed)) {
    throw new TypeError(`${origin}: root must be an object`);
  }
  return {
    seedVectors: requireArray(parsed, 'seedVectors', origin).map((entry) => ({
      name: requireString(entry, 'name', origin),
      seed: requireString(entry, 'seed', origin),
      publicSalt: requireString(entry, 'publicSalt', origin),
      houseEdge: requireString(entry, 'houseEdge', origin),
      maxMultiplierCents: requireInteger(entry, 'maxMultiplierCents', origin),
      digest: requireString(entry, 'digest', origin),
      draw: requireString(entry, 'draw', origin),
      rawCents: requireString(entry, 'rawCents', origin),
      crashPointCents: requireInteger(entry, 'crashPointCents', origin),
    })),
    drawVectors: requireArray(parsed, 'drawVectors', origin).map((entry) => ({
      name: requireString(entry, 'name', origin),
      draw: requireString(entry, 'draw', origin),
      houseEdge: requireString(entry, 'houseEdge', origin),
      maxMultiplierCents: requireInteger(entry, 'maxMultiplierCents', origin),
      rawCents: requireString(entry, 'rawCents', origin),
      crashPointCents: requireInteger(entry, 'crashPointCents', origin),
    })),
    chainVectors: requireArray(parsed, 'chainVectors', origin).map((entry) => ({
      seed: requireString(entry, 'seed', origin),
      seedHash: requireString(entry, 'seedHash', origin),
    })),
  };
}

function pick(source: JsonObject, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (source[key] !== undefined) {
      return source[key];
    }
  }
  return undefined;
}

function toCents(source: JsonObject, centsKeys: readonly string[], multiplierKeys: readonly string[], origin: string): number {
  const cents = pick(source, centsKeys);
  if (typeof cents === 'number' && Number.isSafeInteger(cents)) {
    return cents;
  }
  const multiplier = pick(source, multiplierKeys);
  if (typeof multiplier === 'string') {
    return parseMultiplierToCents(multiplier);
  }
  if (typeof multiplier === 'number' && Number.isFinite(multiplier)) {
    return parseMultiplierToCents(String(multiplier));
  }
  throw new TypeError(
    `${origin}: expected an integer in one of [${centsKeys.join(', ')}] or a multiplier in one of [${multiplierKeys.join(', ')}]`,
  );
}

/**
 * Normalises one vector of another implementation. Expected fields (aliases accepted):
 *  - seed | seedHex : 64 hex characters;
 *  - publicSalt | salt : string;
 *  - houseEdge | edge : number or decimal string (default taken from the file's "defaults" if absent);
 *  - maxMultiplierCents (integer cents) or maxMultiplier (multiplier, e.g. 1000);
 *  - crashPointCents | expectedCrashPointCents | expectedCents (integer cents) or crashPoint (multiplier).
 */
export function normalizeForeignVector(entry: JsonObject, defaults: JsonObject, origin: string): ForeignVector {
  const merged: JsonObject = { ...defaults, ...entry };
  const seed = pick(merged, ['seed', 'seedHex']);
  const publicSalt = pick(merged, ['publicSalt', 'salt']);
  const houseEdge = pick(merged, ['houseEdge', 'edge']);
  if (typeof seed !== 'string') {
    throw new TypeError(`${origin}: missing seed`);
  }
  if (typeof publicSalt !== 'string') {
    throw new TypeError(`${origin}: missing publicSalt`);
  }
  if (typeof houseEdge !== 'string' && typeof houseEdge !== 'number') {
    throw new TypeError(`${origin}: missing houseEdge`);
  }
  return {
    origin,
    seed: seed.toLowerCase(),
    publicSalt,
    houseEdge,
    maxMultiplierCents: toCents(merged, ['maxMultiplierCents', 'maxCents'], ['maxMultiplier'], origin),
    crashPointCents: toCents(
      merged,
      ['crashPointCents', 'expectedCrashPointCents', 'expectedCents'],
      ['crashPoint', 'expectedCrashPoint'],
      origin,
    ),
  };
}

/** Accepts a JSON array of vectors, or an object `{ defaults?, vectors: [...] }`. */
export function parseForeignVectorFile(content: unknown, origin: string): ForeignVector[] {
  let entries: unknown;
  let defaults: JsonObject = {};
  if (Array.isArray(content)) {
    entries = content;
  } else if (isObject(content)) {
    entries = content['vectors'];
    if (isObject(content['defaults'])) {
      defaults = content['defaults'];
    }
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new TypeError(`${origin}: expected a non-empty array of vectors, or { defaults?, vectors: [...] }`);
  }
  return entries.map((entry: unknown, index) => {
    if (!isObject(entry)) {
      throw new TypeError(`${origin}#${index}: a vector must be an object`);
    }
    return normalizeForeignVector(entry, defaults, `${origin}#${index}`);
  });
}

/** Loads every packages/fairness/vectors/*.json file. Returns undefined when the directory is absent. */
export function loadFairnessVectors(directory: string = FAIRNESS_VECTORS_DIRECTORY): ForeignVector[] | undefined {
  if (!existsSync(directory)) {
    return undefined;
  }
  return readdirSync(directory)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .flatMap((file) => {
      const content: unknown = JSON.parse(readFileSync(join(directory, file), 'utf8'));
      return parseForeignVectorFile(content, file);
    });
}
