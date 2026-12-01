import {
  DRAW_PARAMETER_NOTICE_MS,
  GAME_CONFIG_KEYS,
  NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  NOTICE_PUBLICATION_GUARD_MS,
  TEST_GAME_CONFIG,
  drawParameterScheduleResponseSchema,
} from '@shivala/protocol';
import { describe, expect, it } from 'vitest';
import * as v from 'valibot';

import { CONFIG_START_REFUSALS, isDevelopmentEnvironment, sessionRefusals } from './config-service.js';
import type { GameConfigRow, JudgementOptions, NoticeVerdict } from './game-config.js';
import { GameConfigIncompleteError, buildDrawParameterSchedule, judgeUnjudgedChanges, nextEngineConfigChangeAtMs, resolveEngineConfig } from './game-config.js';

// Pure rules of the game configuration (J2-M5). FICTITIOUS values. Instants are integers of ms
// on a fictitious database clock; nothing here reads a real clock or a database.

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;
const PRODUCTION: JudgementOptions = { development: false };
const DEVELOPMENT: JudgementOptions = { development: true };
const ACCEPTED: NoticeVerdict = { verdict: 'ACCEPTED', reason: 'NOTICE_RESPECTED' };

/** Rows built by `row` come after the sixteen first rows of `seed`, whatever the order the test builds them in. */
let nextId = 100;
/** A row announced at `createdAtMs`, committed 20 ms later unless told otherwise. */
const row = (key: string, value: unknown, createdAtMs: number, validFromMs: number, extra: Partial<GameConfigRow> = {}): GameConfigRow => ({
  id: (nextId += 1),
  key,
  value,
  createdAtMs,
  validFromMs,
  committedAtMs: createdAtMs + 20,
  verdict: null,
  ...extra,
});
/** The sixteen first rows, in force since `T0`. */
const seed = (): GameConfigRow[] => GAME_CONFIG_KEYS.map((key, index) => row(key, TEST_GAME_CONFIG[key], T0, T0, { id: index + 1 }));
const judged = (rows: readonly GameConfigRow[], options = PRODUCTION): GameConfigRow[] => {
  const fresh = judgeUnjudgedChanges(rows, options);
  return rows.map((each) => (fresh.has(each.id) ? { ...each, verdict: fresh.get(each.id) ?? null } : each));
};
const verdictOf = (rows: readonly GameConfigRow[], target: GameConfigRow, options = PRODUCTION) => {
  const verdict = judgeUnjudgedChanges(rows, options).get(target.id);
  return verdict === undefined ? null : { verdict: verdict.verdict, reason: verdict.reason };
};

describe('the verdict of a change of a bound key (D-055, D-063, D-071, D-072)', () => {
  it.each(NOTICE_BOUND_GAME_CONFIG_KEYS)('%s: refused 1 ms short of 24 h, accepted at exactly 24 h — a raise like a cut', (key) => {
    const value = key === 'maxBet' ? 90_000 : key === 'houseEdgeBps' ? 400 : Number(TEST_GAME_CONFIG[key]) + 1;
    const tooShort = row(key, value, T0 + HOUR, T0 + HOUR + DRAW_PARAMETER_NOTICE_MS - 1);
    expect(verdictOf([...seed(), tooShort], tooShort)).toEqual({ verdict: 'REJECTED', reason: 'NOTICE_TOO_SHORT' });
    const oneSecondShort = row(key, value, T0 + HOUR, T0 + HOUR + 23 * HOUR + 59 * 60_000 + 59_000);
    expect(verdictOf([...seed(), oneSecondShort], oneSecondShort)).toEqual({ verdict: 'REJECTED', reason: 'NOTICE_TOO_SHORT' });
    const exact = row(key, value, T0 + HOUR, T0 + HOUR + DRAW_PARAMETER_NOTICE_MS);
    expect(verdictOf([...seed(), exact], exact)).toEqual(ACCEPTED);
  });

  it('never judges the first row of a key, nor a key without notice, nor a row that already has a verdict', () => {
    const rows = seed();
    const minBet = row('minBet', 200, T0 + HOUR, T0 + HOUR);
    const recorded = row('maxBet', 90_000, T0 + HOUR, T0 + 2 * HOUR, { verdict: { verdict: 'REJECTED', reason: 'NOTICE_TOO_SHORT' } });
    expect(judgeUnjudgedChanges([...rows, minBet, recorded], PRODUCTION).size).toBe(0);
  });

  it('refuses a change whose commit came more than 5 s after its announcement (D-072), at the millisecond', () => {
    const at = T0 + HOUR;
    const prompt = row('maxBet', 90_000, at, at + 25 * HOUR, { committedAtMs: at + NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS });
    expect(verdictOf([...seed(), prompt], prompt)).toEqual(ACCEPTED);
    const late = row('maxBet', 90_000, at, at + 25 * HOUR, { committedAtMs: at + NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS + 1 });
    expect(verdictOf([...seed(), late], late)).toEqual({ verdict: 'REJECTED', reason: 'COMMITTED_TOO_LATE' });
  });

  it('commit instant unknown and no recorded verdict: refused outside development, accepted in development and labelled', () => {
    const change = row('maxBet', 90_000, T0 + HOUR, T0 + 26 * HOUR, { committedAtMs: null });
    expect(verdictOf([...seed(), change], change, PRODUCTION)).toEqual({ verdict: 'REJECTED', reason: 'COMMIT_INSTANT_UNKNOWN' });
    expect(verdictOf([...seed(), change], change, DEVELOPMENT)).toEqual({ verdict: 'ACCEPTED', reason: 'COMMIT_INSTANT_UNKNOWN_IN_DEVELOPMENT' });
  });

  it('a verdict already recorded stands when the commit instant has disappeared: the change stays applied (D-072)', () => {
    const accepted = row('maxBet', 90_000, T0 + HOUR, T0 + 26 * HOUR, { committedAtMs: null, verdict: ACCEPTED });
    const rows = [...seed(), accepted];
    expect(judgeUnjudgedChanges(rows, PRODUCTION).size).toBe(0);
    const resolution = resolveEngineConfig(rows, T0 + 27 * HOUR, PRODUCTION);
    expect(resolution.status === 'OK' && resolution.config.maxBet).toBe(90_000);
  });

  it('refuses the fifth change of a key announced while four are pending, and accepts it once one of them is in force (D-071)', () => {
    const rows = seed();
    const pending = [1, 2, 3, 4].map((n) => row('maxRoundExposure', 50_000_000 + n, T0 + n * 1_000, T0 + (24 + n) * HOUR));
    const fifth = row('maxRoundExposure', 60_000_000, T0 + 10_000, T0 + 40 * HOUR);
    expect(verdictOf([...rows, ...pending, fifth], fifth)).toEqual({ verdict: 'REJECTED', reason: 'PENDING_CAP_EXCEEDED' });
    // Announced after the first of the four took effect: three were pending then.
    const later = row('maxRoundExposure', 60_000_000, T0 + 25 * HOUR + 1, T0 + 50 * HOUR);
    expect(verdictOf([...rows, ...pending, later], later)).toEqual(ACCEPTED);
    // Another key is not concerned.
    const other = row('maxBet', 90_000, T0 + 10_000, T0 + 40 * HOUR);
    expect(verdictOf([...rows, ...pending, other], other)).toEqual(ACCEPTED);
  });

  it('refuses a change that would put maxBet above maxPayoutPerBet at any instant of its reign (D-063 rule 5, D-077)', () => {
    const rows = seed(); // maxBet 100 000, maxPayoutPerBet 5 000 000
    const tooHigh = row('maxBet', 6_000_000, T0 + HOUR, T0 + 30 * HOUR);
    expect(verdictOf([...rows, tooHigh], tooHigh)).toEqual({ verdict: 'REJECTED', reason: 'LIMITS_INCOHERENT' });
    // Announced together, the dependent change last: the cap first rises, then the stake.
    const payoutUp = row('maxPayoutPerBet', 10_000_000, T0 + HOUR, T0 + 30 * HOUR, { verdict: ACCEPTED });
    const betUp = row('maxBet', 6_000_000, T0 + HOUR + 1, T0 + 30 * HOUR);
    expect(verdictOf([...rows, payoutUp, betUp], betUp)).toEqual(ACCEPTED);
    // The stake may not rise BEFORE the cap does.
    const betUpEarly = row('maxBet', 6_000_000, T0 + HOUR + 1, T0 + 29 * HOUR);
    expect(verdictOf([...rows, payoutUp, betUpEarly], betUpEarly)).toEqual({ verdict: 'REJECTED', reason: 'LIMITS_INCOHERENT' });
    // A cut of the cap below the stake in force is refused too, also when the stake only rises later.
    const payoutDown = row('maxPayoutPerBet', 50_000, T0 + HOUR, T0 + 30 * HOUR);
    expect(verdictOf([...rows, payoutDown], payoutDown)).toEqual({ verdict: 'REJECTED', reason: 'LIMITS_INCOHERENT' });
    const betLater = row('maxBet', 300_000, T0 + HOUR, T0 + 40 * HOUR, { verdict: ACCEPTED });
    const payoutBetween = row('maxPayoutPerBet', 200_000, T0 + HOUR + 1, T0 + 30 * HOUR);
    expect(verdictOf([...rows, betLater, payoutBetween], payoutBetween)).toEqual({ verdict: 'REJECTED', reason: 'LIMITS_INCOHERENT' });
  });

  it('refuses a change whose value its schema refuses', () => {
    const invalid = row('houseEdgeBps', 'three percent', T0 + HOUR, T0 + 30 * HOUR);
    expect(verdictOf([...seed(), invalid], invalid)).toEqual({ verdict: 'REJECTED', reason: 'VALUE_INVALID' });
  });
});

describe('the configuration handed to the engine (D-030, D-071)', () => {
  it('is the latest valid value of every key, and its version grows exactly when a row starts to count', () => {
    const rows = seed();
    const first = resolveEngineConfig(rows, T0, PRODUCTION);
    expect(first).toMatchObject({ status: 'OK', configVersion: 17, config: TEST_GAME_CONFIG, defaultedKeys: [] });
    const minBet = row('minBet', 200, T0 + HOUR, T0 + 2 * HOUR);
    const before = resolveEngineConfig([...rows, minBet], T0 + 2 * HOUR - 1, PRODUCTION);
    expect(before).toMatchObject({ status: 'OK', configVersion: 17 });
    const after = resolveEngineConfig([...rows, minBet], T0 + 2 * HOUR, PRODUCTION);
    expect(after).toMatchObject({ status: 'OK', configVersion: 18, config: { minBet: 200 } });
    // REPLAY: same rows, same instant, same answer — on any replica, after any restart.
    expect(resolveEngineConfig([...rows, minBet], T0 + 2 * HOUR, PRODUCTION)).toEqual(after);
  });

  it('hands a change of a bound key to the engine 5 s after its entry into force, not before (D-071)', () => {
    const effectiveAtMs = T0 + 25 * HOUR;
    const rows = judged([...seed(), row('maxPayoutPerBet', 4_000_000, T0 + HOUR, effectiveAtMs)]);
    const at = (nowMs: number) => resolveEngineConfig(rows, nowMs, PRODUCTION);
    expect(at(effectiveAtMs - 1)).toMatchObject({ configVersion: 17, config: { maxPayoutPerBet: 5_000_000 } });
    expect(at(effectiveAtMs)).toMatchObject({ configVersion: 17, config: { maxPayoutPerBet: 5_000_000 } });
    expect(at(effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS - 1)).toMatchObject({ configVersion: 17, config: { maxPayoutPerBet: 5_000_000 } });
    expect(at(effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS)).toMatchObject({ configVersion: 18, config: { maxPayoutPerBet: 4_000_000 } });
    expect(nextEngineConfigChangeAtMs(rows, T0 + 2 * HOUR)).toBe(effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS);
    expect(nextEngineConfigChangeAtMs(rows, effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS)).toBeNull();
  });

  it('never applies a rejected change nor a change without verdict: the previous value stays, whatever the date', () => {
    const rejected = row('houseEdgeBps', 9_000, T0 + HOUR, T0 + 2 * HOUR, { verdict: { verdict: 'REJECTED', reason: 'NOTICE_TOO_SHORT' } });
    const unjudged = row('maxMultiplierCents', 200, T0 + HOUR, T0 + 25 * HOUR);
    const resolution = resolveEngineConfig([...seed(), rejected, unjudged], T0 + 1_000 * HOUR, PRODUCTION);
    expect(resolution).toMatchObject({ status: 'OK', configVersion: 17, config: { houseEdgeBps: 300, maxMultiplierCents: 100_000 } });
  });

  it('names the missing keys outside development, and falls back on the fictitious test values in development only', () => {
    const rows = seed().filter((each) => each.key !== 'maxRoundExposure' && each.key !== 'minBet');
    expect(resolveEngineConfig(rows, T0, PRODUCTION)).toMatchObject({ status: 'MISSING_KEYS', keys: ['minBet', 'maxRoundExposure'] });
    expect(resolveEngineConfig(rows, T0, DEVELOPMENT)).toMatchObject({ status: 'OK', config: TEST_GAME_CONFIG, defaultedKeys: ['minBet', 'maxRoundExposure'] });
    // A first row whose date is still ahead is missing too.
    expect(resolveEngineConfig(seed(), T0 - 1, PRODUCTION)).toMatchObject({ status: 'MISSING_KEYS' });
  });

  it('does not publish a configuration that is incoherent as a whole: minBet above maxBet, guard longer than betting', () => {
    expect(resolveEngineConfig([...seed(), row('minBet', 200_000, T0 + 1, T0 + 1)], T0 + 2, PRODUCTION)).toMatchObject({ status: 'INCOHERENT', configVersion: 18 });
    expect(resolveEngineConfig([...seed(), row('betIntakeGuardMs', 6_000, T0 + 1, T0 + 1)], T0 + 2, PRODUCTION)).toMatchObject({ status: 'INCOHERENT' });
  });

  it('ignores a row whose key is unknown or whose value is invalid: the last VALID row of the key applies', () => {
    const rows = [...seed(), row('minBet', -5, T0 + 1, T0 + 1), row('noSuchKey', 1, T0 + 1, T0 + 1)];
    expect(resolveEngineConfig(rows, T0 + 2, PRODUCTION)).toMatchObject({ status: 'OK', configVersion: 17, config: { minBet: 100 } });
  });
});

describe('the public calendar, drawParameterSchedule (D-071, D-077)', () => {
  it('lists every pending change first, then the latest change in force of each key, then the others; valid against the contract', () => {
    const rows = [...seed()];
    // maxBet: three changes in force, two pending. houseEdgeBps: one in force. maxRoundExposure: four pending.
    for (const [n, value] of [80_000, 85_000, 90_000].entries()) rows.push(row('maxBet', value, T0 + n, T0 + (30 + n) * HOUR));
    rows.push(row('houseEdgeBps', 250, T0 + 5, T0 + 31 * HOUR));
    const asOfMs = T0 + 40 * HOUR;
    for (const [n, value] of [95_000, 99_000].entries()) rows.push(row('maxBet', value, asOfMs - HOUR + n, asOfMs + (30 + n) * HOUR));
    for (let n = 1; n <= 4; n += 1) rows.push(row('maxRoundExposure', 50_000_000 + n, asOfMs - HOUR + n, asOfMs + (24 + n) * HOUR));
    const schedule = v.parse(drawParameterScheduleResponseSchema, buildDrawParameterSchedule(judged(rows), asOfMs, PRODUCTION));
    expect(schedule.current).toEqual({ houseEdgeBps: 250, maxMultiplierCents: 100_000 });
    expect(schedule.currentLimits).toEqual({ maxPayoutPerBet: 5_000_000, maxBet: 90_000, maxRoundExposure: 50_000_000 });
    const pending = schedule.changes.filter((change) => change.effectiveAtMs > asOfMs);
    expect(pending).toHaveLength(6);
    expect(schedule.changes.slice(0, 6)).toEqual(pending);
    expect(schedule.changes.slice(6).map((change) => [change.key, change.value])).toEqual([
      ['houseEdgeBps', 250],
      ['maxBet', 90_000],
      ['maxBet', 85_000],
      ['maxBet', 80_000],
    ]);
  });

  it('never lists a rejected change, and the value in force ignores it', () => {
    const rows = [...seed(), row('maxBet', 6_000_000, T0 + 1, T0 + 30 * HOUR), row('houseEdgeBps', 9_000, T0 + 1, T0 + HOUR)];
    const schedule = v.parse(drawParameterScheduleResponseSchema, buildDrawParameterSchedule(judged(rows), T0 + 50 * HOUR, PRODUCTION));
    expect(schedule.changes).toEqual([]);
    expect(schedule.current.houseEdgeBps).toBe(300);
    expect(schedule.currentLimits.maxBet).toBe(100_000);
  });

  it('caps the answer at fifty changes without ever dropping a pending one', () => {
    const rows = [...seed()];
    for (let n = 0; n < 60; n += 1) rows.push(row('houseEdgeBps', 100 + n, T0 + n, T0 + (30 + n) * HOUR, { verdict: ACCEPTED }));
    const asOfMs = T0 + 87 * HOUR + 1; // 58 in force, 2 pending
    const schedule = v.parse(drawParameterScheduleResponseSchema, buildDrawParameterSchedule(rows, asOfMs, PRODUCTION));
    expect(schedule.changes).toHaveLength(50);
    expect(schedule.changes.filter((change) => change.effectiveAtMs > asOfMs)).toHaveLength(2);
    expect(schedule.current.houseEdgeBps).toBe(157);
  });

  it('refuses to answer outside development when a bound key has no value in force', () => {
    const rows = seed().filter((each) => each.key !== 'maxBet');
    expect(() => buildDrawParameterSchedule(rows, T0, PRODUCTION)).toThrow(GameConfigIncompleteError);
    expect(v.is(drawParameterScheduleResponseSchema, buildDrawParameterSchedule(rows, T0, DEVELOPMENT))).toBe(true);
  });
});

describe('start conditions of the service (D-072, D-075)', () => {
  const safe = { sessionUser: 'bets_login', currentUser: 'bets_login', tracksCommitTimestamps: true, superuser: false, ownsTables: false, excessiveRights: false };

  it('lets a restricted session on a server that tracks commit timestamps start', () => {
    expect(sessionRefusals(safe)).toEqual([]);
  });

  it.each([
    [{ superuser: true }, 'DATABASE_SUPERUSER'],
    [{ ownsTables: true }, 'DATABASE_TABLE_OWNER'],
    [{ excessiveRights: true }, 'DATABASE_EXCESSIVE_RIGHTS'],
    [{ tracksCommitTimestamps: false }, 'COMMIT_TIMESTAMPS_NOT_TRACKED'],
  ] as const)('refuses %j with %s', (fact, code) => {
    const refusals = sessionRefusals({ ...safe, ...fact });
    expect(refusals.map((refusal) => refusal.code)).toEqual([code]);
    expect(CONFIG_START_REFUSALS).toContain(code);
  });

  it('treats as development only NODE_ENV=development and NODE_ENV=test', () => {
    expect(isDevelopmentEnvironment({ NODE_ENV: 'development' })).toBe(true);
    expect(isDevelopmentEnvironment({ NODE_ENV: 'test' })).toBe(true);
    expect(isDevelopmentEnvironment({ NODE_ENV: 'production' })).toBe(false);
    expect(isDevelopmentEnvironment({ NODE_ENV: 'staging' })).toBe(false);
    expect(isDevelopmentEnvironment({})).toBe(false);
  });
});
