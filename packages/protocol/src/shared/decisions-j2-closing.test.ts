import { describe, expect, it } from 'vitest';

import {
  BET_STATUS_TRANSITIONS,
  DEBIT_OUTCOMES,
  ROLLBACK_DUTY_BY_DEBIT_OUTCOME,
  SAFETY_ROLLBACK_DEBIT_OUTCOMES,
  debitOutcomeIsFollowedByRollback,
  debitOutcomeRequiresRollback,
} from './transitions.js';

// Closing review of milestone 2 (J2-A2): D-081, EC-50 (a).

describe('D-081 — safety rollback after a refused debit', () => {
  it('leaves the duty table as it was: no rollback is OWED after a refusal (D-067)', () => {
    expect(ROLLBACK_DUTY_BY_DEBIT_OUTCOME.REFUSED).toBe('NEVER');
    expect(debitOutcomeRequiresRollback('REFUSED')).toBe(false);
  });

  it('names REFUSED, and only REFUSED, as the outcome followed by a safety rollback', () => {
    expect(SAFETY_ROLLBACK_DEBIT_OUTCOMES).toEqual(['REFUSED']);
    for (const outcome of SAFETY_ROLLBACK_DEBIT_OUTCOMES) {
      expect(ROLLBACK_DUTY_BY_DEBIT_OUTCOME[outcome]).toBe('NEVER');
    }
  });

  it('with the safety rollback on (default), every outcome but OK is followed by a rollback', () => {
    expect(DEBIT_OUTCOMES.filter((outcome) => debitOutcomeIsFollowedByRollback(outcome))).toEqual(['REFUSED', 'ERROR', 'UNKNOWN']);
    expect(debitOutcomeIsFollowedByRollback('OK')).toBe(false);
  });

  it('with the safety rollback off, only the owed rollbacks are left (D-067)', () => {
    expect(DEBIT_OUTCOMES.filter((outcome) => debitOutcomeIsFollowedByRollback(outcome, false))).toEqual(
      DEBIT_OUTCOMES.filter(debitOutcomeRequiresRollback),
    );
  });

  it('never concerns a bet that plays: a refused debit ends its bet CANCELLED, with no movement owed', () => {
    const refused = BET_STATUS_TRANSITIONS.filter((transition) => transition.trigger === 'DEBIT_REFUSED');
    expect(refused).toEqual([{ from: 'PENDING', to: 'CANCELLED', trigger: 'DEBIT_REFUSED', walletMovement: null }]);
  });
});
