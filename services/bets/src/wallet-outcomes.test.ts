import { WALLET_TX_STATUSES } from '@shivala/db';
import { BET_REJECTION_CODES, BET_STATUS_TRANSITIONS, DEBIT_OUTCOMES, OPERATIONAL_ALERT_CODES, ROLLBACK_DUTY_BY_DEBIT_OUTCOME } from '@shivala/protocol';
import { CREDIT_REFUSAL_CODES, DEBIT_REFUSAL_CODES, ROLLBACK_REFUSAL_CODES, WALLET_PROTOCOL_ERROR_CODES, WALLET_REFUSAL_CODES } from '@shivala/wallet-connector';
import { describe, expect, it } from 'vitest';

import type { DebitAnswerKey, RollbackAnswerKey } from './wallet-outcomes.js';
import {
  BETS_LOCAL_ALERTS,
  CREDIT_ANSWER_RULES,
  creditAnswerKey,
  DEBIT_ANSWER_RULES,
  DEBIT_UNRESOLVED_AT_CLOSE_RULE,
  ROLLBACK_ANSWER_RULES,
  ROLLBACK_REPLAY_ALERT,
  debitAnswerKey,
  debitRuleRequiresRollback,
  rejectionCodeOfCancelledBet,
  rollbackAnswerKey,
} from './wallet-outcomes.js';

// The correspondence of D-050 (corrected by D-067) is DATA: one test per row. The behaviour of
// the service on each row is proved against the simulated wallet in
// `wallet-failures.integration.test.ts`.

describe('DEBIT_ANSWER_RULES: one row per final answer of the wallet to a debit (D-050, D-067)', () => {
  it.each([
    ['OK', { outcome: 'OK', debitStatus: 'SUCCEEDED', betTransition: null, playerCode: null, alert: null }],
    ['REFUSED:INSUFFICIENT_FUNDS', { outcome: 'REFUSED', debitStatus: 'REFUSED', betTransition: 'DEBIT_REFUSED', playerCode: 'INSUFFICIENT_FUNDS', alert: null }],
    ['REFUSED:PLAYER_BLOCKED', { outcome: 'REFUSED', debitStatus: 'REFUSED', betTransition: 'DEBIT_REFUSED', playerCode: 'PLAYER_BLOCKED', alert: null }],
    ['REFUSED:PLAYER_NOT_FOUND', { outcome: 'REFUSED', debitStatus: 'REFUSED', betTransition: 'DEBIT_REFUSED', playerCode: 'INTERNAL_ERROR', alert: 'WALLET_DEBIT_ANOMALY' }],
    ['REFUSED:DEBIT_ROLLED_BACK', { outcome: 'REFUSED', debitStatus: 'REFUSED', betTransition: 'DEBIT_REFUSED', playerCode: 'INTERNAL_ERROR', alert: 'LATE_DEBIT_REPORTED' }],
    ['ERROR', { outcome: 'ERROR', debitStatus: 'UNRESOLVED', betTransition: 'DEBIT_UNRESOLVED_AT_CLOSE', playerCode: 'INTERNAL_ERROR', alert: 'DEBIT_CANCELLED_UNRESOLVED' }],
  ] as const)('%s', (key, expected) => {
    expect(DEBIT_ANSWER_RULES[key]).toEqual(expected);
  });

  it('has a row for every refusal code of a debit, and for nothing else', () => {
    const expected: DebitAnswerKey[] = ['OK', ...DEBIT_REFUSAL_CODES.map((code) => `REFUSED:${code}` as const), 'ERROR'];
    expect(Object.keys(DEBIT_ANSWER_RULES).sort()).toEqual([...expected].sort());
  });

  it('no debit left without answer at the close: WALLET_UNAVAILABLE, unresolved, alert (SPEC §6, D-057)', () => {
    expect(DEBIT_UNRESOLVED_AT_CLOSE_RULE).toEqual({ outcome: 'UNKNOWN', debitStatus: 'UNRESOLVED', betTransition: 'DEBIT_UNRESOLVED_AT_CLOSE', playerCode: 'WALLET_UNAVAILABLE', alert: 'DEBIT_CANCELLED_UNRESOLVED' });
  });

  it.each(DEBIT_OUTCOMES)('follows ROLLBACK_DUTY_BY_DEBIT_OUTCOME for the outcome %s', (outcome) => {
    const rules = [...Object.values(DEBIT_ANSWER_RULES), DEBIT_UNRESOLVED_AT_CLOSE_RULE].filter((rule) => rule.outcome === outcome);
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      const duty = ROLLBACK_DUTY_BY_DEBIT_OUTCOME[outcome];
      expect(debitRuleRequiresRollback(rule)).toBe(duty === 'ALWAYS');
      const transition = BET_STATUS_TRANSITIONS.find((each) => each.trigger === rule.betTransition);
      // ALWAYS: the bet is refused by the transition that carries the rollback. NEVER: by the one that carries none.
      if (duty === 'ALWAYS') expect(transition).toMatchObject({ to: 'CANCELLED', walletMovement: 'ROLLBACK' });
      if (duty === 'NEVER') expect(transition).toMatchObject({ to: 'CANCELLED', walletMovement: null });
      // IF_BET_ENDS_UNPLAYED: the bet goes on; its rollback depends on what the engine decides.
      if (duty === 'IF_BET_ENDS_UNPLAYED') expect(rule.betTransition).toBeNull();
      // An outcome that is never known for sure leaves the debit on the watch list (W-5).
      expect(rule.debitStatus === 'UNRESOLVED').toBe(duty === 'ALWAYS');
    }
  });

  it('never lets a code of the wallet reach the player, and only raises alerts that exist', () => {
    const walletOnly = [...WALLET_REFUSAL_CODES, ...WALLET_PROTOCOL_ERROR_CODES].filter((code) => !(BET_REJECTION_CODES as readonly string[]).includes(code));
    for (const rule of [...Object.values(DEBIT_ANSWER_RULES), DEBIT_UNRESOLVED_AT_CLOSE_RULE]) {
      if (rule.playerCode !== null) {
        expect(BET_REJECTION_CODES).toContain(rule.playerCode);
        expect(walletOnly).not.toContain(rule.playerCode);
      }
      if (rule.alert !== null) expect([...OPERATIONAL_ALERT_CODES, ...BETS_LOCAL_ALERTS]).toContain(rule.alert);
      expect(WALLET_TX_STATUSES).toContain(rule.debitStatus);
      // Refused or not: an answer that does not let the bet play gives the player a code.
      expect(rule.playerCode === null).toBe(rule.betTransition === null);
    }
  });

  it('builds the key of an answer from its outcome and its code', () => {
    expect(debitAnswerKey({ outcome: 'OK' })).toBe('OK');
    expect(debitAnswerKey({ outcome: 'REFUSED', code: 'PLAYER_BLOCKED' })).toBe('REFUSED:PLAYER_BLOCKED');
    for (const code of WALLET_PROTOCOL_ERROR_CODES) expect(debitAnswerKey({ outcome: 'ERROR', code })).toBe('ERROR');
  });
});

describe('rejectionCodeOfCancelledBet: the answer replayed for a requestId, rebuilt from the database', () => {
  it.each([
    ['DEBIT_REFUSED', 'REFUSED', 'INSUFFICIENT_FUNDS', 'INSUFFICIENT_FUNDS'],
    ['DEBIT_REFUSED', 'REFUSED', 'PLAYER_BLOCKED', 'PLAYER_BLOCKED'],
    ['DEBIT_REFUSED', 'REFUSED', 'PLAYER_NOT_FOUND', 'INTERNAL_ERROR'],
    ['DEBIT_REFUSED', 'REFUSED', 'DEBIT_ROLLED_BACK', 'INTERNAL_ERROR'],
    ['DEBIT_REFUSED', 'REFUSED', null, 'INTERNAL_ERROR'],
    ['DEBIT_REFUSED', 'REFUSED', 'A_CODE_OF_A_LATER_CONTRACT', 'INTERNAL_ERROR'],
    // No answer at all when betting closed.
    ['DEBIT_UNRESOLVED_AT_CLOSE', 'UNRESOLVED', null, 'WALLET_UNAVAILABLE'],
    // Request rejected by the wallet (D-067).
    ['DEBIT_UNRESOLVED_AT_CLOSE', 'UNRESOLVED', 'REPLAYED_REQUEST', 'INTERNAL_ERROR'],
    ['DEBIT_UNRESOLVED_AT_CLOSE', 'UNRESOLVED', 'TX_ID_CONFLICT', 'INTERNAL_ERROR'],
    // Debited, but betting closed before the bet was handed to the engine.
    ['DEBIT_UNRESOLVED_AT_CLOSE', 'SUCCEEDED', null, 'BETTING_CLOSED'],
    ['ENGINE_REFUSED', 'SUCCEEDED', null, 'BETTING_CLOSED'],
  ] as const)('%s with a debit %s (%s) -> %s', (trigger, status, walletCode, expected) => {
    expect(rejectionCodeOfCancelledBet(trigger, { status, walletCode })).toBe(expected);
  });
});

describe('ROLLBACK_ANSWER_RULES: one row per final answer of the wallet to a rollback (D-050)', () => {
  it.each([
    ['OK', { rollbackStatus: 'SUCCEEDED', alert: null }],
    ['REFUSED:DEBIT_ALREADY_CREDITED', { rollbackStatus: 'REFUSED', alert: 'WALLET_MOVEMENT_REFUSED' }],
    ['REFUSED:DEBIT_NOT_FOUND:DEBIT_NEVER_CONFIRMED', { rollbackStatus: 'NOT_APPLICABLE', alert: null }],
    ['REFUSED:DEBIT_NOT_FOUND:DEBIT_CONFIRMED', { rollbackStatus: 'REFUSED', alert: 'WALLET_MOVEMENT_REFUSED' }],
  ] as const)('%s', (key, expected) => {
    expect(ROLLBACK_ANSWER_RULES[key]).toEqual(expected);
  });

  it('reads DEBIT_NOT_FOUND according to what the debit ever answered', () => {
    const notFound = { outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' } as const;
    expect(rollbackAnswerKey(notFound, 'SUCCEEDED')).toBe('REFUSED:DEBIT_NOT_FOUND:DEBIT_CONFIRMED');
    expect(rollbackAnswerKey(notFound, 'UNRESOLVED')).toBe('REFUSED:DEBIT_NOT_FOUND:DEBIT_NEVER_CONFIRMED');
    expect(rollbackAnswerKey({ outcome: 'REFUSED', code: 'DEBIT_ALREADY_CREDITED' }, 'SUCCEEDED')).toBe('REFUSED:DEBIT_ALREADY_CREDITED');
    expect(rollbackAnswerKey({ outcome: 'OK' }, 'UNRESOLVED')).toBe('OK');
  });

  it('covers every refusal code of a rollback, with final statuses and existing alerts only', () => {
    const keys = Object.keys(ROLLBACK_ANSWER_RULES) as RollbackAnswerKey[];
    for (const code of ROLLBACK_REFUSAL_CODES) expect(keys.some((key) => key.startsWith(`REFUSED:${code}`))).toBe(true);
    for (const rule of Object.values(ROLLBACK_ANSWER_RULES)) {
      expect(['SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE']).toContain(rule.rollbackStatus);
      if (rule.alert !== null) expect(OPERATIONAL_ALERT_CODES).toContain(rule.alert);
    }
    expect(OPERATIONAL_ALERT_CODES).toContain(ROLLBACK_REPLAY_ALERT);
  });
});

describe('CREDIT_ANSWER_RULES: one row per answer of the wallet to a credit (D-050, D-062, D-066, D-070)', () => {
  it.each([
    ['OK', { creditStatus: 'SUCCEEDED', alerts: [] }],
    ['REFUSED:DEBIT_NOT_FOUND', { creditStatus: 'REFUSED', alerts: ['WALLET_MOVEMENT_REFUSED', 'CREDIT_REFUSED_PAYOUT_DUE'] }],
    ['REFUSED:DEBIT_ROLLED_BACK', { creditStatus: 'REFUSED', alerts: ['WALLET_MOVEMENT_REFUSED', 'CREDIT_REFUSED_PAYOUT_DUE'] }],
    ['ERROR', { creditStatus: 'PENDING', alerts: ['WALLET_MOVEMENT_REFUSED'] }],
    ['UNKNOWN:UNREADABLE', { creditStatus: 'PENDING', alerts: ['WALLET_MOVEMENT_REFUSED'] }],
    ['UNKNOWN:NO_ANSWER', { creditStatus: 'PENDING', alerts: [] }],
  ] as const)('%s', (key, expected) => {
    expect(CREDIT_ANSWER_RULES[key]).toEqual(expected);
  });

  it('reads every answer of the connector, and only a REFUSED answer is final without being a success', () => {
    expect(creditAnswerKey({ outcome: 'OK' })).toBe('OK');
    for (const code of CREDIT_REFUSAL_CODES) expect(CREDIT_ANSWER_RULES[creditAnswerKey({ outcome: 'REFUSED', code })].creditStatus).toBe('REFUSED');
    expect(creditAnswerKey({ outcome: 'ERROR', code: 'INVALID_SIGNATURE' })).toBe('ERROR');
    expect(creditAnswerKey({ outcome: 'UNKNOWN', reason: 'INVALID_RESPONSE' })).toBe('UNKNOWN:UNREADABLE');
    for (const reason of ['TIMEOUT', 'NETWORK_ERROR', 'HTTP_ERROR']) expect(creditAnswerKey({ outcome: 'UNKNOWN', reason })).toBe('UNKNOWN:NO_ANSWER');
    for (const rule of Object.values(CREDIT_ANSWER_RULES)) for (const alert of rule.alerts) expect(OPERATIONAL_ALERT_CODES).toContain(alert);
  });
});
