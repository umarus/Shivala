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
 * run-time check is needed (gaps EC-25, EC-26, EC-34 and EC-38 of docs/TEST-REPORT.md).
 *
 * J1-CS1: the sequences follow protocol version 3 (`publicConfig`, `previousRoundBets`,
 * `openRoundId`), and the oracle has two more rules, tried at the end.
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
const PUBLIC_CONFIG = {
  growthRatePerMs: K,
  minBet: TEST_GAME_CONFIG.minBet,
  maxBet: TEST_GAME_CONFIG.maxBet,
  maxPayoutPerBet: TEST_GAME_CONFIG.maxPayoutPerBet,
} as const;
/** Draw parameters alone: what an entry of `history.rounds` carries. */
const DRAW = { houseEdgeBps: 300, maxMultiplierCents: 100_000 } as const;
/** What a round announced or in progress carries: draw parameters and public configuration. */
const PARAMS = { ...DRAW, publicConfig: PUBLIC_CONFIG } as const;
const BET = 'bet-1';

/** Milliseconds after the start of the run at which the curve reaches `cents`. */
const reach = (cents: number): number => Math.ceil(Math.log(cents / 100) / K);

const START_A = T0 + 6_000;
const CRASH_A = START_A + reach(250);
const START_B = CRASH_A + 3_000 + 6_000;
const CRASH_B = START_B + reach(180);
const START_C = CRASH_B + 3_000 + 6_000;

/** Protocol 4 (D-071): wall clock at which each round entered BETTING. */
const OPENED = { A: T0, B: CRASH_A + 3_000, C: CRASH_B + 3_000 } as const;
/** Protocol 6: what an archived round carries besides its outcome. A later round has a higher rank. */
const ARCHIVED = {
  A: { chainIndex: 1, openedAtMs: OPENED.A },
  B: { chainIndex: 2, openedAtMs: OPENED.B },
  C: { chainIndex: 3, openedAtMs: OPENED.C },
} as const;

const at = (atMs: number, message: ServerMessage): ObservedMessage => ({ atMs, message });

type Sync = Extract<ServerMessage, { type: 'state.sync' }>;

const emptySync = (atMs: number, round: Sync['round'], lists: Partial<Pick<Sync, 'bets' | 'previousRoundBets'>> = {}): ObservedMessage =>
  at(atMs, {
    type: 'state.sync',
    protocolVersion: PROTOCOL_VERSION,
    serverTime: atMs,
    round,
    bets: [],
    previousRoundBets: [],
    ...lists,
    balance: 25_000,
  });

/** An honest game seen by a client connected from the opening of round A to the crash of round B. */
const honest = (): ObservedMessage[] => [
  emptySync(T0, { state: 'BETTING', roundId: 'A', seedHash: HASH_A, ...PARAMS, openedAtMs: OPENED.A, closesAt: START_A }),
  at(T0 + 1, { type: 'history.rounds', openRoundId: 'A', rounds: [] }),
  at(T0 + 900, { type: 'bet.accepted', requestId: 'req-1', betId: BET, roundId: 'A', slot: 1, amount: 1_000, autoCashout: 150, balance: 24_000 }),
  at(START_A, { type: 'round.started', roundId: 'A', startedAt: START_A }),
  at(START_A + 1_000, { type: 'sync.heartbeat', serverTime: START_A + 1_000, roundId: 'A', state: 'RUNNING' }),
  at(START_A + reach(150) + 4, { type: 'bet.cashed', betId: BET, roundId: 'A', requestId: null, kind: 'AUTO', multiplier: 150, payout: 1_500, balance: 25_500 }),
  at(START_A + reach(150) + 5, { type: 'feed.cashout', roundId: 'A', player: 'A***a', amount: 1_000, multiplier: 150, payout: 1_500 }),
  at(CRASH_A, { type: 'round.crashed', roundId: 'A', crashPoint: 250, seed: SEED_A }),
  at(CRASH_A + 3_000, { type: 'round.betting', roundId: 'B', seedHash: HASH_B, ...PARAMS, openedAtMs: OPENED.B, closesAt: START_B }),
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
      emptySync(now, { state: 'RUNNING', roundId: 'C', seedHash: HASH_C, ...PARAMS, openedAtMs: OPENED.C, startedAt: START_C }),
      at(now + 1, {
        type: 'history.rounds',
        openRoundId: 'C',
        rounds: [
          { roundId: 'B', seedHash: HASH_B, ...ARCHIVED.B, ...DRAW, crashPoint: 180, seed: SEED_B, voided: false },
          { roundId: 'A', seedHash: HASH_A, ...ARCHIVED.A, ...DRAW, crashPoint: 250, seed: SEED_A, voided: false },
        ],
      }),
      at(now + 1_000, { type: 'sync.heartbeat', serverTime: now + 1_000, roundId: 'C', state: 'RUNNING' }),
      at(now + 5_000, { type: 'round.crashed', roundId: 'C', crashPoint: 152, seed: SEED_C }),
    ];
    expect(rulesOf(sequence)).toEqual([]);
  });

  it('a state.sync built just after the crash may cross the broadcast of round.crashed', () => {
    const sequence = [
      emptySync(CRASH_A + 2, { state: 'CRASHED', roundId: 'A', seedHash: HASH_A, ...PARAMS, openedAtMs: OPENED.A, startedAt: START_A, crashPoint: 250, seed: SEED_A }),
      at(CRASH_A + 6, { type: 'round.crashed', roundId: 'A', crashPoint: 250, seed: SEED_A }),
    ];
    expect(rulesOf(sequence)).toEqual([]);
  });

  it('a voided round reveals its seed and ends: nothing to report', () => {
    const sequence = honest().slice(0, 5);
    sequence.push(at(START_A + 1_500, { type: 'round.voided', roundId: 'A', reason: 'ENGINE_ABORT', voidedInState: 'RUNNING', crashPoint: 250, seed: SEED_A }));
    expect(rulesOf(sequence)).toEqual([]);
  });
});

describe('secrecy monitor: each kind of leak is caught, although every message is valid for the contract', () => {
  it('the seed published in place of its hash (same 64-hex form)', () => {
    const sequence = replaceAt(honest(), 0, {
      type: 'state.sync',
      protocolVersion: PROTOCOL_VERSION,
      serverTime: T0,
      round: { state: 'BETTING', roundId: 'A', seedHash: SEED_A, ...PARAMS, openedAtMs: OPENED.A, closesAt: START_A },
      bets: [],
      previousRoundBets: [],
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
    sequence.splice(5, 0, at(START_A + 2_000, { type: 'round.betting', roundId: 'B', seedHash: HASH_B, ...PARAMS, openedAtMs: OPENED.B, closesAt: START_B }));
    expect(rulesOf(sequence)).toContain('SEED_SEEN_BEFORE_REVEAL');
  });

  it('the running round listed in history.rounds: the schema now refuses it when the message names that round as open (EC-25)', () => {
    const leaking = {
      type: 'history.rounds',
      openRoundId: 'A',
      rounds: [{ roundId: 'A', seedHash: HASH_A, ...ARCHIVED.A, ...DRAW, crashPoint: 250, seed: SEED_A, voided: false }],
    };
    expect(parseServerMessage(JSON.stringify(leaking)).ok).toBe(false);
    expect(parseServerMessage(JSON.stringify({ ...leaking, openRoundId: 'B' })).ok).toBe(true);
  });

  it('the running round listed in history.rounds by a server that also lies on `openRoundId`: valid for the schema, caught twice', () => {
    const now = START_A + 2_000;
    for (const openRoundId of [null, 'B']) {
      const sequence = [
        emptySync(now, { state: 'RUNNING', roundId: 'A', seedHash: HASH_A, ...PARAMS, openedAtMs: OPENED.A, startedAt: START_A }),
        at(now + 1, {
          type: 'history.rounds',
          openRoundId,
          rounds: [{ roundId: 'A', seedHash: HASH_A, ...ARCHIVED.A, ...DRAW, crashPoint: 250, seed: SEED_A, voided: false }],
        }),
        at(now + 1_000, { type: 'sync.heartbeat', serverTime: now + 1_000, roundId: 'A', state: 'RUNNING' }),
        at(CRASH_A, { type: 'round.crashed', roundId: 'A', crashPoint: 250, seed: SEED_A }),
      ];
      expect(rulesOf(sequence)).toEqual(['OPEN_ROUND_MISSTATED', 'OUTCOME_BEFORE_END']);
    }
  });

  it('a state.sync in its CRASHED form for a round that is still running', () => {
    const now = START_A + 2_000;
    const sequence = [
      emptySync(now, { state: 'CRASHED', roundId: 'A', seedHash: HASH_A, ...PARAMS, openedAtMs: OPENED.A, startedAt: START_A, crashPoint: 250, seed: SEED_A }),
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

describe('secrecy monitor: rules added with protocol versions 2 and 3 (J1-CS1)', () => {
  const lostBet = { betId: BET, roundId: 'A', slot: 1, amount: 1_000, autoCashout: null, status: 'LOST', multiplier: null, payout: null } as const;

  it('honest: a player who reconnects after the end of round A finds its lost bet in previousRoundBets', () => {
    const now = CRASH_A + 3_000 + 1_000;
    const sequence = [
      emptySync(now, { state: 'BETTING', roundId: 'B', seedHash: HASH_B, ...PARAMS, openedAtMs: OPENED.B, closesAt: START_B }, { previousRoundBets: [lostBet] }),
      at(now + 1, {
        type: 'history.rounds',
        openRoundId: 'B',
        rounds: [{ roundId: 'A', seedHash: HASH_A, ...ARCHIVED.A, ...DRAW, crashPoint: 250, seed: SEED_A, voided: false }],
      }),
      at(START_B, { type: 'round.started', roundId: 'B', startedAt: START_B }),
    ];
    expect(rulesOf(sequence)).toEqual([]);
  });

  it('a bet shown LOST while its round is still running (EC-38): refused by the schema since protocol 4 inside one message; across messages the monitor sees it', () => {
    const now = START_A + 2_000;
    const running = { state: 'RUNNING', roundId: 'A', seedHash: HASH_A, ...PARAMS, openedAtMs: OPENED.A, startedAt: START_A } as const;
    for (const lists of [{ bets: [lostBet] }, { previousRoundBets: [lostBet] }]) {
      expect(parseServerMessage(JSON.stringify(emptySync(now, running, lists).message)).ok).toBe(false);
    }
    // Still valid for the schema: a state.sync that names no round at all and lists the lost
    // bet, while the round of that bet is seen running a second later.
    const sequence = [
      emptySync(now, null, { previousRoundBets: [lostBet] }),
      at(now + 1_000, { type: 'sync.heartbeat', serverTime: now + 1_000, roundId: 'A', state: 'RUNNING' }),
      at(CRASH_A, { type: 'round.crashed', roundId: 'A', crashPoint: 250, seed: SEED_A }),
    ];
    expect(rulesOf(sequence)).toEqual(['OUTCOME_BEFORE_END']);
  });

  it('a state.sync whose history names another open round than its own', () => {
    const sequence = honest();
    sequence[1] = at(T0 + 1, { type: 'history.rounds', openRoundId: null, rounds: [] });
    expect(rulesOf(sequence)).toEqual(['OPEN_ROUND_MISSTATED']);
  });

  it('the public configuration of a round differs between two messages: a number that moves per message can carry anything', () => {
    // `growthRatePerMs` is a float bounded only by "positive and finite": 52 free bits.
    const sequence = [
      at(T0, { type: 'round.betting', roundId: 'A', seedHash: HASH_A, ...PARAMS, openedAtMs: OPENED.A, closesAt: START_A }),
      emptySync(T0 + 500, {
        state: 'BETTING',
        roundId: 'A',
        seedHash: HASH_A,
        ...DRAW,
        openedAtMs: OPENED.A,
        publicConfig: { ...PUBLIC_CONFIG, growthRatePerMs: K * (1 + 2.5e-13) },
        closesAt: START_A,
      }),
    ];
    expect(rulesOf(sequence)).toEqual(['ROUND_PARAMETERS_CHANGED']);
  });

  it('the draw parameters archived with a round differ from the ones announced before betting (EC-34)', () => {
    const sequence = honest();
    sequence.push(
      emptySync(CRASH_B + 3_500, { state: 'BETTING', roundId: 'C', seedHash: HASH_C, ...PARAMS, openedAtMs: OPENED.C, closesAt: START_C }),
      at(CRASH_B + 3_501, {
        type: 'history.rounds',
        openRoundId: 'C',
        rounds: [{ roundId: 'B', seedHash: HASH_B, ...ARCHIVED.B, houseEdgeBps: 900, maxMultiplierCents: 100_000, crashPoint: 180, seed: SEED_B, voided: false }],
      }),
    );
    expect(rulesOf(sequence)).toEqual(['ROUND_PARAMETERS_CHANGED']);
  });
});

describe('secrecy monitor: rules added with protocol versions 4 to 6 (J2-S1)', () => {
  const cashedBet = { betId: BET, roundId: 'A', slot: 1, amount: 1_000, autoCashout: 150, status: 'CASHED', multiplier: 150, payout: 1_500 } as const;
  const refundedBet = { ...cashedBet, status: 'REFUNDED', multiplier: null, payout: null } as const;

  it('honest: balance.updated after the credit of a cashout, and voided.rounds listing a voided round once it is over', () => {
    const sequence = honest();
    sequence.splice(7, 0, at(START_A + reach(150) + 40, { type: 'balance.updated', balance: 25_500, cause: 'CREDIT', bet: cashedBet }));
    sequence.push(
      at(CRASH_B + 10, {
        type: 'voided.rounds',
        openRoundId: null,
        beforeChainIndex: null,
        rounds: [],
        totals: { roundsRecorded: 2, roundsVoided: 0 },
      }),
    );
    expect(rulesOf(sequence)).toEqual([]);
  });

  it('balance.updated with a CASHED bet seen before the curve reaches its multiplier: same lower bound as bet.cashed', () => {
    const sequence = honest();
    sequence.splice(5, 0, at(START_A + 400, { type: 'balance.updated', balance: 25_500, cause: 'CREDIT', bet: cashedBet }));
    expect(rulesOf(sequence)).toEqual(['CASHOUT_AHEAD_OF_CURVE']);
  });

  it('balance.updated with a REFUNDED bet while its round is still seen running: the voiding is known before it is announced', () => {
    const sequence = honest().slice(0, 5);
    sequence.push(
      at(START_A + 1_200, { type: 'balance.updated', balance: 25_000, cause: 'ROLLBACK', bet: refundedBet }),
      at(START_A + 3_000, { type: 'sync.heartbeat', serverTime: START_A + 3_000, roundId: 'A', state: 'RUNNING' }),
    );
    expect(rulesOf(sequence)).toEqual(['OUTCOME_BEFORE_END']);
  });

  it('voided.rounds listing a round that is still running, by a server that lies on `openRoundId`', () => {
    const now = START_A + 2_000;
    const sequence = [
      emptySync(now, { state: 'RUNNING', roundId: 'A', seedHash: HASH_A, ...PARAMS, openedAtMs: OPENED.A, startedAt: START_A }),
      at(now + 1, {
        type: 'voided.rounds',
        openRoundId: null,
        beforeChainIndex: null,
        rounds: [
          { roundId: 'A', seedHash: HASH_A, ...DRAW, chainIndex: 1, crashPoint: 250, seed: SEED_A, reason: 'ENGINE_ABORT', voidedInState: 'RUNNING', voidedAtMs: now },
        ],
        totals: { roundsRecorded: 1, roundsVoided: 1 },
      }),
      at(now + 1_000, { type: 'sync.heartbeat', serverTime: now + 1_000, roundId: 'A', state: 'RUNNING' }),
      at(CRASH_A, { type: 'round.crashed', roundId: 'A', crashPoint: 250, seed: SEED_A }),
    ];
    expect(rulesOf(sequence)).toEqual(['OPEN_ROUND_MISSTATED', 'OUTCOME_BEFORE_END']);
  });

  it('the opening instant of a round differs between two messages (D-071: computed once): a number that moves can carry anything', () => {
    const sequence = [
      at(T0, { type: 'round.betting', roundId: 'A', seedHash: HASH_A, ...PARAMS, openedAtMs: OPENED.A, closesAt: START_A }),
      emptySync(T0 + 500, { state: 'BETTING', roundId: 'A', seedHash: HASH_A, ...PARAMS, openedAtMs: OPENED.A + 250, closesAt: START_A }),
    ];
    expect(rulesOf(sequence)).toEqual(['ROUND_PARAMETERS_CHANGED']);
    const archived = [
      ...honest(),
      emptySync(CRASH_B + 3_500, { state: 'BETTING', roundId: 'C', seedHash: HASH_C, ...PARAMS, openedAtMs: OPENED.C, closesAt: START_C }),
      at(CRASH_B + 3_501, {
        type: 'history.rounds',
        openRoundId: 'C',
        rounds: [{ roundId: 'B', seedHash: HASH_B, ...ARCHIVED.B, openedAtMs: OPENED.B + 1, ...DRAW, crashPoint: 180, seed: SEED_B, voided: false }],
      }),
    ];
    expect(rulesOf(archived)).toEqual(['ROUND_PARAMETERS_CHANGED']);
  });
});
