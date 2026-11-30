import { describe, expect, it } from 'vitest';

import {
  DRAW_PARAMETER_SCHEDULE_MAX,
  drawParameterScheduleResponseSchema,
  VOIDED_ROUNDS_PAGE_MAX,
  voidedRoundsRequestSchema,
  voidedRoundsResponseSchema,
} from '../internal/bets-api.js';
import { BETS_API_EXAMPLES, ROUND_SNAPSHOT_EXAMPLES, VOIDED_ROUND_EXAMPLE } from '../internal/examples.js';
import {
  DRAW_PARAMETER_NOTICE_MS,
  drawParameterChangeSchema,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
} from '../shared/draw-parameter-notice.js';
import { BET_STATUSES, ROUND_VOID_REASONS } from '../shared/enums.js';
import type { BetStatus } from '../shared/enums.js';
import { ERROR_CODES } from '../shared/error-codes.js';
import { BET_STATUS_TRANSITIONS, SLOT_HOLDING_BET_STATUSES } from '../shared/transitions.js';
import { validate } from '../shared/validation.js';
import { CLIENT_MESSAGE_CATALOG, SERVER_MESSAGE_CATALOG } from './catalog.js';
import { clientMessageSchema } from './client-messages.js';
import { CLIENT_MESSAGE_EXAMPLES, SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { parseClientMessage, parseServerMessage } from './parse.js';
import {
  BALANCE_UPDATE_CAUSES,
  betStatusesAfterWalletMovement,
  betStatusesAllowedIn,
  SCHEDULE_MAX_PENDING_CHANGES,
  serverMessageSchema,
  VOIDED_MAX_ROUNDS,
  WS_CLOSE_CATALOG,
  WS_CLOSE_CODES,
} from './server-messages.js';

/**
 * Protocol version 4 (J2-Y1, proposal): what a player who stayed connected learns, the notice
 * period and the log of voided rounds as the players see them, the impossible states that
 * `state.sync` refuses, and the close codes of the gateway.
 */

const accepts = (message: unknown): boolean =>
  validate(serverMessageSchema, message).ok && parseServerMessage(message).ok && parseServerMessage(JSON.stringify(message)).ok;

const DAY_MS = DRAW_PARAMETER_NOTICE_MS;

describe('balance.updated: balance and status of a player who stayed connected (D-044 réserve 1, EC-27, EC-42)', () => {
  const example = SERVER_MESSAGE_EXAMPLES['balance.updated'];
  const refunded = { ...example.bet, status: 'REFUNDED', multiplier: null, payout: null };
  const cancelled = { ...refunded, status: 'CANCELLED' };

  it('is sent to one player, outside SPEC §5, and cannot carry an outcome of the round', () => {
    const descriptor = SERVER_MESSAGE_CATALOG.find((candidate) => candidate.type === 'balance.updated');
    expect(descriptor).toMatchObject({ audience: 'PLAYER', inSpec: false, mayCarryOutcome: false });
  });

  it('carries the balance returned by the wallet: an integer of XOF, zero allowed, never null', () => {
    expect(accepts({ ...example, balance: 0 })).toBe(true);
    for (const balance of [null, -1, 10.5, '25370']) expect(accepts({ ...example, balance }), String(balance)).toBe(false);
  });

  it('follows a credit or a rollback, the two movements whose answer returns a balance, never a debit', () => {
    expect(BALANCE_UPDATE_CAUSES).toEqual(['CREDIT', 'ROLLBACK']);
    expect(accepts({ ...example, cause: 'DEBIT' })).toBe(false);
    expect(accepts({ ...example, cause: null })).toBe(false);
  });

  it('reads the statuses of each cause from the table of transitions', () => {
    expect(betStatusesAfterWalletMovement('CREDIT')).toEqual(['CASHED']);
    expect([...betStatusesAfterWalletMovement('ROLLBACK')].sort()).toEqual(['CANCELLED', 'REFUNDED']);
    for (const cause of BALANCE_UPDATE_CAUSES) {
      expect(BET_STATUS_TRANSITIONS.some((transition) => transition.walletMovement === cause), cause).toBe(true);
    }
  });

  it.each(BET_STATUSES)('a CREDIT with a %s bet is accepted only for CASHED; a ROLLBACK only for CANCELLED or REFUNDED', (status) => {
    const bet = status === 'CASHED' ? example.bet : { ...refunded, status };
    expect(accepts({ ...example, cause: 'CREDIT', bet })).toBe(status === 'CASHED');
    expect(accepts({ ...example, cause: 'ROLLBACK', bet })).toBe(status === 'CANCELLED' || status === 'REFUNDED');
  });

  it('tells the REFUNDED status of a bet of a voided round, and the refund of a refused or cancelled bet', () => {
    expect(accepts({ ...example, cause: 'ROLLBACK', bet: refunded })).toBe(true);
    expect(accepts({ ...example, cause: 'ROLLBACK', bet: cancelled })).toBe(true);
  });

  it('a credited bet always shows its multiplier and its payout', () => {
    expect(accepts({ ...example, bet: { ...example.bet, payout: null } })).toBe(false);
    expect(accepts({ ...example, bet: { ...example.bet, multiplier: null } })).toBe(false);
    expect(accepts({ ...example, cause: 'ROLLBACK', bet: { ...refunded, payout: 1_000 } })).toBe(false);
  });

  it('the example is the credit of the cashout of the bet.cashed example: the wallet added the payout, not the game', () => {
    const cashed = SERVER_MESSAGE_EXAMPLES['bet.cashed'];
    expect(example.bet).toMatchObject({ betId: cashed.betId, multiplier: cashed.multiplier, payout: cashed.payout });
    expect(example.balance).toBe(cashed.balance + cashed.payout);
  });

  it('names no player and no wallet transaction', () => {
    for (const field of ['playerId', 'txId', 'originalTxId']) {
      expect(accepts({ ...example, [field]: 'x-1' }), field).toBe(false);
    }
  });
});

describe('state.request: the personal result without reconnecting (EC-27)', () => {
  it('is exactly { type }: it reads, moves no money and carries no requestId', () => {
    expect(CLIENT_MESSAGE_EXAMPLES['state.request']).toEqual({ type: 'state.request' });
    expect(parseClientMessage({ type: 'state.request' }).ok).toBe(true);
    expect(parseClientMessage('{"type":"state.request"}').ok).toBe(true);
    expect(parseClientMessage({ type: 'state.request', requestId: 'r-1' }).ok).toBe(false);
    expect(parseClientMessage({ type: 'state.request', playerId: 'player-1001' }).ok).toBe(false);
    const descriptor = CLIENT_MESSAGE_CATALOG.find((candidate) => candidate.type === 'state.request');
    expect(descriptor).toMatchObject({ inSpec: false, movesMoney: false });
  });

  it('its answer, state.sync, shows the confirmed cashout and the refund of a voided round', () => {
    expect(accepts(STATE_SYNC_EXAMPLES.AFTER_CASHOUT)).toBe(true);
    expect(accepts(STATE_SYNC_EXAMPLES.VOIDED)).toBe(true);
    expect(STATE_SYNC_EXAMPLES.VOIDED.bets.map((bet) => bet.status)).toEqual(['REFUNDED', 'CASHED']);
  });
});

describe('state.sync refuses the states that cannot exist (EC-38, D-062)', () => {
  const running = STATE_SYNC_EXAMPLES.RUNNING;
  const base = running.bets[0];
  const betIn = (roundId: string, status: BetStatus, betId = 'b-1') => ({
    ...base,
    betId,
    roundId,
    status,
    multiplier: status === 'CASHED' ? 137 : null,
    payout: status === 'CASHED' ? 1_370 : null,
  });

  const voidedRunning = STATE_SYNC_EXAMPLES.VOIDED;
  const voidedBetting = { ...voidedRunning, bets: [], round: { ...voidedRunning.round, startedAt: null } };
  const CASES = [
    ['BETTING', STATE_SYNC_EXAMPLES.BETTING, ['PENDING', 'ACTIVE']],
    ['RUNNING', { ...running, bets: [] }, ['PENDING', 'ACTIVE', 'CASHED']],
    ['CRASHED', STATE_SYNC_EXAMPLES.CRASHED, ['PENDING', 'ACTIVE', 'CASHED', 'LOST']],
    ['SETTLED', STATE_SYNC_EXAMPLES.SETTLED, ['PENDING', 'ACTIVE', 'CASHED', 'LOST']],
    ['SETTLED and voided during the run', { ...voidedRunning, bets: [] }, ['PENDING', 'ACTIVE', 'CASHED', 'REFUNDED']],
    ['SETTLED and voided during betting', voidedBetting, ['PENDING', 'ACTIVE', 'REFUNDED']],
  ] as const;

  it.each(CASES)('a %s round admits exactly its statuses in bets', (_name, sync, allowed) => {
    expect(accepts(sync)).toBe(true);
    expect(betStatusesAllowedIn(sync.round)).toEqual(allowed);
    for (const status of BET_STATUSES) {
      const expected = (allowed as readonly BetStatus[]).includes(status);
      expect(accepts({ ...sync, bets: [betIn(sync.round.roundId, status)] }), status).toBe(expected);
    }
  });

  it('no round admits a CANCELLED bet, and every round admits a bet that lags behind (PENDING, ACTIVE)', () => {
    for (const [, sync] of CASES) {
      const allowed = betStatusesAllowedIn(sync.round);
      expect(allowed).not.toContain('CANCELLED');
      expect(allowed).toContain('PENDING');
      expect(allowed).toContain('ACTIVE');
      for (const status of allowed) expect(SLOT_HOLDING_BET_STATUSES).toContain(status);
    }
  });

  it('LOST and REFUNDED never share a round: a round crashed or was voided', () => {
    for (const [name, sync] of CASES) {
      const allowed = betStatusesAllowedIn(sync.round);
      expect(allowed.includes('LOST') && allowed.includes('REFUNDED'), name).toBe(false);
    }
  });

  it('bets holds bets of round only', () => {
    expect(accepts({ ...running, bets: [betIn('r-000041', 'ACTIVE')] })).toBe(false);
    expect(accepts({ ...running, bets: [betIn(running.round.roundId, 'ACTIVE'), betIn('r-000041', 'ACTIVE', 'b-2')] })).toBe(false);
  });

  it('without a round there is no bet in bets; the bets of the round that just ended stay readable', () => {
    const none = STATE_SYNC_EXAMPLES.NO_ROUND;
    expect(accepts(none)).toBe(true);
    expect(accepts({ ...none, bets: [betIn('r-000041', 'ACTIVE')] })).toBe(false);
    expect(accepts({ ...none, previousRoundBets: [betIn('r-000041', 'REFUNDED')] })).toBe(true);
  });

  it('previousRoundBets holds the bets of one round, and that round is not round', () => {
    const one = betIn('r-000041', 'LOST', 'b-1');
    const two = { ...betIn('r-000041', 'CASHED', 'b-2'), slot: 2 };
    expect(accepts({ ...running, previousRoundBets: [one, two] })).toBe(true);
    expect(accepts({ ...running, previousRoundBets: [one, { ...two, roundId: 'r-000040' }] })).toBe(false);
    expect(accepts({ ...running, bets: [], previousRoundBets: [betIn(running.round.roundId, 'ACTIVE')] })).toBe(false);
  });

  it('previousRoundBets admits a status that lags behind: its round has ended for the engine, maybe not yet for the bets service', () => {
    for (const status of SLOT_HOLDING_BET_STATUSES) {
      expect(accepts({ ...running, previousRoundBets: [betIn('r-000041', status)] }), status).toBe(true);
    }
  });

  it('a bet is listed once', () => {
    const [active, cashed] = running.bets;
    expect(accepts({ ...running, bets: [active, { ...cashed, betId: active.betId }] })).toBe(false);
    expect(accepts({ ...running, previousRoundBets: [{ ...cashed, roundId: 'r-000041' }] })).toBe(false);
    expect(accepts({ ...running, previousRoundBets: [{ ...cashed, roundId: 'r-000041', betId: 'b-9' }] })).toBe(true);
  });

  it('keeps its fields: the message is still read through its type, as a strict object', () => {
    expect(Object.keys(running).sort()).toEqual(['balance', 'bets', 'previousRoundBets', 'protocolVersion', 'round', 'serverTime', 'type']);
    expect(accepts({ ...running, extra: 1 })).toBe(false);
  });
});

describe('openedAtMs and a coherent publicConfig travel with the round (EC-46, EC-48)', () => {
  const betting = SERVER_MESSAGE_EXAMPLES['round.betting'];

  it('round.betting carries the instant the round was opened, a wall-clock time in ms', () => {
    expect(betting.openedAtMs).toBeLessThan(betting.closesAt);
    const { openedAtMs: _removed, ...without } = betting;
    expect(accepts(without)).toBe(false);
    for (const openedAtMs of [null, -1, 1.5, '1795000000000']) {
      expect(accepts({ ...betting, openedAtMs }), String(openedAtMs)).toBe(false);
    }
  });

  it.each(['BETTING', 'RUNNING', 'CRASHED', 'SETTLED'] as const)('the %s round of state.sync carries openedAtMs', (state) => {
    const example = STATE_SYNC_EXAMPLES[state];
    expect(accepts(example)).toBe(true);
    const { openedAtMs: _removed, ...round } = example.round;
    expect(accepts({ ...example, round })).toBe(false);
  });

  it('openedAtMs has its source in every form of the public round snapshot of the engine', () => {
    for (const [state, snapshot] of Object.entries(ROUND_SNAPSHOT_EXAMPLES)) {
      expect(typeof snapshot.openedAtMs, state).toBe('number');
    }
  });

  it.each([
    ['minBet above maxBet', { minBet: 200_000 }],
    ['maxBet above maxPayoutPerBet', { maxBet: 6_000_000 }],
    ['maxPayoutPerBet below maxBet', { maxPayoutPerBet: 50_000 }],
  ])('a publicConfig that contradicts itself is refused: %s', (_label, override) => {
    const publicConfig = { ...betting.publicConfig, ...override };
    expect(accepts({ ...betting, publicConfig })).toBe(false);
    const sync = STATE_SYNC_EXAMPLES.BETTING;
    expect(accepts({ ...sync, round: { ...sync.round, publicConfig } })).toBe(false);
  });

  it('equal limits are coherent', () => {
    expect(accepts({ ...betting, publicConfig: { ...betting.publicConfig, minBet: 500, maxBet: 500, maxPayoutPerBet: 500 } })).toBe(true);
  });
});

describe('round.voided says why (D-056)', () => {
  const voided = SERVER_MESSAGE_EXAMPLES['round.voided'];

  it('carries one of the two reasons the engine may declare, and no other', () => {
    for (const reason of ROUND_VOID_REASONS) expect(accepts({ ...voided, reason })).toBe(true);
    for (const reason of ['OPERATOR', 'MANUAL', '', null]) expect(accepts({ ...voided, reason }), String(reason)).toBe(false);
    const { reason: _removed, ...without } = voided;
    expect(accepts(without)).toBe(false);
  });
});

describe('parameters.announced: any parameter bound by the notice period, its value to come, its instant of effect (D-055)', () => {
  const announced = SERVER_MESSAGE_EXAMPLES['parameters.announced'];
  const withChange = (change: Record<string, unknown>) => ({ ...announced, change: { ...announced.change, ...change } });

  it('is sent to everyone, and its change is the single schema of src/shared', () => {
    const descriptor = SERVER_MESSAGE_CATALOG.find((candidate) => candidate.type === 'parameters.announced');
    expect(descriptor).toMatchObject({ audience: 'ALL', inSpec: false, mayCarryOutcome: false });
    expect(validate(drawParameterChangeSchema, announced.change).ok).toBe(true);
  });

  it('accepts exactly the changes that the shared schema accepts: every bound parameter, now and when the list grows', () => {
    const value = 5_000;
    for (const key of NOTICE_BOUND_GAME_CONFIG_KEYS) {
      const change = { key, value, announcedAtMs: announced.change.announcedAtMs, effectiveAtMs: announced.change.effectiveAtMs };
      expect(validate(drawParameterChangeSchema, change).ok, key).toBe(true);
      expect(accepts({ type: 'parameters.announced', change }), key).toBe(true);
    }
    for (const key of ['minBet', 'growthRatePerMs', 'bettingDurationMs', 'unknown']) {
      const change = { ...announced.change, key, value };
      expect(accepts({ type: 'parameters.announced', change }), key).toBe(validate(drawParameterChangeSchema, change).ok);
    }
  });

  it('carries the value in the unit and the bounds of its parameter', () => {
    expect(accepts(withChange({ key: 'houseEdgeBps', value: 250 }))).toBe(true);
    expect(accepts(withChange({ key: 'houseEdgeBps', value: 2.5 }))).toBe(false);
    expect(accepts(withChange({ key: 'houseEdgeBps', value: 10_000 }))).toBe(false);
    expect(accepts(withChange({ key: 'maxMultiplierCents', value: 100 }))).toBe(false);
    expect(accepts(withChange({ value: null }))).toBe(false);
  });

  it.each(['key', 'value', 'announcedAtMs', 'effectiveAtMs'] as const)('a change without "%s" is refused', (field) => {
    const { [field]: _removed, ...change } = announced.change;
    expect(accepts({ ...announced, change })).toBe(false);
  });

  it('a change that leaves less than 24 h cannot be announced, to the millisecond', () => {
    const { announcedAtMs } = announced.change;
    expect(accepts(withChange({ effectiveAtMs: announcedAtMs + DAY_MS }))).toBe(true);
    expect(accepts(withChange({ effectiveAtMs: announcedAtMs + DAY_MS - 1 }))).toBe(false);
    expect(accepts(withChange({ effectiveAtMs: announcedAtMs }))).toBe(false);
    expect(accepts(withChange({ effectiveAtMs: announcedAtMs - 1 }))).toBe(false);
  });
});

describe('parameters.schedule: the notice period can be checked from outside (D-055, EC-46)', () => {
  const schedule = SERVER_MESSAGE_EXAMPLES['parameters.schedule'];
  const pending = schedule.pending[0];
  const applied = schedule.applied[0];
  const T = schedule.asOfMs;

  it('answers parameters.request, which is exactly { type }', () => {
    expect(CLIENT_MESSAGE_EXAMPLES['parameters.request']).toEqual({ type: 'parameters.request' });
    expect(parseClientMessage({ type: 'parameters.request', key: 'houseEdgeBps' }).ok).toBe(false);
    expect(accepts(schedule)).toBe(true);
  });

  it('publishes the notice period itself: the constant of the code, and no other value', () => {
    expect(schedule.noticeMs).toBe(86_400_000);
    expect(accepts({ ...schedule, noticeMs: DAY_MS - 1 })).toBe(false);
    expect(accepts({ ...schedule, noticeMs: 0 })).toBe(false);
    const { noticeMs: _removed, ...without } = schedule;
    expect(accepts(without)).toBe(false);
  });

  it('current has the schema of its source: one value per bound parameter, none missing, none added', () => {
    expect(validate(drawParameterScheduleResponseSchema.entries.current, schedule.current).ok).toBe(true);
    for (const key of Object.keys(schedule.current)) {
      const { [key]: _removed, ...without } = schedule.current as Record<string, unknown>;
      expect(accepts({ ...schedule, current: without }), key).toBe(false);
    }
    expect(accepts({ ...schedule, current: { ...schedule.current, growthRatePerMs: 0.00006 } })).toBe(false);
  });

  it('can be built from the answer of the source, split by asOfMs, without any computation', () => {
    const source = BETS_API_EXAMPLES.drawParameterScheduleResponse;
    expect(validate(drawParameterScheduleResponseSchema, source).ok).toBe(true);
    const message = {
      type: 'parameters.schedule',
      asOfMs: source.asOfMs,
      noticeMs: DRAW_PARAMETER_NOTICE_MS,
      current: source.current,
      currentLimits: source.currentLimits,
      pending: source.changes.filter((change) => change.effectiveAtMs > source.asOfMs),
      applied: source.changes.filter((change) => change.effectiveAtMs <= source.asOfMs),
    };
    expect(message.pending).toHaveLength(1);
    expect(accepts(message)).toBe(true);
  });

  it('every change respects the notice period, in both lists', () => {
    const short = { ...pending, effectiveAtMs: pending.announcedAtMs + DAY_MS - 1 };
    expect(accepts({ ...schedule, pending: [short] })).toBe(false);
    expect(accepts({ ...schedule, applied: [{ ...applied, announcedAtMs: applied.effectiveAtMs - DAY_MS + 1 }] })).toBe(false);
  });

  it('a pending change takes effect after asOfMs; a change in force is not pending', () => {
    expect(accepts({ ...schedule, pending: [{ ...pending, announcedAtMs: T - DAY_MS, effectiveAtMs: T + 1 }] })).toBe(true);
    expect(accepts({ ...schedule, pending: [{ ...pending, announcedAtMs: T - DAY_MS, effectiveAtMs: T }] })).toBe(false);
    expect(accepts({ ...schedule, pending: [{ ...pending, announcedAtMs: T - 2 * DAY_MS, effectiveAtMs: T - DAY_MS }] })).toBe(false);
  });

  it('an announcement dated in the future of the answer that publishes it is refused (EC-46 c)', () => {
    expect(accepts({ ...schedule, pending: [{ ...pending, announcedAtMs: T, effectiveAtMs: T + DAY_MS }] })).toBe(true);
    expect(accepts({ ...schedule, pending: [{ ...pending, announcedAtMs: T + 1, effectiveAtMs: T + 1 + DAY_MS }] })).toBe(false);
  });

  it('a change of applied is in force at asOfMs', () => {
    expect(accepts({ ...schedule, applied: [{ ...applied, announcedAtMs: T - DAY_MS, effectiveAtMs: T }] })).toBe(true);
    expect(accepts({ ...schedule, applied: [{ ...applied, announcedAtMs: T - DAY_MS + 1, effectiveAtMs: T + 1 }] })).toBe(false);
  });

  it('a parameter has at most one change per instant of effect (D-055 rule 6, EC-46 e)', () => {
    const twin = { ...pending, value: 60_000, announcedAtMs: pending.announcedAtMs - 1 };
    expect(accepts({ ...schedule, pending: [pending, twin] })).toBe(false);
    expect(accepts({ ...schedule, pending: [pending, { ...twin, effectiveAtMs: pending.effectiveAtMs + 1 }] })).toBe(true);
    // Another parameter may change at the same instant.
    const other = { key: 'houseEdgeBps', value: 250, announcedAtMs: pending.announcedAtMs, effectiveAtMs: pending.effectiveAtMs };
    expect(accepts({ ...schedule, pending: [pending, other] })).toBe(true);
    expect(accepts({ ...schedule, applied: [applied, { ...applied, announcedAtMs: applied.announcedAtMs - 1 }] })).toBe(false);
  });

  it('current is tied to the changes: the value in force is the value of the latest applied change (EC-46 d)', () => {
    expect(applied.value).toBe(schedule.current.houseEdgeBps);
    expect(accepts({ ...schedule, applied: [{ ...applied, value: applied.value + 1 }] })).toBe(false);
    expect(accepts({ ...schedule, current: { ...schedule.current, houseEdgeBps: applied.value + 1 } })).toBe(false);
    // An older change of the same parameter may have any value: only the latest one is in force.
    const older = { ...applied, value: 500, announcedAtMs: applied.announcedAtMs - DAY_MS, effectiveAtMs: applied.effectiveAtMs - DAY_MS };
    expect(accepts({ ...schedule, applied: [applied, older] })).toBe(true);
    expect(accepts({ ...schedule, applied: [older, applied] })).toBe(true);
    expect(accepts({ ...schedule, applied: [older] })).toBe(false);
    // A pending value is not in force yet.
    expect(pending.value).not.toBe(schedule.current.maxMultiplierCents);
    // A parameter that never changed has no change to be tied to.
    expect(accepts({ ...schedule, applied: [] })).toBe(true);
  });

  it('pending is complete: a page filled with pending changes only is not a valid message (EC-46 a)', () => {
    const manyPending = (count: number) =>
      Array.from({ length: count }, (_unused, index) => ({ ...pending, effectiveAtMs: pending.effectiveAtMs + index }));
    expect(SCHEDULE_MAX_PENDING_CHANGES).toBe(DRAW_PARAMETER_SCHEDULE_MAX - 1);
    expect(accepts({ ...schedule, applied: [applied], pending: manyPending(SCHEDULE_MAX_PENDING_CHANGES) })).toBe(true);
    expect(accepts({ ...schedule, applied: [], pending: manyPending(DRAW_PARAMETER_SCHEDULE_MAX) })).toBe(false);
    expect(accepts({ ...schedule, pending: manyPending(DRAW_PARAMETER_SCHEDULE_MAX) })).toBe(false);
  });

  it('never holds more changes than one answer of the source', () => {
    const manyApplied = (count: number) =>
      Array.from({ length: count }, (_unused, index) => ({
        ...applied,
        announcedAtMs: applied.announcedAtMs - index,
        effectiveAtMs: applied.effectiveAtMs - index,
      }));
    expect(accepts({ ...schedule, pending: [], applied: manyApplied(DRAW_PARAMETER_SCHEDULE_MAX) })).toBe(true);
    expect(accepts({ ...schedule, pending: [pending], applied: manyApplied(DRAW_PARAMETER_SCHEDULE_MAX) })).toBe(false);
    expect(accepts({ ...schedule, pending: [], applied: manyApplied(DRAW_PARAMETER_SCHEDULE_MAX + 1) })).toBe(false);
  });

  it('the example agrees with parameters.announced: the announced change is pending one hour later', () => {
    expect(schedule.pending).toContainEqual(SERVER_MESSAGE_EXAMPLES['parameters.announced'].change);
  });
});

describe('voided.request and voided.rounds: the public log of voided rounds, page by page (D-056, EC-47)', () => {
  const page = SERVER_MESSAGE_EXAMPLES['voided.rounds'];
  const entry = page.rounds[0];
  const request = CLIENT_MESSAGE_EXAMPLES['voided.request'];
  const entries = (chainIndexes: readonly number[]) =>
    chainIndexes.map((chainIndex) => ({ ...entry, roundId: `r-${String(chainIndex)}`, chainIndex }));
  const roomy = { roundsRecorded: 1_000, roundsVoided: 100 };

  it('the request has the fields of the internal request, and no other', () => {
    const { type: _type, ...fields } = request;
    expect(validate(voidedRoundsRequestSchema, fields).ok).toBe(true);
    const ok = (override: Record<string, unknown>) => validate(clientMessageSchema, { ...request, ...override }).ok;
    expect(ok({ limit: 1 })).toBe(true);
    expect(ok({ limit: VOIDED_ROUNDS_PAGE_MAX })).toBe(true);
    expect(ok({ limit: 0 })).toBe(false);
    expect(ok({ limit: VOIDED_ROUNDS_PAGE_MAX + 1 })).toBe(false);
    expect(ok({ beforeChainIndex: 40 })).toBe(true);
    expect(ok({ beforeChainIndex: -1 })).toBe(false);
    expect(ok({ playerId: 'player-1001' })).toBe(false);
    expect(ok({ requestId: 'r-1' })).toBe(false);
  });

  it('an entry is the internal view, with crashPointCents renamed crashPoint and nothing else changed', () => {
    const { crashPointCents, ...rest } = VOIDED_ROUND_EXAMPLE;
    const renamed = { ...rest, crashPoint: crashPointCents };
    expect(Object.keys(renamed).sort()).toEqual(Object.keys(entry).sort());
    expect(accepts({ ...page, openRoundId: null, rounds: [renamed] })).toBe(true);
    expect(accepts({ ...page, openRoundId: null, rounds: [VOIDED_ROUND_EXAMPLE] })).toBe(false);
  });

  it.each(Object.keys(entry))('an entry without "%s" is refused', (field) => {
    const { [field]: _removed, ...incomplete } = entry as Record<string, unknown>;
    expect(accepts({ ...page, rounds: [incomplete] })).toBe(false);
  });

  it('holds one page of the source at most', () => {
    expect(VOIDED_MAX_ROUNDS).toBe(VOIDED_ROUNDS_PAGE_MAX);
    const descending = (count: number) => entries(Array.from({ length: count }, (_unused, index) => 500 - index));
    expect(accepts({ ...page, openRoundId: null, totals: roomy, rounds: descending(VOIDED_MAX_ROUNDS) })).toBe(true);
    expect(accepts({ ...page, openRoundId: null, totals: roomy, rounds: descending(VOIDED_MAX_ROUNDS + 1) })).toBe(false);
    expect(accepts({ ...page, rounds: [], totals: { roundsRecorded: 0, roundsVoided: 0 } })).toBe(true);
  });

  it('refuses a round twice and any order but strictly decreasing chainIndex', () => {
    expect(accepts({ ...page, totals: roomy, rounds: entries([40, 38, 12]) })).toBe(true);
    expect(accepts({ ...page, totals: roomy, rounds: entries([38, 40]) })).toBe(false);
    expect(accepts({ ...page, totals: roomy, rounds: entries([40, 40]) })).toBe(false);
    expect(accepts({ ...page, totals: roomy, rounds: [entry, entry] })).toBe(false);
    const sameRoundTwoRanks = [entry, { ...entry, chainIndex: entry.chainIndex - 1 }];
    expect(accepts({ ...page, totals: roomy, rounds: sameRoundTwoRanks })).toBe(false);
  });

  it('echoes the cursor of the request, and every entry is below it', () => {
    expect(accepts({ ...page, totals: roomy, beforeChainIndex: 41, rounds: entries([40, 38]) })).toBe(true);
    expect(accepts({ ...page, totals: roomy, beforeChainIndex: 40, rounds: entries([40, 38]) })).toBe(false);
    expect(accepts({ ...page, totals: roomy, beforeChainIndex: 12, rounds: entries([40]) })).toBe(false);
    const { beforeChainIndex: _removed, ...without } = page;
    expect(accepts(without)).toBe(false);
  });

  it('publishes totals that agree with the page: the share of voided rounds is public', () => {
    expect(validate(voidedRoundsResponseSchema.entries.totals, page.totals).ok).toBe(true);
    expect(accepts({ ...page, totals: { roundsRecorded: 42, roundsVoided: 0 } })).toBe(false);
    expect(accepts({ ...page, totals: { roundsRecorded: 1, roundsVoided: 2 } })).toBe(false);
    expect(accepts({ ...page, totals: roomy, rounds: entries([40, 38]) })).toBe(true);
    expect(accepts({ ...page, totals: { roundsRecorded: 42, roundsVoided: 1 }, rounds: entries([40, 38]) })).toBe(false);
    const { totals: _removed, ...without } = page;
    expect(accepts(without)).toBe(false);
  });

  it('can be built from the answer of the source', () => {
    const source = BETS_API_EXAMPLES.voidedRoundsResponse;
    const message = {
      type: 'voided.rounds',
      openRoundId: null,
      beforeChainIndex: BETS_API_EXAMPLES.voidedRoundsRequest.beforeChainIndex,
      rounds: source.rounds.map(({ crashPointCents, ...rest }) => ({ ...rest, crashPoint: crashPointCents })),
      totals: source.totals,
    };
    expect(accepts(message)).toBe(true);
  });
});

describe('WebSocket close codes of the gateway (D-044 réserve 2)', () => {
  it('names the five closes: replaced session, refused token, rate limit, slow client, protocol version', () => {
    expect(WS_CLOSE_CODES).toEqual({
      sessionReplaced: 4001,
      unauthenticated: 4002,
      rateLimited: 4003,
      slowConsumer: 4004,
      protocolMismatch: 4005,
    });
  });

  it('every code is in the application range, unique, and described once in the catalog', () => {
    const codes = Object.values(WS_CLOSE_CODES);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) {
      expect(code).toBeGreaterThanOrEqual(4000);
      expect(code).toBeLessThanOrEqual(4999);
    }
    expect(WS_CLOSE_CATALOG.map((descriptor) => descriptor.code).sort()).toEqual([...codes].sort());
  });

  it('the last message before a close carries a code of the protocol', () => {
    for (const descriptor of WS_CLOSE_CATALOG) {
      if (descriptor.lastMessageCode !== null) expect(ERROR_CODES).toContain(descriptor.lastMessageCode);
    }
    const last = Object.fromEntries(WS_CLOSE_CATALOG.map((descriptor) => [descriptor.code, descriptor.lastMessageCode]));
    expect(last).toEqual({ 4001: 'SESSION_REPLACED', 4002: 'UNAUTHENTICATED', 4003: 'RATE_LIMITED', 4004: null, 4005: null });
  });

  it('an evicted session never reconnects on its own; an expired token needs a new one; a version mismatch needs a reload', () => {
    const policy = Object.fromEntries(WS_CLOSE_CATALOG.map((descriptor) => [descriptor.code, descriptor.reconnect]));
    expect(policy).toEqual({ 4001: 'PLAYER_ACTION', 4002: 'NEW_TOKEN', 4003: 'BACKOFF', 4004: 'BACKOFF', 4005: 'RELOAD' });
  });
});
