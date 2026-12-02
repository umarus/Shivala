import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  archivedRoundViewSchema,
  DRAW_PARAMETER_SCHEDULE_MAX,
  drawParameterScheduleResponseSchema,
  playerStateResponseSchema,
  recentRoundsResponseSchema,
} from '../internal/bets-api.js';
import { ARCHIVED_ROUND_EXAMPLE, BETS_API_EXAMPLES } from '../internal/examples.js';
import {
  DRAW_PARAMETER_NOTICE_MS,
  mayRoundUseNoticeBoundChange,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  NOTICE_BOUND_PENDING_CHANGES_MAX,
  NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
} from '../shared/draw-parameter-notice.js';
import { validate } from '../shared/validation.js';
import { SERVER_MESSAGE_CATALOG } from './catalog.js';
import { PROTOCOL_VERSION } from './common.js';
import { SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { parseServerMessage } from './parse.js';
import * as serverMessages from './server-messages.js';
import {
  historyRoundSchema,
  historyRoundsMessageSchema,
  serverMessageSchema,
  splitPlayerStateBets,
  stateSyncMessageSchema,
} from './server-messages.js';
import type { HistoryRound } from './server-messages.js';

/**
 * Protocol version 6 (J2-Y2, asked by D-071 and D-077): `history.rounds` carries `chainIndex`
 * and `openedAtMs`, so that the notice period can be checked on an archived round; `pending` of
 * `parameters.schedule` is capped by what the database admits; the split of the bets of
 * `playerState` between the two lists of `state.sync` follows the order of the answer (D-077).
 */

const accepts = (message: unknown): boolean =>
  validate(serverMessageSchema, message).ok && parseServerMessage(message).ok && parseServerMessage(JSON.stringify(message)).ok;

const history = SERVER_MESSAGE_EXAMPLES['history.rounds'];
const archived = history.rounds[0];

describe('history.rounds carries chainIndex and openedAtMs (version 6, D-071)', () => {
  it('the protocol is at version 6 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(6);
    expect(STATE_SYNC_EXAMPLES.RUNNING.protocolVersion).toBe(PROTOCOL_VERSION);
  });

  it('a round has exactly the fields of the source, crashPointCents renamed crashPoint', () => {
    const source = Object.keys(archivedRoundViewSchema.entries).map((name) => (name === 'crashPointCents' ? 'crashPoint' : name));
    expect(Object.keys(historyRoundSchema.entries).sort()).toEqual(source.sort());
    expect(Object.keys(historyRoundSchema.entries).sort()).toEqual(
      ['chainIndex', 'crashPoint', 'houseEdgeBps', 'maxMultiplierCents', 'openedAtMs', 'roundId', 'seed', 'seedHash', 'voided'].sort(),
    );
    expect(Object.keys(archived).sort()).toEqual(Object.keys(historyRoundSchema.entries).sort());
  });

  it('reuses the schemas of the source: nothing is redefined', () => {
    for (const name of ['roundId', 'chainIndex', 'seedHash', 'openedAtMs', 'houseEdgeBps', 'maxMultiplierCents', 'seed', 'voided'] as const) {
      expect(historyRoundSchema.entries[name], name).toBe(archivedRoundViewSchema.entries[name]);
    }
    expect(historyRoundSchema.entries.crashPoint).toBe(archivedRoundViewSchema.entries.crashPointCents);
  });

  it('a valid recentRounds answer becomes a valid history.rounds by renaming crashPointCents, without any computation', () => {
    const answer = BETS_API_EXAMPLES.recentRoundsResponse;
    expect(validate(recentRoundsResponseSchema, answer).ok).toBe(true);
    const rounds = answer.rounds.map(({ crashPointCents, ...round }) => ({ ...round, crashPoint: crashPointCents }));
    expect(accepts({ type: 'history.rounds', openRoundId: null, rounds })).toBe(true);
    expect(rounds[0]).toMatchObject({ chainIndex: ARCHIVED_ROUND_EXAMPLE.chainIndex, openedAtMs: ARCHIVED_ROUND_EXAMPLE.openedAtMs });
  });

  it.each(['chainIndex', 'openedAtMs'] as const)('refuses a round without "%s": the version 5 form is no longer a message', (field) => {
    const { [field]: _removed, ...version5 } = archived;
    expect(accepts({ ...history, rounds: [version5] })).toBe(false);
    expect(accepts({ ...history, rounds: [{ ...archived, [field]: null }] })).toBe(false);
  });

  it.each(['chainIndex', 'openedAtMs'] as const)('"%s" is a non-negative integer, nothing else', (field) => {
    expect(accepts({ ...history, rounds: [{ ...archived, [field]: 0 }] })).toBe(true);
    for (const value of [-1, 1.5, '41', Number.MAX_SAFE_INTEGER + 1, 'ab'.repeat(32), [41], { value: 41 }]) {
      expect(accepts({ ...history, rounds: [{ ...archived, [field]: value }] }), JSON.stringify(value)).toBe(false);
    }
  });

  it('lists rounds by strictly decreasing chainIndex, as the source does', () => {
    const older = { ...archived, roundId: 'r-000040', chainIndex: archived.chainIndex - 1, openedAtMs: archived.openedAtMs - 20_000 };
    expect(accepts({ ...history, rounds: [archived, older] })).toBe(true);
    expect(accepts({ ...history, rounds: [older, archived] })).toBe(false);
    expect(accepts({ ...history, rounds: [archived, { ...older, chainIndex: archived.chainIndex }] })).toBe(false);
    expect(validate(historyRoundsMessageSchema, { ...history, rounds: [older, archived] }).ok).toBe(false);
  });

  it('a gap between two neighbours is not refused: it can be read (D-071 point 3)', () => {
    const farOlder = { ...archived, roundId: 'r-000030', chainIndex: archived.chainIndex - 11 };
    expect(accepts({ ...history, rounds: [archived, farOlder] })).toBe(true);
  });

  it('the notice period is checked on an archived round as on a live one (EC-46 b)', () => {
    const change = SERVER_MESSAGE_EXAMPLES['parameters.announced'].change;
    const openedBefore: HistoryRound = { ...archived, openedAtMs: change.effectiveAtMs - 1 };
    const openedAt: HistoryRound = { ...archived, openedAtMs: change.effectiveAtMs };
    // An archived round opened before the change takes effect must not carry its value.
    expect(mayRoundUseNoticeBoundChange(openedBefore, change)).toBe(false);
    expect(mayRoundUseNoticeBoundChange(openedAt, change)).toBe(true);
    // The live example of the same instant gives the same verdict: one definition of openedAtMs.
    const live = SERVER_MESSAGE_EXAMPLES['round.betting'];
    expect(mayRoundUseNoticeBoundChange(live, change)).toBe(mayRoundUseNoticeBoundChange({ openedAtMs: live.openedAtMs }, change));
    expect(change.effectiveAtMs - change.announcedAtMs).toBeGreaterThanOrEqual(DRAW_PARAMETER_NOTICE_MS);
  });
});

describe('chainIndex and openedAtMs of an archived round reveal nothing of the round in progress or to come', () => {
  const sha256 = (hex: string): string => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

  // FAIRNESS §3: seed[i - 1] = SHA-256(seed[i]); round i plays seed[i]; the fingerprint
  // published before round i is seed[i - 1], the seed revealed by the round before.
  const origin = '7a'.repeat(32);
  const chain = [sha256(sha256(sha256(origin))), sha256(sha256(origin)), sha256(origin), origin];
  const seedHashAt = (index: number): string => (index === 0 ? sha256(chain[0] ?? '') : (chain[index - 1] ?? ''));
  const archivedAt = (index: number): HistoryRound => ({
    ...archived,
    roundId: `r-${String(index)}`,
    chainIndex: index,
    seedHash: seedHashAt(index),
    seed: chain[index] ?? '',
    openedAtMs: archived.openedAtMs + index * 20_000,
  });
  // Rounds 0 and 1 are archived, round 2 is in progress, round 3 is to come.
  const message = { type: 'history.rounds', openRoundId: 'r-2', rounds: [archivedAt(1), archivedAt(0)] };
  const liveSeedHash = seedHashAt(2);

  it('the chained example is a valid message', () => {
    expect(accepts(message)).toBe(true);
    expect(chain[0]).toBe(sha256(chain[1] ?? ''));
  });

  it('what the latest archived round shows of its neighbour is already public: its seed IS the seedHash of the round in progress', () => {
    expect(message.rounds[0]?.seed).toBe(liveSeedHash);
    // The examples of the document say the same thing.
    expect(archived.seed).toBe(STATE_SYNC_EXAMPLES.RUNNING.round.seedHash);
    expect(archived.chainIndex).toBeLessThan(ARCHIVED_ROUND_EXAMPLE.chainIndex);
  });

  it('neither the seed of the round in progress nor a seed to come is in the message, in any field', () => {
    const text = JSON.stringify(message);
    expect(text).not.toContain(chain[2]);
    expect(text).not.toContain(chain[3]);
  });

  it('hashing what is listed only walks back to older seeds: the rank gives a direction, not a preimage', () => {
    const listed = message.rounds.flatMap((round) => [round.seed, round.seedHash]);
    const reachable = new Set(listed);
    for (const start of listed) {
      let value = start;
      for (let step = 0; step < 8; step += 1) {
        value = sha256(value);
        reachable.add(value);
      }
    }
    expect(reachable.has(chain[2] ?? '')).toBe(false);
    expect(reachable.has(chain[3] ?? '')).toBe(false);
  });

  it('the round in progress is refused whatever rank or opening instant it is listed with', () => {
    const live = { ...archivedAt(2), roundId: message.openRoundId };
    for (const chainIndex of [0, 2, 3, 1_000_000]) {
      for (const openedAtMs of [0, archived.openedAtMs, archived.openedAtMs + 3_600_000]) {
        const leaked = { ...live, chainIndex, openedAtMs };
        expect(accepts({ ...message, rounds: [leaked] }), `${String(chainIndex)}/${String(openedAtMs)}`).toBe(false);
        expect(accepts({ ...message, rounds: [{ ...archivedAt(3), chainIndex: 1_000_001 }, leaked] })).toBe(false);
      }
    }
  });

  it('an entry has no field for another round: no rank, seed, fingerprint or instant of the next one', () => {
    const planted = {
      nextSeed: chain[2],
      nextSeedHash: liveSeedHash,
      nextChainIndex: 2,
      nextRoundId: 'r-2',
      nextOpenedAtMs: archived.openedAtMs,
      previousSeed: chain[0],
      openRoundChainIndex: 2,
      closesAt: archived.openedAtMs + 6_000,
      startedAt: archived.openedAtMs + 6_000,
      crashAtMs: 15_271,
      publicConfig: SERVER_MESSAGE_EXAMPLES['round.betting'].publicConfig,
    };
    for (const [field, value] of Object.entries(planted)) {
      expect(accepts({ ...message, rounds: [{ ...archivedAt(1), [field]: value }, archivedAt(0)] }), field).toBe(false);
      expect(accepts({ ...message, [field]: value }), field).toBe(false);
    }
  });

  it('no message that can be sent before the end of a round carries a rank of the chain', () => {
    const fieldNames = (schema: unknown, names = new Set<string>(), seen = new Set<unknown>()): Set<string> => {
      if (typeof schema !== 'object' || schema === null || seen.has(schema)) return names;
      seen.add(schema);
      for (const [key, child] of Object.entries(schema)) {
        if (key === 'entries' && typeof child === 'object' && child !== null) {
          for (const name of Object.keys(child)) names.add(name);
        }
        fieldNames(child, names, seen);
      }
      return names;
    };
    expect(fieldNames(historyRoundsMessageSchema)).toContain('chainIndex');
    for (const descriptor of SERVER_MESSAGE_CATALOG.filter((entry) => !entry.mayCarryOutcome)) {
      expect([...fieldNames(descriptor.schema)].filter((name) => /chainIndex/i.test(name)), descriptor.type).toEqual([]);
    }
    for (const schema of [serverMessages.syncRoundBettingSchema, serverMessages.syncRoundRunningSchema]) {
      expect([...fieldNames(schema)].filter((name) => /chainIndex/i.test(name))).toEqual([]);
    }
  });

  it('a live round of state.sync refuses a rank: the round in progress is never placed in the chain by a message', () => {
    for (const state of ['BETTING', 'RUNNING'] as const) {
      const sync = STATE_SYNC_EXAMPLES[state];
      expect(validate(stateSyncMessageSchema, sync).ok).toBe(true);
      expect(accepts({ ...sync, round: { ...sync.round, chainIndex: 42 } }), state).toBe(false);
    }
    expect(accepts({ ...SERVER_MESSAGE_EXAMPLES['round.betting'], chainIndex: 42 })).toBe(false);
  });
});

describe('parameters.schedule: pending is capped by what the database admits (version 6, D-071 point 4)', () => {
  const schedule = SERVER_MESSAGE_EXAMPLES['parameters.schedule'];
  const template = schedule.pending[0];
  const pendingOf = (key: string, count: number) =>
    Array.from({ length: count }, (_unused, index) => ({
      key,
      value: key === 'houseEdgeBps' ? 250 : key === 'maxMultiplierCents' ? 50_000 : 5_000_000,
      announcedAtMs: template.announcedAtMs,
      effectiveAtMs: template.effectiveAtMs + index,
    }));

  it('SCHEDULE_MAX_PENDING_CHANGES is gone: the client is told the true cap', () => {
    expect(Object.keys(serverMessages)).not.toContain('SCHEDULE_MAX_PENDING_CHANGES');
    expect(NOTICE_BOUND_PENDING_CHANGES_MAX).toBe(NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY * NOTICE_BOUND_GAME_CONFIG_KEYS.length);
    expect(NOTICE_BOUND_PENDING_CHANGES_MAX).toBeLessThan(DRAW_PARAMETER_SCHEDULE_MAX);
  });

  it('a key has at most NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY pending changes', () => {
    for (const key of NOTICE_BOUND_GAME_CONFIG_KEYS) {
      expect(accepts({ ...schedule, pending: pendingOf(key, NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY) }), key).toBe(true);
      expect(accepts({ ...schedule, pending: pendingOf(key, NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY + 1) }), key).toBe(false);
    }
  });

  it('the five keys together have at most NOTICE_BOUND_PENDING_CHANGES_MAX pending changes', () => {
    const full = NOTICE_BOUND_GAME_CONFIG_KEYS.flatMap((key) => pendingOf(key, NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY));
    expect(full).toHaveLength(NOTICE_BOUND_PENDING_CHANGES_MAX);
    expect(accepts({ ...schedule, pending: full })).toBe(true);
    // One more is refused by the total as well as by its key.
    const extra = { ...template, effectiveAtMs: template.effectiveAtMs + 10 };
    expect(accepts({ ...schedule, pending: [...full, extra] })).toBe(false);
  });

  it('applied is not capped per key: only its total, with pending, is bounded by one answer of the source', () => {
    const applied = schedule.applied[0];
    const manyApplied = Array.from({ length: DRAW_PARAMETER_SCHEDULE_MAX - 1 }, (_unused, index) => ({
      ...applied,
      announcedAtMs: applied.announcedAtMs - index,
      effectiveAtMs: applied.effectiveAtMs - index,
    }));
    expect(accepts({ ...schedule, applied: manyApplied })).toBe(true);
  });

  it('agrees with the source: drawParameterSchedule refuses the same excess, so the gateway never has to truncate', () => {
    const answer = BETS_API_EXAMPLES.drawParameterScheduleResponse;
    const pendingAt = (count: number) =>
      pendingOf('maxBet', count).map((change, index) => ({
        ...change,
        announcedAtMs: answer.asOfMs - 1,
        effectiveAtMs: answer.asOfMs + DRAW_PARAMETER_NOTICE_MS + index,
      }));
    const atCap = pendingAt(NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY);
    const overCap = pendingAt(NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY + 1);
    expect(validate(drawParameterScheduleResponseSchema, { ...answer, changes: atCap }).ok).toBe(true);
    expect(validate(drawParameterScheduleResponseSchema, { ...answer, changes: overCap }).ok).toBe(false);
    const relayed = { ...schedule, asOfMs: answer.asOfMs, applied: [] };
    expect(accepts({ ...relayed, pending: atCap })).toBe(true);
    expect(accepts({ ...relayed, pending: overCap })).toBe(false);
  });
});

describe('state.sync: which round goes to previousRoundBets (D-077 point 2)', () => {
  const bet = (roundId: string, slot: number) => ({ ...BETS_API_EXAMPLES.playerStateResponse.bets[0], betId: `bet-${roundId}-${String(slot)}`, roundId, slot });
  // Three consecutive rounds: r-000041 (N-1), r-000042 (N), r-000043 (N+1).
  const N1 = [bet('r-000043', 1)];
  const N = [bet('r-000042', 1), bet('r-000042', 2)];
  const NM1 = [bet('r-000041', 2)];

  it('the answers used here are valid playerState answers: most recent round first', () => {
    for (const bets of [[...N, ...NM1], [...N1, ...N], N, []]) {
      expect(validate(playerStateResponseSchema, { ...BETS_API_EXAMPLES.playerStateResponse, bets }).ok).toBe(true);
    }
    expect(validate(playerStateResponseSchema, { ...BETS_API_EXAMPLES.playerStateResponse, bets: [N[0], ...NM1, N[1]] }).ok).toBe(false);
  });

  it('round known to the bets service: its bets, and those of the round before', () => {
    expect(splitPlayerStateBets([...N, ...NM1], 'r-000042')).toEqual({ bets: N, previousRoundBets: NM1 });
    expect(splitPlayerStateBets(NM1, 'r-000042')).toEqual({ bets: [], previousRoundBets: NM1 });
    expect(splitPlayerStateBets(N, 'r-000042')).toEqual({ bets: N, previousRoundBets: [] });
  });

  it('engine one round ahead of the bets service: the FIRST round of the answer, the most recent one', () => {
    expect(splitPlayerStateBets([...N, ...NM1], 'r-000043')).toEqual({ bets: [], previousRoundBets: N });
  });

  it('no round in the public snapshot: no bets, and the most recent round of the answer', () => {
    expect(splitPlayerStateBets([...N, ...NM1], null)).toEqual({ bets: [], previousRoundBets: N });
    expect(splitPlayerStateBets([], null)).toEqual({ bets: [], previousRoundBets: [] });
  });

  it('the order of the answer decides, not the identifiers: the snapshot round listed second still goes to bets', () => {
    // The bets service has already recorded N+1 while the snapshot read is still N.
    expect(splitPlayerStateBets([...N1, ...N], 'r-000042')).toEqual({ bets: N, previousRoundBets: N1 });
  });

  it('never returns two rounds in previousRoundBets, and keeps the order inside a round', () => {
    const three = [...N1, ...N, ...NM1];
    const split = splitPlayerStateBets(three, null);
    expect(split.previousRoundBets).toEqual(N1);
    expect(splitPlayerStateBets([...N, ...NM1], 'r-000099').previousRoundBets.map((entry) => entry.slot)).toEqual([1, 2]);
  });

  it('what it returns fits state.sync: the lists of the examples are a split of a playerState answer', () => {
    const sync = STATE_SYNC_EXAMPLES.RUNNING;
    const previous = { ...sync.bets[0], betId: '11111111-2222-4333-8444-555555555555', roundId: 'r-000041', status: 'LOST' as const };
    const split = splitPlayerStateBets([...sync.bets, previous], sync.round.roundId);
    expect(accepts({ ...sync, ...split })).toBe(true);
    expect(split.previousRoundBets).toEqual([previous]);
    // Engine ahead: the same answer with a round the service has not recorded.
    const ahead = splitPlayerStateBets([previous], sync.round.roundId);
    expect(accepts({ ...sync, ...ahead })).toBe(true);
  });
});
