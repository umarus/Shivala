import { FairnessInputError } from './errors.js';

/**
 * Synchronous hashing primitives used by the library.
 *
 * Two implementations exist and give byte-identical results:
 * - `pureHashProvider` (./sha256.ts): plain TypeScript, runs anywhere (browser, Node, workers);
 * - `nodeHashProvider` (./node.ts, entry point `@shivala/fairness/node`): backed by `node:crypto`.
 */
export interface HashProvider {
  /** SHA-256 digest (32 bytes) of `data`. */
  sha256(data: Uint8Array): Uint8Array;
  /** HMAC-SHA256 tag (32 bytes) of `message` under `key` (RFC 2104). */
  hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array;
}

/** A seed is 256 bits: 32 bytes, written as 64 hexadecimal characters. */
export const SEED_BYTES = 32;
export const SEED_HEX_LENGTH = 64;

const HEX_TABLE: readonly string[] = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const SEED_FORMAT_MESSAGE = `a seed must be ${SEED_HEX_LENGTH} hexadecimal characters (256 bits)`;

/** Lowercase hexadecimal encoding. */
export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) {
    out += HEX_TABLE[byte];
  }
  return out;
}

const INVALID_NIBBLE = 0xff;
const NIBBLE_BY_CHAR_CODE = new Uint8Array(128).fill(INVALID_NIBBLE);
for (let value = 0; value < 16; value += 1) {
  const digit = value.toString(16);
  NIBBLE_BY_CHAR_CODE[digit.charCodeAt(0)] = value;
  NIBBLE_BY_CHAR_CODE[digit.toUpperCase().charCodeAt(0)] = value;
}

function nibbleAt(hex: string, position: number): number {
  const code = hex.charCodeAt(position);
  return code < 128 ? (NIBBLE_BY_CHAR_CODE[code] ?? INVALID_NIBBLE) : INVALID_NIBBLE;
}

/** Decodes a hexadecimal string (either case). Throws `FairnessInputError` on malformed input. */
export function hexToBytes(hex: string): Uint8Array {
  if (typeof hex !== 'string' || hex.length % 2 !== 0) {
    throw new FairnessInputError('expected an even-length hexadecimal string');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    const high = nibbleAt(hex, 2 * i);
    const low = nibbleAt(hex, 2 * i + 1);
    if (high === INVALID_NIBBLE || low === INVALID_NIBBLE) {
      throw new FairnessInputError('expected an even-length hexadecimal string');
    }
    out[i] = (high << 4) | low;
  }
  return out;
}

/** Decodes a 256-bit seed given as 64 hexadecimal characters. The error never echoes the value. */
export function seedToBytes(seed: string): Uint8Array {
  if (typeof seed !== 'string' || seed.length !== SEED_HEX_LENGTH) {
    throw new FairnessInputError(SEED_FORMAT_MESSAGE);
  }
  try {
    return hexToBytes(seed);
  } catch (error: unknown) {
    if (error instanceof FairnessInputError) {
      throw new FairnessInputError(SEED_FORMAT_MESSAGE);
    }
    throw error;
  }
}

const UTF8_ENCODER = new TextEncoder();
// One-entry memo: the public salt is the same for every round, and it is not a secret.
let lastText = '';
let lastTextBytes = new Uint8Array(0);

/** UTF-8 bytes of a string, without any normalization. The result must not be mutated. */
export function utf8ToBytes(text: string): Uint8Array {
  if (text !== lastText) {
    lastTextBytes = UTF8_ENCODER.encode(text);
    lastText = text;
  }
  return lastTextBytes;
}
