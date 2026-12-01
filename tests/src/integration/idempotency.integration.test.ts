import type { EngineEvent, PlaceBetRequest } from '@shivala/protocol';
import { REDIS_STREAMS } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { createTestPrng } from '../fairness/prng.js';
import { QUIET_SERVER_WAIT_MS, FAST_CONFIG, PAYLOAD_FIELD, movementRuleViolations, movementsByBet, pause, payoutOf, startBench } from './bench.js';
import type { Bench } from './bench.js';

/**
 * J2-S1 (c) — idempotence under attack (SPEC §9: "rejeu en double de chaque demande d'argent :
 * aucun double mouvement"), on the real engine and THREE real bets services sharing one
 * database and one Redis. Every request that moves money is replayed with the same key, in
 * parallel, on every instance; every engine event is delivered again, to every instance, in a
 * shuffled order, and written a second time into the stream itself.
 */

const ALICE = 's1-alice';
const BRUNO = 's1-bruno';
const CHLOE = 's1-chloe';
const START = 500_000;
const CONFIG = Object.freeze({ ...FAST_CONFIG, maxMultiplierCents: 100_000 });
const COPIES = 12;

describe('J2-S1 (c) — every money request replayed, every engine event delivered again: no second movement', () => {
  let bench: Bench | null = null;

  afterEach(async () => {
    await bench?.close();
    bench = null;
  });

  it('placement, cancellation and cashout replayed in parallel on three instances; engine events re-delivered and re-written: one debit, one rollback, one credit', async () => {
    bench = await startBench({ config: CONFIG, players: { [ALICE]: START, [BRUNO]: START, [CHLOE]: START }, chainLabel: 'idempotency-3', betsNodes: 3 });
    const b = bench;
    const service = (index: number) => {
      const node = b.nodes[index % b.nodes.length];
      if (node === undefined) {
        throw new Error('no bets node');
      }
      return node.service;
    };
    await b.until('the first round opens', () => b.tap.events('engine.round_opened').length > 0);
    const roundId = b.tap.events('engine.round_opened')[0]?.roundId ?? '';

    // --- 1. the same placement, twelve times at once, on three instances ---
    const request: PlaceBetRequest = { requestId: 'idem-place-alice', playerId: ALICE, roundId, slot: 1, amount: 4_000, autoCashoutCents: null };
    const placed = await b.drive(Promise.all(Array.from({ length: COPIES }, (_, index) => service(index).placeBet(request))));
    expect(new Set(placed.map((answer) => JSON.stringify(answer.outcome === 'ACCEPTED' ? answer.bet.betId : answer))).size).toBe(1);
    const first = placed[0];
    if (first?.outcome !== 'ACCEPTED') {
      throw new Error(`the placement should be accepted: ${JSON.stringify(first)}`);
    }
    const aliceBet = first.bet.betId;
    expect(b.wallet.ledger.balanceOf(ALICE)).toBe(START - 4_000);

    // --- 2. two different requests on the same slot, six copies of each, at once ---
    const rival = (key: string): PlaceBetRequest => ({ requestId: `idem-slot-${key}`, playerId: BRUNO, roundId, slot: 2, amount: 2_500, autoCashoutCents: 150 });
    const rivals = await b.drive(Promise.all(Array.from({ length: COPIES }, (_, index) => service(index).placeBet(rival(index % 2 === 0 ? 'x' : 'y')))));
    const winners = new Set(rivals.filter((answer) => answer.outcome === 'ACCEPTED').map((answer) => (answer.outcome === 'ACCEPTED' ? answer.bet.betId : '')));
    expect(winners.size).toBe(1);
    expect(rivals.filter((answer) => answer.outcome === 'REJECTED').every((answer) => answer.outcome === 'REJECTED' && answer.code === 'SLOT_TAKEN')).toBe(true);
    const [brunoBet] = [...winners];
    if (brunoBet === undefined) {
      throw new Error('one of the two rival bets must win the slot');
    }
    await b.noPendingMovement();
    expect(b.wallet.ledger.balanceOf(BRUNO)).toBe(START - 2_500);

    // --- 3. the same key with another content: never a second debit ---
    const forged = await b.drive(service(1).placeBet({ ...request, amount: 50_000 }));
    expect(forged.outcome === 'REJECTED' ? forged.code : forged.bet.amount).toSatisfy((value: unknown) => value === 'REQUEST_ID_CONFLICT' || value === 4_000);
    expect(b.wallet.ledger.balanceOf(ALICE)).toBe(START - 4_000);

    // --- 4. a bet cancelled twelve times at once, then once more after its success ---
    const toCancel = await b.drive(service(2).placeBet({ requestId: 'idem-cancel-chloe', playerId: CHLOE, roundId, slot: 1, amount: 9_000, autoCashoutCents: null }));
    if (toCancel.outcome !== 'ACCEPTED') {
      throw new Error('the bet to cancel must be accepted');
    }
    const chloeBet = toCancel.bet.betId;
    const cancelled = await b.drive(Promise.all(Array.from({ length: COPIES }, (_, index) => service(index).cancelBet({ playerId: CHLOE, betId: chloeBet }))));
    expect(cancelled.map((answer) => answer.outcome)).toEqual(Array.from({ length: COPIES }, () => 'ACCEPTED'));
    await b.noPendingMovement();
    const again = await b.drive(service(0).cancelBet({ playerId: CHLOE, betId: chloeBet }));
    expect(again.outcome).toBe('ACCEPTED');
    // Someone else's key does not cancel the bet of another player.
    const stolen = await b.drive(service(1).cancelBet({ playerId: BRUNO, betId: aliceBet }));
    expect(stolen.outcome).toBe('REJECTED');
    expect(b.wallet.ledger.balanceOf(CHLOE)).toBe(START);
    expect(movementsByBet(b.wallet).get(chloeBet)).toEqual({ debit: [9_000], credit: [], rollback: [9_000] });

    // --- 5. the run: one cashout request replayed, then eleven other keys for the same bet ---
    b.clock?.advanceTo(CONFIG.bettingDurationMs + 40);
    await b.until('the round starts', () => b.tap.events('engine.round_started').length > 0);
    if (b.tap.events('engine.round_crashed').length > 0) {
      throw new Error('the fictitious chain of this test crashes before 1.12x: change its label');
    }
    for (let copy = 0; copy < COPIES; copy += 1) {
      await b.requestCashout({ betId: aliceBet, playerId: ALICE, requestId: 'idem-cash-alice' });
    }
    // Someone else asks to cash out the bet of ALICE: refused, no decision for BRUNO.
    await b.requestCashout({ betId: aliceBet, playerId: BRUNO, requestId: 'idem-cash-thief' });
    await b.engineIdle();
    b.clock?.advance(15);
    for (let copy = 0; copy < COPIES - 1; copy += 1) {
      await b.requestCashout({ betId: aliceBet, playerId: ALICE, requestId: `idem-cash-alice-other-${String(copy)}` });
    }
    await b.engineIdle();
    const decisions = b.tap.events('engine.cashout_decided').filter((event) => event.betId === aliceBet);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({ kind: 'MANUAL', playerId: ALICE, requestId: 'idem-cash-alice' });
    const multiplier = decisions[0]?.multiplierCents ?? 0;
    // 40 ms into the run at k = 0.003: exp(0.12) = 1.1274..., rounded down to the hundredth.
    expect(multiplier).toBe(Math.floor(100 * Math.exp(CONFIG.growthRatePerMs * 40)));
    const alicePayout = payoutOf(4_000, multiplier, CONFIG.maxPayoutPerBet);

    // --- 6. to the end of the round ---
    b.clock?.advanceTo(CONFIG.bettingDurationMs + Math.log(1_000) / CONFIG.growthRatePerMs + CONFIG.crashedDurationMs + 1);
    await b.until('the round is settled', () => b.tap.events('engine.round_settled').length > 0);
    await b.noPendingMovement();
    const crashPoint = b.tap.events('engine.round_crashed')[0]?.crashPointCents ?? 0;
    const brunoPayout = crashPoint >= 150 ? payoutOf(2_500, 150, CONFIG.maxPayoutPerBet) : 0;
    const expected = { [ALICE]: START - 4_000 + alicePayout, [BRUNO]: START - 2_500 + brunoPayout, [CHLOE]: START };
    const balances = (): Record<string, number | null> => ({ [ALICE]: b.wallet.ledger.balanceOf(ALICE), [BRUNO]: b.wallet.ledger.balanceOf(BRUNO), [CHLOE]: b.wallet.ledger.balanceOf(CHLOE) });
    expect(balances()).toEqual(expected);
    const movementsBefore = b.wallet.ledger.movements().length;

    // --- 7. every money request once more, after the round is over ---
    const late = await b.drive(Promise.all([service(0).placeBet(request), service(1).placeBet(rival('x')), service(2).placeBet(rival('y')), service(0).cancelBet({ playerId: CHLOE, betId: chloeBet })]));
    expect(late[0]).toMatchObject({ outcome: 'ACCEPTED', bet: { betId: aliceBet, status: 'CASHED', payout: alicePayout } });
    await b.requestCashout({ betId: aliceBet, playerId: ALICE, requestId: 'idem-cash-alice' });
    // A cancellation of a bet that was played and paid: refused, and no rollback.
    const cancelPaid = await b.drive(service(1).cancelBet({ playerId: ALICE, betId: aliceBet }));
    expect(cancelPaid.outcome).toBe('REJECTED');
    await b.engineIdle();

    // --- 8. every engine event delivered again to every instance, shuffled ---
    await b.tap.refresh();
    const events: EngineEvent[] = b.tap.engineEvents.map((entry) => entry.value);
    const prng = createTestPrng(8);
    for (const node of b.nodes) {
      const shuffled = [...events].sort(() => (prng.nextUint32() % 2 === 0 ? 1 : -1));
      await Promise.all(shuffled.map((event) => node.service.applyEngineEvent(event).catch(() => undefined)));
    }
    // --- 9. and written a second time into the stream itself, byte for byte ---
    for (const entry of [...b.tap.engineEvents]) {
      await b.redis.xadd(REDIS_STREAMS.engineEvents, '*', PAYLOAD_FIELD, entry.raw);
    }
    await pause(600);
    await b.pump();
    await b.noPendingMovement();

    expect(b.wallet.ledger.movements().length).toBe(movementsBefore);
    expect(balances()).toEqual(expected);
    expect(movementRuleViolations(b.wallet)).toEqual([]);
    expect(movementsByBet(b.wallet).get(aliceBet)).toEqual({ debit: [4_000], credit: [alicePayout], rollback: [] });
    expect(movementsByBet(b.wallet).get(brunoBet)).toEqual({ debit: [2_500], credit: brunoPayout > 0 ? [brunoPayout] : [], rollback: [] });
    // One row per movement in the database, each sent a bounded number of times.
    const tx = await b.pool.query<{ type: string; n: number }>(`SELECT type, count(*)::int AS n FROM wallet_tx WHERE status = 'SUCCEEDED' GROUP BY type ORDER BY type`);
    expect(Object.fromEntries(tx.rows.map((row) => [row.type, row.n]))).toEqual({ CREDIT: brunoPayout > 0 ? 2 : 1, DEBIT: 3, ROLLBACK: 1 });
    // The wallet received about one request per movement: the replays of the players never reached it.
    const requestsByCall = b.wallet.receivedRequests().reduce<Record<string, number>>((counts, received) => ({ ...counts, [received.call]: (counts[received.call] ?? 0) + 1 }), {});
    process.stderr.write(`[J2-S1 idempotency] ${JSON.stringify({ requestsByCall, crashPoint, alicePayout, brunoPayout, engineEvents: events.length, alerts: b.alerts.map((alert) => alert.code) })}\n`);
    // On a loaded machine a call may be replayed after a timeout or sent by two replicas: bounded, never applied twice.
    expect(requestsByCall['debit']).toBeLessThanOrEqual(3 * 3);
    // A credit may be SENT by more than one replica (same txId, the wallet applies it once: checked above).
    expect(requestsByCall['credit']).toBeGreaterThanOrEqual(brunoPayout > 0 ? 2 : 1);
    expect(requestsByCall['credit']).toBeLessThanOrEqual((brunoPayout > 0 ? 2 : 1) * 3);
    expect(requestsByCall['rollback']).toBeLessThanOrEqual(1 * 3 + 1);
    // The engine goes on: the duplicated entries did not stop the next round from being applied.
    const next = await b.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM rounds`);
    expect(next.rows[0]?.n).toBeGreaterThanOrEqual(2);
  }, QUIET_SERVER_WAIT_MS + 90_000);

  it('EC-40 (D-061) — sixty simultaneous bets at the edge of the cap of a round, on three instances: the sum of the exposures never exceeds the cap, and the cap is really filled', async () => {
    const players = Array.from({ length: 30 }, (_, index) => `s1-cap-${String(index)}`);
    // Each bet with a target of 2.00x exposes 2 x 1 000 = 2 000: the cap holds exactly 25 of them.
    const config = Object.freeze({ ...CONFIG, maxRoundExposure: 50_000 });
    bench = await startBench({ config, players: Object.fromEntries(players.map((id) => [id, 10_000])), chainLabel: 'cap-edge', betsNodes: 3 });
    const b = bench;
    await b.until('the first round opens', () => b.tap.events('engine.round_opened').length > 0);
    const roundId = b.tap.events('engine.round_opened')[0]?.roundId ?? '';
    const requests: PlaceBetRequest[] = players.flatMap((playerId) => ([1, 2] as const).map((slot) => ({ requestId: `cap-${playerId}-${String(slot)}`, playerId, roundId, slot, amount: 1_000, autoCashoutCents: 200 })));
    const answers = await b.drive(Promise.all(requests.map((request, index) => (b.nodes[index % 3] ?? b.nodes[0])?.service.placeBet(request))));
    const accepted = answers.filter((answer) => answer?.outcome === 'ACCEPTED').length;
    const codes = [...new Set(answers.map((answer) => (answer?.outcome === 'REJECTED' ? answer.code : 'ACCEPTED')))].sort();
    await b.noPendingMovement();
    expect(codes).toEqual(['ACCEPTED', 'ROUND_EXPOSURE_EXCEEDED']);
    expect(accepted).toBe(25);
    // The engine registered exactly the accepted bets, and the wallet debited exactly them.
    expect(b.tap.events('engine.bet_registered')).toHaveLength(25);
    expect(b.wallet.ledger.movements().filter((movement) => movement.type === 'DEBIT')).toHaveLength(25);
    expect(players.reduce((sum, id) => sum + (10_000 - (b.wallet.ledger.balanceOf(id) ?? 0)), 0)).toBe(25_000);
    const exposure = await b.pool.query<{ total: string }>(`SELECT coalesce(sum(exposure), 0) AS total FROM bets WHERE round_id = $1 AND status IN ('PENDING', 'ACTIVE')`, [roundId]);
    expect(Number(exposure.rows[0]?.total)).toBe(50_000);
    // A bet cancelled frees its exposure: one more bet then fits, and only one.
    const first = answers.find((answer) => answer?.outcome === 'ACCEPTED');
    const freed = requests[answers.indexOf(first)];
    if (first?.outcome !== 'ACCEPTED' || freed === undefined) {
      throw new Error('no accepted bet');
    }
    await b.drive(b.bets.cancelBet({ playerId: freed.playerId, betId: first.bet.betId }));
    const refusedBefore = requests.filter((_, index) => answers[index]?.outcome === 'REJECTED').slice(0, 4);
    const second = await b.drive(Promise.all(refusedBefore.map((request, index) => (b.nodes[index % 3] ?? b.nodes[0])?.service.placeBet({ ...request, requestId: `${request.requestId}-again` }))));
    expect(second.filter((answer) => answer?.outcome === 'ACCEPTED')).toHaveLength(1);
  }, QUIET_SERVER_WAIT_MS + 60_000);

  it('D-073 — the state of a player asked 300 times in a burst, on three instances: not one call to the wallet', async () => {
    bench = await startBench({ config: CONFIG, players: { [ALICE]: START }, chainLabel: 'state-burst', betsNodes: 3 });
    const b = bench;
    await b.until('the first round opens', () => b.tap.events('engine.round_opened').length > 0);
    const roundId = b.tap.events('engine.round_opened')[0]?.roundId ?? '';
    const placed = await b.drive(b.bets.placeBet({ requestId: 'burst-bet', playerId: ALICE, roundId, slot: 1, amount: 1_000, autoCashoutCents: null }));
    expect(placed.outcome).toBe('ACCEPTED');
    const before = b.wallet.receivedRequests().length;
    const states = await Promise.all(Array.from({ length: 300 }, (_, index) => (b.nodes[index % 3] ?? b.nodes[0])?.service.playerState({ playerId: ALICE })));
    expect(b.wallet.receivedRequests().length).toBe(before);
    expect(states.every((state) => state?.bets.length === 1 && state.bets[0]?.status === 'ACTIVE')).toBe(true);
    // The balance shown is the last one a wallet answer gave to THAT instance, or null: never a guess.
    expect(states.map((state) => state?.balance).every((balance) => balance === null || balance === START - 1_000)).toBe(true);
  }, QUIET_SERVER_WAIT_MS + 30_000);
});
