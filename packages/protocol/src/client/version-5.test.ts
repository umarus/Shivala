import { describe, expect, it } from 'vitest';

import { drawParameterScheduleResponseSchema } from '../internal/bets-api.js';
import { BETS_API_EXAMPLES } from '../internal/examples.js';
import {
  DRAW_PARAMETER_GAME_CONFIG_KEYS,
  DRAW_PARAMETER_NOTICE_MS,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS,
  noticeBoundLimitsSchema,
} from '../shared/draw-parameter-notice.js';
import { validate } from '../shared/validation.js';
import { PROTOCOL_VERSION } from './common.js';
import { SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { parseServerMessage } from './parse.js';
import { parametersScheduleMessageSchema, serverMessageSchema } from './server-messages.js';

/**
 * Protocol version 5 (J2-Y1b, validated by D-077): the notice period binds five keys (D-063) and
 * `parameters.schedule` publishes the values in force of the three limits (`currentLimits`).
 * `state.sync` keeps its form; D-068 changes what `previousRoundBets` means.
 */

const accepts = (message: unknown): boolean =>
  validate(serverMessageSchema, message).ok && parseServerMessage(message).ok && parseServerMessage(JSON.stringify(message)).ok;

const DAY_MS = DRAW_PARAMETER_NOTICE_MS;

describe('the notice period binds five keys (D-063)', () => {
  const schedule = SERVER_MESSAGE_EXAMPLES['parameters.schedule'];
  const announced = SERVER_MESSAGE_EXAMPLES['parameters.announced'];
  const T = schedule.asOfMs;

  it('since version 5, parameters.schedule has a required field more', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(5);
    expect(Object.keys(parametersScheduleMessageSchema.entries).sort()).toEqual(
      ['applied', 'asOfMs', 'current', 'currentLimits', 'noticeMs', 'pending', 'type'].sort(),
    );
    const { currentLimits: _removed, ...version4 } = schedule;
    expect(accepts(version4)).toBe(false);
  });

  it('current and currentLimits hold together one value per bound key, and nothing else', () => {
    expect([...Object.keys(schedule.current), ...Object.keys(schedule.currentLimits)].sort()).toEqual(
      [...NOTICE_BOUND_GAME_CONFIG_KEYS].sort(),
    );
    expect(Object.keys(schedule.current).sort()).toEqual([...DRAW_PARAMETER_GAME_CONFIG_KEYS].sort());
    expect(Object.keys(schedule.currentLimits).sort()).toEqual([...NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS].sort());
  });

  it('currentLimits is the schema of the source, reused: none missing, none added, amounts only', () => {
    expect(parametersScheduleMessageSchema.entries.currentLimits).toBe(drawParameterScheduleResponseSchema.entries.currentLimits);
    expect(parametersScheduleMessageSchema.entries.currentLimits).toBe(noticeBoundLimitsSchema);
    expect(schedule.currentLimits).toEqual(BETS_API_EXAMPLES.drawParameterScheduleResponse.currentLimits);
    for (const key of NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS) {
      const { [key]: _removed, ...without } = schedule.currentLimits;
      expect(accepts({ ...schedule, currentLimits: without }), key).toBe(false);
      for (const value of [null, '50000', 1.5, -1, 'ab'.repeat(32)]) {
        expect(accepts({ ...schedule, applied: [], currentLimits: { ...schedule.currentLimits, [key]: value } }), key).toBe(false);
      }
    }
    expect(accepts({ ...schedule, currentLimits: { ...schedule.currentLimits, minBet: 100 } })).toBe(false);
    expect(accepts({ ...schedule, currentLimits: { ...schedule.currentLimits, houseEdgeBps: 300 } })).toBe(false);
    expect(accepts({ ...schedule, current: { ...schedule.current, maxBet: schedule.currentLimits.maxBet } })).toBe(false);
  });

  it('currentLimits says nothing of a round: no identifier, no exposure received, no remaining room', () => {
    for (const field of ['roundId', 'openRoundId', 'exposure', 'remainingExposure', 'totalStaked', 'betCount']) {
      expect(accepts({ ...schedule, currentLimits: { ...schedule.currentLimits, [field]: 1 } }), field).toBe(false);
      expect(accepts({ ...schedule, [field]: 1 }), field).toBe(false);
    }
  });

  it('the value in force of each limit is tied to its latest applied change, like the draw parameters', () => {
    const applied = schedule.applied.find((change) => change.key === 'maxBet');
    expect(applied?.value).toBe(schedule.currentLimits.maxBet);
    for (const key of NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS) {
      const inForce = schedule.currentLimits[key];
      const change = { key, value: inForce, announcedAtMs: T - 3 * DAY_MS, effectiveAtMs: T - 2 * DAY_MS };
      expect(accepts({ ...schedule, applied: [change] }), key).toBe(true);
      expect(accepts({ ...schedule, applied: [{ ...change, value: inForce + 1 }] }), key).toBe(false);
      // Only the latest applied change is in force; an older one may have any value.
      const older = { ...change, value: inForce + 1, announcedAtMs: T - 5 * DAY_MS, effectiveAtMs: T - 4 * DAY_MS };
      expect(accepts({ ...schedule, applied: [older, change] }), key).toBe(true);
      // A pending value is not in force yet.
      const pending = { key, value: inForce + 1, announcedAtMs: T, effectiveAtMs: T + DAY_MS };
      expect(accepts({ ...schedule, applied: [], pending: [pending] }), key).toBe(true);
    }
  });

  it('the limits in force are coherent: maxBet is at most maxPayoutPerBet (D-063, rule 5)', () => {
    const { maxBet } = schedule.currentLimits;
    expect(accepts({ ...schedule, applied: [], currentLimits: { ...schedule.currentLimits, maxPayoutPerBet: maxBet } })).toBe(true);
    expect(accepts({ ...schedule, applied: [], currentLimits: { ...schedule.currentLimits, maxPayoutPerBet: maxBet - 1 } })).toBe(false);
  });

  it('pending and applied take a change of any of the five keys, and of no other key', () => {
    for (const key of NOTICE_BOUND_GAME_CONFIG_KEYS) {
      const pending = { key, value: 7_000, announcedAtMs: T - 1, effectiveAtMs: T - 1 + DAY_MS };
      expect(accepts({ ...schedule, pending: [pending] }), key).toBe(true);
      expect(accepts({ type: 'parameters.announced', change: pending }), key).toBe(true);
    }
    for (const key of ['minBet', 'bettingDurationMs', 'slotsPerPlayer', 'growthRatePerMs']) {
      const pending = { key, value: 7_000, announcedAtMs: T - 1, effectiveAtMs: T - 1 + DAY_MS };
      expect(accepts({ ...schedule, pending: [pending] }), key).toBe(false);
      expect(accepts({ type: 'parameters.announced', change: pending }), key).toBe(false);
    }
  });

  it('a change of a limit is an amount in whole francs, in both directions, and respects the notice', () => {
    const change = { ...announced.change, key: 'maxRoundExposure' };
    expect(accepts({ ...announced, change: { ...change, value: 1 } })).toBe(true);
    expect(accepts({ ...announced, change: { ...change, value: 900_000_000 } })).toBe(true);
    expect(accepts({ ...announced, change: { ...change, value: 1.5 } })).toBe(false);
    expect(accepts({ ...announced, change: { ...change, value: '50000' } })).toBe(false);
    expect(accepts({ ...announced, change: { ...change, value: 1, effectiveAtMs: change.announcedAtMs + DAY_MS - 1 } })).toBe(false);
  });

  it('parameters.announced keeps the form of version 4: only the list of keys grew', () => {
    expect(Object.keys(announced).sort()).toEqual(['change', 'type']);
    expect(Object.keys(announced.change).sort()).toEqual(['announcedAtMs', 'effectiveAtMs', 'key', 'value']);
  });
});

describe('state.sync: previousRoundBets is not emptied by the state of round (D-068)', () => {
  const previous = STATE_SYNC_EXAMPLES.AFTER_CASHOUT.previousRoundBets;
  const olderRound = previous.map((bet) => ({ ...bet, betId: 'b-older', roundId: 'r-000040' }));

  it.each(['BETTING', 'RUNNING', 'CRASHED', 'SETTLED', 'VOIDED', 'NO_ROUND'] as const)(
    'a %s state takes the bets of the round before in previousRoundBets',
    (name) => {
      const example = STATE_SYNC_EXAMPLES[name];
      expect(olderRound[0]?.roundId).not.toBe(example.round?.roundId);
      expect(accepts({ ...example, previousRoundBets: olderRound }), name).toBe(true);
    },
  );

  it('a stopped round keeps its own bets in bets while the round before is still listed', () => {
    const crashed = STATE_SYNC_EXAMPLES.CRASHED;
    const own = [{ ...olderRound[0], betId: 'b-own', roundId: crashed.round.roundId, status: 'LOST', multiplier: null, payout: null }];
    expect(accepts({ ...crashed, bets: own, previousRoundBets: olderRound })).toBe(true);
    // Still one other round at most, and never the bets of round itself.
    expect(accepts({ ...crashed, bets: [], previousRoundBets: own })).toBe(false);
    expect(accepts({ ...crashed, previousRoundBets: [...olderRound, { ...olderRound[0], betId: 'b-third', slot: 1, roundId: 'r-000039' }] })).toBe(false);
  });
});
