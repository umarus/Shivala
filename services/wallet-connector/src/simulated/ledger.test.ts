import { describe, expect, it } from 'vitest';

import { creditOf, debitOf, rollbackOf, TEST_PLAYER } from '../test-support.js';
import { DEFAULT_SIMULATED_WALLET_SETTINGS, SimulatedWalletLedger } from './ledger.js';
import type { SimulatedWalletSettings } from './ledger.js';

// Pure books of the simulated wallet: no HTTP, no clock, no network.

const newLedger = (settings: Partial<SimulatedWalletSettings> = DEFAULT_SIMULATED_WALLET_SETTINGS, balance = 10_000): SimulatedWalletLedger => {
  const ledger = new SimulatedWalletLedger(settings);
  ledger.setBalance(TEST_PLAYER, balance);
  return ledger;
};
const answerOf = <T>(answer: { kind: 'ANSWER'; response: T } | { kind: 'TX_ID_CONFLICT' }): T => {
  if (answer.kind !== 'ANSWER') {
    throw new Error('expected an answer, got a txId conflict');
  }
  return answer.response;
};

describe('simulated wallet books: idempotence by txId (SPEC §6, WALLET-API §5)', () => {
  it('applies a debit once and replays its first answer, even after the balance changed', () => {
    const ledger = newLedger();
    const first = answerOf(ledger.debit(debitOf('bet-1', 500)));
    ledger.setBalance(TEST_PLAYER, 77);
    const replay = answerOf(ledger.debit(debitOf('bet-1', 500)));
    expect(first).toEqual({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 });
    expect(replay).toEqual(first);
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(77);
    expect(ledger.movements()).toHaveLength(1);
  });

  it('remembers a refusal like a success: a refused debit stays refused after a top-up (rule 2)', () => {
    const ledger = newLedger(DEFAULT_SIMULATED_WALLET_SETTINGS, 100);
    expect(answerOf(ledger.debit(debitOf('bet-1', 500)))).toEqual({ outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' });
    ledger.setBalance(TEST_PLAYER, 5_000);
    expect(answerOf(ledger.debit(debitOf('bet-1', 500)))).toEqual({ outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' });
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(5_000);
    expect(ledger.movements()).toEqual([]);
  });

  it('answers a txId seen with another content by a conflict, and moves nothing (rule 5)', () => {
    const ledger = newLedger();
    ledger.debit(debitOf('bet-1', 500));
    expect(ledger.debit(debitOf('bet-1', 501))).toEqual({ kind: 'TX_ID_CONFLICT' });
    expect(ledger.debit({ ...debitOf('bet-1', 500), roundId: 'r-other' })).toEqual({ kind: 'TX_ID_CONFLICT' });
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(9_500);
  });

  it('never debits below zero, never debits partially, and keeps every balance an integer', () => {
    const ledger = newLedger(DEFAULT_SIMULATED_WALLET_SETTINGS, 499);
    expect(answerOf(ledger.debit(debitOf('bet-1', 500)))).toEqual({ outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' });
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(499);
    expect(answerOf(ledger.debit(debitOf('bet-2', 499)))).toEqual({ outcome: 'OK', txId: 'bet-2:debit', balance: 0 });
    expect(() => ledger.setBalance(TEST_PLAYER, 10.5)).toThrow(RangeError);
    expect(() => ledger.setBalance(TEST_PLAYER, -1)).toThrow(RangeError);
  });
});

describe('simulated wallet books: credit and rollback', () => {
  it('credits a debited bet once, even when the player was blocked since (SPEC §6)', () => {
    const ledger = newLedger();
    ledger.debit(debitOf('bet-1', 500));
    ledger.setBlocked(TEST_PLAYER, true);
    const first = answerOf(ledger.credit(creditOf('bet-1', 1_185)));
    expect(first).toEqual({ outcome: 'OK', txId: 'bet-1:credit', balance: 10_685 });
    expect(answerOf(ledger.credit(creditOf('bet-1', 1_185)))).toEqual(first);
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(10_685);
  });

  it('refuses a credit without a standing debit: unknown bet, refused debit, another player, rolled back debit', () => {
    const ledger = newLedger(DEFAULT_SIMULATED_WALLET_SETTINGS, 100);
    ledger.setBalance('player-2', 1_000);
    expect(answerOf(ledger.credit(creditOf('bet-none', 100)))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' });
    ledger.debit(debitOf('bet-refused', 500));
    expect(answerOf(ledger.credit(creditOf('bet-refused', 100)))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' });
    ledger.debit(debitOf('bet-1', 100));
    expect(answerOf(ledger.credit(creditOf('bet-1', 100, 'player-2')))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' });
    // The same credit txId with the right player is now a conflict: its first content was answered.
    expect(ledger.credit(creditOf('bet-1', 100))).toEqual({ kind: 'TX_ID_CONFLICT' });
    ledger.rollback(rollbackOf('bet-1'));
    ledger.setBalance(TEST_PLAYER, 100);
    ledger.debit(debitOf('bet-3', 100));
    ledger.rollback(rollbackOf('bet-3'));
    expect(answerOf(ledger.credit(creditOf('bet-3', 100)))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' });
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(100);
    expect(ledger.balanceOf('player-2')).toBe(1_000);
  });

  it('gives back the exact stake once, and refuses the rollback of a credited bet', () => {
    const ledger = newLedger();
    ledger.debit(debitOf('bet-1', 500));
    const first = answerOf(ledger.rollback(rollbackOf('bet-1')));
    expect(first).toEqual({ outcome: 'OK', txId: 'bet-1:rollback', originalTxId: 'bet-1:debit', balance: 10_000 });
    expect(answerOf(ledger.rollback(rollbackOf('bet-1')))).toEqual(first);
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(10_000);

    ledger.debit(debitOf('bet-2', 500));
    ledger.credit(creditOf('bet-2', 700));
    expect(answerOf(ledger.rollback(rollbackOf('bet-2')))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ALREADY_CREDITED' });
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(10_200);
    expect(ledger.movements().map((movement) => `${movement.type}:${String(movement.amount)}`)).toEqual([
      'DEBIT:500',
      'ROLLBACK:500',
      'DEBIT:500',
      'CREDIT:700',
    ]);
  });
});

describe('simulated wallet books: rollback of a debit never applied (D-051)', () => {
  it('default: OK without movement, remembered — the debit that arrives later is refused for ever', () => {
    const ledger = newLedger();
    expect(answerOf(ledger.rollback(rollbackOf('bet-1')))).toEqual({
      outcome: 'OK',
      txId: 'bet-1:rollback',
      originalTxId: 'bet-1:debit',
      balance: 10_000,
    });
    const late = answerOf(ledger.debit(debitOf('bet-1', 500)));
    expect(late).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' });
    expect(answerOf(ledger.debit(debitOf('bet-1', 500)))).toEqual(late);
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
    expect(ledger.movements()).toEqual([]);
    expect(answerOf(ledger.credit(creditOf('bet-1', 900)))).toEqual({ outcome: 'REFUSED', code: 'DEBIT_ROLLED_BACK' });
  });

  it('default: the rollback of a REFUSED debit is OK without movement, and the debit stays refused', () => {
    const ledger = newLedger(DEFAULT_SIMULATED_WALLET_SETTINGS, 100);
    ledger.debit(debitOf('bet-1', 500));
    expect(answerOf(ledger.rollback(rollbackOf('bet-1')))).toMatchObject({ outcome: 'OK', balance: 100 });
    expect(answerOf(ledger.debit(debitOf('bet-1', 500)))).toEqual({ outcome: 'REFUSED', code: 'INSUFFICIENT_FUNDS' });
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(100);
  });

  it('setting DEBIT_NOT_FOUND: the rollback is refused and nothing is remembered — a later debit is an ordinary debit', () => {
    const ledger = newLedger({ unknownDebitRollback: 'DEBIT_NOT_FOUND', lateDebit: 'REFUSED' });
    const refused = answerOf(ledger.rollback(rollbackOf('bet-1')));
    expect(refused).toEqual({ outcome: 'REFUSED', code: 'DEBIT_NOT_FOUND' });
    expect(answerOf(ledger.debit(debitOf('bet-1', 500)))).toEqual({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 });
    // The rollback was answered once: its replay repeats the refusal and gives nothing back.
    expect(answerOf(ledger.rollback(rollbackOf('bet-1')))).toEqual(refused);
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(9_500);
  });

  it('setting "late debit applied": the cancelled debit is applied anyway, and the movement says so', () => {
    const ledger = newLedger({ unknownDebitRollback: 'OK_WITHOUT_MOVEMENT', lateDebit: 'APPLIED' });
    expect(answerOf(ledger.rollback(rollbackOf('bet-1')))).toMatchObject({ outcome: 'OK', balance: 10_000 });
    expect(answerOf(ledger.debit(debitOf('bet-1', 500)))).toEqual({ outcome: 'OK', txId: 'bet-1:debit', balance: 9_500 });
    expect(ledger.movements()).toMatchObject([
      { txId: 'bet-1:debit', type: 'DEBIT', playerId: TEST_PLAYER, amount: 500, balanceAfter: 9_500, appliedAfterRollback: true },
    ]);
  });

  it('settings can be changed while the wallet runs', () => {
    const ledger = newLedger();
    ledger.settings.lateDebit = 'APPLIED';
    ledger.rollback(rollbackOf('bet-1'));
    expect(answerOf(ledger.debit(debitOf('bet-1', 500)))).toMatchObject({ outcome: 'OK' });
  });
});

describe('simulated wallet books: sessions and balance', () => {
  it('validates test tokens: known, unknown, expired, blocked player', () => {
    const ledger = newLedger();
    ledger.setSession('token-ok', TEST_PLAYER);
    ledger.setSession('token-short', TEST_PLAYER, 2_000);
    expect(ledger.validateSession({ token: 'token-ok' }, 1_000)).toEqual({ outcome: 'OK', playerId: TEST_PLAYER, currency: 'XOF', limits: {} });
    expect(ledger.validateSession({ token: 'token-none' }, 1_000)).toEqual({ outcome: 'REFUSED', code: 'SESSION_INVALID' });
    expect(ledger.validateSession({ token: 'token-short' }, 1_999)).toMatchObject({ outcome: 'OK' });
    expect(ledger.validateSession({ token: 'token-short' }, 2_000)).toEqual({ outcome: 'REFUSED', code: 'SESSION_EXPIRED' });
    ledger.setBlocked(TEST_PLAYER, true);
    expect(ledger.validateSession({ token: 'token-ok' }, 1_000)).toEqual({ outcome: 'REFUSED', code: 'PLAYER_BLOCKED' });
    ledger.revokeSession('token-ok');
    expect(ledger.validateSession({ token: 'token-ok' }, 1_000)).toEqual({ outcome: 'REFUSED', code: 'SESSION_INVALID' });
  });

  it('reads a balance, refuses an unknown player, and refuses the debit of a blocked or unknown player', () => {
    const ledger = newLedger();
    expect(ledger.balance({ playerId: TEST_PLAYER })).toEqual({ outcome: 'OK', balance: 10_000 });
    expect(ledger.balance({ playerId: 'nobody' })).toEqual({ outcome: 'REFUSED', code: 'PLAYER_NOT_FOUND' });
    expect(answerOf(ledger.debit(debitOf('bet-1', 100, 'nobody')))).toEqual({ outcome: 'REFUSED', code: 'PLAYER_NOT_FOUND' });
    ledger.setBlocked(TEST_PLAYER, true);
    expect(answerOf(ledger.debit(debitOf('bet-2', 100)))).toEqual({ outcome: 'REFUSED', code: 'PLAYER_BLOCKED' });
    expect(ledger.balanceOf(TEST_PLAYER)).toBe(10_000);
  });
});
