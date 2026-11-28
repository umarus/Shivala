import { FairnessInputError } from './errors.js';
import type { HashProvider } from './hash.js';
import { bytesToHex, seedToBytes, utf8ToBytes } from './hash.js';
import { pureHashProvider } from './sha256.js';

/**
 * Crash point computation, SPEC §4. The normative, step-by-step description of this
 * arithmetic is docs/FAIRNESS.md §6: keep both in sync.
 *
 * Everything after the HMAC is exact integer arithmetic (BigInt). No floating-point
 * number is involved, so there is no rounding hazard around a hundredth boundary.
 */

/** Number of bits read from the HMAC (13 hexadecimal characters). SPEC §2, §4. */
export const DRAW_BITS = 52;
/** Number of leading hexadecimal characters of the HMAC that form the draw. */
export const DRAW_HEX_LENGTH = 13;
/** 2^52: number of possible draws. The draw n lies in [0, 2^52 - 1] and U = n / 2^52. */
export const DRAW_RANGE = 2 ** DRAW_BITS;
/** The house edge is an integer number of basis points: 1 bp = 1/10 000 (3 % = 300 bp). */
export const BASIS_POINTS_SCALE = 10_000;
/** A multiplier is an integer number of hundredths: 1.00x = 100. */
export const CENTS_PER_UNIT = 100;
/** Floor of every crash point: 1.00x. SPEC §4. */
export const MIN_CRASH_POINT_CENTS = 100;

const DRAW_RANGE_BIG = BigInt(DRAW_RANGE);
const CENTS_PER_UNIT_BIG = BigInt(CENTS_PER_UNIT);
const MIN_CRASH_POINT_CENTS_BIG = BigInt(MIN_CRASH_POINT_CENTS);
const BPS_TOLERANCE = 1e-6;

function assertHouseEdgeBps(houseEdgeBps: number): void {
  if (!Number.isInteger(houseEdgeBps) || houseEdgeBps < 0 || houseEdgeBps >= BASIS_POINTS_SCALE) {
    throw new FairnessInputError(`houseEdgeBps must be an integer in [0, ${BASIS_POINTS_SCALE - 1}]`);
  }
}

function assertMaxMultiplierCents(maxMultiplierCents: number): void {
  if (!Number.isSafeInteger(maxMultiplierCents) || maxMultiplierCents < MIN_CRASH_POINT_CENTS) {
    throw new FairnessInputError(`maxMultiplierCents must be a safe integer >= ${MIN_CRASH_POINT_CENTS}`);
  }
}

function assertPublicSalt(publicSalt: string): void {
  if (typeof publicSalt !== 'string' || publicSalt.length === 0) {
    throw new FairnessInputError('publicSalt must be a non-empty string');
  }
}

/**
 * Input helper for a person: converts a house edge typed as a fraction (e.g. 0.03) into
 * integer basis points (300). The fraction must be a whole number of basis points.
 * No service calls it: since D-040 the configuration stores `houseEdgeBps`, an integer, and
 * that integer is what is drawn with and published to players. There is no `houseEdge` key.
 */
export function houseEdgeToBps(houseEdge: number): number {
  if (typeof houseEdge !== 'number' || !Number.isFinite(houseEdge)) {
    throw new FairnessInputError('houseEdge must be a finite number');
  }
  const scaled = houseEdge * BASIS_POINTS_SCALE;
  const houseEdgeBps = Math.round(scaled);
  if (Math.abs(scaled - houseEdgeBps) > BPS_TOLERANCE) {
    throw new FairnessInputError('houseEdge must be a whole number of basis points (multiple of 0.0001)');
  }
  assertHouseEdgeBps(houseEdgeBps);
  return houseEdgeBps;
}

/** Fingerprint of a seed: lowercase hex SHA-256 of its 32 raw bytes. */
export function seedHash(seed: string, hash: HashProvider = pureHashProvider): string {
  return bytesToHex(hash.sha256(seedToBytes(seed)));
}

/**
 * h = HMAC_SHA256(key = the 32 raw bytes of the seed, message = UTF-8 bytes of the public salt),
 * as 64 lowercase hexadecimal characters.
 */
export function roundHmac(seed: string, publicSalt: string, hash: HashProvider = pureHashProvider): string {
  assertPublicSalt(publicSalt);
  return bytesToHex(hash.hmacSha256(seedToBytes(seed), utf8ToBytes(publicSalt)));
}

/**
 * The draw n: the first 52 bits of the HMAC (its first 13 hexadecimal characters) read as an
 * unsigned big-endian integer. 0 <= n <= 2^52 - 1, exactly representable as a JS number.
 */
export function drawFromHmac(hmacHex: string): number {
  if (typeof hmacHex !== 'string' || !/^[0-9a-fA-F]{64}$/.test(hmacHex)) {
    throw new FairnessInputError('an HMAC-SHA256 tag must be 64 hexadecimal characters');
  }
  return Number.parseInt(hmacHex.slice(0, DRAW_HEX_LENGTH), 16);
}

/** Same value as `drawFromHmac`, read from the first 7 bytes of the tag without a detour through text. */
function drawFromHmacBytes(tag: Uint8Array): number {
  let draw = 0;
  for (let i = 0; i < 6; i += 1) {
    draw = draw * 256 + (tag[i] ?? 0);
  }
  return draw * 16 + ((tag[6] ?? 0) >>> 4);
}

/** The draw n of a round (see `drawFromHmac`). */
export function drawFromSeed(seed: string, publicSalt: string, hash: HashProvider = pureHashProvider): number {
  assertPublicSalt(publicSalt);
  return drawFromHmacBytes(hash.hmacSha256(seedToBytes(seed), utf8ToBytes(publicSalt)));
}

/**
 * Crash point, in integer hundredths, from the 52-bit draw n. Pure integer arithmetic:
 *
 *   q      = floor( ((10000 - houseEdgeBps) * 2^52) / (100 * (2^52 - n)) )
 *   result = min( max(q, 100), maxMultiplierCents )
 *
 * q is exactly floor(100 * raw) with raw = (1 - edge) / (1 - U) and U = n / 2^52 (SPEC §4).
 */
export function crashPointFromDraw(draw: number, houseEdgeBps: number, maxMultiplierCents: number): number {
  if (!Number.isInteger(draw) || draw < 0 || draw >= DRAW_RANGE) {
    throw new FairnessInputError('draw must be an integer in [0, 2^52 - 1]');
  }
  assertHouseEdgeBps(houseEdgeBps);
  assertMaxMultiplierCents(maxMultiplierCents);

  const numerator = BigInt(BASIS_POINTS_SCALE - houseEdgeBps) * DRAW_RANGE_BIG;
  const denominator = CENTS_PER_UNIT_BIG * (DRAW_RANGE_BIG - BigInt(draw));
  let cents = numerator / denominator; // BigInt division truncates; both operands are positive: floor.
  if (cents < MIN_CRASH_POINT_CENTS_BIG) {
    cents = MIN_CRASH_POINT_CENTS_BIG;
  }
  const cap = BigInt(maxMultiplierCents);
  if (cents > cap) {
    cents = cap;
  }
  return Number(cents);
}

/**
 * Crash point of a round, in integer hundredths (237 = 2.37x). SPEC §4.
 *
 * @param seed 256-bit seed of the round, 64 hexadecimal characters.
 * @param publicSalt public salt, as the exact published character string.
 * @param houseEdgeBps house edge in basis points (300 = 3 %); see `houseEdgeToBps`.
 * @param maxMultiplierCents maximum multiplier in hundredths (100000 = 1000.00x).
 * @param hash hashing implementation; defaults to the portable one.
 */
export function computeCrashPoint(
  seed: string,
  publicSalt: string,
  houseEdgeBps: number,
  maxMultiplierCents: number,
  hash: HashProvider = pureHashProvider,
): number {
  assertHouseEdgeBps(houseEdgeBps);
  assertMaxMultiplierCents(maxMultiplierCents);
  return crashPointFromDraw(drawFromSeed(seed, publicSalt, hash), houseEdgeBps, maxMultiplierCents);
}

/** Formats integer hundredths as a decimal multiplier with a dot: 237 -> "2.37". */
export function formatMultiplierCents(multiplierCents: number): string {
  if (!Number.isSafeInteger(multiplierCents) || multiplierCents < 0) {
    throw new FairnessInputError('multiplierCents must be a non-negative safe integer');
  }
  const units = Math.floor(multiplierCents / CENTS_PER_UNIT);
  const cents = multiplierCents % CENTS_PER_UNIT;
  return `${units}.${cents.toString().padStart(2, '0')}`;
}
