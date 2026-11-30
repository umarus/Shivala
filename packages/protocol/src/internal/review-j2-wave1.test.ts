import { describe, expect, it } from 'vitest';

import {
  DRAW_PARAMETER_NOTICE_MS,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  NOTICE_BOUND_PENDING_CHANGES_MAX,
  NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
} from '../shared/draw-parameter-notice.js';
import { validate } from '../shared/validation.js';
import {
  DRAW_PARAMETER_SCHEDULE_MAX,
  archivedRoundViewSchema,
  drawParameterScheduleResponseSchema,
  playerStateResponseSchema,
  recentRoundsResponseSchema,
} from './bets-api.js';
import { engineCancelRefusedSchema, engineRoundOpenedSchema } from './engine-events.js';
import { ARCHIVED_ROUND_EXAMPLE, BETS_API_EXAMPLES, ENGINE_EVENT_EXAMPLES, ROUND_SNAPSHOT_EXAMPLES } from './examples.js';
import { publicRoundSnapshotSchema } from './round-snapshot.js';

/**
 * Contracts revised at the review of the first wave of milestone 2 (D-070 to D-077), internal
 * side: archived rounds (EC-46 b, EC-47), the schedule of the bound keys (EC-46 a, c, d, e),
 * and the two answers given to the engine (D-074).
 */

describe('an archived round carries its chain index and its opening instant (D-071)', () => {
  const round = ARCHIVED_ROUND_EXAMPLE;
  const accepts = (rounds: readonly unknown[]): boolean => validate(recentRoundsResponseSchema, { rounds }).ok;

  it('requires both fields, as an integer rank and a wall-clock instant', () => {
    expect(validate(archivedRoundViewSchema, round).ok).toBe(true);
    const { chainIndex: _chainIndex, ...withoutIndex } = round;
    const { openedAtMs: _openedAtMs, ...withoutInstant } = round;
    expect(validate(archivedRoundViewSchema, withoutIndex).ok).toBe(false);
    expect(validate(archivedRoundViewSchema, withoutInstant).ok).toBe(false);
    expect(validate(archivedRoundViewSchema, { ...round, chainIndex: -1 }).ok).toBe(false);
    expect(validate(archivedRoundViewSchema, { ...round, chainIndex: 1.5 }).ok).toBe(false);
    expect(validate(archivedRoundViewSchema, { ...round, openedAtMs: null }).ok).toBe(false);
  });

  it('a page lists rounds once, by strictly decreasing chain index (EC-47)', () => {
    const older = { ...round, roundId: 'r-older', chainIndex: round.chainIndex - 1 };
    expect(accepts([round, older])).toBe(true);
    expect(accepts([older, round])).toBe(false);
    expect(accepts([round, round])).toBe(false);
    expect(accepts([round, { ...older, chainIndex: round.chainIndex }])).toBe(false);
    expect(accepts([round, { ...older, roundId: round.roundId }])).toBe(false);
    // A missing round shows as a difference above 1 between neighbours: readable, not refused.
    expect(accepts([round, { ...older, chainIndex: round.chainIndex - 3 }])).toBe(true);
  });
});

describe('the schedule of the bound keys can be checked from outside (D-071, EC-46)', () => {
  const example = BETS_API_EXAMPLES.drawParameterScheduleResponse;
  const asOfMs = example.asOfMs;
  const accepts = (override: object): boolean => validate(drawParameterScheduleResponseSchema, { ...example, ...override }).ok;
  const pending = (key: 'maxBet' | 'houseEdgeBps', rank: number, value: number) => ({
    key,
    value,
    announcedAtMs: asOfMs - 1_000,
    effectiveAtMs: asOfMs - 1_000 + DRAW_PARAMETER_NOTICE_MS + rank,
  });
  const inForce = (key: 'maxBet' | 'houseEdgeBps', ageMs: number, value: number) => ({
    key,
    value,
    announcedAtMs: asOfMs - ageMs - DRAW_PARAMETER_NOTICE_MS,
    effectiveAtMs: asOfMs - ageMs,
  });

  it('one answer always has room for every pending change (EC-46 a)', () => {
    expect(NOTICE_BOUND_PENDING_CHANGES_MAX).toBe(NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY * NOTICE_BOUND_GAME_CONFIG_KEYS.length);
    // Every pending change, plus the latest change in force of every key, fit in one answer.
    expect(NOTICE_BOUND_PENDING_CHANGES_MAX + NOTICE_BOUND_GAME_CONFIG_KEYS.length).toBeLessThanOrEqual(DRAW_PARAMETER_SCHEDULE_MAX);
  });

  it('refuses more pending changes of one key than the database allows', () => {
    const atCap = Array.from({ length: NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY }, (_, rank) => pending('maxBet', rank, 10_000 + rank));
    expect(accepts({ changes: atCap })).toBe(true);
    expect(accepts({ changes: [...atCap, pending('maxBet', 99, 20_000)] })).toBe(false);
    // The cap is per key: another key still has its own room.
    expect(accepts({ changes: [...atCap, pending('houseEdgeBps', 0, 400)] })).toBe(true);
  });

  it('refuses an announcement dated after the answer that publishes it (EC-46 c)', () => {
    const change = pending('maxBet', 0, 10_000);
    expect(accepts({ changes: [change] })).toBe(true);
    expect(accepts({ changes: [{ ...change, announcedAtMs: asOfMs + 1, effectiveAtMs: asOfMs + 1 + DRAW_PARAMETER_NOTICE_MS }] })).toBe(false);
  });

  it('refuses two changes of a key at the same instant of effect (EC-46 e)', () => {
    const change = pending('maxBet', 0, 10_000);
    expect(accepts({ changes: [change, { ...change, value: 20_000 }] })).toBe(false);
    expect(accepts({ changes: [change, { ...change, key: 'maxPayoutPerBet' }] })).toBe(true);
  });

  it('ties the values in force to the latest change in force of each key (EC-46 d)', () => {
    const { maxBet } = example.currentLimits;
    const { houseEdgeBps } = example.current;
    expect(accepts({ changes: [inForce('maxBet', 10, maxBet)] })).toBe(true);
    expect(accepts({ changes: [inForce('maxBet', 10, maxBet + 1)] })).toBe(false);
    expect(accepts({ changes: [inForce('houseEdgeBps', 10, houseEdgeBps)] })).toBe(true);
    expect(accepts({ changes: [inForce('houseEdgeBps', 10, houseEdgeBps + 1)] })).toBe(false);
    // Only the LATEST change in force binds; an older one may carry an older value.
    expect(accepts({ changes: [inForce('maxBet', 10, maxBet), inForce('maxBet', 20, maxBet + 1)] })).toBe(true);
    // A pending change does not bind the value in force.
    expect(accepts({ changes: [pending('maxBet', 0, maxBet + 1)] })).toBe(true);
  });
});

describe('the limits in force of the schedule agree with each other (D-077)', () => {
  it('refuses maxBet above maxPayoutPerBet, as parameters.schedule does', () => {
    const example = BETS_API_EXAMPLES.drawParameterScheduleResponse;
    const { currentLimits } = example;
    const accepts = (limits: object): boolean =>
      validate(drawParameterScheduleResponseSchema, { ...example, changes: [], currentLimits: { ...currentLimits, ...limits } }).ok;
    expect(accepts({})).toBe(true);
    expect(accepts({ maxBet: currentLimits.maxPayoutPerBet })).toBe(true);
    expect(accepts({ maxBet: currentLimits.maxPayoutPerBet + 1 })).toBe(false);
  });
});

describe('playerState lists the bets round by round, most recent round first (D-077)', () => {
  const example = BETS_API_EXAMPLES.playerStateResponse;
  const [first] = example.bets;
  const bet = (roundId: string, slot: 1 | 2) => ({ ...first, betId: `b-${roundId}-${String(slot)}`, roundId, slot });
  const accepts = (bets: readonly unknown[]): boolean => validate(playerStateResponseSchema, { ...example, bets }).ok;

  it('accepts the bets of one round, then the bets of the other', () => {
    expect(accepts([])).toBe(true);
    expect(accepts([bet('r-42', 1)])).toBe(true);
    expect(accepts([bet('r-42', 1), bet('r-42', 2), bet('r-41', 1), bet('r-41', 2)])).toBe(true);
    expect(accepts([bet('r-42', 1), bet('r-41', 1)])).toBe(true);
  });

  it('refuses two rounds interleaved: the list would not say which round is the most recent', () => {
    expect(accepts([bet('r-42', 1), bet('r-41', 1), bet('r-42', 2)])).toBe(false);
    expect(accepts([bet('r-42', 1), bet('r-41', 1), bet('r-41', 2), bet('r-42', 2)])).toBe(false);
  });
});

describe('answers to the engine (D-071, D-074)', () => {
  it('the opening instant is one number, carried by the event and by every snapshot variant', () => {
    const opened = ENGINE_EVENT_EXAMPLES['engine.round_opened'];
    expect(validate(engineRoundOpenedSchema, opened).ok).toBe(true);
    expect(validate(engineRoundOpenedSchema, { ...opened, openedAtMs: 1.5 }).ok).toBe(false);
    for (const snapshot of Object.values(ROUND_SNAPSHOT_EXAMPLES)) {
      const { openedAtMs: _openedAtMs, ...without } = snapshot;
      expect(validate(publicRoundSnapshotSchema, snapshot).ok).toBe(true);
      expect(validate(publicRoundSnapshotSchema, without).ok).toBe(false);
    }
  });

  it('a voided round is published as SETTLED with the void marker, and no other variant can say it', () => {
    const settled = Object.values(ROUND_SNAPSHOT_EXAMPLES).find((snapshot) => snapshot.state === 'SETTLED');
    expect(settled).toBeDefined();
    expect(validate(publicRoundSnapshotSchema, { ...settled, voided: true, startedAtMs: null }).ok).toBe(true);
    for (const snapshot of Object.values(ROUND_SNAPSHOT_EXAMPLES)) {
      if (snapshot.state !== 'SETTLED') {
        expect(validate(publicRoundSnapshotSchema, { ...snapshot, voided: true }).ok).toBe(false);
      }
    }
  });

  it('a cancellation aimed at another round is refused with BETTING_CLOSED: the list has no ROUND_NOT_FOUND', () => {
    const refused = ENGINE_EVENT_EXAMPLES['engine.cancel_refused'];
    expect(validate(engineCancelRefusedSchema, { ...refused, code: 'BETTING_CLOSED' }).ok).toBe(true);
    expect(validate(engineCancelRefusedSchema, { ...refused, code: 'ROUND_NOT_FOUND' }).ok).toBe(false);
  });
});
