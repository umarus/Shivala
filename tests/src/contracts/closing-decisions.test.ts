import { createHash } from 'node:crypto';

import {
  BETS_API_EXAMPLES,
  BETS_INTERNAL_API,
  BET_STATUSES,
  BET_STATUS_TRANSITIONS,
  CLIENT_MESSAGE_CATALOG,
  DRAW_PARAMETER_NOTICE_MS,
  ENGINE_COMMAND_EXAMPLES,
  GAME_CONFIG_KEYS,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  OPERATIONAL_ALERTS,
  PUBLIC_GAME_CONFIG_KEYS,
  ROUND_VOID_REASONS,
  SLOT_HOLDING_BET_STATUSES,
  SLOT_RELEASING_BET_STATUSES,
  STATE_SYNC_EXAMPLES,
  VOIDED_ROUND_EXAMPLE,
  archivedRoundViewSchema,
  drawParameterChangeSchema,
  drawParameterScheduleRequestSchema,
  drawParameterScheduleResponseSchema,
  earliestEffectiveAtMs,
  historyRoundSchema,
  holdsSlot,
  parseServerMessage,
  playerStateResponseSchema,
  satisfiesDrawParameterNotice,
  validate,
  voidedRoundViewSchema,
  voidedRoundsRequestSchema,
  voidedRoundsResponseSchema,
} from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { fairness } from '../fairness/fairness-adapter.js';
import { walkSchema } from './schema-walk.js';

/**
 * J1-CS1 — the three product decisions of the closing of milestone 1, checked from the outside
 * on the contracts that express them: D-054 (a refused or cancelled bet frees its slot), D-055
 * (24-hour notice for a change of the draw parameters), D-056 (public log of voided rounds).
 *
 * For each: what the contract enforces, then what it does not — as plain facts, and as an
 * `it.fails` carrying the gap number of docs/TEST-REPORT.md when I ask for a change.
 */

const accepts = (schema: unknown, value: unknown): boolean => validate(schema as never, value).ok;

// ---------------------------------------------------------------------------
// D-054
// ---------------------------------------------------------------------------

describe('D-054 — a refused or cancelled bet does not hold its slot', () => {
  it('CANCELLED is the only status that frees a slot; every other status holds it', () => {
    expect(SLOT_RELEASING_BET_STATUSES).toEqual(['CANCELLED']);
    expect([...SLOT_HOLDING_BET_STATUSES, ...SLOT_RELEASING_BET_STATUSES].sort()).toEqual([...BET_STATUSES].sort());
    for (const status of BET_STATUSES) {
      expect(holdsSlot(status), status).toBe(status !== 'CANCELLED');
    }
  });

  it('every refusal and the player\'s cancellation end in CANCELLED; a voided round ends in REFUNDED, which keeps the slot', () => {
    const to = (status: string): readonly string[] =>
      BET_STATUS_TRANSITIONS.filter((transition) => transition.to === status).map((transition) => transition.trigger);
    expect([...to('CANCELLED')].sort()).toEqual(['DEBIT_REFUSED', 'DEBIT_UNRESOLVED_AT_CLOSE', 'ENGINE_REFUSED', 'PLAYER_CANCELLED']);
    expect([...new Set(to('REFUNDED'))]).toEqual(['ROUND_VOIDED']);
    // The slot is free only once the row IS cancelled: a cancellation waiting for the engine is
    // still ACTIVE (rule 2 of D-054).
    expect(BET_STATUS_TRANSITIONS.filter((transition) => transition.trigger === 'PLAYER_CANCELLED').map((transition) => transition.from)).toEqual(['ACTIVE']);
  });

  const state = BETS_API_EXAMPLES.playerStateResponse;
  const [first] = state.bets;

  it('playerState: a CANCELLED bet is not listed, and a round has one bet per slot at most', () => {
    expect(accepts(playerStateResponseSchema, state)).toBe(true);
    expect(accepts(playerStateResponseSchema, { ...state, bets: [{ ...first, status: 'CANCELLED' }] })).toBe(false);
    expect(accepts(playerStateResponseSchema, { ...state, bets: [first, { ...first, betId: 'other-bet' }] })).toBe(false);
    // The same slot in two different rounds is two bets (round in progress, last ended round).
    expect(accepts(playerStateResponseSchema, { ...state, bets: [first, { ...first, betId: 'other-bet', roundId: 'r-previous' }] })).toBe(true);
    // Every status that holds a slot is listable.
    for (const status of SLOT_HOLDING_BET_STATUSES) {
      const cashed = status === 'CASHED' ? { cashoutMultiplierCents: 150, payout: 1_500 } : {};
      expect(accepts(playerStateResponseSchema, { ...state, bets: [{ ...first, status, ...cashed }] }), status).toBe(true);
    }
  });

  it('state.sync: same two rules, in `bets` and in `previousRoundBets`', () => {
    const sync = STATE_SYNC_EXAMPLES.RUNNING;
    const [bet] = sync.bets;
    for (const list of ['bets', 'previousRoundBets'] as const) {
      // Protocol 4: `previousRoundBets` holds bets of ANOTHER round than the one in progress.
      const own = list === 'bets' ? bet : { ...bet, roundId: 'r-previous' };
      expect(parseServerMessage({ ...sync, bets: [], previousRoundBets: [], [list]: [own] }).ok, list).toBe(true);
      expect(parseServerMessage({ ...sync, bets: [], previousRoundBets: [], [list]: [{ ...own, status: 'CANCELLED' }] }).ok, list).toBe(false);
      expect(parseServerMessage({ ...sync, bets: [], previousRoundBets: [], [list]: [own, { ...own, betId: 'other-bet' }] }).ok, list).toBe(false);
    }
  });

  it('a model of the partial unique index: place, cancel, place again on the same slot — at most one slot-holding row at any time', () => {
    type Row = { betId: string; status: (typeof BET_STATUSES)[number] };
    const rows: Row[] = [];
    const place = (betId: string): 'ACCEPTED' | 'SLOT_TAKEN' => {
      if (rows.some((row) => holdsSlot(row.status))) {
        return 'SLOT_TAKEN';
      }
      rows.push({ betId, status: 'PENDING' });
      return 'ACCEPTED';
    };
    const set = (betId: string, status: Row['status']): void => {
      const row = rows.find((candidate) => candidate.betId === betId);
      if (row !== undefined) {
        row.status = status;
      }
    };
    expect(place('b-1')).toBe('ACCEPTED');
    expect(place('b-2')).toBe('SLOT_TAKEN'); // PENDING holds the slot
    set('b-1', 'ACTIVE');
    expect(place('b-2')).toBe('SLOT_TAKEN'); // a cancellation not yet confirmed: still ACTIVE
    set('b-1', 'CANCELLED');
    expect(place('b-2')).toBe('ACCEPTED');
    expect(place('b-3')).toBe('SLOT_TAKEN');
    set('b-2', 'CANCELLED'); // debit refused
    expect(place('b-3')).toBe('ACCEPTED');
    set('b-3', 'REFUNDED');
    expect(place('b-4')).toBe('SLOT_TAKEN'); // a voided round keeps its slots
    expect(rows.filter((row) => holdsSlot(row.status))).toHaveLength(1);
    expect(rows).toHaveLength(3); // CANCELLED rows are never deleted (D-027)
  });

  it.todo('D-054 — J2-S1: two simultaneous bets on a freed slot give one bet; a new bet while the cancellation waits for the engine gets SLOT_TAKEN (needs the database index of J2-M1)');
});

// ---------------------------------------------------------------------------
// D-055
// ---------------------------------------------------------------------------

describe('D-055 — 24-hour notice for a change of the house edge or of the maximum multiplier', () => {
  const T = 1_795_000_000_000;
  const DAY = 86_400_000;
  const change = (key: string, value: number, announcedAtMs: number, effectiveAtMs: number) => ({ key, value, announcedAtMs, effectiveAtMs });
  const schedule = BETS_API_EXAMPLES.drawParameterScheduleResponse;
  /** The pending change of the exported example (announced one hour before `asOfMs`). */
  const pending = ((): (typeof schedule.changes)[number] => {
    const first = schedule.changes[0];
    if (first === undefined) {
      throw new Error('the exported schedule example has no change');
    }
    return first;
  })();

  it('the notice is a constant of the code — 24 hours — and binds five keys since D-063: the two draw parameters and the three caps', () => {
    expect(DRAW_PARAMETER_NOTICE_MS).toBe(DAY);
    expect(NOTICE_BOUND_GAME_CONFIG_KEYS).toEqual(['houseEdgeBps', 'maxMultiplierCents', 'maxPayoutPerBet', 'maxBet', 'maxRoundExposure']);
    expect(GAME_CONFIG_KEYS).not.toContain('drawParameterNoticeMs');
    expect(GAME_CONFIG_KEYS.filter((key) => /notice|preavis/i.test(key))).toEqual([]);
    expect(earliestEffectiveAtMs(T)).toBe(T + DAY);
  });

  it.each([
    ['houseEdgeBps', 500],
    ['maxMultiplierCents', 50_000],
  ] as const)('a change of %s that takes effect less than 24 h after its announcement is not a valid change', (key, value) => {
    expect(accepts(drawParameterChangeSchema, change(key, value, T, T + DAY))).toBe(true);
    expect(accepts(drawParameterChangeSchema, change(key, value, T, T + 30 * DAY))).toBe(true);
    for (const tooSoon of [T + DAY - 1, T + 3_600_000, T, T - 1, 0]) {
      expect(accepts(drawParameterChangeSchema, change(key, value, T, tooSoon)), String(tooSoon - T)).toBe(false);
      expect(satisfiesDrawParameterNotice({ announcedAtMs: T, effectiveAtMs: tooSoon })).toBe(false);
    }
    // Neither instant can be left out, nulled, or given as a fraction of a millisecond.
    for (const broken of [
      { key, value, announcedAtMs: T },
      { key, value, effectiveAtMs: T + DAY },
      { key, value, announcedAtMs: null, effectiveAtMs: T + DAY },
      { key, value, announcedAtMs: T + 0.5, effectiveAtMs: T + DAY + 0.5 },
      { key, value, announcedAtMs: T, effectiveAtMs: T + DAY, force: true },
    ]) {
      expect(accepts(drawParameterChangeSchema, broken), JSON.stringify(broken)).toBe(false);
    }
  });

  it('the values of a change obey the bounds of the draw: no fraction, no out-of-range edge or maximum', () => {
    for (const [key, value] of [
      ['houseEdgeBps', 0.03],
      ['houseEdgeBps', 10_000],
      ['houseEdgeBps', -1],
      ['maxMultiplierCents', 100],
      ['maxMultiplierCents', 1000.5],
    ] as const) {
      expect(accepts(drawParameterChangeSchema, change(key, value, T, T + DAY)), `${key}=${String(value)}`).toBe(false);
    }
  });

  it('the schedule a player may consult cannot carry a change that breaks the notice', () => {
    expect(accepts(drawParameterScheduleResponseSchema, schedule)).toBe(true);
    const broken = { ...schedule, changes: [{ ...pending, effectiveAtMs: pending.announcedAtMs + DAY - 1 }] };
    expect(accepts(drawParameterScheduleResponseSchema, broken)).toBe(false);
    expect(walkSchema(drawParameterScheduleRequestSchema, 'request').fieldNames).toEqual([]);
    expect(OPERATIONAL_ALERTS.DRAW_PARAMETER_NOTICE_VIOLATED).toBe('IMMEDIATE');
  });

  it('FACTS — what the contract cannot see: the announcement instant is declared by whoever builds the message', () => {
    const asOfMs = schedule.asOfMs;
    // Backdated: "announced" 25 hours ago, effective in one millisecond.
    const backdated = change('houseEdgeBps', 9_000, asOfMs - 25 * 3_600_000, asOfMs + 1);
    expect(accepts(drawParameterScheduleResponseSchema, { ...schedule, changes: [backdated] })).toBe(true);
    // Closed by D-071 (J2-S1): "announced" in the future of the very answer that publishes it.
    const fromTheFuture = change('houseEdgeBps', 9_000, asOfMs + 10_000, asOfMs + 10_000 + DAY);
    expect(accepts(drawParameterScheduleResponseSchema, { ...schedule, changes: [fromTheFuture] })).toBe(false);
    // Still true: with no change listed, `current` is whatever the sender says.
    expect(accepts(drawParameterScheduleResponseSchema, { ...schedule, current: { houseEdgeBps: 9_000, maxMultiplierCents: 101 }, changes: [] })).toBe(true);
    // Closed by D-071: a value in force that contradicts the latest change in force of its key.
    const inForce = change('houseEdgeBps', 500, asOfMs - 3 * DAY, asOfMs - DAY);
    expect(accepts(drawParameterScheduleResponseSchema, { ...schedule, current: { ...schedule.current, houseEdgeBps: 500 }, changes: [inForce] })).toBe(true);
    expect(accepts(drawParameterScheduleResponseSchema, { ...schedule, current: { ...schedule.current, houseEdgeBps: 501 }, changes: [inForce] })).toBe(false);
    // Closed by D-071: two changes of the same key at the same instant (rule 6 of D-055).
    expect(accepts(drawParameterScheduleResponseSchema, { ...schedule, changes: [pending, { ...pending, value: 101 }] })).toBe(false);
  });

  it('EC-45, closed by D-063 — every key that caps what a bet or a round can pay is bound by the notice', () => {
    // The operator knows the seeds to come. Lowering `maxPayoutPerBet` for one round forces
    // every large bet out at a low multiplier (MAX_PAYOUT), lowering `maxRoundExposure` or
    // `maxBet` keeps the players out of that round: the same effect as lowering the maximum
    // multiplier, applicable "to the next round" with no notice (D-015).
    const bound: readonly string[] = NOTICE_BOUND_GAME_CONFIG_KEYS;
    for (const key of ['maxPayoutPerBet', 'maxRoundExposure', 'maxBet']) {
      expect(GAME_CONFIG_KEYS).toContain(key);
      expect(bound, key).toContain(key);
    }
  });

  it('EC-45, the facts: three of these keys are published with the round, the exposure cap is published nowhere', () => {
    expect(PUBLIC_GAME_CONFIG_KEYS).toEqual(['growthRatePerMs', 'minBet', 'maxBet', 'maxPayoutPerBet']);
    expect(PUBLIC_GAME_CONFIG_KEYS).not.toContain('maxRoundExposure');
  });

  it('EC-46 (a), answered otherwise by D-071 point 4 — no cursor, but a cap: at most four pending changes per key, so one answer always holds every pending change', () => {
    // The answer of the decision is not the one this test first asked for (a cursor). It holds
    // as long as the DATABASE refuses a fifth pending change of a key: the contract can only
    // refuse to publish one. Without that refusal by the base the gap is whole again.
    const fourth = Array.from({ length: 4 }, (_, index) => ({ ...pending, effectiveAtMs: pending.effectiveAtMs + index }));
    const fifth = [...fourth, { ...pending, effectiveAtMs: pending.effectiveAtMs + 4 }];
    expect(accepts(drawParameterScheduleResponseSchema, { ...schedule, changes: fourth })).toBe(true);
    expect(accepts(drawParameterScheduleResponseSchema, { ...schedule, changes: fifth })).toBe(false);
    expect(NOTICE_BOUND_GAME_CONFIG_KEYS.length * 4).toBeLessThanOrEqual(50);
    expect(walkSchema(drawParameterScheduleRequestSchema, 'request').fieldNames).toEqual([]);
  });

  // DONE by execution (J3-S0): tests/src/integration/config-notice-roles.integration.test.ts — migration 0010 refuses the fifth pending change of each of the five bound keys, under a race too.
  // Was the todo: "EC-46 (a) — J2-M5 / J2-S1: the database refuses a fifth pending change of a key bound by the notice (no migration imposes it at the time of J2-S1)"

  it('EC-46 (b), closed by D-071 — a finished round carries what lets a player check it against the schedule: the instant it was opened', () => {
    // Without it nobody outside can tell that the edge of round N was the one in force when
    // round N was created: the notice is enforced, but not auditable.
    const names = walkSchema(archivedRoundViewSchema, 'archived').fieldNames;
    expect(names.some((name) => /openedAt|createdAt/.test(name))).toBe(true);
  });

  it.todo('D-055 — J2-S1: the database trigger refuses a row of a bound key whose valid_from is closer than 24 h to created_at (database clock); the bets service never applies a non-conforming row and raises DRAW_PARAMETER_NOTICE_VIOLATED');
  it.todo('D-055 — J2-S1: a configuration snapshot that changes a draw parameter outside the schedule is not applied by the engine (the snapshot carries no instant: today nothing lets the engine tell)');
});

// ---------------------------------------------------------------------------
// D-056
// ---------------------------------------------------------------------------

describe('D-056 — public log of voided rounds', () => {
  const entry = VOIDED_ROUND_EXAMPLE;
  const log = BETS_API_EXAMPLES.voidedRoundsResponse;

  it('an entry has exactly the ten reviewed fields, all mandatory, none nullable', () => {
    const walk = walkSchema(voidedRoundViewSchema, 'entry');
    expect(walk.findings).toEqual([]);
    expect(walk.fieldNames).toEqual(
      ['chainIndex', 'crashPointCents', 'houseEdgeBps', 'maxMultiplierCents', 'reason', 'roundId', 'seed', 'seedHash', 'voidedAtMs', 'voidedInState'].sort(),
    );
    expect(walk.leaves.filter((leaf) => leaf.nullable)).toEqual([]);
    expect(accepts(voidedRoundViewSchema, entry)).toBe(true);
    for (const field of walk.fieldNames) {
      const { [field as keyof typeof entry]: _removed, ...rest } = entry;
      expect(accepts(voidedRoundViewSchema, rest), `${field} omitted`).toBe(false);
      expect(accepts(voidedRoundViewSchema, { ...entry, [field]: null }), `${field} null`).toBe(false);
    }
    expect(accepts(voidedRoundViewSchema, { ...entry, note: 'x' })).toBe(false);
  });

  it('an entry cannot exist without its seed nor its reason, and the reason is one of the two the engine may declare', () => {
    for (const seed of ['', 'abc', 'Z'.repeat(64), 'a'.repeat(63), 42]) {
      expect(accepts(voidedRoundViewSchema, { ...entry, seed }), String(seed)).toBe(false);
    }
    expect(ROUND_VOID_REASONS).toEqual(['ENGINE_FAILOVER', 'ENGINE_ABORT']);
    for (const reason of ROUND_VOID_REASONS) {
      expect(accepts(voidedRoundViewSchema, { ...entry, reason })).toBe(true);
    }
    for (const reason of ['', 'OPERATOR', 'MANUAL', 'engine_failover', 'OTHER']) {
      expect(accepts(voidedRoundViewSchema, { ...entry, reason }), reason).toBe(false);
    }
    // A round can only have been voided while it was open (D-037).
    for (const voidedInState of ['CRASHED', 'SETTLED', null]) {
      expect(accepts(voidedRoundViewSchema, { ...entry, voidedInState })).toBe(false);
    }
  });

  it('no command voids a round: neither a client message, nor an internal route, nor an engine command', () => {
    // J2-S1: three read-only requests were added (protocol 2, 4); none carries a round to void.
    expect(CLIENT_MESSAGE_CATALOG.map((descriptor) => descriptor.type)).toEqual([
      'bet.place',
      'bet.cancel',
      'bet.cashout',
      'state.request',
      'parameters.request',
      'voided.request',
      // J3-S1 — protocol 7: the first frame of a connection. It carries a version and an
      // opaque token, and nothing that names a round.
      'session.open',
    ]);
    const reading = CLIENT_MESSAGE_CATALOG.filter((descriptor) => !descriptor.movesMoney);
    expect(reading.map((descriptor) => walkSchema(descriptor.schema, descriptor.type).fieldNames)).toEqual([
      ['type'],
      ['type'],
      ['beforeChainIndex', 'limit', 'type'],
      ['protocolVersion', 'token', 'type'],
    ]);
    expect(Object.keys(ENGINE_COMMAND_EXAMPLES)).toEqual(['gateway.cashout_requested']);
    expect(Object.keys(BETS_INTERNAL_API).filter((name) => /void|abort|cancelRound/i.test(name))).toEqual(['voidedRounds']);
    expect(BETS_INTERNAL_API.voidedRounds).toEqual({ method: 'POST', path: '/internal/v1/rounds/voided' });
    expect(OPERATIONAL_ALERTS.ROUND_VOIDED).toBe('IMMEDIATE');
  });

  it('the log is read by pages of 50 at most, and publishes the two totals', () => {
    expect(accepts(voidedRoundsRequestSchema, { limit: 50, beforeChainIndex: null })).toBe(true);
    expect(accepts(voidedRoundsRequestSchema, { limit: 1, beforeChainIndex: 42 })).toBe(true);
    for (const request of [{ limit: 51, beforeChainIndex: null }, { limit: 0, beforeChainIndex: null }, { limit: 50 }, { limit: 50, beforeChainIndex: -1 }]) {
      expect(accepts(voidedRoundsRequestSchema, request), JSON.stringify(request)).toBe(false);
    }
    expect(accepts(voidedRoundsResponseSchema, log)).toBe(true);
    expect(accepts(voidedRoundsResponseSchema, { rounds: log.rounds })).toBe(false);
    expect(accepts(voidedRoundsResponseSchema, { ...log, totals: { roundsRecorded: 3, roundsVoided: 4 } })).toBe(false);
    expect(accepts(voidedRoundsResponseSchema, { ...log, rounds: Array.from({ length: 51 }, () => entry) })).toBe(false);
  });

  it('an entry gives a player everything but the public salt to redo the computation: the verdict is VERIFIED', () => {
    // A throwaway chain: the voided round uses SEED, whose hash was published before it.
    const seed = createHash('sha256').update('j1-cs1 voided round, throwaway seed').digest('hex');
    const seedHash = createHash('sha256').update(Buffer.from(seed, 'hex')).digest('hex');
    const salt = 'j1-cs1-test-salt';
    const crashPointCents = fairness.computeCrashPoint(seed, salt, entry.houseEdgeBps, entry.maxMultiplierCents);
    const real = { ...entry, seed, seedHash, crashPointCents };
    expect(accepts(voidedRoundViewSchema, real)).toBe(true);
    const verification = fairness.verifyRound({
      seed: real.seed,
      previousSeed: real.seedHash,
      publicSalt: salt,
      houseEdgeBps: real.houseEdgeBps,
      maxMultiplierCents: real.maxMultiplierCents,
      claimedCrashPointCents: real.crashPointCents,
    });
    expect(verification.verdict).toBe('VERIFIED');
  });

  it('what a revealed seed gives away: the seeds of the rounds BEFORE it, never the round after', () => {
    // Chain played in the order A, B, C: seed(A) = SHA-256(seed(B)), seed(B) = SHA-256(seed(C)).
    const sha = (hex: string): string => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');
    const seedC = createHash('sha256').update('j1-cs1 chain direction').digest('hex');
    const seedB = sha(seedC);
    const seedA = sha(seedB);
    // Round B is voided and logged: its seed is public. Anyone gets A from it (already public)…
    expect(sha(seedB)).toBe(seedA);
    // …and the fingerprint announced for C is that very seed: nothing new. C stays a preimage.
    const announcedForC = sha(seedC);
    expect(announcedForC).toBe(seedB);
    let walked = seedB;
    for (let step = 0; step < 1_000; step += 1) {
      walked = sha(walked);
      expect(walked).not.toBe(seedC);
    }
  });

  it('EC-47 (b), closed by D-090 — a page of the log refuses a round listed twice, a wrong order and more entries than the published total', () => {
    // J3-S0 (2026-12-02). These three were FACTS the schema accepted; D-090 refuses them.
    const other = { ...entry, roundId: 'r-000050', chainIndex: 50 };
    const totals = { roundsRecorded: 43, roundsVoided: 2 };
    expect(accepts(voidedRoundsResponseSchema, { rounds: [entry, entry], totals })).toBe(false);
    // Ascending order (was accepted "in any order").
    expect(accepts(voidedRoundsResponseSchema, { rounds: [entry, other], totals })).toBe(entry.chainIndex > other.chainIndex);
    expect(accepts(voidedRoundsResponseSchema, { rounds: [other, entry], totals })).toBe(other.chainIndex > entry.chainIndex);
    expect(accepts(voidedRoundsResponseSchema, { rounds: [entry], totals: { roundsRecorded: 43, roundsVoided: 0 } })).toBe(false);
    // Cases D-090 does not spell out, tried so that the closure is not one example wide:
    // two DIFFERENT rounds at the same chain index; the SAME round under two chain indexes;
    // a full page of distinct rounds with a total one short; more voided than recorded.
    expect(accepts(voidedRoundsResponseSchema, { rounds: [entry, { ...entry, roundId: 'r-other' }], totals })).toBe(false);
    expect(accepts(voidedRoundsResponseSchema, { rounds: [{ ...entry, chainIndex: entry.chainIndex + 1 }, entry], totals })).toBe(false);
    const page = Array.from({ length: 50 }, (_, index) => ({ ...entry, roundId: `r-page-${String(index)}`, chainIndex: 1_000 - index }));
    expect(accepts(voidedRoundsResponseSchema, { rounds: page, totals: { roundsRecorded: 2_000, roundsVoided: 50 } })).toBe(true);
    expect(accepts(voidedRoundsResponseSchema, { rounds: page, totals: { roundsRecorded: 2_000, roundsVoided: 49 } })).toBe(false);
    expect(accepts(voidedRoundsResponseSchema, { rounds: [], totals: { roundsRecorded: 1, roundsVoided: 2 } })).toBe(false);
    // An honest page still passes: one round, an empty log, a page shorter than the total.
    expect(accepts(voidedRoundsResponseSchema, { rounds: [entry], totals: { roundsRecorded: 43, roundsVoided: 1 } })).toBe(true);
    expect(accepts(voidedRoundsResponseSchema, { rounds: [], totals: { roundsRecorded: 0, roundsVoided: 0 } })).toBe(true);
    expect(accepts(voidedRoundsResponseSchema, { rounds: [entry], totals: { roundsRecorded: 43, roundsVoided: 7 } })).toBe(true);
  });

  it('FACTS — what the schema of the log still does not show (D-090)', () => {
    // A page cannot show that no voided round is MISSING from it: a gap between two entries is
    // normal, and a page of one entry with a total of seven is valid. The control is the
    // history and the log together (J3-S2, J4-I5).
    const gap = [{ ...entry, roundId: 'r-gap-high', chainIndex: entry.chainIndex + 500 }, entry];
    expect(accepts(voidedRoundsResponseSchema, { rounds: gap, totals: { roundsRecorded: 900, roundsVoided: 7 } })).toBe(true);
    // The order of the two reads is a condition on whoever builds the page (entries FIRST,
    // totals AFTER): read the other way round, an honest page is refused. Nothing in the
    // contract can check that; `findVoidedRounds` of the bets service is read in J3-S0.
    // Like `recentRounds`, the answer does not name the round in progress: that the log never
    // lists it is a rule for the bets service (ARCHITECTURE §8.7), not something a schema shows.
    expect(walkSchema(voidedRoundsResponseSchema, 'log').fieldNames).not.toContain('openRoundId');
  });

  it('EC-47 (a), closed by D-071 and protocol 6 — the history carries the chain index of each archived round', () => {
    expect(walkSchema(archivedRoundViewSchema, 'archived').fieldNames).toContain('chainIndex');
    expect(walkSchema(historyRoundSchema, 'history').fieldNames).toContain('chainIndex');
  });

  it.todo('D-056 — J3-S2: the log requested while a round is in BETTING or RUNNING never lists that round, and a voided round enters it only once its voiding is recorded');
});
