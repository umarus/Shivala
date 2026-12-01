import { describe, expect, it } from 'vitest';

import { OPERATIONAL_ALERTS } from './alerts.js';
import { ERROR_CODES } from './error-codes.js';
import {
  REFUSED_CREDIT_EXAMPLE,
  REFUSED_CREDIT_PAYOUT_DEADLINE_MS,
  REFUSED_CREDIT_PAYOUT_STATUSES,
  isRefusedCreditPayoutOverdue,
  refusedCreditPayoutDueAtMs,
  refusedCreditSchema,
  refusedCreditsReportSchema,
} from './refused-credit.js';
import {
  BET_STATUS_TRANSITIONS,
  DEBIT_OUTCOMES,
  ROLLBACK_DUTY_BY_DEBIT_OUTCOME,
  debitOutcomeRequiresRollback,
} from './transitions.js';
import { validate } from './validation.js';

/**
 * Decisions taken at the opening of milestone 2 (D-063 to D-068), as far as the shared
 * contracts state them. D-063 (notice) is tested with D-055 in decisions-j1-closing.test.ts;
 * D-064 and D-065 (engine events) in ../internal/event-resolution.test.ts.
 */

describe('a rejected debit is rolled back like an unknown outcome (D-067, EC-50 b)', () => {
  it('names the four outcomes of a debit and gives each one its rollback duty', () => {
    expect(DEBIT_OUTCOMES).toEqual(['OK', 'REFUSED', 'ERROR', 'UNKNOWN']);
    expect(Object.keys(ROLLBACK_DUTY_BY_DEBIT_OUTCOME).sort()).toEqual([...DEBIT_OUTCOMES].sort());
  });

  it('ERROR and UNKNOWN always send a rollback; a refusal never does; a success only if the bet ends unplayed', () => {
    expect(ROLLBACK_DUTY_BY_DEBIT_OUTCOME).toEqual({
      OK: 'IF_BET_ENDS_UNPLAYED',
      REFUSED: 'NEVER',
      ERROR: 'ALWAYS',
      UNKNOWN: 'ALWAYS',
    });
    expect(DEBIT_OUTCOMES.filter(debitOutcomeRequiresRollback)).toEqual(['ERROR', 'UNKNOWN']);
  });

  it('the transition of a bet whose debit has no usable answer carries the rollback; a refusal carries none', () => {
    const fromPending = BET_STATUS_TRANSITIONS.filter((transition) => transition.from === 'PENDING' && transition.to === 'CANCELLED');
    expect(fromPending.find((transition) => transition.trigger === 'DEBIT_UNRESOLVED_AT_CLOSE')?.walletMovement).toBe('ROLLBACK');
    expect(fromPending.find((transition) => transition.trigger === 'DEBIT_REFUSED')?.walletMovement).toBeNull();
  });

  it('the cancellation of a debit without a known outcome has its immediate alert', () => {
    expect(OPERATIONAL_ALERTS.DEBIT_CANCELLED_UNRESOLVED).toBe('IMMEDIATE');
  });
});

describe('a gain whose credit is refused is paid by customer service within 24 hours (D-066, Q-20)', () => {
  const entry = REFUSED_CREDIT_EXAMPLE;
  const DAY = 86_400_000;

  it('the deadline is 24 hours, a constant of the code', () => {
    expect(REFUSED_CREDIT_PAYOUT_DEADLINE_MS).toBe(DAY);
    expect(refusedCreditPayoutDueAtMs(entry.refusedAtMs)).toBe(entry.refusedAtMs + DAY);
  });

  it('has an immediate alert for customer service and a threshold alert at the deadline, never shown to a player', () => {
    expect(OPERATIONAL_ALERTS.CREDIT_REFUSED_PAYOUT_DUE).toBe('IMMEDIATE');
    expect(OPERATIONAL_ALERTS.REFUSED_CREDIT_PAYOUT_OVERDUE).toBe('THRESHOLD');
    expect(OPERATIONAL_ALERTS.WALLET_MOVEMENT_REFUSED).toBe('IMMEDIATE');
    const shown: readonly string[] = ERROR_CODES;
    expect(shown).not.toContain('CREDIT_REFUSED_PAYOUT_DUE');
    expect(shown).not.toContain('REFUSED_CREDIT_PAYOUT_OVERDUE');
  });

  it('accepts its example and requires every field', () => {
    expect(validate(refusedCreditSchema, entry).ok).toBe(true);
    for (const key of Object.keys(entry)) {
      const { [key as keyof typeof entry]: _removed, ...rest } = entry;
      expect(validate(refusedCreditSchema, rest).ok, key).toBe(false);
    }
    expect(validate(refusedCreditSchema, { ...entry, crashPointCents: 245 }).ok).toBe(false);
  });

  it('the amount owed is a positive whole amount and the movement is the credit of the bet', () => {
    expect(validate(refusedCreditSchema, { ...entry, amount: 0 }).ok).toBe(false);
    expect(validate(refusedCreditSchema, { ...entry, amount: 1_370.5 }).ok).toBe(false);
    expect(validate(refusedCreditSchema, { ...entry, txId: 'b-7:debit' }).ok).toBe(false);
    expect(validate(refusedCreditSchema, { ...entry, txId: 'b-8:credit' }).ok).toBe(false);
  });

  it('the deadline cannot be moved: it is the refusal plus 24 hours, to the millisecond', () => {
    expect(validate(refusedCreditSchema, { ...entry, payoutDueAtMs: entry.payoutDueAtMs + 1 }).ok).toBe(false);
    expect(validate(refusedCreditSchema, { ...entry, payoutDueAtMs: entry.payoutDueAtMs - 1 }).ok).toBe(false);
  });

  it('PAID requires the instant and the reference of the payment; DUE forbids them', () => {
    expect(REFUSED_CREDIT_PAYOUT_STATUSES).toEqual(['DUE', 'PAID']);
    const paid = { ...entry, status: 'PAID', paidAtMs: entry.refusedAtMs + 3_600_000, paymentReference: 'SC-2026-0001' };
    expect(validate(refusedCreditSchema, paid).ok).toBe(true);
    expect(validate(refusedCreditSchema, { ...paid, paymentReference: null }).ok).toBe(false);
    expect(validate(refusedCreditSchema, { ...paid, paidAtMs: null }).ok).toBe(false);
    expect(validate(refusedCreditSchema, { ...paid, paidAtMs: entry.refusedAtMs - 1 }).ok).toBe(false);
    expect(validate(refusedCreditSchema, { ...entry, paidAtMs: entry.refusedAtMs + 1 }).ok).toBe(false);
    expect(validate(refusedCreditSchema, { ...entry, paymentReference: 'SC-2026-0001' }).ok).toBe(false);
  });

  it('a gain is overdue once its deadline is passed and it is still owed', () => {
    expect(isRefusedCreditPayoutOverdue(entry, entry.payoutDueAtMs)).toBe(false);
    expect(isRefusedCreditPayoutOverdue(entry, entry.payoutDueAtMs + 1)).toBe(true);
    expect(isRefusedCreditPayoutOverdue({ status: 'PAID', payoutDueAtMs: entry.payoutDueAtMs }, entry.payoutDueAtMs + DAY)).toBe(false);
  });

  it('the report lists every gain still owed, once, with counts that match the list', () => {
    const second = { ...entry, betId: 'b-9', txId: 'b-9:credit', refusedAtMs: entry.refusedAtMs + 60_000, payoutDueAtMs: entry.payoutDueAtMs + 60_000 };
    const asOfMs = entry.payoutDueAtMs + 1;
    const report = { asOfMs, due: [entry, second], totals: { due: 2, overdue: 1, paid: 5 } };
    expect(validate(refusedCreditsReportSchema, report).ok).toBe(true);
    expect(validate(refusedCreditsReportSchema, { asOfMs, due: [], totals: { due: 0, overdue: 0, paid: 0 } }).ok).toBe(true);
    expect(validate(refusedCreditsReportSchema, { ...report, totals: { due: 1, overdue: 1, paid: 5 } }).ok).toBe(false);
    expect(validate(refusedCreditsReportSchema, { ...report, totals: { due: 2, overdue: 0, paid: 5 } }).ok).toBe(false);
    expect(validate(refusedCreditsReportSchema, { ...report, due: [entry, entry] }).ok).toBe(false);
    const paid = { ...second, status: 'PAID', paidAtMs: second.refusedAtMs + 1, paymentReference: 'SC-1' };
    expect(validate(refusedCreditsReportSchema, { ...report, due: [entry, paid] }).ok).toBe(false);
  });
});
