import { describe, expect, it } from 'vitest';

import { ERROR_CODES } from '../net/protocol.js';
import { ERROR_LABELS, errorLabel } from './errors.js';

describe('error labels (J4-I4; codes of protocol version 8, J6-I7)', () => {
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

  it('GAME_SUSPENDED and PLAYER_EXCLUDED say what happens, never why (D-107)', () => {
    expect(errorLabel('GAME_SUSPENDED')).toContain('suspendues');
    expect(errorLabel('PLAYER_EXCLUDED')).toContain('ne pouvez plus miser');
    for (const code of ['GAME_SUSPENDED', 'PLAYER_EXCLUDED'] as const) expect(errorLabel(code)).toContain('mises en cours vont à leur terme');
  });
});
