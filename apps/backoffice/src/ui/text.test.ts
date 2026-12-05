import { describe, expect, it } from 'vitest';

import { quote } from './text.js';

describe('quote', () => {
  it('uses French quotation marks with no-break spaces', () => {
    expect(quote('Synthèse')).toBe('«\u00A0Synthèse\u00A0»');
  });
});
