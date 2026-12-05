import { describe, expect, it } from 'vitest';

import { BACKOFFICE_ERROR_CODES, BACKOFFICE_ROLES } from '@shivala/protocol/backoffice';
import { CURRENCIES } from '@shivala/protocol';

import { CURRENCY_NAMES, ERROR_LABELS, ROLE_LABELS } from './labels.js';

describe('French labels', () => {
  it('cover every error code, role and currency of the contract, and nothing else', () => {
    expect(Object.keys(ERROR_LABELS).sort()).toEqual([...BACKOFFICE_ERROR_CODES].sort());
    expect(Object.keys(ROLE_LABELS).sort()).toEqual([...BACKOFFICE_ROLES].sort());
    expect(Object.keys(CURRENCY_NAMES).sort()).toEqual([...CURRENCIES].sort());
  });

  it('are sentences, never a raw code', () => {
    for (const label of [...Object.values(ERROR_LABELS), ...Object.values(ROLE_LABELS)]) {
      expect(label).not.toMatch(/[A-Z]{3,}_[A-Z]/);
      expect(label.length).toBeGreaterThan(4);
    }
  });
});
