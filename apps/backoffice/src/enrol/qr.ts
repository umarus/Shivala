/**
 * A QR code encoder (ISO/IEC 18004), written for the enrolment page (D-120): the `otpauth://`
 * URI of the API is drawn IN the page, never sent to a service outside. Byte mode only, error
 * correction level M (15 % of the symbol may be lost), versions 1 to 40, the eight masks tried
 * and the one with the lowest penalty kept. No dependency.
 *
 * Built after the public description of the standard (the structure follows the well-known
 * « QR Code generator » of Project Nayuki, MIT); tested against the vectors of the standard
 * (Reed-Solomon, format and version information) and, during development, decoded by the QR
 * reader of OpenCV for every version reached by the lengths tried (see `qr.test.ts`).
 */

/** `modules[y][x]`: `true` is a dark module. */
export interface QrCode {
  readonly version: number;
  readonly size: number;
  readonly mask: number;
  readonly modules: readonly (readonly boolean[])[];
}

/** Level M: error correction codewords per block, by version (index 0 unused). */
const ECC_CODEWORDS_PER_BLOCK_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28] as const;
/** Level M: number of error correction blocks, by version (index 0 unused). */
const ECC_BLOCKS_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49] as const;
/** The two bits of level M in the format information. */
const FORMAT_BITS_M = 0b00;

export const QR_MIN_VERSION = 1;
export const QR_MAX_VERSION = 40;

function at<T>(values: readonly T[], index: number): T {
  const value = values[index];
  if (value === undefined) throw new RangeError(`qr: index ${index} out of range`);
  return value;
}

function bit(value: number, index: number): boolean {
  return ((value >>> index) & 1) !== 0;
}

/** Modules of a version that carry data and error correction (all but the function patterns). */
export function rawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const alignments = Math.floor(version / 7) + 2;
    result -= (25 * alignments - 10) * alignments - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

/** Data codewords of a version at level M. */
export function dataCodewords(version: number): number {
  return Math.floor(rawDataModules(version) / 8) - at(ECC_CODEWORDS_PER_BLOCK_M, version) * at(ECC_BLOCKS_M, version);
}

/** Bytes a version holds at level M in byte mode (mode 4 bits, length 8 or 16 bits). */
export function byteCapacity(version: number): number {
  const countBits = version <= 9 ? 8 : 16;
  return Math.floor((dataCodewords(version) * 8 - 4 - countBits) / 8);
}

// --- Reed-Solomon over GF(2^8), polynomial x^8 + x^4 + x^3 + x^2 + 1 ---

function multiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function divisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = multiply(at(result, j), root);
      if (j + 1 < degree) result[j] = at(result, j) ^ at(result, j + 1);
    }
    root = multiply(root, 0x02);
  }
  return result;
}

/** The `degree` error correction codewords of `data`. */
export function reedSolomon(data: readonly number[], degree: number): number[] {
  const generator = divisor(degree);
  const result = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ (result.shift() ?? 0);
    result.push(0);
    for (let i = 0; i < degree; i += 1) result[i] = at(result, i) ^ multiply(at(generator, i), factor);
  }
  return result;
}

/** The 15 bits of the format information (level M, `mask`), BCH-protected and masked. */
export function formatBits(mask: number): number {
  const data = (FORMAT_BITS_M << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** The 18 bits of the version information (versions 7 and up). */
export function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

/** Centres of the alignment patterns, on each axis. */
export function alignmentPositions(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const result = [6];
  for (let position = version * 4 + 17 - 7; result.length < count; position -= step) result.splice(1, 0, position);
  return result;
}

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

class Matrix {
  readonly size: number;
  readonly dark: boolean[][];
  readonly reserved: boolean[][];

  constructor(size: number) {
    this.size = size;
    this.dark = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  }

  setFunction(x: number, y: number, dark: boolean): void {
    at(this.dark, y)[x] = dark;
    at(this.reserved, y)[x] = true;
  }

  isDark(x: number, y: number): boolean {
    return at(at(this.dark, y), x);
  }

  isReserved(x: number, y: number): boolean {
    return at(at(this.reserved, y), x);
  }
}

function drawFinder(matrix: Matrix, cx: number, cy: number): void {
  for (let dy = -4; dy <= 4; dy += 1) {
    for (let dx = -4; dx <= 4; dx += 1) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= matrix.size || y >= matrix.size) continue;
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      matrix.setFunction(x, y, distance !== 2 && distance !== 4);
    }
  }
}

function drawFormat(matrix: Matrix, mask: number): void {
  const bits = formatBits(mask);
  const size = matrix.size;
  for (let i = 0; i <= 5; i += 1) matrix.setFunction(8, i, bit(bits, i));
  matrix.setFunction(8, 7, bit(bits, 6));
  matrix.setFunction(8, 8, bit(bits, 7));
  matrix.setFunction(7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i += 1) matrix.setFunction(14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i += 1) matrix.setFunction(size - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i += 1) matrix.setFunction(8, size - 15 + i, bit(bits, i));
  // The dark module, always dark.
  matrix.setFunction(8, size - 8, true);
}

function drawFunctionPatterns(matrix: Matrix, version: number): void {
  const size = matrix.size;
  for (let i = 0; i < size; i += 1) {
    matrix.setFunction(6, i, i % 2 === 0);
    matrix.setFunction(i, 6, i % 2 === 0);
  }
  drawFinder(matrix, 3, 3);
  drawFinder(matrix, size - 4, 3);
  drawFinder(matrix, 3, size - 4);
  const positions = alignmentPositions(version);
  const last = positions.length - 1;
  positions.forEach((cx, i) =>
    positions.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) matrix.setFunction(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  drawFormat(matrix, 0); // reserved now, written for real once the mask is chosen
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      matrix.setFunction(a, b, bit(bits, i));
      matrix.setFunction(b, a, bit(bits, i));
    }
  }
}

/** Data and error correction, split in blocks and interleaved (§7.6). */
function interleave(data: readonly number[], version: number): number[] {
  const blocks = at(ECC_BLOCKS_M, version);
  const eccLength = at(ECC_CODEWORDS_PER_BLOCK_M, version);
  const raw = Math.floor(rawDataModules(version) / 8);
  const shortBlocks = blocks - (raw % blocks);
  const shortLength = Math.floor(raw / blocks);
  const all: number[][] = [];
  for (let i = 0, k = 0; i < blocks; i += 1) {
    const length = shortLength - eccLength + (i < shortBlocks ? 0 : 1);
    const block = data.slice(k, k + length);
    k += length;
    const ecc = reedSolomon(block, eccLength);
    // Short blocks get a hole where long blocks have their last data codeword.
    all.push(i < shortBlocks ? [...block, -1, ...ecc] : [...block, ...ecc]);
  }
  const result: number[] = [];
  for (let i = 0; i <= shortLength; i += 1) {
    for (const block of all) {
      const value = block[i];
      if (value !== undefined && value !== -1) result.push(value);
    }
  }
  return result;
}

function drawCodewords(matrix: Matrix, codewords: readonly number[]): void {
  const size = matrix.size;
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (matrix.isReserved(x, y) || i >= codewords.length * 8) continue;
        at(matrix.dark, y)[x] = bit(at(codewords, i >>> 3), 7 - (i & 7));
        i += 1;
      }
    }
  }
}

function applyMask(matrix: Matrix, mask: number): void {
  const test = at(MASKS, mask);
  for (let y = 0; y < matrix.size; y += 1) {
    for (let x = 0; x < matrix.size; x += 1) {
      if (!matrix.isReserved(x, y) && test(x, y)) at(matrix.dark, y)[x] = !matrix.isDark(x, y);
    }
  }
}

/** The penalty of a finished symbol (§7.8.3): runs, 2 x 2 blocks, finder-like patterns, balance. */
export function penalty(modules: readonly (readonly boolean[])[]): number {
  const size = modules.length;
  const get = (x: number, y: number): boolean => at(at(modules, y), x);
  let score = 0;
  const lines = (read: (a: number, b: number) => boolean): void => {
    for (let a = 0; a < size; a += 1) {
      let run = 1;
      for (let b = 1; b <= size; b += 1) {
        if (b < size && read(a, b) === read(a, b - 1)) {
          run += 1;
          continue;
        }
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
      // 1:1:3:1:1 with four light modules on one side (outside the symbol counts as light).
      for (let b = -4; b < size; b += 1) {
        const value = (k: number): boolean => k >= 0 && k < size && read(a, k);
        const core = value(b) && !value(b + 1) && value(b + 2) && value(b + 3) && value(b + 4) && !value(b + 5) && value(b + 6);
        if (!core) continue;
        const lightBefore = !value(b - 1) && !value(b - 2) && !value(b - 3) && !value(b - 4);
        const lightAfter = !value(b + 7) && !value(b + 8) && !value(b + 9) && !value(b + 10);
        if (lightBefore || lightAfter) score += 40;
      }
    }
  };
  lines((y, x) => get(x, y));
  lines((x, y) => get(x, y));
  let dark = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (get(x, y)) dark += 1;
      if (x + 1 < size && y + 1 < size && get(x, y) === get(x + 1, y) && get(x, y) === get(x, y + 1) && get(x, y) === get(x + 1, y + 1)) score += 3;
    }
  }
  const total = size * size;
  score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
  return score;
}

/** Encodes `text` (UTF-8, byte mode, level M) in the smallest version that holds it. */
export function encodeQr(text: string, options: { readonly mask?: number } = {}): QrCode {
  const bytes = [...new TextEncoder().encode(text)];
  let version = QR_MIN_VERSION;
  while (version <= QR_MAX_VERSION && byteCapacity(version) < bytes.length) version += 1;
  if (version > QR_MAX_VERSION) throw new RangeError(`qr: ${bytes.length} bytes do not fit in a QR code at level M`);

  // Bits: mode (byte = 0100), length, the bytes; terminator, padding to a byte, pad codewords.
  const bits: boolean[] = [];
  const push = (value: number, length: number): void => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push(bit(value, i));
  };
  push(0b0100, 4);
  push(bytes.length, version <= 9 ? 8 : 16);
  for (const byte of bytes) push(byte, 8);
  const capacityBits = dataCodewords(version) * 8;
  push(0, Math.min(4, capacityBits - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacityBits; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, value) => (byte << 1) | (value ? 1 : 0), 0));

  const size = version * 4 + 17;
  const matrix = new Matrix(size);
  drawFunctionPatterns(matrix, version);
  drawCodewords(matrix, interleave(data, version));

  const tryMask = (mask: number): boolean[][] => {
    applyMask(matrix, mask);
    drawFormat(matrix, mask);
    const copy = matrix.dark.map((row) => [...row]);
    applyMask(matrix, mask); // XOR again: back to the unmasked data
    return copy;
  };
  let best = options.mask ?? 0;
  if (options.mask === undefined) {
    let lowest = Number.POSITIVE_INFINITY;
    for (let mask = 0; mask < MASKS.length; mask += 1) {
      const score = penalty(tryMask(mask));
      if (score < lowest) {
        lowest = score;
        best = mask;
      }
    }
  }
  return { version, size, mask: best, modules: tryMask(best) };
}

/**
 * The symbol as an SVG path (one `M x y h1 v1 h-1 z` per dark module, rows merged), with a quiet
 * zone of four modules: the page draws it in an `<svg>` element, white behind, at any size.
 */
export function qrPath(code: QrCode, quietZone = 4): { readonly viewBox: string; readonly d: string } {
  const parts: string[] = [];
  code.modules.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x += 1;
        continue;
      }
      let end = x;
      while (end < row.length && row[end]) end += 1;
      parts.push(`M${x + quietZone} ${y + quietZone}h${end - x}v1h${x - end}z`);
      x = end;
    }
  });
  const side = code.size + quietZone * 2;
  return { viewBox: `0 0 ${side} ${side}`, d: parts.join('') };
}
