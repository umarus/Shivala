import { readFile } from 'node:fs/promises';

import { DEMO_OPERATORS_SEED_FILE } from '@shivala/db';
import { deriveTxId } from '@shivala/protocol';
import type { PlaceBetRequest as MultiOperatorPlaceBetRequest, PlaceBetResponse as MultiOperatorPlaceBetResponse } from '@shivala/protocol/multi-operator';
import { createOperatorWalletCallRecorder, createOperatorWallets } from '@shivala/wallet-connector';
import type { OperatorWalletConfig, OperatorWallets } from '@shivala/wallet-connector';
import { DEMO_OPERATORS, JANE_DOE_EUR_DEMO_ACCOUNT, createSimulatedOperators } from '@shivala/wallet-connector/simulated';
import type { SimulatedOperators } from '@shivala/wallet-connector/simulated';
import { afterEach, describe, expect, it } from 'vitest';

import { createBetsHttpServer } from './http.js';
import { BetRequestInvalidError } from './service.js';
import type { BetsHarness } from './testing/harness.js';
import { eventually, startBetsHarness, walletTxSettles } from './testing/harness.js';

// J6-M3 — END TO END WITH TWO OPERATORS (validation of the task): one room, the same rounds,
// `demo-xof` (XOF, Jon Do, 5 000 000 F) and `demo-eur` (EUR in cents, Jane Doe, 5 000,00 €),
// each with ITS simulated wallet of contract 1.1 on its own server, reached by the real signed
// client of its operator. The real bets service on a real PostgreSQL; the engine double.

const XOF = 'demo-xof';
const EUR = 'demo-eur';
const JON = 'sim-jon-do';
const JANE = JANE_DOE_EUR_DEMO_ACCOUNT.playerId;
const SIMULATION_ENV = Object.freeze({ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' });

describe('J6-M3 — bets of two operators, XOF and EUR in cents, in the same rounds', () => {
  let h: BetsHarness;
  let simulated: SimulatedOperators;
  let wallets: OperatorWallets;
  afterEach(async () => {
    await h.close();
    wallets.close();
    await simulated.close();
  });

  const startTwoOperators = async (): Promise<void> => {
    simulated = createSimulatedOperators({ env: SIMULATION_ENV });
    const addresses = await simulated.listen();
    const configs = DEMO_OPERATORS.map(
      (spec): OperatorWalletConfig => ({
        operatorId: spec.operatorId,
        currency: spec.currency,
        active: true,
        baseUrl: addresses.get(spec.operatorId)?.walletBaseUrl ?? '',
        keyId: spec.walletKey.keyId,
        secret: new TextEncoder().encode(spec.walletKey.secret),
        allowInsecureHttp: true,
        timeoutsMs: { sessionValidate: 5_000, balance: 5_000, debit: 1_000, credit: 2_000, rollback: 1_000 },
      }),
    );
    wallets = createOperatorWallets({ operators: configs, observer: createOperatorWalletCallRecorder(), env: SIMULATION_ENV });
    h = await startBetsHarness({ service: { operatorWallets: wallets } });
    // The second demonstration operator and its limits in cents (J6-M1), in force before the first round opens.
    await h.pool.query(await readFile(DEMO_OPERATORS_SEED_FILE, 'utf8'));
    // The essay of the plan bets 0,01 €: the minimum stake of demo-eur goes down to one cent
    // (not a key under notice, D-055), before the first round opens.
    await h.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('minBet', '1', clock_timestamp(), 'test J6-M3', $1)`, [EUR]);
  };

  const balanceOf = (operatorId: string, playerId: string): number | null => simulated.operators.get(operatorId)?.balanceOf(playerId) ?? null;
  let requestCount = 0;
  const request = (operatorId: string, playerId: string, roundId: string, amount: number, extra: Partial<MultiOperatorPlaceBetRequest> = {}): MultiOperatorPlaceBetRequest => {
    requestCount += 1;
    return {
      requestId: `req-${operatorId}-${String(requestCount)}`,
      operatorId,
      playerId,
      roundId,
      slot: 1,
      currency: operatorId === EUR ? 'EUR' : 'XOF',
      amount,
      autoCashoutCents: null,
      ...extra,
    };
  };
  const accepted = (answer: MultiOperatorPlaceBetResponse): string => {
    if (answer.outcome !== 'ACCEPTED') throw new Error(`the bet should have been accepted, got ${answer.code}`);
    return answer.bet.betId;
  };
  /** The balance the wallet of `operatorId` must hold, counted from `wallet_tx` OF THAT OPERATOR alone, to the minor unit. */
  const balanceFromWalletTx = async (operatorId: string, playerId: string, opening: number): Promise<number> => {
    const { rows } = await h.pool.query<{ type: string; amount: string; currency: string }>(
      `SELECT w.type, w.amount, w.currency FROM wallet_tx w JOIN bets b ON b.id = w.bet_id
        WHERE w.operator_id = $1 AND b.player_id = $2 AND w.status = 'SUCCEEDED'
          AND (w.type <> 'ROLLBACK' OR EXISTS (SELECT 1 FROM wallet_tx d WHERE d.tx_id = w.bet_id || ':debit' AND d.status = 'SUCCEEDED'))`,
      [operatorId, playerId],
    );
    return rows.reduce((sum, row) => sum + (row.type === 'DEBIT' ? -Number(row.amount) : Number(row.amount)), opening);
  };
  const noPendingMovement = () => eventually(async () => (await h.pool.query(`SELECT 1 FROM wallet_tx WHERE status = 'PENDING'`)).rowCount, (count) => count === 0);

  it('one room, two currencies: limits, cents, cashouts at 1.37x and at the target, a voided round, a blocked player; balances to the minor unit', async () => {
    await startTwoOperators();

    // --- Round 1: one bet of each operator, then the round is voided: both stakes come back.
    const round1 = await h.engine.openRound();
    const xofVoided = accepted(await h.service.placeBetV2(request(XOF, JON, round1, 3_000)));
    const eurVoided = accepted(await h.service.placeBetV2(request(EUR, JANE, round1, 1))); // 0,01 €
    await h.engine.startRound();
    await h.engine.voidRound();
    await walletTxSettles(h, deriveTxId(xofVoided, 'ROLLBACK'));
    await walletTxSettles(h, deriveTxId(eurVoided, 'ROLLBACK'));
    expect(balanceOf(XOF, JON)).toBe(5_000_000);
    expect(balanceOf(EUR, JANE)).toBe(500_000);
    await h.engine.settleRound();

    // --- Round 2: the same round for both operators.
    const round2 = await h.engine.openRound();
    // A currency that is not the operator's: refused before anything is recorded (INVALID_MESSAGE at the gateway).
    await expect(h.service.placeBetV2(request(XOF, JON, round2, 1_000, { currency: 'EUR' }))).rejects.toBeInstanceOf(BetRequestInvalidError);
    // 200,00 € is above the maxBet of demo-eur (150,00 €), whereas 20 000 F is under the maxBet of demo-xof.
    expect(await h.service.placeBetV2(request(EUR, JANE, round2, 20_000))).toMatchObject({ outcome: 'REJECTED', code: 'AMOUNT_ABOVE_MAX', betId: null });
    const jonManual = accepted(await h.service.placeBetV2(request(XOF, JON, round2, 10_000)));
    const jonAuto = accepted(await h.service.placeBetV2(request(XOF, JON, round2, 2_500, { slot: 2, autoCashoutCents: 200 })));
    const janeRequest = request(EUR, JANE, round2, 1_234); // 12,34 €
    const janeManual = accepted(await h.service.placeBetV2(janeRequest));
    const janeLost = accepted(await h.service.placeBetV2(request(EUR, JANE, round2, 500, { slot: 2 })));
    expect(balanceOf(EUR, JANE)).toBe(500_000 - 1_234 - 500);
    // The player view answers in the operator's currency.
    expect(await h.service.playerStateV2({ operatorId: EUR, playerId: JANE })).toMatchObject({ currency: 'EUR', bets: [{ betId: janeManual, currency: 'EUR', amount: 1_234 }, { betId: janeLost }, { betId: eurVoided, status: 'REFUNDED', amount: 1 }] });
    expect((await h.service.playerStateV2({ operatorId: XOF, playerId: JANE })).bets).toEqual([]);

    // Jane is blocked by the staff of demo-eur while her bets play: they go to the end and are paid.
    await h.pool.query(`INSERT INTO player_blocks (operator_id, player_id, blocked, reason, user_id, request_id) VALUES ($1, $2, true, 'test J6-M3', 'staff-1', 'block-jane')`, [EUR, JANE]);

    await h.engine.startRound();
    await h.engine.decideCashout(jonManual, { multiplierCents: 137 });
    await h.engine.decideCashout(janeManual, { multiplierCents: 137 });
    await h.engine.decideCashout(jonAuto, { multiplierCents: 200, kind: 'AUTO' });
    await h.engine.crashRound(300);
    await noPendingMovement();

    const payout = async (betId: string) => Number((await h.pool.query<{ payout: string }>(`SELECT payout FROM bets WHERE id = $1`, [betId])).rows[0]?.payout);
    expect(await payout(jonManual)).toBe(13_700);
    expect(await payout(jonAuto)).toBe(5_000);
    // 12,34 € x 1.37 = 16,9058 €: rounded down to the cent, 16,90 €.
    expect(await payout(janeManual)).toBe(1_690);
    expect((await h.pool.query<{ currency: string }>(`SELECT DISTINCT currency FROM wallet_tx WHERE bet_id = $1`, [janeManual])).rows).toEqual([{ currency: 'EUR' }]);
    await h.engine.settleRound();

    // --- Round 3: the blocked player bets no more; the other operator plays on.
    const round3 = await h.engine.openRound();
    expect(await h.service.placeBetV2(request(EUR, JANE, round3, 100))).toMatchObject({ outcome: 'REJECTED', code: 'PLAYER_EXCLUDED', betId: null });
    const jonBig = accepted(await h.service.placeBetV2(request(XOF, JON, round3, 20_000)));

    // --- Every money request replayed: the same answers, no second movement.
    const movementsBefore = [...simulated.operators.values()].map((operator) => operator.wallet.ledger.movements().length);
    expect(await h.service.placeBetV2(janeRequest)).toMatchObject({ outcome: 'ACCEPTED', bet: { betId: janeManual } });
    const { rows } = await h.pool.query<{ tx_id: string; bet_id: string; type: string; amount: string; operator_id: string; currency: 'XOF' | 'EUR'; player_id: string; round_id: string }>(
      `SELECT w.tx_id, w.bet_id, w.type, w.amount, w.operator_id, w.currency, b.player_id, b.round_id FROM wallet_tx w JOIN bets b ON b.id = w.bet_id WHERE w.status = 'SUCCEEDED'`,
    );
    for (const row of rows) {
      const common = { playerId: row.player_id, currency: row.currency };
      const movement = { ...common, txId: row.tx_id, roundId: row.round_id, betId: row.bet_id, amount: Number(row.amount) };
      const answer =
        row.type === 'DEBIT'
          ? await wallets.debit(row.operator_id, movement)
          : row.type === 'CREDIT'
            ? await wallets.credit(row.operator_id, movement)
            : await wallets.rollback(row.operator_id, { ...common, txId: row.tx_id, originalTxId: deriveTxId(row.bet_id, 'DEBIT') });
      expect(answer.outcome, row.tx_id).toBe('OK');
    }
    expect([...simulated.operators.values()].map((operator) => operator.wallet.ledger.movements().length)).toEqual(movementsBefore);

    // --- For each operator, the balance of its wallet = the count made from ITS wallet_tx, to the minor unit.
    expect(balanceOf(XOF, JON)).toBe(await balanceFromWalletTx(XOF, JON, 5_000_000));
    expect(balanceOf(EUR, JANE)).toBe(await balanceFromWalletTx(EUR, JANE, 500_000));
    // 5 000 000 - 10 000 + 13 700 - 2 500 + 5 000 - 20 000 (round 3, in play)
    expect(balanceOf(XOF, JON)).toBe(4_986_200);
    // 500 000 - 1 234 + 1 690 - 500 = 499 956 cents: 4 999,56 €.
    expect(balanceOf(EUR, JANE)).toBe(499_956);
    // Nothing crossed: no movement of one operator reached the wallet of the other.
    expect(simulated.operators.get(XOF)?.wallet.ledger.movements().every((movement) => movement.playerId === JON)).toBe(true);
    expect(simulated.operators.get(EUR)?.wallet.ledger.movements().every((movement) => movement.playerId === JANE)).toBe(true);
    // One exposure counter per (round, operator), each in its currency.
    const exposures = await h.pool.query<{ operator_id: string; currency: string }>(`SELECT operator_id, currency FROM round_exposure WHERE round_id = $1 ORDER BY operator_id`, [round2]);
    expect(exposures.rows).toEqual([
      { operator_id: EUR, currency: 'EUR' },
      { operator_id: XOF, currency: 'XOF' },
    ]);
    expect(jonBig).not.toBe('');
  });

  it('a suspended operator and a paused room take no new bet (GAME_SUSPENDED); the other operator plays on', async () => {
    await startTwoOperators();
    const round = await h.engine.openRound();
    await h.pool.query(`INSERT INTO game_state_events (operator_id, event, reason, user_id, request_id) VALUES ($1, 'OPERATOR_SUSPENDED', 'test J6-M3', 'staff-1', 'suspend-eur')`, [EUR]);
    expect(await h.service.placeBetV2(request(EUR, JANE, round, 100))).toMatchObject({ outcome: 'REJECTED', code: 'GAME_SUSPENDED' });
    accepted(await h.service.placeBetV2(request(XOF, JON, round, 1_000)));
    expect(balanceOf(EUR, JANE)).toBe(500_000);

    const paused = h.newService({ operatorWallets: wallets, roomPlayState: () => Promise.resolve('PAUSE_REQUESTED') });
    expect(await paused.placeBetV2(request(XOF, JON, round, 1_000, { slot: 2 }))).toMatchObject({ outcome: 'REJECTED', code: 'GAME_SUSPENDED' });
    await paused.stop();
  });

  it('/internal/v2 over HTTP: a bet in cents answers its currency; a currency that is not the operator\'s is a 400 and debits nothing', async () => {
    await startTwoOperators();
    const app = createBetsHttpServer(h.service);
    try {
      const round = await h.engine.openRound();
      const post = async (path: string, body: unknown) => {
        const response = await app.inject({ method: 'POST', url: path, payload: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
        return { status: response.statusCode, body: JSON.parse(response.body) as unknown };
      };
      expect(await post('/internal/v2/bets/place', request(EUR, JANE, round, 1_234, { currency: 'XOF' }))).toEqual({ status: 400, body: { error: 'INVALID_REQUEST' } });
      expect(balanceOf(EUR, JANE)).toBe(500_000);
      expect((await h.pool.query(`SELECT 1 FROM bets`)).rowCount).toBe(0);
      const placed = await post('/internal/v2/bets/place', request(EUR, JANE, round, 1_234));
      expect(placed).toMatchObject({ status: 200, body: { outcome: 'ACCEPTED', bet: { currency: 'EUR', amount: 1_234 } } });
      expect(await post('/internal/v2/players/state', { operatorId: EUR, playerId: JANE })).toMatchObject({ status: 200, body: { currency: 'EUR', bets: [{ amount: 1_234 }] } });
      expect(await post('/internal/v2/rounds/recent', { roomId: 'main', limit: 5 })).toMatchObject({ status: 200 });
      expect(await post('/internal/v2/rounds/recent', { roomId: 'other', limit: 5 })).toMatchObject({ status: 400 });
    } finally {
      await app.close();
    }
  });
});
