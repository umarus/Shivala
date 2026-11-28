import { createHash } from 'node:crypto';

import { PROTOCOL_VERSION, TEST_GAME_CONFIG, parseServerMessage } from '@shivala/protocol';
import type { ServerMessage } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { auditServerMessages } from './secrecy-monitor.js';
import type { ObservedMessage, SecrecyRule } from './secrecy-monitor.js';

/**
 * The run-time oracle is tried here on hand-written sequences: one honest game, then one
 * sequence per kind of leak. Every message of every sequence is checked against the published
 * schemas first: the leaking sequences are all VALID for the contract, which is exactly why a
 * run-time check is needed (gaps EC-25 and EC-26 of docs/TEST-REPORT.md).
 */

const sha256 = (hex: string): string => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

// A throwaway chain of three seeds, derived from a public label. Played in order A, B, C.
const SEED_C = createHash('sha256').update('j1-s2 secrecy monitor, throwaway chain').digest('hex');
const SEED_B = sha256(SEED_C);
const SEED_A = sha256(SEED_B);
const HASH_A = sha256(SEED_A);
const HASH_B = SEED_A;
const HASH_C = SEED_B;

const K = TEST_GAME_CONFIG.growthRatePerMs;
const OPTIONS = { growthRatePerMs: K, toleranceMs: 250 };
const T0 = 1_795_000_000_000;
const PARAMS = { houseEdgeBps: 300, maxMultiplierCents: 100_000 } as const;
const BET = 'bet-1';

/** Milliseconds after the start of the run at which the curve reaches `cents`. */
const reach = (cents: number): number => Math.ceil(Math.log(cents / 100) / K);

const START_A = T0 + 6_000;
const CRASH_A = START_A + reach(250);
const START_B = CRASH_A + 3_000 + 6_000;
const CRASH_B = START_B + reach(180);
const START_C = CRASH_B + 3_000 + 6_000;

const at = (atMs: number, message: ServerMessage): ObservedMessage => ({ atMs, message });

const emptySync = (atMs: number, round: Extract<ServerMessage, { type: 'state.sync' }>['round']): ObservedMessage =>
  at(atMs, { type: 'state.sync', protocolVersion: PROTOCOL_VERSION, serverTime: atMs, round, bets: [], balance: 25_000 });

/** An honest game seen by a client connected from the opening of round A to the crash of round B. */
const honest = (): ObservedMessage[] => [
  emptySync(T0, { state: 'BETTING', roundId: 'A', seedHash: HASH_A, ...PARAMS, closesAt: START_A }),
  at(T0 + 1, { type: 'history.rounds', rounds: [] }),
  at(T0 + 900, { type: 'bet.accepted', requestId: 'req-1', betId: BET, roundId: 'A', slot: 1, amount: 1_000, autoCashout: 150, balance: 24_000 }),
  at(START_A, { type: 'round.started', roundId: 'A', startedAt: START_A }),
  at(START_A + 1_000, { type: 'sync.heartbeat', serverTime: START_A + 1_000, roundId: 'A', state: 'RUNNING' }),
  at(START_A + reach(150) + 4, { type: 'bet.cashed', betId: BET, roundId: 'A', requestId: null, kind: 'AUTO', multiplier: 150, payout: 1_500, balance: 25_500 }),
  at(START_A + reach(150) + 5, { type: 'feed.cashout', roundId: 'A', player: 'A***a', amount: 1_000, multiplier: 150, payout: 1_500 }),
  at(CRASH_A, { type: 'round.crashed', roundId: 'A', crashPoint: 250, seed: SEED_A }),
  at(CRASH_A + 3_000, { type: 'round.betting', roundId: 'B', seedHash: HASH_B, ...PARAMS, closesAt: START_B }),
  at(START_B, { type: 'round.started', roundId: 'B', startedAt: START_B }),
  at(CRASH_B, { type: 'round.crashed', roundId: 'B', crashPoint: 180, seed: SEED_B }),
];

const rulesOf = (sequence: readonly ObservedMessage[]): readonly SecrecyRule[] => {
  for (const { message } of sequence) {
    const parsed = parseServerMessage(JSON.stringify(message));
    expect(parsed.ok, `not a valid server message: ${JSON.stringify(message)}`).toBe(true);
  }
  return auditServerMessages(sequence, OPTIONS).map((violation) => violation.rule);
};

const replaceAt = (sequence: ObservedMessage[], index: number, message: ServerMessage): ObservedMessage[] => {
  const copy = [...sequence];
  const previous = copy[index];
  if (previous === undefined) {
    throw new Error('no such message');
  }
  copy[index] = at(previous.atMs, message);
  return copy;
};

describe('secrecy monitor: honest sequences raise nothing', () => {
  it('a complete honest game', () => {
    expect(rulesOf(honest())).toEqual([]);
  });

  it('a player who joins in the middle of round C, with the two finished rounds in the history', () => {
    const now = START_C + 2_000;
    const sequence = [
      emptySync(now, { state: 'RUNNING', roundId: 'C', seedHash: HASH_C, ...PARAMS, startedAt: START_C }),
      at(now + 1, {
        type: 'history.rounds',
        rounds: [
          { roundId: 'B', seedHash: HASH_B, ...PARAMS, crashPoint: 180, seed: SEED_B, voided: false },
          { roundId: 'A', seedHash: HASH_A, ...PARAMS, crashPoint: 250, seed: SEED_A, voided: false },
        ],
      }),
      at(now + 1_000, { type: 'sync.heartbeat', serverTime: now + 1_000, roundId: 'C', state: 'RUNNING' }),
      at(now + 5_000, { type: 'round.crashed', roundId: 'C', crashPoint: 152, seed: SEED_C }),
    ];
    expect(rulesOf(sequence)).toEqual([]);
  });

  it('a state.sync built just after the crash may cross the broadcast of round.crashed', () => {
    const sequence = [
      emptySync(CRASH_A + 2, { state: 'CRASHED', roundId: 'A', seedHash: HASH_A, ...PARAMS, startedAt: START_A, crashPoint: 250, seed: SEED_A }),
      at(CRASH_A + 6, { type: 'round.crashed', roundId: 'A', crashPoint: 250, seed: SEED_A }),
    ];
    expect(rulesOf(sequence)).toEqual([]);
  });

  it('a voided round reveals its seed and ends: nothing to report', () => {
    const sequence = honest().slice(0, 5);
    sequence.push(at(START_A + 1_500, { type: 'round.voided', roundId: 'A', voidedInState: 'RUNNING', crashPoint: 250, seed: SEED_A }));
    expect(rulesOf(sequence)).toEqual([]);
  });
});

describe('secrecy monitor: each kind of leak is caught, although every message is valid for the contract', () => {
  it('the seed published in place of its hash (same 64-hex form)', () => {
    const sequence = replaceAt(honest(), 0, {
      type: 'state.sync',
      protocolVersion: PROTOCOL_VERSION,
      serverTime: T0,
      round: { state: 'BETTING', roundId: 'A', seedHash: SEED_A, ...PARAMS, closesAt: START_A },
      bets: [],
      balance: 25_000,
    });
    expect(rulesOf(sequence)).toEqual(['SEED_SEEN_BEFORE_REVEAL', 'REVEAL_MISMATCH']);
  });

  it('the seed carried under another field name: an identifier accepts 64 hexadecimal characters', () => {
    const sequence = replaceAt(honest(), 2, {
      type: 'bet.accepted',
      requestId: SEED_A,
      betId: BET,
      roundId: 'A',
      slot: 1,
      amount: 1_000,
      autoCashout: 150,
      balance: 24_000,
    });
    expect(rulesOf(sequence)).toEqual(['SEED_SEEN_BEFORE_REVEAL']);
  });

  it('the next round announced while the current one is running: its seedHash IS the current seed', () => {
    const sequence = honest();
    sequence.splice(5, 0, at(START_A + 2_000, { type: 'round.betting', roundId: 'B', seedHash: HASH_B, ...PARAMS, closesAt: START_B }));
    expect(rulesOf(sequence)).toContain('SEED_SEEN_BEFORE_REVEAL');
  });

  it('the running round listed in history.rounds for a player who joins mid-round', () => {
    const now = START_A + 2_000;
    const sequence = [
      emptySync(now, { state: 'RUNNING', roundId: 'A', seedHash: HASH_A, ...PARAMS, startedAt: START_A }),
      at(now + 1, {
        type: 'history.rounds',
        rounds: [{ roundId: 'A', seedHash: HASH_A, ...PARAMS, crashPoint: 250, seed: SEED_A, voided: false }],
      }),
      at(now + 1_000, { type: 'sync.heartbeat', serverTime: now + 1_000, roundId: 'A', state: 'RUNNING' }),
      at(CRASH_A, { type: 'round.crashed', roundId: 'A', crashPoint: 250, seed: SEED_A }),
    ];
    expect(rulesOf(sequence)).toEqual(['OUTCOME_BEFORE_END']);
  });

  it('a state.sync in its CRASHED form for a round that is still running', () => {
    const now = START_A + 2_000;
    const sequence = [
      emptySync(now, { state: 'CRASHED', roundId: 'A', seedHash: HASH_A, ...PARAMS, startedAt: START_A, crashPoint: 250, seed: SEED_A }),
      at(now + 1_000, { type: 'sync.heartbeat', serverTime: now + 1_000, roundId: 'A', state: 'RUNNING' }),
    ];
    expect(rulesOf(sequence)).toEqual(['OUTCOME_BEFORE_END']);
  });

  it('an automatic cashout announced before the curve reaches its multiplier (lower bound of the crash point)', () => {
    const sequence = honest();
    const early = START_A + 500;
    sequence[5] = at(early, { type: 'bet.cashed', betId: BET, roundId: 'A', requestId: null, kind: 'AUTO', multiplier: 150, payout: 1_500, balance: 25_500 });
    sequence[6] = at(early, { type: 'feed.cashout', roundId: 'A', player: 'A***a', amount: 1_000, multiplier: 150, payout: 1_500 });
    expect(rulesOf(sequence)).toEqual(['CASHOUT_AHEAD_OF_CURVE', 'CASHOUT_AHEAD_OF_CURVE']);
  });

  it('CASHOUT_TOO_LATE sent well before the round is seen ending', () => {
    const sequence = honest();
    sequence.splice(7, 0, at(CRASH_A - 2_000, { type: 'bet.cashout_rejected', betId: BET, requestId: 'req-2', code: 'CASHOUT_TOO_LATE' }));
    expect(rulesOf(sequence)).toEqual(['TOO_LATE_BEFORE_END']);
  });

  it('a revealed seed that does not hash to the announced seedHash', () => {
    const sequence = replaceAt(honest(), 7, { type: 'round.crashed', roundId: 'A', crashPoint: 250, seed: SEED_C });
    expect(rulesOf(sequence)).toContain('REVEAL_MISMATCH');
  });
});
