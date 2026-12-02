import { describe, expect, it } from 'vitest';

import { VERSION } from './index.js';

describe('@shivala/engine skeleton', () => {
  it('exposes the version of the milestone it was last delivered for (D-089)', () => {
    expect(VERSION).toBe('0.2.0');
  });
});
