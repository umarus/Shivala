import { validate } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { SimulatedWalletLedger } from './simulated/ledger.js';
import { JANE_DOE_EUR_DEMO_ACCOUNT, SIMULATED_OPERATOR_ROUTES, createSimulatedOperators } from './simulated/simulated-operators.js';
import type { SimulatedOperators } from './simulated/simulated-operators.js';
import { statementOfSimulatedMovements, walletStatementSchema } from './statement.js';
import { SIMULATION_ENV } from './test-support.js';

// J3-M2: the statement of a wallet, as the daily reconciliation reads it.

describe('J3-M2 — statement of the simulated wallet', () => {
  let clock = 1_000;
  const ledger = (): SimulatedWalletLedger => {
    const books = new SimulatedWalletLedger({}, null, () => clock);
    books.setBalance('player-1', 10_000);
    return books;
  };

  it('dates every movement with the clock of the wallet, and lists only those of the period', () => {
    const books = ledger();
    clock = 1_000;
    books.debit({ txId: 'a:debit', playerId: 'player-1', roundId: 'r-1', betId: 'a', amount: 500 });
    clock = 2_000;
    books.debit({ txId: 'b:debit', playerId: 'player-1', roundId: 'r-1', betId: 'b', amount: 700 });
    books.rollback({ txId: 'b:rollback', originalTxId: 'b:debit', playerId: 'player-1' });
    expect(books.movements().map((movement) => movement.appliedAtMs)).toEqual([1_000, 2_000, 2_000]);

    const statement = statementOfSimulatedMovements(books.movements(), { operatorId: 'demo-xof', currency: 'XOF', fromMs: 1_500, toMs: 3_000 });
    expect(statement.movements.map((movement) => [movement.txId, movement.type, movement.amount])).toEqual([
      ['b:debit', 'DEBIT', 700],
      ['b:rollback', 'ROLLBACK', 700],
    ]);
    expect(statement.manualPayouts).toBeNull();
    expect(validate(walletStatementSchema, statement).ok).toBe(true);
  });

  it('a movement deleted by hand leaves the statement, not the balance', () => {
    const books = ledger();
    books.debit({ txId: 'a:debit', playerId: 'player-1', roundId: 'r-1', betId: 'a', amount: 500 });
    expect(books.deleteMovementByHand('a:debit')).toBe(true);
    expect(books.deleteMovementByHand('a:debit')).toBe(false);
    expect(books.movements()).toEqual([]);
    expect(books.balanceOf('player-1')).toBe(9_500);
  });

  it('the schema refuses a decimal amount, a movement in another currency or outside the period', () => {
    const base = { operatorId: 'demo-eur', currency: 'EUR', fromMs: 0, toMs: 10, manualPayouts: null };
    const movement = { txId: 'a:debit', type: 'DEBIT', playerId: 'player-1', amount: 1_234, currency: 'EUR', appliedAtMs: 5 };
    expect(validate(walletStatementSchema, { ...base, movements: [movement] }).ok).toBe(true);
    expect(validate(walletStatementSchema, { ...base, movements: [{ ...movement, amount: 12.34 }] }).ok).toBe(false);
    expect(validate(walletStatementSchema, { ...base, movements: [{ ...movement, currency: 'XOF' }] }).ok).toBe(false);
    expect(validate(walletStatementSchema, { ...base, movements: [{ ...movement, appliedAtMs: 10 }] }).ok).toBe(false);
  });
});

describe('J3-M2 — POST /sim/statement of a simulated operator', () => {
  let simulated: SimulatedOperators | null = null;
  afterEach(async () => {
    await simulated?.close();
    simulated = null;
  });

  it('answers the statement of its wallet, in its currency, in minor units', async () => {
    simulated = createSimulatedOperators({ env: SIMULATION_ENV });
    const addresses = await simulated.listen();
    const eur = simulated.operators.get('demo-eur');
    const origin = addresses.get('demo-eur')?.origin ?? '';
    eur?.wallet.ledger.debit({ txId: 'e:debit', playerId: JANE_DOE_EUR_DEMO_ACCOUNT.playerId, roundId: 'r-1', betId: 'e', amount: 1_234 });
    const ask = async (body: unknown) => {
      const response = await fetch(new URL(SIMULATED_OPERATOR_ROUTES.statement, origin), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      return { status: response.status, body: (await response.json()) as unknown };
    };
    const answer = await ask({ fromMs: 0, toMs: Date.now() + 1_000 });
    expect(answer.status).toBe(200);
    const statement = validate(walletStatementSchema, answer.body);
    expect(statement.ok).toBe(true);
    expect(statement.ok && statement.value.movements).toMatchObject([{ txId: 'e:debit', amount: 1_234, currency: 'EUR' }]);
    expect(await ask({ fromMs: 10, toMs: 5 })).toEqual({ status: 400, body: { code: 'INVALID_REQUEST' } });
  });
});
