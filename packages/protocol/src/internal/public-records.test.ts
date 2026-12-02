import { describe, expect, it } from 'vitest';

import { DRAW_PARAMETER_NOTICE_MS } from '../shared/draw-parameter-notice.js';
import { ROUND_VOID_REASONS } from '../shared/enums.js';
import { validate } from '../shared/validation.js';
import {
  BETS_INTERNAL_API,
  DRAW_PARAMETER_SCHEDULE_MAX,
  VOIDED_ROUNDS_PAGE_MAX,
  drawParameterScheduleRequestSchema,
  drawParameterScheduleResponseSchema,
  playerStateResponseSchema,
  voidedRoundViewSchema,
  voidedRoundsRequestSchema,
  voidedRoundsResponseSchema,
  voidedRoundsTotalsSchema,
} from './bets-api.js';
import { BETS_API_EXAMPLES, VOIDED_ROUND_EXAMPLE } from './examples.js';

const without = (value: Record<string, unknown>, key: string): Record<string, unknown> => {
  const { [key]: _removed, ...rest } = value;
  return rest;
};

describe('public log of voided rounds (D-056)', () => {
  it('has its own route', () => {
    expect(BETS_INTERNAL_API.voidedRounds).toEqual({ method: 'POST', path: '/internal/v1/rounds/voided' });
    const paths = Object.values(BETS_INTERNAL_API).map((route) => route.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('every entry names the round, the reason and the revealed seed; none of them may be missing', () => {
    expect(validate(voidedRoundViewSchema, VOIDED_ROUND_EXAMPLE).ok).toBe(true);
    for (const key of Object.keys(VOIDED_ROUND_EXAMPLE)) {
      expect(validate(voidedRoundViewSchema, without(VOIDED_ROUND_EXAMPLE, key)).ok, `missing "${key}"`).toBe(false);
    }
    expect(Object.keys(VOIDED_ROUND_EXAMPLE)).toEqual(
      expect.arrayContaining(['roundId', 'reason', 'seed', 'seedHash', 'chainIndex', 'houseEdgeBps', 'maxMultiplierCents']),
    );
  });

  it('accepts the known reasons only, and a voiding from BETTING or RUNNING only', () => {
    for (const reason of ROUND_VOID_REASONS) {
      expect(validate(voidedRoundViewSchema, { ...VOIDED_ROUND_EXAMPLE, reason }).ok).toBe(true);
    }
    expect(validate(voidedRoundViewSchema, { ...VOIDED_ROUND_EXAMPLE, reason: 'OPERATOR' }).ok).toBe(false);
    expect(validate(voidedRoundViewSchema, { ...VOIDED_ROUND_EXAMPLE, reason: null }).ok).toBe(false);
    expect(validate(voidedRoundViewSchema, { ...VOIDED_ROUND_EXAMPLE, voidedInState: 'BETTING' }).ok).toBe(true);
    expect(validate(voidedRoundViewSchema, { ...VOIDED_ROUND_EXAMPLE, voidedInState: 'CRASHED' }).ok).toBe(false);
  });

  it('a round cannot be listed without its revealed seed: no entry for a round in progress', () => {
    expect(validate(voidedRoundViewSchema, { ...VOIDED_ROUND_EXAMPLE, seed: null }).ok).toBe(false);
    expect(validate(voidedRoundViewSchema, { ...VOIDED_ROUND_EXAMPLE, seed: 'AB'.repeat(32) }).ok).toBe(false);
  });

  it('pages through the whole log, 50 entries at most per call', () => {
    expect(validate(voidedRoundsRequestSchema, BETS_API_EXAMPLES.voidedRoundsRequest).ok).toBe(true);
    expect(validate(voidedRoundsRequestSchema, { limit: 10, beforeChainIndex: 42 }).ok).toBe(true);
    expect(validate(voidedRoundsRequestSchema, { limit: 0, beforeChainIndex: null }).ok).toBe(false);
    expect(validate(voidedRoundsRequestSchema, { limit: VOIDED_ROUNDS_PAGE_MAX + 1, beforeChainIndex: null }).ok).toBe(false);
    expect(validate(voidedRoundsRequestSchema, { limit: 10 }).ok).toBe(false);
    expect(validate(voidedRoundsRequestSchema, { limit: 10, beforeChainIndex: -1 }).ok).toBe(false);
    // A full page: 50 distinct rounds, most recent first.
    const entry = (rank: number) => ({ ...VOIDED_ROUND_EXAMPLE, roundId: `r-voided-${String(rank)}`, chainIndex: 1_000 - rank });
    const full = Array.from({ length: VOIDED_ROUNDS_PAGE_MAX }, (_, rank) => entry(rank));
    const totals = { roundsRecorded: 1_000, roundsVoided: 60 };
    expect(validate(voidedRoundsResponseSchema, { rounds: full, totals }).ok).toBe(true);
    expect(validate(voidedRoundsResponseSchema, { rounds: [...full, entry(VOIDED_ROUNDS_PAGE_MAX)], totals }).ok).toBe(false);
  });

  it('a page is coherent by itself: a round once, strictly decreasing chain index, never more entries than the total (EC-47 b, D-090)', () => {
    const recent = VOIDED_ROUND_EXAMPLE;
    const older = { ...recent, roundId: 'r-older', chainIndex: recent.chainIndex - 1 };
    const accepts = (rounds: readonly unknown[], roundsVoided = 2): boolean =>
      validate(voidedRoundsResponseSchema, { rounds, totals: { roundsRecorded: 43, roundsVoided } }).ok;
    expect(accepts([recent, older])).toBe(true);
    // Voided rounds are rarely neighbours in the chain: a gap between two entries is the rule.
    expect(accepts([recent, { ...older, chainIndex: 0 }])).toBe(true);
    expect(accepts([recent, recent])).toBe(false);
    expect(accepts([recent, { ...older, roundId: recent.roundId }])).toBe(false);
    expect(accepts([recent, { ...older, chainIndex: recent.chainIndex }])).toBe(false);
    expect(accepts([older, recent])).toBe(false);
    expect(accepts([recent], 0)).toBe(false);
    expect(accepts([recent, older], 1)).toBe(false);
    expect(accepts([recent], 1)).toBe(true);
    expect(accepts([], 0)).toBe(true);
  });

  it('keeps what the client protocol builds on: the entries of the answer and the schema of the totals', () => {
    expect(Object.keys(voidedRoundsResponseSchema.entries).sort()).toEqual(['rounds', 'totals']);
    expect(voidedRoundsResponseSchema.entries.totals).toBe(voidedRoundsTotalsSchema);
    expect(validate(voidedRoundsTotalsSchema, { roundsRecorded: 3, roundsVoided: 4 }).ok).toBe(false);
    expect(validate(voidedRoundsTotalsSchema, { roundsRecorded: 4, roundsVoided: 4 }).ok).toBe(true);
  });

  it('publishes the totals, which must be coherent', () => {
    expect(validate(voidedRoundsResponseSchema, BETS_API_EXAMPLES.voidedRoundsResponse).ok).toBe(true);
    expect(validate(voidedRoundsResponseSchema, { rounds: [], totals: { roundsRecorded: 0, roundsVoided: 0 } }).ok).toBe(true);
    expect(validate(voidedRoundsResponseSchema, { rounds: [], totals: { roundsRecorded: 3, roundsVoided: 4 } }).ok).toBe(false);
    expect(validate(voidedRoundsResponseSchema, { rounds: [] }).ok).toBe(false);
  });
});

describe('announced changes of the draw parameters (D-055)', () => {
  const example = BETS_API_EXAMPLES.drawParameterScheduleResponse;
  const pendingChange = () => {
    const [pending] = example.changes;
    if (pending === undefined) throw new Error('the example must contain one pending change');
    return pending;
  };

  it('has its own route, with an empty strict request', () => {
    expect(BETS_INTERNAL_API.drawParameterSchedule).toEqual({ method: 'POST', path: '/internal/v1/config/draw-parameters' });
    expect(validate(drawParameterScheduleRequestSchema, {}).ok).toBe(true);
    expect(validate(drawParameterScheduleRequestSchema, { playerId: 'p' }).ok).toBe(false);
  });

  it('accepts its example: current values and a pending change announced 24 h ahead', () => {
    expect(validate(drawParameterScheduleResponseSchema, example).ok).toBe(true);
    const pending = pendingChange();
    expect(pending.effectiveAtMs).toBeGreaterThan(example.asOfMs);
    expect(pending.effectiveAtMs - pending.announcedAtMs).toBe(DRAW_PARAMETER_NOTICE_MS);
    expect(validate(drawParameterScheduleResponseSchema, { ...example, changes: [] }).ok).toBe(true);
  });

  it('cannot publish a change that takes effect less than 24 h after its announcement', () => {
    const pending = pendingChange();
    const rushed = { ...pending, effectiveAtMs: pending.effectiveAtMs - 1 };
    expect(validate(drawParameterScheduleResponseSchema, { ...example, changes: [rushed] }).ok).toBe(false);
  });

  it('requires both current parameters as integers and bounds the list', () => {
    expect(validate(drawParameterScheduleResponseSchema, { ...example, current: { houseEdgeBps: 300 } }).ok).toBe(false);
    expect(
      validate(drawParameterScheduleResponseSchema, { ...example, current: { houseEdgeBps: 0.03, maxMultiplierCents: 100_000 } }).ok,
    ).toBe(false);
    const pending = pendingChange();
    const tooMany = Array.from({ length: DRAW_PARAMETER_SCHEDULE_MAX + 1 }, () => pending);
    expect(validate(drawParameterScheduleResponseSchema, { ...example, changes: tooMany }).ok).toBe(false);
  });
});

describe('state of a player after D-054: only bets that hold a slot', () => {
  const example = BETS_API_EXAMPLES.playerStateResponse;
  const [first] = example.bets;

  it('accepts its example and an empty list', () => {
    expect(validate(playerStateResponseSchema, example).ok).toBe(true);
    expect(validate(playerStateResponseSchema, { ...example, bets: [] }).ok).toBe(true);
  });

  it('refuses a CANCELLED bet: it holds no slot', () => {
    expect(validate(playerStateResponseSchema, { ...example, bets: [{ ...first, status: 'CANCELLED' }] }).ok).toBe(false);
  });

  it('refuses two bets on the same slot of the same round, accepts the same slot in two rounds', () => {
    const second = { ...first, betId: 'another-bet' };
    expect(validate(playerStateResponseSchema, { ...example, bets: [first, second] }).ok).toBe(false);
    const previousRound = { ...second, roundId: 'r-000041', status: 'CASHED', cashoutMultiplierCents: 150, payout: 1_500 };
    expect(validate(playerStateResponseSchema, { ...example, bets: [first, previousRound] }).ok).toBe(true);
  });
});
