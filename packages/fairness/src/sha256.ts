import type { HashProvider } from './hash.js';

/**
 * Portable SHA-256 (FIPS 180-4) and HMAC-SHA256 (RFC 2104), with no dependency at all,
 * so that the fairness computation runs unchanged in a browser.
 * Checked in the tests against the FIPS / RFC 4231 vectors and against `node:crypto`.
 */

const BLOCK_BYTES = 64;
const DIGEST_BYTES = 32;

// Signed 32-bit integers throughout (`| 0`): JavaScript engines keep them unboxed, which is
// several times faster than unsigned values above 2^31. The bit patterns are the same.
// prettier-ignore
const ROUND_CONSTANTS = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

// prettier-ignore
const INITIAL_STATE = new Int32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

// Non-null assertions below: every index is within the bounds of a fixed-size typed array.
function compress(state: Int32Array, data: Uint8Array, offset: number, w: Int32Array): void {
  for (let i = 0; i < 16; i += 1) {
    const j = offset + 4 * i;
    w[i] = (data[j]! << 24) | (data[j + 1]! << 16) | (data[j + 2]! << 8) | data[j + 3]!;
  }
  for (let i = 16; i < 64; i += 1) {
    const w15 = w[i - 15]!;
    const w2 = w[i - 2]!;
    const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
    const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
    w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
  }

  let a = state[0]! | 0;
  let b = state[1]! | 0;
  let c = state[2]! | 0;
  let d = state[3]! | 0;
  let e = state[4]! | 0;
  let f = state[5]! | 0;
  let g = state[6]! | 0;
  let h = state[7]! | 0;

  for (let i = 0; i < 64; i += 1) {
    const sigma1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const choice = (e & f) ^ (~e & g);
    const t1 = (h + sigma1 + choice + ROUND_CONSTANTS[i]! + w[i]!) | 0;
    const sigma0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const majority = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (sigma0 + majority) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }

  state[0] = (state[0]! + a) | 0;
  state[1] = (state[1]! + b) | 0;
  state[2] = (state[2]! + c) | 0;
  state[3] = (state[3]! + d) | 0;
  state[4] = (state[4]! + e) | 0;
  state[5] = (state[5]! + f) | 0;
  state[6] = (state[6]! + g) | 0;
  state[7] = (state[7]! + h) | 0;
}

// Scratch buffers reused by every call (allocating typed arrays dominates the cost of hashing
// short inputs). This is safe because the code is synchronous and single-threaded; the byte
// buffers are wiped after each use so that no key material lingers in them.
const SCHEDULE = new Int32Array(64);
const STATE = new Int32Array(8);
const SCRATCH_BYTES = 4 * BLOCK_BYTES;
const SCRATCH_INPUT = new Uint8Array(SCRATCH_BYTES);
const SCRATCH_OUTER = new Uint8Array(2 * BLOCK_BYTES);

function paddedLengthFor(length: number): number {
  return Math.ceil((length + 9) / BLOCK_BYTES) * BLOCK_BYTES;
}

/**
 * Hashes the first `length` bytes of `buffer`, using its first `paddedLengthFor(length)` bytes
 * (which must be zero beyond `length`), and writes the 32-byte digest into `out` at `outOffset`.
 */
function hashInPlace(buffer: Uint8Array, length: number, out: Uint8Array, outOffset: number): void {
  // Padding: 0x80, zeros, then the bit length on 64 bits, big-endian.
  const paddedLength = paddedLengthFor(length);
  buffer[length] = 0x80;
  const highBits = Math.floor(length / 0x20000000);
  const lowBits = (length << 3) >>> 0;
  for (let i = 0; i < 4; i += 1) {
    buffer[paddedLength - 8 + i] = (highBits >>> (24 - 8 * i)) & 0xff;
    buffer[paddedLength - 4 + i] = (lowBits >>> (24 - 8 * i)) & 0xff;
  }

  STATE.set(INITIAL_STATE);
  for (let offset = 0; offset < paddedLength; offset += BLOCK_BYTES) {
    compress(STATE, buffer, offset, SCHEDULE);
  }

  for (let i = 0; i < 8; i += 1) {
    const word = STATE[i]!;
    const j = outOffset + 4 * i;
    out[j] = word >>> 24;
    out[j + 1] = (word >>> 16) & 0xff;
    out[j + 2] = (word >>> 8) & 0xff;
    out[j + 3] = word & 0xff;
  }
}

/** A zeroed work buffer of at least `paddedLength` bytes: the shared scratch when it fits. */
function inputBuffer(paddedLength: number): Uint8Array {
  return paddedLength <= SCRATCH_BYTES ? SCRATCH_INPUT : new Uint8Array(paddedLength);
}

/** SHA-256 digest (32 bytes). */
export function sha256(data: Uint8Array): Uint8Array {
  const paddedLength = paddedLengthFor(data.length);
  const buffer = inputBuffer(paddedLength);
  const digest = new Uint8Array(DIGEST_BYTES);
  buffer.set(data);
  hashInPlace(buffer, data.length, digest, 0);
  buffer.fill(0, 0, paddedLength);
  return digest;
}

/** HMAC-SHA256 tag (32 bytes), RFC 2104: H((K ^ opad) || H((K ^ ipad) || message)). */
export function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  // sha256() must complete (it uses the scratch buffer) before the scratch is filled below.
  const blockKey = key.length > BLOCK_BYTES ? sha256(key) : key;
  const innerLength = BLOCK_BYTES + message.length;
  const innerPaddedLength = paddedLengthFor(innerLength);
  const outerLength = BLOCK_BYTES + DIGEST_BYTES;
  const inner = inputBuffer(innerPaddedLength);
  const outer = SCRATCH_OUTER;
  const tag = new Uint8Array(DIGEST_BYTES);
  for (let i = 0; i < BLOCK_BYTES; i += 1) {
    const keyByte = i < blockKey.length ? blockKey[i]! : 0;
    inner[i] = keyByte ^ 0x36;
    outer[i] = keyByte ^ 0x5c;
  }
  inner.set(message, BLOCK_BYTES);
  hashInPlace(inner, innerLength, outer, BLOCK_BYTES);
  hashInPlace(outer, outerLength, tag, 0);
  inner.fill(0, 0, innerPaddedLength);
  outer.fill(0);
  return tag;
}

/** Dependency-free provider: the default everywhere, and the one to use in a browser. */
export const pureHashProvider: HashProvider = Object.freeze({ sha256, hmacSha256 });
