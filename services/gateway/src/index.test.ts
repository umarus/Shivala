import { describe, expect, it } from 'vitest';

import { VERSION } from './index.js';

describe('@shivala/gateway skeleton', () => {
  it('exposes a version string', () => {
    expect(VERSION).toBe('0.0.0');
  });
});
