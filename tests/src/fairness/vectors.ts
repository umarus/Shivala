/**
 * Loading and validation of frozen crash point vectors (JSON files).
 *
 * Two sources: the oracle's own vectors (tests/vectors/reference-vectors.json) and the vectors
 * frozen by the owner of @shivala/fairness (packages/fairness/vectors/*.json, PLAN J1-K1).
 * A vector that cannot be understood is an error, never a silent skip.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

const REFERENCE_VECTORS_PATH = fileURLToPath(new URL('../../vectors/reference-vectors.json', import.meta.url));
/** Where the owner of @shivala/fairness freezes its vectors (packages/fairness/README.md). */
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

/** One case of packages/fairness/vectors/crash-point.json: seed + salt -> HMAC, draw, crash point. */
export interface FairnessSeedVector {
  readonly origin: string;
  readonly name: string;
  readonly seed: string;
  readonly publicSalt: string;
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
  readonly hmac: string;
  readonly drawHex: string;
  readonly draw: number;
  readonly crashPointCents: number;
}

/** One case of packages/fairness/vectors/crash-point-from-draw.json: draw -> crash point. */
export interface FairnessDrawVector {
  readonly origin: string;
  readonly name: string;
  readonly drawHex: string;
  readonly draw: number;
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
  readonly crashPointCents: number;
}

export interface FairnessChainRound {
  readonly index: number;
  readonly seed: string;
  /** Fingerprint published before the round. */
  readonly seedHash: string;
  readonly crashPointCents: number;
}

/** packages/fairness/vectors/chain.json: one complete small chain built from a test origin seed. */
export interface FairnessChainVector {
  readonly originSeed: string;
  readonly length: number;
  readonly commitment: string;
  readonly publicSalt: string;
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
  readonly rounds: readonly FairnessChainRound[];
}

export const FAIRNESS_SEED_VECTORS_FILE = 'crash-point.json';
export const FAIRNESS_DRAW_VECTORS_FILE = 'crash-point-from-draw.json';
export const FAIRNESS_CHAIN_VECTOR_FILE = 'chain.json';
/** Every vector file this suite knows how to read. A file outside this list is an error, never a silent skip. */
export const KNOWN_FAIRNESS_VECTOR_FILES: readonly string[] = [
  FAIRNESS_CHAIN_VECTOR_FILE,
  FAIRNESS_DRAW_VECTORS_FILE,
  FAIRNESS_SEED_VECTORS_FILE,
];

/** Names of the JSON files actually present in the vector directory, sorted. */
export function listFairnessVectorFiles(directory: string = FAIRNESS_VECTORS_DIRECTORY): string[] {
  return readdirSync(directory)
    .filter((file) => file.endsWith('.json'))
    .sort();
}

function readJsonObject(directory: string, file: string): JsonObject {
  const parsed: unknown = JSON.parse(readFileSync(join(directory, file), 'utf8'));
  if (!isObject(parsed)) {
    throw new TypeError(`${file}: root must be an object`);
  }
  return parsed;
}

function requireNonEmptyArray(source: JsonObject, key: string, origin: string): readonly JsonObject[] {
  const entries = requireArray(source, key, origin);
  if (entries.length === 0) {
    throw new TypeError(`${origin}: field "${key}" must not be empty`);
  }
  return entries;
}

/** Parses the content of crash-point.json. A case that cannot be understood is an error. */
export function parseFairnessSeedVectors(content: JsonObject, file: string): FairnessSeedVector[] {
  return requireNonEmptyArray(content, 'cases', file).map((entry, index) => {
    const origin = `${file}#${index}`;
    return {
      origin,
      name: requireString(entry, 'name', origin),
      seed: requireString(entry, 'seed', origin),
      publicSalt: requireString(entry, 'publicSalt', origin),
      houseEdgeBps: requireInteger(entry, 'houseEdgeBps', origin),
      maxMultiplierCents: requireInteger(entry, 'maxMultiplierCents', origin),
      hmac: requireString(entry, 'hmac', origin),
      drawHex: requireString(entry, 'drawHex', origin),
      draw: requireInteger(entry, 'draw', origin),
      crashPointCents: requireInteger(entry, 'crashPointCents', origin),
    };
  });
}

/** Parses the content of crash-point-from-draw.json. A case that cannot be understood is an error. */
export function parseFairnessDrawVectors(content: JsonObject, file: string): FairnessDrawVector[] {
  return requireNonEmptyArray(content, 'cases', file).map((entry, index) => {
    const origin = `${file}#${index}`;
    return {
      origin,
      name: requireString(entry, 'name', origin),
      drawHex: requireString(entry, 'drawHex', origin),
      draw: requireInteger(entry, 'draw', origin),
      houseEdgeBps: requireInteger(entry, 'houseEdgeBps', origin),
      maxMultiplierCents: requireInteger(entry, 'maxMultiplierCents', origin),
      crashPointCents: requireInteger(entry, 'crashPointCents', origin),
    };
  });
}

/** Parses the content of chain.json. */
export function parseFairnessChainVector(content: JsonObject, file: string): FairnessChainVector {
  return {
    originSeed: requireString(content, 'originSeed', file),
    length: requireInteger(content, 'length', file),
    commitment: requireString(content, 'commitment', file),
    publicSalt: requireString(content, 'publicSalt', file),
    houseEdgeBps: requireInteger(content, 'houseEdgeBps', file),
    maxMultiplierCents: requireInteger(content, 'maxMultiplierCents', file),
    rounds: requireNonEmptyArray(content, 'rounds', file).map((entry, index) => {
      const origin = `${file}#rounds[${index}]`;
      return {
        index: requireInteger(entry, 'index', origin),
        seed: requireString(entry, 'seed', origin),
        seedHash: requireString(entry, 'seedHash', origin),
        crashPointCents: requireInteger(entry, 'crashPointCents', origin),
      };
    }),
  };
}

export function loadFairnessSeedVectors(directory: string = FAIRNESS_VECTORS_DIRECTORY): FairnessSeedVector[] {
  return parseFairnessSeedVectors(readJsonObject(directory, FAIRNESS_SEED_VECTORS_FILE), FAIRNESS_SEED_VECTORS_FILE);
}

export function loadFairnessDrawVectors(directory: string = FAIRNESS_VECTORS_DIRECTORY): FairnessDrawVector[] {
  return parseFairnessDrawVectors(readJsonObject(directory, FAIRNESS_DRAW_VECTORS_FILE), FAIRNESS_DRAW_VECTORS_FILE);
}

export function loadFairnessChainVector(directory: string = FAIRNESS_VECTORS_DIRECTORY): FairnessChainVector {
  return parseFairnessChainVector(readJsonObject(directory, FAIRNESS_CHAIN_VECTOR_FILE), FAIRNESS_CHAIN_VECTOR_FILE);
}
