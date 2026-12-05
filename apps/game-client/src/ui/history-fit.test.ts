import { describe, expect, it } from 'vitest';

import { chipsThatFit } from './history-fit.js';

describe('history strip (EC-70): only whole chips', () => {
  it('keeps the chips that fit whole, gaps counted', () => {
    expect(chipsThatFit([51, 44, 44, 44], 3, 200)).toBe(4); // 51 + 3 + 44 + 3 + 44 + 3 + 44 = 192
    expect(chipsThatFit([51, 44, 44, 44], 3, 191)).toBe(3);
    expect(chipsThatFit([51, 44, 44, 44], 3, 50)).toBe(0);
  });

  it('keeps a chip that ends on the edge, rounding of half a pixel included', () => {
    expect(chipsThatFit([50, 50], 6, 106)).toBe(2);
    expect(chipsThatFit([50, 50.4], 6, 106)).toBe(2);
    expect(chipsThatFit([50, 51], 6, 106)).toBe(1);
  });

  it('keeps every chip when there is room, none when there are none', () => {
    expect(chipsThatFit([], 6, 300)).toBe(0);
    expect(chipsThatFit([40, 40], 6, 1_000)).toBe(2);
  });
});
