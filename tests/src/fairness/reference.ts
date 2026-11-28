/**
 * Independent reference implementation ("oracle") of the crash point draw of docs/SPEC.md §4.
 *
 * Written by Seydou from the specification alone, without reading packages/fairness/src.
 * Everything after the HMAC is exact integer arithmetic (BigInt): no floating point is involved,
 * so the result does not depend on rounding modes, operation order or the JS number format.
 *
 * Interpretation choices where the specification is silent (see docs/TEST-REPORT.md, "Écarts"):
 *  - a seed is 256 bits, written as 64 lowercase hexadecimal characters;
 *  - HMAC key  = the 32 raw bytes of the seed (hex-decoded), not its 64 ASCII characters;
 *  - HMAC message = the UTF-8 bytes of the public salt string, exactly as published;
 *  - chain hash = SHA-256 over the 32 raw bytes of the seed, compared as lowercase hex;
 *  - draw = the first 13 hex characters of the digest read as one big-endian 52-bit integer n;
 *  - house edge = an exact rational p/q (a JS number is read through its shortest decimal form);
 *  - cents = floor(100 * (q - p) * 2^52 / (q * (2^52 - n))), then max(100, .), then min(., cap).
 */
import { createHash, createHmac } from 'node:crypto';

/** Number of leading digest bits used for the draw (SPEC §4). */
export const DRAW_BITS = 52;
/** Number of leading hex characters of the digest used for the draw (SPEC §4: 13 × 4 = 52 bits). */
export const DRAW_HEX_CHARS = 13;
/** Number of possible draws: 2^52. U = draw / DRAW_SPACE. */
export const DRAW_SPACE = 2n ** 52n;
/** Lowest crash point, in cents (1.00x). */
export const MIN_CRASH_POINT_CENTS = 100;

const SEED_PATTERN = /^[0-9a-f]{64}$/;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;
const DECIMAL_PATTERN = /^(\d+)(?:\.(\d+))?$/;

/** Exact non-negative rational number. */
export interface Rational {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

/**
 * House edge accepted by the oracle: a plain decimal string ("0.03"), an exact rational,
 * or a JS number (read through `String(value)`, i.e. 0.03 means exactly 3/100).
 */
export type HouseEdgeInput = string | number | Rational;

/** Parses a plain decimal string ("0.03", "1", "12.5") into an exact rational. */
export function parseDecimal(text: string): Rational {
  const match = DECIMAL_PATTERN.exec(text);
  if (match === null) {
    throw new RangeError(`not a plain decimal number: "${text}"`);
  }
  const integerPart = match[1] ?? '';
  const fractionPart = match[2] ?? '';
  return {
    numerator: BigInt(integerPart + fractionPart),
    denominator: 10n ** BigInt(fractionPart.length),
  };
}

/** Normalises and validates a house edge: 0 <= edge < 1. */
export function toHouseEdge(input: HouseEdgeInput): Rational {
  let edge: Rational;
  if (typeof input === 'string') {
    edge = parseDecimal(input);
  } else if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new RangeError('house edge must be finite');
    }
    edge = parseDecimal(String(input));
  } else {
    edge = input;
  }
  if (edge.denominator <= 0n || edge.numerator < 0n || edge.numerator >= edge.denominator) {
    throw new RangeError('house edge must satisfy 0 <= edge < 1');
  }
  return edge;
}

/** Parses a multiplier written with at most two decimals ("2", "1.01", "1000.00") into cents. */
export function parseMultiplierToCents(text: string): number {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (match === null) {
    throw new RangeError(`not a multiplier with at most two decimals: "${text}"`);
  }
  const cents = Number(match[1] ?? '') * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`multiplier out of range: "${text}"`);
  }
  return cents;
}

function seedToBytes(seed: string): Buffer {
  if (!SEED_PATTERN.test(seed)) {
    throw new RangeError('a seed must be 64 lowercase hexadecimal characters (256 bits)');
  }
  return Buffer.from(seed, 'hex');
}

function assertMaxMultiplierCents(maxMultiplierCents: number): void {
  if (!Number.isSafeInteger(maxMultiplierCents) || maxMultiplierCents < MIN_CRASH_POINT_CENTS) {
    throw new RangeError('maxMultiplierCents must be a safe integer >= 100');
  }
}

/** HMAC-SHA256 over raw bytes, lowercase hex digest. */
export function hmacSha256Hex(key: Uint8Array, message: Uint8Array): string {
  return createHmac('sha256', key).update(message).digest('hex');
}

/** SHA-256 over the 32 raw bytes of a seed, lowercase hex: the hash published before the round. */
export function seedHash(seed: string): string {
  return createHash('sha256').update(seedToBytes(seed)).digest('hex');
}

/** h = HMAC_SHA256(key = seed bytes, message = UTF-8 public salt), lowercase hex. */
export function roundDigest(seed: string, publicSalt: string): string {
  return hmacSha256Hex(seedToBytes(seed), Buffer.from(publicSalt, 'utf8'));
}

/** The first 52 bits of a SHA-256 digest, as an integer n in [0, 2^52). U = n / 2^52. */
export function drawFromDigest(digestHex: string): bigint {
  if (!DIGEST_PATTERN.test(digestHex)) {
    throw new RangeError('a digest must be 64 lowercase hexadecimal characters');
  }
  return BigInt(`0x${digestHex.slice(0, DRAW_HEX_CHARS)}`);
}

function assertDraw(draw: bigint, drawSpace: bigint): void {
  if (drawSpace <= 0n || draw < 0n || draw >= drawSpace) {
    throw new RangeError('draw must satisfy 0 <= draw < drawSpace');
  }
}

/**
 * floor(100 × raw) with raw = (1 − edge) / (1 − draw / drawSpace), exactly.
 * Not floored at 1.00 and not capped: may be below 100 and may exceed 2^53.
 */
export function rawCentsFromDraw(
  draw: bigint,
  houseEdge: HouseEdgeInput,
  drawSpace: bigint = DRAW_SPACE,
): bigint {
  assertDraw(draw, drawSpace);
  const edge = toHouseEdge(houseEdge);
  const numerator = 100n * (edge.denominator - edge.numerator) * drawSpace;
  const denominator = edge.denominator * (drawSpace - draw);
  // Both operands are positive, so BigInt division is the mathematical floor.
  return numerator / denominator;
}

/** Crash point in integer cents for a given draw: floor to 2 decimals, floor at 1.00, then cap. */
export function crashPointCentsFromDraw(
  draw: bigint,
  houseEdge: HouseEdgeInput,
  maxMultiplierCents: number,
  drawSpace: bigint = DRAW_SPACE,
): number {
  assertMaxMultiplierCents(maxMultiplierCents);
  const rawCents = rawCentsFromDraw(draw, houseEdge, drawSpace);
  const floored = rawCents < BigInt(MIN_CRASH_POINT_CENTS) ? BigInt(MIN_CRASH_POINT_CENTS) : rawCents;
  const cap = BigInt(maxMultiplierCents);
  return Number(floored > cap ? cap : floored);
}

/** Crash point in integer cents for a round (SPEC §4). */
export function referenceCrashPointCents(
  seed: string,
  publicSalt: string,
  houseEdge: HouseEdgeInput,
  maxMultiplierCents: number,
): number {
  return crashPointCentsFromDraw(
    drawFromDigest(roundDigest(seed, publicSalt)),
    houseEdge,
    maxMultiplierCents,
  );
}

/** SPEC §4: the SHA-256 of the revealed seed equals the seed of the previous round. */
export function isChainLinkValid(revealedSeed: string, previousSeed: string): boolean {
  if (!SEED_PATTERN.test(previousSeed)) {
    throw new RangeError('a seed must be 64 lowercase hexadecimal characters (256 bits)');
  }
  return seedHash(revealedSeed) === previousSeed;
}

export interface RoundVerificationInput {
  readonly seed: string;
  /** Seed of the previous round, i.e. the hash published before this round. */
  readonly previousSeed: string;
  readonly publicSalt: string;
  readonly houseEdge: HouseEdgeInput;
  readonly maxMultiplierCents: number;
  /** Crash point displayed to the players, in cents. */
  readonly claimedCrashPointCents: number;
}

export interface RoundVerification {
  readonly chainValid: boolean;
  readonly crashPointCents: number;
  readonly crashPointMatches: boolean;
  readonly valid: boolean;
}

/** Player-side verification of a round: chain link and recomputed crash point (SPEC §4). */
export function referenceVerifyRound(input: RoundVerificationInput): RoundVerification {
  const chainValid = isChainLinkValid(input.seed, input.previousSeed);
  const crashPointCents = referenceCrashPointCents(
    input.seed,
    input.publicSalt,
    input.houseEdge,
    input.maxMultiplierCents,
  );
  const crashPointMatches = crashPointCents === input.claimedCrashPointCents;
  return { chainValid, crashPointCents, crashPointMatches, valid: chainValid && crashPointMatches };
}

/**
 * Exact number of draws (out of drawSpace) whose crash point is >= targetCents.
 * Divided by drawSpace, this is the exact probability that a round reaches the target.
 */
export function countDrawsReaching(
  targetCents: number,
  houseEdge: HouseEdgeInput,
  maxMultiplierCents: number,
  drawSpace: bigint = DRAW_SPACE,
): bigint {
  assertMaxMultiplierCents(maxMultiplierCents);
  if (!Number.isSafeInteger(targetCents)) {
    throw new RangeError('targetCents must be a safe integer');
  }
  if (targetCents <= MIN_CRASH_POINT_CENTS) {
    return drawSpace;
  }
  if (targetCents > maxMultiplierCents) {
    return 0n;
  }
  const edge = toHouseEdge(houseEdge);
  // floor(100(q-p)S / (q(S-n))) >= t  <=>  S - n <= floor(100(q-p)S / (t q)), with 1 <= S - n <= S.
  const reaching =
    (100n * (edge.denominator - edge.numerator) * drawSpace) / (BigInt(targetCents) * edge.denominator);
  return reaching > drawSpace ? drawSpace : reaching;
}

/** Probability that a round reaches targetCents, as a JS number (exact count / 2^52, rounded once). */
export function reachProbability(
  targetCents: number,
  houseEdge: HouseEdgeInput,
  maxMultiplierCents: number,
): number {
  return Number(countDrawsReaching(targetCents, houseEdge, maxMultiplierCents)) / Number(DRAW_SPACE);
}
