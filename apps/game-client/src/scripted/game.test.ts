import { elapsedMsToReach, verifyRound } from '@shivala/fairness';
import { TEST_GAME_CONFIG, validate } from '@shivala/protocol';
import { simulatedSessionResponseSchema } from '@shivala/protocol/simulated';
import { describe, expect, it } from 'vitest';

import { parseServerMessage } from '../net/protocol.js';
import type { ClientMessage, ServerMessage } from '../net/protocol.js';
import { FakeTime } from '../test-support/fake-time.js';
import { SCRIPTED_PUBLIC_SALT, ScriptedGame } from './game.js';
import type { ScriptedOptions, ScriptedSession } from './game.js';
import { ScriptedPlatform } from './platform.js';

const GROWTH = TEST_GAME_CONFIG.growthRatePerMs;

interface Harness {
  time: FakeTime;
  game: ScriptedGame;
  session: ScriptedSession;
  received: ServerMessage[];
  closes: number[];
  send(message: ClientMessage): void;
  ofType<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[];
  last<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>;
}

function harness(options: ScriptedOptions = {}): Harness {
  const time = new FakeTime();
  const game = new ScriptedGame(time, { creditDelayMs: 100, ...options });
  const received: ServerMessage[] = [];
  const closes: number[] = [];
  game.start();
  const session = game.connect({ send: (message) => received.push(message), close: (code) => closes.push(code) });
  const ofType = <T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] =>
    received.filter((message): message is Extract<ServerMessage, { type: T }> => message.type === type);
  return {
    time,
    game,
    session,
    received,
    closes,
    send: (message) => session.receive(JSON.stringify(message)),
    ofType,
    last: (type) => {
      const found = ofType(type).at(-1);
      if (found === undefined) throw new Error(`no ${type} received`);
      return found;
    },
  };
}

const place = (roundId: string, slot: 1 | 2, amount: number, autoCashout: number | null, requestId: string): ClientMessage => ({
  type: 'bet.place',
  roundId,
  slot,
  amount,
  autoCashout,
  requestId,
});

describe('scripted server: speaks the client protocol (J4-I1)', () => {
  it('greets a connection with state.sync then history.rounds', () => {
    const h = harness({ pastRounds: 5 });
    expect(h.received.map((message) => message.type).slice(0, 2)).toEqual(['state.sync', 'history.rounds']);
    const sync = h.last('state.sync');
    expect(sync.balance).toBe(5_000_000);
    expect(sync.round?.state).toBe('BETTING');
    const history = h.last('history.rounds');
    expect(history.rounds).toHaveLength(5);
    expect(history.openRoundId).toBe(sync.round?.roundId);
  });

  it('emits only messages the protocol validates, over several rounds with bets', () => {
    const h = harness({ pastRounds: 3, bots: true, voidEvery: 3 });
    for (let round = 0; round < 6; round += 1) {
      const current = h.game.currentRound;
      if (current?.state === 'BETTING') {
        h.send(place(current.roundId, 1, 1_000, 150, `req-a-${round}`));
        h.send(place(current.roundId, 2, 500, null, `req-b-${round}`));
      }
      h.time.advance(TEST_GAME_CONFIG.bettingDurationMs + 300);
      h.send({ type: 'state.request' });
      h.send({ type: 'parameters.request' });
      h.send({ type: 'voided.request', limit: 50, beforeChainIndex: null });
      while (h.game.currentRound?.state === 'RUNNING') h.time.advance(1_000);
      h.time.advance(TEST_GAME_CONFIG.crashedDurationMs);
    }
    expect(h.received.length).toBeGreaterThan(60);
    for (const message of h.received) expect(parseServerMessage(JSON.parse(JSON.stringify(message))).ok).toBe(true);
    expect(h.ofType('round.voided').length).toBeGreaterThan(0);
    expect(h.last('voided.rounds').rounds.length).toBeGreaterThan(0);
  });

  it('answers an invalid frame with error / INVALID_MESSAGE', () => {
    const h = harness();
    h.session.receive('{"type":"bet.place","amount":12.5}');
    h.session.receive('not json');
    expect(h.ofType('error').map((message) => message.code)).toEqual(['INVALID_MESSAGE', 'INVALID_MESSAGE']);
  });

  it('plays rounds that verify with @shivala/fairness (real test chain)', () => {
    const h = harness({ pastRounds: 2 });
    h.time.advance(TEST_GAME_CONFIG.bettingDurationMs);
    while (h.game.currentRound?.state === 'RUNNING') h.time.advance(500);
    const betting = h.last('state.sync').round;
    const crashed = h.last('round.crashed');
    const verification = verifyRound({
      seed: crashed.seed,
      previousSeed: betting?.seedHash ?? '',
      publicSalt: SCRIPTED_PUBLIC_SALT,
      houseEdgeBps: betting?.houseEdgeBps ?? 0,
      maxMultiplierCents: betting?.maxMultiplierCents ?? 0,
      claimedCrashPointCents: crashed.crashPoint,
    });
    expect(verification.verdict).toBe('VERIFIED');
  });
});

describe('scripted server: money of Jon Do (GAME-RULES §3)', () => {
  it('debits a bet, cashes it out at the reception time and credits the payout once', () => {
    const h = harness({ forcedCrashPoints: [500] });
    const roundId = h.last('state.sync').round?.roundId ?? '';
    h.send(place(roundId, 1, 10_000, null, 'req-1'));
    const accepted = h.last('bet.accepted');
    expect(accepted.balance).toBe(4_990_000);
    h.time.advance(TEST_GAME_CONFIG.bettingDurationMs);
    h.time.advance(Math.ceil(elapsedMsToReach(200, GROWTH)));
    h.send({ type: 'bet.cashout', betId: accepted.betId, requestId: 'cash-1' });
    const cashed = h.last('bet.cashed');
    expect(cashed).toMatchObject({ kind: 'MANUAL', requestId: 'cash-1', multiplier: 200, payout: 20_000 });
    // `bet.cashed` carries the balance before the credit; `balance.updated` the credited one.
    expect(cashed.balance).toBe(4_990_000);
    h.time.advance(100);
    expect(h.last('balance.updated')).toMatchObject({ balance: 5_010_000, cause: 'CREDIT' });
    // A replayed cashout never pays twice.
    h.send({ type: 'bet.cashout', betId: accepted.betId, requestId: 'cash-1' });
    h.time.advance(1_000);
    expect(h.game.balance).toBe(5_010_000);
  });

  it('loses a bet that is not cashed out and refuses a cashout after the crash (SPEC §8)', () => {
    const h = harness({ forcedCrashPoints: [150] });
    const roundId = h.last('state.sync').round?.roundId ?? '';
    h.send(place(roundId, 1, 5_000, null, 'req-1'));
    const { betId } = h.last('bet.accepted');
    h.time.advance(TEST_GAME_CONFIG.bettingDurationMs + elapsedMsToReach(150, GROWTH) + 50);
    expect(h.last('round.crashed').crashPoint).toBe(150);
    h.send({ type: 'bet.cashout', betId, requestId: 'cash-late' });
    expect(h.last('bet.cashout_rejected').code).toBe('CASHOUT_TOO_LATE');
    expect(h.game.balance).toBe(4_995_000);
  });

  it('cancels a bet during betting, frees the slot and refunds once (D-054, D-062)', () => {
    const h = harness();
    const roundId = h.last('state.sync').round?.roundId ?? '';
    h.send(place(roundId, 1, 2_000, null, 'req-1'));
    const { betId } = h.last('bet.accepted');
    h.send({ type: 'bet.cancel', betId });
    h.send({ type: 'bet.cancel', betId });
    expect(h.ofType('bet.cancelled')).toHaveLength(2);
    expect(h.game.balance).toBe(5_000_000);
    h.send(place(roundId, 1, 3_000, null, 'req-2'));
    expect(h.last('bet.accepted')).toMatchObject({ slot: 1, amount: 3_000, balance: 4_997_000 });
  });

  it('gives the same answer to a replayed bet.place and debits once (PROTOCOL §2.3)', () => {
    const h = harness();
    const roundId = h.last('state.sync').round?.roundId ?? '';
    h.send(place(roundId, 1, 1_000, 250, 'req-1'));
    h.send(place(roundId, 1, 1_000, 250, 'req-1'));
    const answers = h.ofType('bet.accepted');
    expect(answers).toHaveLength(2);
    expect(answers[1]).toEqual(answers[0]);
    expect(h.game.balance).toBe(4_999_000);
    h.send(place(roundId, 2, 9_999, null, 'req-1'));
    expect(h.last('bet.rejected').code).toBe('REQUEST_ID_CONFLICT');
  });

  it('refuses with the codes of the protocol', () => {
    const h = harness({ openingBalance: 3_000 });
    const roundId = h.last('state.sync').round?.roundId ?? '';
    const codes = (): string[] => h.ofType('bet.rejected').map((message) => message.code);
    h.send(place(roundId, 1, 50, null, 'r1'));
    h.send(place(roundId, 1, 200_000, null, 'r2'));
    h.send(place(roundId, 1, 1_000, 200_000, 'r3'));
    h.send(place(roundId, 1, 5_000, null, 'r4'));
    h.send(place('r-999999', 1, 1_000, null, 'r5'));
    h.send(place(roundId, 1, 1_000, null, 'r6'));
    h.send(place(roundId, 1, 1_000, null, 'r7'));
    h.time.advance(TEST_GAME_CONFIG.bettingDurationMs);
    h.send(place(roundId, 2, 1_000, null, 'r8'));
    expect(codes()).toEqual([
      'AMOUNT_BELOW_MIN',
      'AMOUNT_ABOVE_MAX',
      'AUTO_CASHOUT_OUT_OF_RANGE',
      'INSUFFICIENT_FUNDS',
      'ROUND_NOT_FOUND',
      'SLOT_TAKEN',
      'BETTING_CLOSED',
    ]);
  });

  it('cashes an automatic target at the exact multiplier, and loses it below (R-2)', () => {
    const h = harness({ forcedCrashPoints: [300, 120] });
    let roundId = h.last('state.sync').round?.roundId ?? '';
    h.send(place(roundId, 1, 1_000, 300, 'req-1'));
    h.send(place(roundId, 2, 1_000, 301, 'req-2'));
    h.time.advance(TEST_GAME_CONFIG.bettingDurationMs + elapsedMsToReach(300, GROWTH) + 200);
    expect(h.ofType('bet.cashed')).toHaveLength(1);
    expect(h.last('bet.cashed')).toMatchObject({ kind: 'AUTO', requestId: null, multiplier: 300, payout: 3_000 });
    expect(h.game.balance).toBe(5_001_000);
    h.time.advance(TEST_GAME_CONFIG.crashedDurationMs);
    roundId = h.last('round.betting').roundId;
    h.send(place(roundId, 1, 1_000, 150, 'req-3'));
    h.time.advance(TEST_GAME_CONFIG.bettingDurationMs + 5_000);
    expect(h.ofType('bet.cashed')).toHaveLength(1);
    expect(h.game.balance).toBe(5_000_000);
  });

  it('stops at 1,00x: every bet is lost (R-4, R-5)', () => {
    const h = harness({ forcedCrashPoints: [100] });
    const roundId = h.last('state.sync').round?.roundId ?? '';
    h.send(place(roundId, 1, 1_000, 101, 'req-1'));
    h.time.advance(TEST_GAME_CONFIG.bettingDurationMs);
    expect(h.last('round.crashed').crashPoint).toBe(100);
    expect(h.ofType('bet.cashed')).toHaveLength(0);
    h.send({ type: 'state.request' });
    expect(h.last('state.sync').bets[0]?.status).toBe('LOST');
  });

  it('refunds active bets of a voided round and keeps confirmed cashouts (SPEC §8)', () => {
    const h = harness({ voidEvery: 1, forcedCrashPoints: [900] });
    const roundId = h.last('state.sync').round?.roundId ?? '';
    h.send(place(roundId, 1, 3_000, null, 'req-1'));
    h.send(place(roundId, 2, 1_000, 105, 'req-2'));
    h.time.advance(TEST_GAME_CONFIG.bettingDurationMs + 2_500 + 200);
    expect(h.last('round.voided')).toMatchObject({ voidedInState: 'RUNNING', crashPoint: 900 });
    expect(h.game.balance).toBe(5_000_000 - 3_000 - 1_000 + 1_050 + 3_000);
    h.send({ type: 'state.request' });
    const sync = h.last('state.sync');
    expect(sync.round).toMatchObject({ state: 'SETTLED', voided: true });
    expect(sync.bets.map((bet) => bet.status)).toEqual(['REFUNDED', 'CASHED']);
  });

  it('replaces the session of the account: session.replaced then close 4001 (R-6)', () => {
    const h = harness();
    const second: ServerMessage[] = [];
    h.game.connect({ send: (message) => second.push(message), close: () => undefined });
    expect(h.last('session.replaced').code).toBe('SESSION_REPLACED');
    expect(h.closes).toEqual([4001]);
    expect(second[0]?.type).toBe('state.sync');
  });
});

describe('scripted platform: POST /sim/session (INTEGRATION-SIMULEE §B.2)', () => {
  it('answers the contract and accepts its own tokens until they expire', () => {
    const time = new FakeTime();
    const platform = new ScriptedPlatform(time.now, 2_000);
    const answer = platform.issue({ playerId: 'sim-jon-do', sessionId: null });
    expect(answer.status).toBe(200);
    const body = validate(simulatedSessionResponseSchema, answer.body);
    expect(body.ok).toBe(true);
    if (!body.ok) return;
    expect(body.value.token.startsWith('shsim1.')).toBe(true);
    expect(platform.check(body.value.token)).toBe('OK');
    expect(platform.check('shsim1.forged')).toBe('UNKNOWN');
    time.advance(2_000);
    expect(platform.check(body.value.token)).toBe('EXPIRED');
    expect(platform.issue({ playerId: 'sim-jon-do', sessionId: body.value.sessionId }).status).toBe(200);
  });

  it('refuses an unknown player, an unknown session and a malformed body', () => {
    const platform = new ScriptedPlatform(() => 1_796_200_000_000);
    expect(platform.issue({ playerId: 'sim-someone', sessionId: null })).toEqual({ status: 404, body: { code: 'UNKNOWN_DEMO_PLAYER' } });
    expect(platform.issue({ playerId: 'sim-jon-do', sessionId: 'nope' })).toEqual({ status: 404, body: { code: 'UNKNOWN_SESSION' } });
    expect(platform.issue({ playerId: 'sim-jon-do' })).toEqual({ status: 400, body: { code: 'INVALID_REQUEST' } });
  });
});
