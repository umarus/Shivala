import { ARCHIVED_ROUND_EXAMPLE, BETS_API_EXAMPLES, ROUND_SNAPSHOT_EXAMPLES, SERVER_MESSAGE_EXAMPLES, gatewayCashoutRequestedSchema, validate } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { TestGateway , TestClient} from './testing/doubles.js';
import { JON, PLACE_EXAMPLE, connectPlayer, eventually, pause, startTestGateway, unavailable } from './testing/doubles.js';

// J3-Y1 — routing: every incoming frame is validated, a well-formed request is routed once,
// the player always comes from the session, and the answers to `bet.place` and `bet.cancel`
// are built from the HTTP answer of the bets service (D-053). Services are doubles.

const ROUND = ROUND_SNAPSHOT_EXAMPLES.BETTING.roundId;
const open: TestGateway[] = [];
const clients: TestClient[] = [];

async function setup(options: Parameters<typeof startTestGateway>[0] = {}): Promise<{ g: TestGateway; c: TestClient }> {
  const g = await startTestGateway(options);
  open.push(g);
  g.hub.snapshot = JSON.stringify(ROUND_SNAPSHOT_EXAMPLES.BETTING);
  const c = await connectPlayer(g.url);
  clients.push(c);
  await c.next('history.rounds');
  return { g, c };
}

afterEach(async () => {
  for (const each of clients.splice(0)) each.terminate();
  for (const each of open.splice(0)) await each.close();
});

describe('a malformed frame: a typed error, and the connection is kept', () => {
  it.each([
    ['not JSON', 'hello', null],
    ['not an object', '[1,2]', null],
    ['an unknown type', { type: 'round.abort', requestId: 'req-9' }, 'req-9'],
    ['a missing field', { type: 'bet.place', roundId: ROUND, slot: 1, amount: 100, requestId: 'req-1' }, 'req-1'],
    ['an unknown field', { ...PLACE_EXAMPLE, bonus: true }, PLACE_EXAMPLE.requestId],
    ['a player named in the message', { ...PLACE_EXAMPLE, playerId: 'sim-someone-else' }, PLACE_EXAMPLE.requestId],
    ['a fractional amount', { ...PLACE_EXAMPLE, amount: 100.5 }, PLACE_EXAMPLE.requestId],
    ['a server message sent by a client', SERVER_MESSAGE_EXAMPLES['bet.cashed'], SERVER_MESSAGE_EXAMPLES['bet.cashed'].requestId],
  ])('%s', async (_name, frame, requestId) => {
    const { g, c } = await setup();
    c.send(frame);
    expect(await c.next('error')).toEqual({ type: 'error', code: 'INVALID_MESSAGE', requestId });
    // Nothing was routed, and the connection still works.
    expect(g.bets.count('placeBet') + g.bets.count('cancelBet')).toBe(0);
    expect(g.hub.commands).toEqual([]);
    c.send({ type: 'state.request' });
    await c.next('state.sync');
    expect(c.closeCode).toBeNull();
  });

  it('a binary frame is refused the same way', async () => {
    const { c } = await setup();
    c.sendBinary(Buffer.from(JSON.stringify(PLACE_EXAMPLE)));
    expect(await c.next('error')).toEqual({ type: 'error', code: 'INVALID_MESSAGE', requestId: null });
  });
});

describe('bet.place -> bets service, once; the answer is built from the HTTP answer (D-053)', () => {
  it('accepted: routed ONCE with the player of the session, answered bet.accepted with the requestId of the request', async () => {
    const { g, c } = await setup();
    c.send({ ...PLACE_EXAMPLE, roundId: ROUND });
    const accepted = await c.next('bet.accepted');
    expect(accepted).toEqual({ type: 'bet.accepted', requestId: PLACE_EXAMPLE.requestId, betId: `bet-${PLACE_EXAMPLE.requestId}`, roundId: ROUND, slot: 1, amount: 1_000, autoCashout: 250, balance: 4_990_000 });
    await pause(30);
    expect(g.bets.calls.filter((call) => call.route === 'placeBet')).toEqual([
      { route: 'placeBet', body: { requestId: PLACE_EXAMPLE.requestId, playerId: JON, roundId: ROUND, slot: 1, amount: 1_000, autoCashoutCents: 250 } },
    ]);
  });

  it('refused by the bets service: bet.rejected with its code, the round and slot of the request, the betId and balance of the answer', async () => {
    const { g, c } = await setup();
    g.bets.onPlace = () => ({ ok: true, value: { outcome: 'REJECTED', code: 'INSUFFICIENT_FUNDS', betId: 'bet-refused-1', balance: 50 } });
    c.send({ ...PLACE_EXAMPLE, roundId: ROUND, slot: 2 });
    expect(await c.next('bet.rejected')).toEqual({ type: 'bet.rejected', requestId: PLACE_EXAMPLE.requestId, roundId: ROUND, slot: 2, code: 'INSUFFICIENT_FUNDS', betId: 'bet-refused-1', balance: 50 });
  });

  it('D-083 — ROUND_NOT_FOUND from the bets service goes to the player as it is: the gateway neither replays nor delays', async () => {
    const { g, c } = await setup();
    g.bets.onPlace = () => ({ ok: true, value: { outcome: 'REJECTED', code: 'ROUND_NOT_FOUND', betId: null, balance: null } });
    c.send({ ...PLACE_EXAMPLE, roundId: ROUND });
    expect((await c.next('bet.rejected')).code).toBe('ROUND_NOT_FOUND');
    await pause(50);
    expect(g.bets.count('placeBet')).toBe(1);
  });

  it('no usable answer of the bets service: error / SERVICE_UNAVAILABLE with the requestId, and nothing is retried', async () => {
    const { g, c } = await setup();
    g.bets.onPlace = () => unavailable;
    c.send({ ...PLACE_EXAMPLE, roundId: ROUND });
    expect(await c.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: PLACE_EXAMPLE.requestId });
    g.bets.onPlace = () => Promise.reject(new Error('boom'));
    c.send({ ...PLACE_EXAMPLE, roundId: ROUND });
    expect(await c.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: PLACE_EXAMPLE.requestId });
    expect(g.bets.count('placeBet')).toBe(2);
  });

  it('EC-57 — a bet on a round the gateway never announced is refused ROUND_NOT_FOUND without reaching the bets service; a round announced by round.betting, or readable in the public state, is routed', async () => {
    const { g, c } = await setup();
    c.send({ ...PLACE_EXAMPLE, roundId: 'r-never-announced' });
    expect(await c.next('bet.rejected')).toEqual({ type: 'bet.rejected', requestId: PLACE_EXAMPLE.requestId, roundId: 'r-never-announced', slot: 1, code: 'ROUND_NOT_FOUND', betId: null, balance: null });
    expect(g.bets.count('placeBet')).toBe(0);
    // Announced on the broadcast.
    g.hub.publish({ audience: { kind: 'ALL' }, message: { ...SERVER_MESSAGE_EXAMPLES['round.betting'], roundId: 'r-next' } });
    await c.next('round.betting');
    c.send({ ...PLACE_EXAMPLE, roundId: 'r-next', requestId: 'req-next' });
    expect((await c.next('bet.accepted')).roundId).toBe('r-next');
    // The announcement was lost (Pub/Sub), but the public state names the round: read once more, then routed.
    g.hub.snapshot = JSON.stringify({ ...ROUND_SNAPSHOT_EXAMPLES.BETTING, roundId: 'r-after' });
    c.send({ ...PLACE_EXAMPLE, roundId: 'r-after', requestId: 'req-after' });
    expect((await c.next('bet.accepted')).roundId).toBe('r-after');
    expect(g.bets.count('placeBet')).toBe(2);
  });
});

describe('bet.cancel -> bets service; the bet is the key', () => {
  it('accepted: bet.cancelled; refused: bet.cancel_rejected; no answer: SERVICE_UNAVAILABLE without requestId', async () => {
    const { g, c } = await setup();
    const betId = BETS_API_EXAMPLES.placeBetAccepted.bet.betId;
    g.bets.onCancel = () => ({ ok: true, value: { outcome: 'ACCEPTED', bet: { ...BETS_API_EXAMPLES.placeBetAccepted.bet, status: 'CANCELLED' }, balance: 25_000 } });
    c.send({ type: 'bet.cancel', betId });
    expect(await c.next('bet.cancelled')).toEqual({ type: 'bet.cancelled', betId, roundId: BETS_API_EXAMPLES.placeBetAccepted.bet.roundId, balance: 25_000 });
    g.bets.onCancel = () => ({ ok: true, value: { outcome: 'REJECTED', code: 'BETTING_CLOSED' } });
    c.send({ type: 'bet.cancel', betId });
    expect(await c.next('bet.cancel_rejected')).toEqual({ type: 'bet.cancel_rejected', betId, code: 'BETTING_CLOSED' });
    g.bets.onCancel = () => unavailable;
    c.send({ type: 'bet.cancel', betId });
    expect(await c.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: null });
    expect(g.bets.calls.filter((call) => call.route === 'cancelBet').map((call) => call.body)).toEqual([{ playerId: JON, betId }, { playerId: JON, betId }, { playerId: JON, betId }]);
  });

  it('the bet of ANOTHER PLAYER can be neither cancelled nor cashed out: the request leaves under the player of the session, and the refusal of the service comes back', async () => {
    const { g, c } = await setup();
    // The bets service knows the bet belongs to someone else: for the player of the session it does not exist.
    const foreignBet = 'bet-of-someone-else';
    c.send({ type: 'bet.cancel', betId: foreignBet });
    expect(await c.next('bet.cancel_rejected')).toEqual({ type: 'bet.cancel_rejected', betId: foreignBet, code: 'BET_NOT_FOUND' });
    c.send({ type: 'bet.cashout', betId: foreignBet, requestId: 'req-steal' });
    await eventually('the command is written', () => g.hub.commands.length === 1);
    expect(JSON.parse(g.hub.commands[0] ?? '')).toMatchObject({ playerId: JON, betId: foreignBet });
    expect(g.bets.calls.at(-1)).toEqual({ route: 'cancelBet', body: { playerId: JON, betId: foreignBet } });
    // The engine refuses a bet that is not this player's; its refusal reaches the player.
    g.hub.publish({ audience: { kind: 'PLAYER', playerId: JON }, message: { type: 'bet.cashout_rejected', betId: foreignBet, requestId: 'req-steal', code: 'BET_NOT_FOUND' } });
    expect(await c.next('bet.cashout_rejected')).toMatchObject({ code: 'BET_NOT_FOUND' });
  });
});

describe('bet.cashout -> engine, through the durable stream, with no asynchronous step before the write', () => {
  it('the command is written in the same turn of the event loop as the frame is handled, with the player of the session and the reception time', async () => {
    let now = Date.now();
    const { g, c } = await setup({ nowMs: () => now });
    now += 1_234;
    // Observed from inside the process: when the bets double is asked nothing and no timer ran, the command is already there.
    c.send({ type: 'bet.cashout', betId: 'bet-1', requestId: 'req-cash-1' });
    await eventually('the command is written', () => g.hub.commands.length === 1);
    const command = validate(gatewayCashoutRequestedSchema, JSON.parse(g.hub.commands[0] ?? ''));
    expect(command).toEqual({ ok: true, value: { type: 'gateway.cashout_requested', requestId: 'req-cash-1', playerId: JON, betId: 'bet-1', gatewayReceivedAtMs: now } });
    expect(g.bets.calls.filter((call) => call.route !== 'playerState' && call.route !== 'recentRounds')).toEqual([]);
  });

  it('D-080 — no decision and no refusal within the delay: error / SERVICE_UNAVAILABLE with the requestId; the player replays and receives the decision', async () => {
    const { g, c } = await setup();
    c.send({ type: 'bet.cashout', betId: 'bet-1', requestId: 'req-cash-1' });
    expect(await c.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: 'req-cash-1' });
    expect(g.gateway.measures().cashoutsUnanswered).toBe(1);
    // Replay: the same requestId, a second command; this time the decision comes back.
    c.send({ type: 'bet.cashout', betId: 'bet-1', requestId: 'req-cash-1' });
    await eventually('the second command is written', () => g.hub.commands.length === 2);
    g.hub.publish({ audience: { kind: 'PLAYER', playerId: JON }, message: { ...SERVER_MESSAGE_EXAMPLES['bet.cashed'], betId: 'bet-1', requestId: 'req-cash-1' } });
    expect(await c.next('bet.cashed')).toMatchObject({ betId: 'bet-1', requestId: 'req-cash-1' });
    await pause(250);
    expect(c.received.filter((message) => message.type === 'error')).toHaveLength(1);
    expect(g.gateway.measures().cashoutsUnanswered).toBe(1);
  });

  it('a refusal of the engine also answers the request: no SERVICE_UNAVAILABLE follows', async () => {
    const { g, c } = await setup();
    c.send({ type: 'bet.cashout', betId: 'bet-1', requestId: 'req-cash-2' });
    await eventually('the command is written', () => g.hub.commands.length === 1);
    g.hub.publish({ audience: { kind: 'PLAYER', playerId: JON }, message: { type: 'bet.cashout_rejected', betId: 'bet-1', requestId: 'req-cash-2', code: 'CASHOUT_TOO_LATE' } });
    await c.next('bet.cashout_rejected');
    await pause(250);
    expect(c.received.some((message) => message.type === 'error')).toBe(false);
  });

  it('the stream cannot be written: SERVICE_UNAVAILABLE at once, and only once', async () => {
    const { g, c } = await setup();
    g.hub.failCommands = true;
    c.send({ type: 'bet.cashout', betId: 'bet-1', requestId: 'req-cash-3' });
    expect(await c.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: 'req-cash-3' });
    await pause(250);
    expect(c.received.filter((message) => message.type === 'error')).toHaveLength(1);
  });
});

describe('requests that only read', () => {
  it('state.request: a state.sync built from playerState (read first) and the public state, never from the wallet (D-073), and not followed by history.rounds', async () => {
    const { g, c } = await setup();
    const readsBefore = g.wallet.balanceReads.length;
    g.bets.onState = (playerId) => ({ ok: true, value: { playerId, bets: [{ ...BETS_API_EXAMPLES.placeBetAccepted.bet, roundId: ROUND }], balance: 4_999_000 } });
    c.send({ type: 'state.request' });
    const sync = await c.next('state.sync');
    expect(sync.round).toMatchObject({ state: 'BETTING', roundId: ROUND, closesAt: ROUND_SNAPSHOT_EXAMPLES.BETTING.closesAtMs });
    expect(sync.bets.map((bet) => bet.betId)).toEqual([BETS_API_EXAMPLES.placeBetAccepted.bet.betId]);
    expect(sync.balance).toBe(4_999_000);
    await pause(40);
    expect(g.wallet.balanceReads).toHaveLength(readsBefore);
    expect(c.received.filter((message) => message.type === 'history.rounds')).toHaveLength(1);
  });

  it('state.request when the bets service does not answer: SERVICE_UNAVAILABLE, the connection is kept', async () => {
    const { g, c } = await setup();
    g.bets.onState = () => unavailable;
    c.send({ type: 'state.request' });
    expect(await c.next('error')).toEqual({ type: 'error', code: 'SERVICE_UNAVAILABLE', requestId: null });
    expect(c.closeCode).toBeNull();
  });

  it('voided.request: one page of the public log, with the round in progress named', async () => {
    const { g, c } = await setup();
    c.send({ type: 'voided.request', limit: 10, beforeChainIndex: null });
    expect(await c.next('voided.rounds')).toEqual({ type: 'voided.rounds', openRoundId: ROUND, beforeChainIndex: null, rounds: [], totals: { roundsRecorded: 0, roundsVoided: 0 } });
    expect(g.bets.calls.at(-1)).toEqual({ route: 'voidedRounds', body: { limit: 10, beforeChainIndex: null } });
  });

  it('parameters.request: the calendar of the bets service, split into pending and applied', async () => {
    const { g, c } = await setup();
    const schedule = BETS_API_EXAMPLES.drawParameterScheduleResponse;
    g.bets.onSchedule = () => ({ ok: true, value: schedule });
    c.send({ type: 'parameters.request' });
    const answer = await c.next('parameters.schedule');
    expect(answer.asOfMs).toBe(schedule.asOfMs);
    expect([...answer.pending, ...answer.applied]).toHaveLength(schedule.changes.length);
    expect(answer.pending.every((change) => change.effectiveAtMs > schedule.asOfMs)).toBe(true);
  });

  it('history.rounds is built from recentRounds (crashPointCents renamed, the rest copied) and kept the time of a round', async () => {
    const g = await startTestGateway();
    open.push(g);
    g.bets.onRecent = () => ({ ok: true, value: { rounds: [ARCHIVED_ROUND_EXAMPLE] } });
    const first = await connectPlayer(g.url, 'sim-one');
    const second = await connectPlayer(g.url, 'sim-two');
    clients.push(first, second);
    const { crashPointCents, ...rest } = ARCHIVED_ROUND_EXAMPLE;
    expect(await first.next('history.rounds')).toEqual({ type: 'history.rounds', openRoundId: null, rounds: [{ ...rest, crashPoint: crashPointCents }] });
    await second.next('history.rounds');
    expect(g.bets.count('recentRounds')).toBe(1);
    // The end of a round drops what was kept.
    g.hub.publish({ audience: { kind: 'ALL' }, message: SERVER_MESSAGE_EXAMPLES['round.crashed'] });
    await first.next('round.crashed');
    const third = await connectPlayer(g.url, 'sim-three');
    clients.push(third);
    await third.next('history.rounds');
    expect(g.bets.count('recentRounds')).toBe(2);
  });
});
