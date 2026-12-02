import { ERROR_CODES } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { ERROR_LABELS, errorLabel } from './errors.js';

describe('error labels (J4-I4)', () => {
  it.each(ERROR_CODES)('%s has a French label', (code) => {
    expect(errorLabel(code).length).toBeGreaterThan(8);
    expect(errorLabel(code)).not.toContain(code);
  });

  it('has no label for a code the protocol does not know', () => {
    expect(Object.keys(ERROR_LABELS).sort()).toEqual([...ERROR_CODES].sort());
  });

  it('WALLET_UNAVAILABLE promises only the rollback of the debit (D-057)', () => {
    const label = errorLabel('WALLET_UNAVAILABLE').toLowerCase();
    expect(label).toContain('tout prélèvement est annulé');
    expect(label).not.toMatch(/aucun débit|rien n.a été (débité|prélevé)/);
  });
});
