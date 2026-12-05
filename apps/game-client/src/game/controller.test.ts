import { readdirSync, readFileSync } from 'node:fs';

import { elapsedMsToReach, seedHash } from '@shivala/fairness';
import { SERVER_MESSAGE_EXAMPLES, TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { openRoundIdOf } from '../net/protocol.js';
import type { ClientMessage, ServerMessage } from '../net/protocol.js';
import { ScriptedGame } from '../scripted/game.js';
import type { ScriptedOptions } from '../scripted/game.js';
import { ServerClock } from '../state/clock.js';
import { FakeTime } from '../test-support/fake-time.js';
import { GameController } from './controller.js';

const GROWTH = TEST_GAME_CONFIG.growthRatePerMs;
const BETTING_MS = TEST_GAME_CONFIG.bettingDurationMs;

interface Rig {
  time: FakeTime;
  game: ScriptedGame;
  controller: GameController;
  sent: ClientMessage[];
  /** Messages the server emitted, in order, whether or not the client got them. */
  emitted: ServerMessage[];
  /** While `false`, frames are lost in both directions (a dead link). */
  link: { up: boolean };
  /** The socket closes: nothing passes until `reconnect`. */
  drop(): void;
  /** A new connection: the server greets it with `state.sync` and `history.rounds`. */
  reconnect(): void;
  reconnects: number;
}

function rig(options: ScriptedOptions = {}, intercept?: (message: ServerMessage) => ServerMessage | null): Rig {
  const time = new FakeTime();
  const game = new ScriptedGame(time, { creditDelayMs: 100, ...options });
  const sent: ClientMessage[] = [];
  const emitted: ServerMessage[] = [];
  const link = { up: true };
  let counter = 0;
  const state = { reconnects: 0 };
  const session: { receive: (frame: unknown) => void } = { receive: () => undefined };
  const controller = new GameController({
    send: (message) => {
      sent.push(message);
      if (link.up) session.receive(JSON.stringify(message));
      return true;
    },
    reconnectNow: () => {
      state.reconnects += 1;
    },
    clock: new ServerClock(time.now),
    newRequestId: () => {
      counter += 1;
      return `uuid-${counter}`;
    },
    hashOfSeed: (seed) => seedHash(seed),
    openRoundIdOf,
  });
  game.start();
  let opened = { receive: (_frame: unknown): void => undefined, disconnect: (): void => undefined };
  const connect = (): void => {
    opened = game.connect({
      send: (message) => {
        emitted.push(message);
        if (!link.up) return;
        const delivered = intercept === undefined ? message : intercept(message);
        if (delivered !== null) controller.handleServerMessage(delivered);
      },
      close: () => undefined,
    });
    session.receive = (frame) => opened.receive(frame);
    controller.handleConnectionStatus('ONLINE');
  };
  connect();
  return {
    time,
    game,
    controller,
    sent,
    emitted,
    link,
    drop: () => {
      opened.disconnect();
      link.up = false;
      controller.handleConnectionStatus('RECONNECTING');
    },
    reconnect: () => {
      link.up = true;
      connect();
    },
    get reconnects() {
      return state.reconnects;
    },
  };
}

const slot1 = (r: Rig) => r.controller.state.slots[0];

describe('controller: bets and cashouts against the scripted server (J4-I2, J4-I4)', () => {
  it('places a bet, shows the target and the balance of bet.accepted (D-045, D-062)', () => {
    const r = rig();
    r.controller.placeBet(1, 10_000, 200);
    expect(slot1(r).bet).toMatchObject({ status: 'ACTIVE', amount: 10_000, autoCashout: 200 });
    expect(slot1(r).pendingPlace).toBeNull();
    expect(r.controller.state.balance).toBe(4_990_000);
  });

  it('sends one request for a double tap on « Miser » (J4-I4)', () => {
    const r = rig();
    r.link.up = false;
    r.controller.placeBet(1, 1_000, null);
    r.controller.placeBet(1, 1_000, null);
    expect(r.sent.filter((message) => message.type === 'bet.place')).toHaveLength(1);
  });

  it('shows the payout of bet.cashed, never a local computation, and never adds it to the balance', () => {
    const r = rig({ forcedCrashPoints: [900] }, (message) =>
      message.type === 'bet.cashed' ? { ...message, payout: 12_345 } : message.type === 'balance.updated' ? null : message,
    );
    r.controller.placeBet(1, 10_000, null);
    r.time.advance(BETTING_MS + Math.ceil(elapsedMsToReach(200, GROWTH)));
    r.controller.cashOut(1);
    expect(slot1(r).bet).toMatchObject({ status: 'CASHED', payout: 12_345, multiplier: 200 });
    // `balance.updated` was lost: the balance stays the one of the server's last message.
    expect(r.controller.state.balance).toBe(4_990_000);
  });

  it('takes the credited balance from balance.updated', () => {
    const r = rig({ forcedCrashPoints: [900] });
    r.controller.placeBet(1, 10_000, null);
    r.time.advance(BETTING_MS + Math.ceil(elapsedMsToReach(200, GROWTH)));
    r.controller.cashOut(1);
    r.time.advance(100);
    expect(r.controller.state.balance).toBe(5_010_000);
  });

  it('frees the slot after a cancellation; keeps it while the cancellation is pending (D-054)', () => {
    const r = rig();
    r.controller.placeBet(1, 2_000, null);
    r.link.up = false;
    r.controller.cancelBet(1);
    expect(slot1(r)).toMatchObject({ pendingCancel: true });
    expect(slot1(r).bet?.status).toBe('ACTIVE');
    r.link.up = true;
    r.time.advance(2_000); // two heartbeats: the same cancellation is replayed (the bet is its key)
    expect(r.sent.filter((message) => message.type === 'bet.cancel').length).toBeGreaterThanOrEqual(2);
    expect(slot1(r)).toMatchObject({ bet: null, pendingCancel: false });
    expect(r.controller.state.balance).toBe(5_000_000);
    r.controller.placeBet(1, 3_000, null);
    expect(slot1(r).bet?.amount).toBe(3_000);
  });

  it('shows the refusal code and frees the slot (D-054)', () => {
    const r = rig();
    r.controller.placeBet(1, 50, null);
    expect(slot1(r)).toMatchObject({ bet: null, pendingPlace: null, error: 'AMOUNT_BELOW_MIN' });
    r.controller.placeBet(1, 500, null);
    expect(slot1(r)).toMatchObject({ error: null });
    expect(slot1(r).bet?.amount).toBe(500);
  });

  it('keeps a bet asked during the race and places it when the next round opens', () => {
    const r = rig({ forcedCrashPoints: [150] });
    r.time.advance(BETTING_MS + 100);
    r.controller.placeBet(2, 1_500, 300);
    expect(r.controller.state.slots[1].queued).toEqual({ amount: 1_500, autoCashout: 300 });
    expect(r.sent).toHaveLength(0);
    r.time.advance(20_000);
    expect(r.sent.filter((message) => message.type === 'bet.place')).toHaveLength(1);
    expect(r.controller.state.slots[1].queued).toBeNull();
  });

  it('marks a lost bet LOST at round.crashed (PROTOCOL §5.3, last sentence)', () => {
    const r = rig({ forcedCrashPoints: [150] });
    r.controller.placeBet(1, 1_000, null);
    r.time.advance(BETTING_MS + 10_000);
    expect(r.emitted.some((message) => message.type === 'round.crashed')).toBe(true);
    expect(slot1(r).previous ?? slot1(r).bet).toMatchObject({ status: 'LOST' });
  });
});

describe('controller: lost messages and replays (PROTOCOL §2.3, §5.3)', () => {
  it('replays a request without answer with the SAME requestId (J4-I2)', () => {
    const r = rig();
    r.link.up = false;
    r.controller.placeBet(1, 1_000, null);
    expect(slot1(r).pendingPlace).not.toBeNull();
    r.link.up = true;
    r.time.advance(2_000);
    const places = r.sent.filter((message) => message.type === 'bet.place');
    expect(places.length).toBeGreaterThanOrEqual(2);
    expect(new Set(places.map((message) => message.requestId)).size).toBe(1);
    expect(slot1(r).bet?.status).toBe('ACTIVE');
    expect(r.game.balance).toBe(4_999_000);
  });

  it('sends a new requestId after REQUEST_ID_CONFLICT (EC-49)', () => {
    let first = true;
    const r = rig({}, (message) => {
      if (message.type === 'bet.accepted' && first) {
        first = false;
        return { type: 'bet.rejected', requestId: message.requestId, roundId: message.roundId, slot: message.slot, code: 'REQUEST_ID_CONFLICT', betId: null, balance: null };
      }
      return message;
    });
    r.controller.placeBet(2, 1_000, null);
    const places = r.sent.filter((message) => message.type === 'bet.place');
    expect(places.map((message) => message.requestId)).toEqual(['uuid-1', 'uuid-2']);
  });

  it('shows « to confirm », not « lost », when bet.cashed was lost, then asks its result (EC-27)', () => {
    const r = rig({ forcedCrashPoints: [300] }, (message) => (message.type === 'bet.cashed' || message.type === 'balance.updated' ? null : message));
    r.controller.placeBet(1, 1_000, 200);
    r.time.advance(BETTING_MS + Math.ceil(elapsedMsToReach(300, GROWTH)) + 5);
    // The automatic cashout was confirmed at 2,00x but its message never arrived.
    expect(r.sent.some((message) => message.type === 'state.request')).toBe(true);
    expect(slot1(r).bet).toMatchObject({ status: 'CASHED', multiplier: 200, payout: 2_000 });
  });

  it('asks for the state when the heartbeat shows a missed round message (PROTOCOL §6.5)', () => {
    const r = rig({ forcedCrashPoints: [2_000] }, (message) => (message.type === 'round.started' ? null : message));
    r.time.advance(BETTING_MS + 2_500);
    expect(r.sent.filter((message) => message.type === 'state.request')).toHaveLength(1);
    expect(r.controller.state.round?.phase).toBe('RUNNING');
  });

  it('resumes exactly the scripted state after a cut during RUNNING (J4-I2)', () => {
    const steady = rig({ forcedCrashPoints: [400, 150], bots: true });
    const cut = rig({ forcedCrashPoints: [400, 150], bots: true });
    for (const r of [steady, cut]) {
      r.controller.placeBet(1, 5_000, 250);
      r.controller.placeBet(2, 2_000, null);
      r.time.advance(BETTING_MS + 3_000);
    }
    // The link of `cut` dies for 14 s of the race: the automatic cashout at 2,50x happens meanwhile.
    cut.drop();
    steady.time.advance(14_000);
    cut.time.advance(14_000);
    cut.reconnect();
    expect(cut.controller.state.round).toEqual(steady.controller.state.round);
    expect(cut.controller.state.balance).toBe(steady.controller.state.balance);
    expect(cut.controller.state.slots.map((slot) => slot.bet)).toEqual(
      steady.controller.state.slots.map((slot) => (slot.bet === null ? null : { ...slot.bet, kind: null })),
    );
    expect(cut.controller.state.slots[0].bet).toMatchObject({ status: 'CASHED', multiplier: 250, payout: 12_500 });
    for (const r of [steady, cut]) r.time.advance(30_000);
    expect(cut.controller.state.round).toEqual(steady.controller.state.round);
    expect(cut.controller.state.balance).toBe(steady.controller.state.balance);
  });

  it('ignores a history.rounds that names another open round and reconnects (PROTOCOL §6.8)', () => {
    const r = rig({ pastRounds: 3 });
    expect(r.controller.state.history).toHaveLength(3);
    r.controller.handleServerMessage({ type: 'history.rounds', openRoundId: 'r-999999', rounds: [] });
    expect(r.reconnects).toBe(1);
    expect(r.controller.state.history).toHaveLength(3);
  });

  it('ignores a history.rounds that holds the seed of the round in progress (PROTOCOL §2.4)', () => {
    const r = rig({ pastRounds: 2 });
    const round = r.controller.state.round;
    const example = SERVER_MESSAGE_EXAMPLES['history.rounds'].rounds[0];
    if (round === null || example === undefined) throw new Error('unexpected fixture');
    r.controller.handleServerMessage({
      type: 'history.rounds',
      openRoundId: round.roundId,
      rounds: [{ ...example, roundId: 'r-disguised', seedHash: round.seedHash }],
    });
    expect(r.reconnects).toBe(1);
  });

  it('stops sending when the server speaks another protocol version (PROTOCOL §3)', () => {
    const r = rig();
    const sync = r.emitted.find((message) => message.type === 'state.sync');
    if (sync?.type !== 'state.sync') throw new Error('no state.sync');
    r.controller.handleServerMessage({ ...sync, protocolVersion: sync.protocolVersion + 1 });
    expect(r.controller.state.connection).toBe('OUTDATED');
    r.controller.placeBet(1, 1_000, null);
    expect(r.game.balance).toBe(5_000_000);
  });
});

describe('controller: protocol version 8 — currency, limits, state of the game (J6-I7)', () => {
  it('a player of demo-eur bets in cents: 12,34 € leaves as 1234 and the balance is in cents', () => {
    const r = rig({ operatorId: 'demo-eur' });
    expect(r.controller.state.money).toMatchObject({ currency: 'EUR', exponent: 2, limits: { minBet: 10, maxBet: 15_000 } });
    expect(r.controller.state.balance).toBe(500_000);
    r.controller.placeBet(1, 1_234, null);
    const place = r.sent.find((message) => message.type === 'bet.place');
    expect(place).toMatchObject({ amount: 1_234 });
    expect(Number.isSafeInteger(place?.type === 'bet.place' ? place.amount : NaN)).toBe(true);
    expect(slot1(r).bet).toMatchObject({ status: 'ACTIVE', amount: 1_234 });
    expect(r.controller.state.balance).toBe(498_766);
  });

  it('a feed line carries its currency', () => {
    const r = rig({ operatorId: 'demo-eur', bots: true });
    const lines: string[] = [];
    r.controller.onFeed((message) => lines.push(message.currency));
    r.time.advance(BETTING_MS);
    expect(lines.length).toBeGreaterThan(0);
    expect(new Set(lines)).toEqual(new Set(['EUR']));
  });

  it('a suspension shown without reconnecting: no bet is sent, the bet in play is still cashed out', () => {
    const r = rig({ forcedCrashPoints: [900] });
    r.controller.placeBet(1, 1_000, null);
    r.game.setPlayState({ scope: 'OPERATOR', state: 'SUSPENDED' });
    expect(r.controller.state.play).toEqual({ room: 'OPEN', operator: 'SUSPENDED', player: 'ACTIVE' });
    const before = r.sent.length;
    r.controller.placeBet(2, 1_000, null);
    expect(r.sent.length).toBe(before);
    expect(r.controller.state.slots[1].error).toBe('GAME_SUSPENDED');
    r.time.advance(BETTING_MS + Math.ceil(elapsedMsToReach(200, GROWTH)));
    r.controller.cashOut(1);
    expect(slot1(r).bet).toMatchObject({ status: 'CASHED', multiplier: 200 });
  });

  it('the server refuses a bet of a suspended operator with GAME_SUSPENDED, shown on its slot', () => {
    const r = rig();
    // The client did not hear the suspension (game.state lost): the server's refusal says it.
    r.link.up = false;
    r.game.setPlayState({ scope: 'OPERATOR', state: 'SUSPENDED' });
    r.link.up = true;
    r.controller.placeBet(1, 1_000, null);
    expect(slot1(r).error).toBe('GAME_SUSPENDED');
    expect(r.game.balance).toBe(5_000_000);
  });

  it('a pause lets the round end, opens no round, and the room opens again on resume', () => {
    const r = rig();
    r.time.advance(BETTING_MS);
    r.game.setPlayState({ scope: 'ROOM', state: 'PAUSE_REQUESTED' });
    expect(r.controller.state.play?.room).toBe('PAUSE_REQUESTED');
    r.time.advance(120_000);
    expect(r.controller.state.play?.room).toBe('PAUSED');
    const paused = r.controller.state.round?.roundId;
    expect(r.controller.state.round?.phase).toBe('CRASHED');
    r.time.advance(60_000);
    expect(r.controller.state.round?.roundId).toBe(paused);
    r.game.setPlayState({ scope: 'ROOM', state: 'OPEN' });
    expect(r.controller.state.play?.room).toBe('OPEN');
    expect(r.controller.state.round).toMatchObject({ phase: 'BETTING' });
    expect(r.controller.state.round?.roundId).not.toBe(paused);
  });
});

describe('requestId: drawn from crypto.randomUUID only (D-062, EC-49)', () => {
  const SRC = new URL('../', import.meta.url);
  const files = (readdirSync(SRC, { recursive: true, encoding: 'utf8' }) as string[])
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('scripted/') && !file.startsWith('test-support/'));

  it('the client builds a requestId in one place, from the cryptographic generator', () => {
    const builders = files.filter((file) => /randomUUID\(|getRandomValues\(/.test(readFileSync(new URL(file, SRC), 'utf8')));
    expect(builders).toEqual(['net/request-id.ts']);
    expect(readFileSync(new URL('main.ts', SRC), 'utf8')).toMatch(/newRequestId,/);
  });

  it.each(files)('%s builds no identifier from a counter, a clock or Math.random', (file) => {
    const text = readFileSync(new URL(file, SRC), 'utf8');
    expect(text).not.toMatch(/requestId\s*[:=]\s*[`'"]/);
    expect(text).not.toMatch(/requestId\s*[:=]\s*(String\(|Date\.|Math\.|performance\.)/);
  });
});
