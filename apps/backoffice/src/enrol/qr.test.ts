import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { BACKOFFICE_ADDITION_EXAMPLES } from '@shivala/protocol/backoffice';

import { alignmentPositions, byteCapacity, encodeQr, formatBits, qrPath, reedSolomon, versionBits } from './qr.js';

const URI = BACKOFFICE_ADDITION_EXAMPLES.startEnrollment.response.otpauthUri;
const rowsOf = (modules: readonly (readonly boolean[])[]): string => modules.map((row) => row.map((dark) => (dark ? '1' : '0')).join('')).join('\n');

describe('QR code encoder (enrolment page, D-120)', () => {
  it('computes the Reed-Solomon codewords of the standard example (« HELLO WORLD », 1-M)', () => {
    expect(reedSolomon([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it('writes the format information of level M as the table of the standard, for the eight masks', () => {
    const table = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
    expect(table.map((_bits, mask) => formatBits(mask).toString(2).padStart(15, '0'))).toEqual(table);
  });

  it('writes the version information and places the alignment patterns as the standard', () => {
    expect(versionBits(7).toString(2).padStart(18, '0')).toBe('000111110010010100');
    expect(versionBits(40).toString(2).padStart(18, '0')).toBe('101000110001101001');
    expect(alignmentPositions(1)).toEqual([]);
    expect(alignmentPositions(7)).toEqual([6, 22, 38]);
    expect(alignmentPositions(32)).toEqual([6, 34, 60, 86, 112, 138]);
    expect(alignmentPositions(40)).toEqual([6, 30, 58, 86, 114, 142, 170]);
  });

  it('holds as many bytes per version as the capacity table of level M', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 40].map(byteCapacity)).toEqual([14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 666, 2331]);
  });

  it('chooses the smallest version that holds the text, and refuses what no version holds', () => {
    expect(encodeQr('a'.repeat(14)).version).toBe(1);
    expect(encodeQr('a'.repeat(15)).version).toBe(2);
    expect(encodeQr('é'.repeat(7)).version).toBe(1); // 14 bytes in UTF-8
    expect(() => encodeQr('a'.repeat(2_332))).toThrow(RangeError);
  });

  it('draws the function patterns: three finders, timing lines, the dark module, both copies of the format', () => {
    const code = encodeQr(URI);
    const { size, modules } = code;
    expect(size).toBe(code.version * 4 + 17);
    const dark = (x: number, y: number): boolean => modules[y]?.[x] === true;
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) {
      for (let d = -3; d <= 3; d += 1) {
        expect(dark(cx + d, cy - 3) && dark(cx + d, cy + 3) && dark(cx - 3, cy + d) && dark(cx + 3, cy + d)).toBe(true);
        expect(dark(cx + d, cy)).toBe(Math.abs(d) !== 2);
      }
    }
    for (let i = 8; i < size - 8; i += 1) {
      expect(dark(i, 6)).toBe(i % 2 === 0);
      expect(dark(6, i)).toBe(i % 2 === 0);
    }
    expect(dark(8, size - 8)).toBe(true);
    const bits = formatBits(code.mask);
    const first = [0, 1, 2, 3, 4, 5, 7, 8].map((y) => dark(8, y));
    const second = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => dark(size - 1 - i, 8));
    expect(first.slice(0, 6)).toEqual(second.slice(0, 6));
    expect(second).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => ((bits >>> i) & 1) === 1));
  });

  // Every symbol below was decoded back to its text by the QR reader of OpenCV 5.0 when the
  // encoder was written (2026-12-05: 250 symbols, versions 1 to 40, masks 0 to 7, ASCII and UTF-8):
  // this fixes the result, so that a change of the encoder is seen.
  it('gives, for the example URI of the contract, the symbol that a QR reader decoded back to the URI', () => {
    const code = encodeQr(URI);
    expect([code.version, code.mask]).toEqual([8, 6]);
    expect(createHash('sha256').update(rowsOf(code.modules)).digest('hex')).toBe('411d16518095842adef9fc2b22c2c80a8306a9a044643f7a331264f58cc09463');
  });

  it('is the same symbol whatever mask was asked when the asked mask is the best one, and differs for another', () => {
    const best = encodeQr(URI);
    expect(rowsOf(encodeQr(URI, { mask: best.mask }).modules)).toBe(rowsOf(best.modules));
    expect(rowsOf(encodeQr(URI, { mask: (best.mask + 1) % 8 }).modules)).not.toBe(rowsOf(best.modules));
  });

  it('draws one path of dark modules inside a quiet zone of four modules', () => {
    const code = encodeQr('Shivala');
    const { viewBox, d } = qrPath(code);
    expect(viewBox).toBe(`0 0 ${code.size + 8} ${code.size + 8}`);
    // The top-left finder starts at (4, 4) with a run of seven dark modules.
    expect(d.startsWith('M4 4h7v1h-7z')).toBe(true);
    const darkCount = code.modules.flat().filter(Boolean).length;
    const drawn = [...d.matchAll(/h(\d+)v1/g)].reduce((sum, match) => sum + Number(match[1]), 0);
    expect(drawn).toBe(darkCount);
  });
});
