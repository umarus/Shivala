import { FairnessInputError } from './errors.js';

/**
 * Shapes and validators of the frozen test vector files in `packages/fairness/vectors/`.
 * The JSON files are the reference shared with the independent implementation (J1-S1);
 * a consumer loads a file and passes the parsed JSON through the matching `parse*` function.
 */

/** One case of `vectors/crash-point-from-draw.json`: 52-bit draw -> crash point. */
export interface DrawVector {
  readonly name: string;
  /** The draw as 13 hexadecimal characters. */
  readonly drawHex: string;
  /** The same draw as an integer (< 2^52, exact in a double). */
  readonly draw: number;
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
  readonly crashPointCents: number;
}

/** One case of `vectors/crash-point.json`: seed and salt -> HMAC, draw, crash point. */
export interface CrashPointVector {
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

/** One round of `vectors/chain.json`. */
export interface ChainRoundVector {
  readonly index: number;
  readonly seed: string;
  /** Fingerprint published before the round: SHA-256(seed) = previous seed (or commitment). */
  readonly seedHash: string;
  readonly crashPointCents: number;
}

/** `vectors/chain.json`: a complete small chain built from a TEST origin seed. */
export interface ChainVector {
  readonly originSeed: string;
  readonly length: number;
  readonly commitment: string;
  readonly publicSalt: string;
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
  readonly rounds: readonly ChainRoundVector[];
}

type JsonObject = Record<string, unknown>;

function asObject(value: unknown, where: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new FairnessInputError(`${where}: expected an object`);
  }
  return Object.fromEntries(Object.entries(value));
}

function asArray(value: unknown, where: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new FairnessInputError(`${where}: expected an array`);
  }
  return value;
}

function readString(object: JsonObject, key: string, where: string): string {
  const value = object[key];
  if (typeof value !== 'string') {
    throw new FairnessInputError(`${where}.${key}: expected a string`);
  }
  return value;
}

function readInteger(object: JsonObject, key: string, where: string): number {
  const value = object[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new FairnessInputError(`${where}.${key}: expected a safe integer`);
  }
  return value;
}

function readCases(data: unknown, where: string): readonly unknown[] {
  return asArray(asObject(data, where)['cases'], `${where}.cases`);
}

/** Validates the content of `vectors/crash-point-from-draw.json`. */
export function parseDrawVectors(data: unknown): DrawVector[] {
  return readCases(data, 'crash-point-from-draw').map((item, i) => {
    const where = `cases[${i}]`;
    const object = asObject(item, where);
    return {
      name: readString(object, 'name', where),
      drawHex: readString(object, 'drawHex', where),
      draw: readInteger(object, 'draw', where),
      houseEdgeBps: readInteger(object, 'houseEdgeBps', where),
      maxMultiplierCents: readInteger(object, 'maxMultiplierCents', where),
      crashPointCents: readInteger(object, 'crashPointCents', where),
    };
  });
}

/** Validates the content of `vectors/crash-point.json`. */
export function parseCrashPointVectors(data: unknown): CrashPointVector[] {
  return readCases(data, 'crash-point').map((item, i) => {
    const where = `cases[${i}]`;
    const object = asObject(item, where);
    return {
      name: readString(object, 'name', where),
      seed: readString(object, 'seed', where),
      publicSalt: readString(object, 'publicSalt', where),
      houseEdgeBps: readInteger(object, 'houseEdgeBps', where),
      maxMultiplierCents: readInteger(object, 'maxMultiplierCents', where),
      hmac: readString(object, 'hmac', where),
      drawHex: readString(object, 'drawHex', where),
      draw: readInteger(object, 'draw', where),
      crashPointCents: readInteger(object, 'crashPointCents', where),
    };
  });
}

/** Validates the content of `vectors/chain.json`. */
export function parseChainVector(data: unknown): ChainVector {
  const object = asObject(data, 'chain');
  const rounds = asArray(object['rounds'], 'chain.rounds').map((item, i) => {
    const where = `rounds[${i}]`;
    const round = asObject(item, where);
    return {
      index: readInteger(round, 'index', where),
      seed: readString(round, 'seed', where),
      seedHash: readString(round, 'seedHash', where),
      crashPointCents: readInteger(round, 'crashPointCents', where),
    };
  });
  return {
    originSeed: readString(object, 'originSeed', 'chain'),
    length: readInteger(object, 'length', 'chain'),
    commitment: readString(object, 'commitment', 'chain'),
    publicSalt: readString(object, 'publicSalt', 'chain'),
    houseEdgeBps: readInteger(object, 'houseEdgeBps', 'chain'),
    maxMultiplierCents: readInteger(object, 'maxMultiplierCents', 'chain'),
    rounds,
  };
}
