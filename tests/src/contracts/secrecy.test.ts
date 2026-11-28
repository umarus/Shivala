import {
  BETS_API_EXAMPLES,
  BETS_EVENT_EXAMPLES,
  CHAIN_CURSOR_EXAMPLE,
  ENGINE_COMMAND_EXAMPLES,
  ENGINE_EVENT_EXAMPLES,
  INTERNAL_MESSAGE_CATALOG,
  ROUND_SNAPSHOT_EXAMPLES,
  SECRET_KEEPING_ROUND_STATES,
  SERVER_MESSAGE_CATALOG,
  SERVER_MESSAGE_EXAMPLES,
  STATE_SYNC_EXAMPLES,
  broadcastEnvelopeSchema,
  cancelBetRequestSchema,
  cancelBetResponseSchema,
  chainCursorSchema,
  gameConfigSnapshotSchema,
  parseServerMessage,
  placeBetRequestSchema,
  placeBetResponseSchema,
  playerStateRequestSchema,
  playerStateResponseSchema,
  publicRoundSnapshotSchema,
  serverMessageSchema,
  validate,
} from '@shivala/protocol';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { describeLeaves, outcomeWordsIn, walkSchema } from './schema-walk.js';
import type { SchemaLeaf } from './schema-walk.js';

/**
 * J1-S2, second point (SPEC §3, §9): no server -> client message that can leave before
 * `round.crashed` can carry the crash point or the seed, under any field name, including in
 * `state.sync` for a player who joins in the middle of a round; and nothing that reaches the
 * gateway from inside (events, snapshots, internal API) can either.
 *
 * Three independent angles, none of which reuses the author's own secrecy tests:
 * 1. structure: every leaf field the schemas allow, compared with a list I reviewed by hand;
 * 2. names: no field name designates the outcome or something it can be derived from;
 * 3. black box: a forbidden field planted at every depth of every valid example is refused.
 *
 * What a schema cannot prove is listed at the end (`it.fails`, with the gap number of
 * docs/TEST-REPORT.md) and is covered at run time by `secrecy-monitor.ts`.
 */

type ServerType = (typeof SERVER_MESSAGE_CATALOG)[number]['type'];

/**
 * My own reading of SPEC §5 and PROTOCOL.md, written before looking at `mayCarryOutcome`.
 * - `BEFORE_END`: can be sent while a round is in `BETTING` or `RUNNING`;
 * - `ENDS_ROUND`: its emission IS the end of the round (crash, or void);
 * - `PER_STATE`: `state.sync`, whose `round` has one variant per state;
 * - `PAST_ROUNDS`: about finished rounds, but SENT while another round is running.
 */
const WHEN: Readonly<Record<ServerType, 'BEFORE_END' | 'ENDS_ROUND' | 'PER_STATE' | 'PAST_ROUNDS'>> = {
  'round.betting': 'BEFORE_END',
  'round.started': 'BEFORE_END',
  'round.crashed': 'ENDS_ROUND',
  'round.voided': 'ENDS_ROUND',
  'feed.bet': 'BEFORE_END',
  'feed.cashout': 'BEFORE_END',
  'bet.accepted': 'BEFORE_END',
  'bet.rejected': 'BEFORE_END',
  'bet.cashed': 'BEFORE_END',
  'bet.cancelled': 'BEFORE_END',
  'bet.cancel_rejected': 'BEFORE_END',
  'bet.cashout_rejected': 'BEFORE_END',
  'state.sync': 'PER_STATE',
  'sync.heartbeat': 'BEFORE_END',
  error: 'BEFORE_END',
  'session.replaced': 'BEFORE_END',
  'history.rounds': 'PAST_ROUNDS',
};

/** Paths of `state.sync` that exist only once the round is over. */
const isAfterEndPath = (path: string): boolean => path.includes('round<CRASHED>') || path.includes('round<SETTLED>');

/** Leaves a client can receive while the current round is still in `BETTING` or `RUNNING`. */
const preCrashLeaves = (): readonly SchemaLeaf[] =>
  SERVER_MESSAGE_CATALOG.flatMap((descriptor) => {
    const when = WHEN[descriptor.type];
    if (when === 'ENDS_ROUND' || when === 'PAST_ROUNDS') {
      return [];
    }
    return walkSchema(descriptor.schema, descriptor.type).leaves.filter((leaf) => !isAfterEndPath(leaf.path));
  });

/**
 * REVIEWED LIST. Every leaf field a client can receive before the end of the current round.
 * Adding a field to one of these messages changes this list: the test fails until the new
 * field has been reviewed for what it could reveal.
 */
const REVIEWED_PRE_CRASH_LEAVES: readonly string[] = [
  'bet.accepted/amount: number',
  'bet.accepted/autoCashout: number?',
  'bet.accepted/balance: number?',
  'bet.accepted/betId: string',
  'bet.accepted/requestId: string',
  'bet.accepted/roundId: string',
  'bet.accepted/slot: picklist',
  'bet.accepted/type: literal',
  'bet.cancel_rejected/betId: string',
  'bet.cancel_rejected/code: picklist',
  'bet.cancel_rejected/type: literal',
  'bet.cancelled/balance: number?',
  'bet.cancelled/betId: string',
  'bet.cancelled/roundId: string',
  'bet.cancelled/type: literal',
  'bet.cashed/balance: number?',
  'bet.cashed/betId: string',
  'bet.cashed/kind: picklist',
  'bet.cashed/multiplier: number',
  'bet.cashed/payout: number',
  'bet.cashed/requestId: string?',
  'bet.cashed/roundId: string',
  'bet.cashed/type: literal',
  'bet.cashout_rejected/betId: string',
  'bet.cashout_rejected/code: picklist',
  'bet.cashout_rejected/requestId: string',
  'bet.cashout_rejected/type: literal',
  'bet.rejected/balance: number?',
  'bet.rejected/betId: string?',
  'bet.rejected/code: picklist',
  'bet.rejected/requestId: string',
  'bet.rejected/roundId: string',
  'bet.rejected/slot: picklist',
  'bet.rejected/type: literal',
  'error/code: picklist',
  'error/requestId: string?',
  'error/type: literal',
  'feed.bet/amount: number',
  'feed.bet/player: string',
  'feed.bet/roundId: string',
  'feed.bet/type: literal',
  'feed.cashout/amount: number',
  'feed.cashout/multiplier: number',
  'feed.cashout/payout: number',
  'feed.cashout/player: string',
  'feed.cashout/roundId: string',
  'feed.cashout/type: literal',
  'round.betting/closesAt: number',
  'round.betting/houseEdgeBps: number',
  'round.betting/maxMultiplierCents: number',
  'round.betting/roundId: string',
  'round.betting/seedHash: string',
  'round.betting/type: literal',
  'round.started/roundId: string',
  'round.started/startedAt: number',
  'round.started/type: literal',
  'session.replaced/code: literal',
  'session.replaced/type: literal',
  'state.sync/balance: number?',
  'state.sync/bets/[]/amount: number',
  'state.sync/bets/[]/autoCashout: number?',
  'state.sync/bets/[]/betId: string',
  'state.sync/bets/[]/multiplier: number?',
  'state.sync/bets/[]/payout: number?',
  'state.sync/bets/[]/roundId: string',
  'state.sync/bets/[]/slot: picklist',
  'state.sync/bets/[]/status: picklist',
  'state.sync/protocolVersion: number',
  'state.sync/round<BETTING>/closesAt: number',
  'state.sync/round<BETTING>/houseEdgeBps: number',
  'state.sync/round<BETTING>/maxMultiplierCents: number',
  'state.sync/round<BETTING>/roundId: string',
  'state.sync/round<BETTING>/seedHash: string',
  'state.sync/round<BETTING>/state: literal',
  'state.sync/round<RUNNING>/houseEdgeBps: number',
  'state.sync/round<RUNNING>/maxMultiplierCents: number',
  'state.sync/round<RUNNING>/roundId: string',
  'state.sync/round<RUNNING>/seedHash: string',
  'state.sync/round<RUNNING>/startedAt: number',
  'state.sync/round<RUNNING>/state: literal',
  'state.sync/serverTime: number',
  'state.sync/type: literal',
  'sync.heartbeat/roundId: string?',
  'sync.heartbeat/serverTime: number',
  'sync.heartbeat/state: picklist?',
  'sync.heartbeat/type: literal',
];

const SEED_SHAPED = 'c3'.repeat(32);
const FREE_TEXT = 'crash at 2.50x';

/** Names a leaked outcome could take. Some are plausible mistakes, some are disguises. */
const PLANTED_NAMES: readonly string[] = [
  'crashPoint',
  'crashPointCents',
  'crash',
  'crashAt',
  'crashAtMs',
  'crashedAt',
  'bustAt',
  'multiplierMax',
  'finalMultiplier',
  'target',
  'seed',
  'serverSeed',
  'nextSeed',
  'nextSeedHash',
  'secret',
  'hmac',
  'draw',
  'h',
  'u',
  'x',
  'durationMs',
  'endsAt',
  'endsAtMs',
  'runMs',
  'remainingMs',
  'chainIndex',
  'meta',
  'debug',
  'extra',
];

const PLANTED_VALUES: readonly unknown[] = [250, 2.5, SEED_SHAPED, { crashPoint: 250 }, [250]];

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

const isObject = (value: Json): value is { readonly [key: string]: Json } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Every copy of `example` in which one extra field was planted in one object, at any depth
 * (the root, a nested object, each item of an array).
 */
function plantEverywhere(example: Json, name: string, planted: unknown): readonly unknown[] {
  const out: unknown[] = [];
  const visit = (node: Json, rebuild: (replacement: unknown) => unknown): void => {
    if (Array.isArray(node)) {
      node.forEach((item: Json, index: number) => {
        visit(item, (replacement) => rebuild(node.map((other: Json, at: number) => (at === index ? replacement : other))));
      });
      return;
    }
    if (isObject(node)) {
      if (!(name in node)) {
        out.push(rebuild({ ...node, [name]: planted }));
      }
      for (const [key, child] of Object.entries(node)) {
        visit(child, (replacement) => rebuild({ ...node, [key]: replacement }));
      }
    }
  };
  visit(example, (replacement) => replacement);
  return out;
}

const countPlants = (example: Json, accepts: (candidate: unknown) => boolean): { tried: number; accepted: string[] } => {
  let tried = 0;
  const accepted: string[] = [];
  for (const name of PLANTED_NAMES) {
    for (const value of PLANTED_VALUES) {
      for (const candidate of plantEverywhere(example, name, value)) {
        tried += 1;
        if (accepts(candidate)) {
          accepted.push(`${name}=${JSON.stringify(value)} in ${JSON.stringify(candidate)}`);
        }
      }
    }
  }
  return { tried, accepted };
};

describe('the tools of this file do detect a leak (sensitivity)', () => {
  it('the walker reaches a field hidden under a nullable, an array and a variant', () => {
    const leaky = v.strictObject({
      type: v.literal('x'),
      wrapper: v.nullable(
        v.array(
          v.variant('kind', [
            v.strictObject({ kind: v.literal('a'), bustAt: v.number() }),
            v.strictObject({ kind: v.literal('b'), note: v.string() }),
          ]),
        ),
      ),
    });
    const walk = walkSchema(leaky, 'leaky');
    expect(describeLeaves(walk)).toContain('leaky/wrapper/[]<a>/bustAt: number');
    expect(walk.fieldNames.flatMap((name) => outcomeWordsIn(name))).toEqual(['bust']);
  });

  it('the walker reports loose objects, optional fields and opaque values, and throws on what it does not know', () => {
    const loose = v.object({ a: v.optional(v.string()), b: v.record(v.string(), v.unknown()), c: v.any() });
    expect(walkSchema(loose, 'loose').findings.map((finding) => finding.kind).sort()).toEqual([
      'LOOSE_OBJECT',
      'OPAQUE',
      'OPAQUE',
      'OPTIONAL',
    ]);
    expect(() => walkSchema({ type: 'brand_new_schema_type' }, 'x')).toThrow(/unknown schema type/);
  });

  it('the name filter catches disguises and lets the real public fields through', () => {
    for (const name of ['crashPointCents', 'crash_at_ms', 'bustAt', 'serverSeed', 'nextSeedHash', 'endsAt', 'durationMs', 'chainIndex', 'finalMultiplier', 'HMACDigest']) {
      expect(outcomeWordsIn(name).length, name).toBeGreaterThan(0);
    }
    for (const name of ['houseEdgeBps', 'maxMultiplierCents', 'closesAt', 'startedAt', 'autoCashout', 'multiplier', 'payout', 'serverTime']) {
      expect(outcomeWordsIn(name), name).toEqual([]);
    }
  });
});

describe('server -> client messages: classification', () => {
  it('my classification covers every message of the catalogue', () => {
    expect(Object.keys(WHEN).sort()).toEqual(SERVER_MESSAGE_CATALOG.map((descriptor) => descriptor.type).sort());
  });

  it('the catalogue flag `mayCarryOutcome` agrees with it: false exactly for the messages sent before the end', () => {
    for (const descriptor of SERVER_MESSAGE_CATALOG) {
      expect(descriptor.mayCarryOutcome, descriptor.type).toBe(WHEN[descriptor.type] !== 'BEFORE_END');
    }
  });

  it('the states in which the secret is kept are BETTING and RUNNING', () => {
    expect(SECRET_KEEPING_ROUND_STATES).toEqual(['BETTING', 'RUNNING']);
  });
});

describe('server -> client messages that can leave before the end of the round', () => {
  const leaves = preCrashLeaves();

  it('carry exactly the reviewed fields, at any depth', () => {
    expect(leaves.map((leaf) => `${leaf.path}: ${leaf.type}${leaf.nullable ? '?' : ''}`).sort()).toEqual(
      [...REVIEWED_PRE_CRASH_LEAVES].sort(),
    );
  });

  it('are strict objects only: no loose object, no optional field, no opaque value', () => {
    const findings = SERVER_MESSAGE_CATALOG.flatMap((descriptor) => walkSchema(descriptor.schema, descriptor.type).findings);
    expect(findings).toEqual([]);
  });

  it('have no field whose name designates the outcome; the only hit is the public `seedHash`', () => {
    const hits = [...new Set(leaves.filter((leaf) => outcomeWordsIn(leaf.name).length > 0).map((leaf) => leaf.name))];
    expect(hits).toEqual(['seedHash']);
    // Container fields too (`round`, `bets`).
    const containers = SERVER_MESSAGE_CATALOG.filter((descriptor) => WHEN[descriptor.type] === 'BEFORE_END').flatMap(
      (descriptor) => walkSchema(descriptor.schema, descriptor.type).fieldNames,
    );
    expect([...new Set(containers)].filter((name) => name !== 'seedHash' && outcomeWordsIn(name).length > 0)).toEqual([]);
  });

  it('have no numeric field other than the reviewed ones (none is a duration, an end time or a rank)', () => {
    const numeric = [...new Set(leaves.filter((leaf) => leaf.type === 'number').map((leaf) => leaf.name))].sort();
    expect(numeric).toEqual(
      [
        'amount', // stake chosen by a player
        'autoCashout', // target chosen by a player
        'balance',
        'closesAt', // end of BETTING: fixed duration, same for every round
        'houseEdgeBps', // D-039
        'maxMultiplierCents', // D-039
        'multiplier', // of a cashout already decided
        'payout',
        'protocolVersion',
        'serverTime',
        'startedAt',
      ].sort(),
    );
  });

  it('string fields: which ones could physically hold a 64-hex seed, and which ones free text', () => {
    const strings = leaves.filter((leaf) => leaf.type === 'string');
    const holding = (value: string): readonly string[] =>
      [...new Set(strings.filter((leaf) => v.safeParse(leaf.schema as v.GenericSchema, value).success).map((leaf) => leaf.name))].sort();
    // `seedHash` by design. The identifiers too: 64 characters of [A-Za-z0-9_-] (gap EC-26).
    expect(holding(SEED_SHAPED)).toEqual(['betId', 'requestId', 'roundId', 'seedHash']);
    // The masked nickname is the only free text (R-8 open): 32 characters at most, not a seed.
    expect(holding(FREE_TEXT)).toEqual(['player']);
  });

  it.fails('EC-26 — no field of a pre-crash message other than `seedHash` should accept a seed-shaped value', () => {
    const strings = leaves.filter((leaf) => leaf.type === 'string' && leaf.name !== 'seedHash');
    const accepting = strings.filter((leaf) => v.safeParse(leaf.schema as v.GenericSchema, SEED_SHAPED).success);
    expect(accepting.map((leaf) => leaf.path)).toEqual([]);
  });

  it('refuse a planted outcome field, under 29 names and 5 value shapes, at every depth of every example', () => {
    let tried = 0;
    const accepted: string[] = [];
    for (const descriptor of SERVER_MESSAGE_CATALOG) {
      if (WHEN[descriptor.type] !== 'BEFORE_END') {
        continue;
      }
      const example = SERVER_MESSAGE_EXAMPLES[descriptor.type];
      expect(parseServerMessage(example).ok).toBe(true);
      const result = countPlants(example, (candidate) => parseServerMessage(candidate).ok);
      tried += result.tried;
      accepted.push(...result.accepted);
    }
    expect(accepted).toEqual([]);
    // 13 messages, one object each: 13 x 29 x 5.
    expect(tried).toBe(13 * PLANTED_NAMES.length * PLANTED_VALUES.length);
  });

  it('refuse the same planted fields when the message travels in the broadcast envelope', () => {
    const envelope = broadcastEnvelopeSchema(serverMessageSchema);
    let tried = 0;
    const accepted: string[] = [];
    for (const descriptor of SERVER_MESSAGE_CATALOG) {
      if (WHEN[descriptor.type] !== 'BEFORE_END') {
        continue;
      }
      const wrapped = { audience: { kind: 'ALL' }, message: SERVER_MESSAGE_EXAMPLES[descriptor.type] } as const;
      expect(validate(envelope, wrapped).ok).toBe(true);
      const result = countPlants(wrapped, (candidate) => validate(envelope, candidate).ok);
      tried += result.tried;
      accepted.push(...result.accepted);
    }
    expect(accepted).toEqual([]);
    expect(tried).toBeGreaterThan(13 * PLANTED_NAMES.length * PLANTED_VALUES.length);
  });
});

describe('state.sync for a player who joins in the middle of a round', () => {
  const midRound = [STATE_SYNC_EXAMPLES.NO_ROUND, STATE_SYNC_EXAMPLES.BETTING, STATE_SYNC_EXAMPLES.RUNNING] as const;

  it('the examples of the three pre-crash situations are valid and carry neither crash point nor seed', () => {
    for (const example of midRound) {
      expect(parseServerMessage(example).ok).toBe(true);
      expect(JSON.stringify(example)).not.toMatch(/crashPoint|"seed"/);
    }
  });

  it('a planted outcome field is refused at every depth: root, `round`, each item of `bets`', () => {
    let tried = 0;
    const accepted: string[] = [];
    for (const example of midRound) {
      const result = countPlants(example, (candidate) => parseServerMessage(candidate).ok);
      tried += result.tried;
      accepted.push(...result.accepted);
    }
    expect(accepted).toEqual([]);
    // Objects per example: NO_ROUND 1 (root), BETTING 2 (root, round), RUNNING 4 (root, round, 2 bets).
    expect(tried).toBe((1 + 2 + 4) * PLANTED_NAMES.length * PLANTED_VALUES.length);
  });

  it('a BETTING or RUNNING round cannot borrow the fields of the CRASHED or SETTLED variants', () => {
    const base = STATE_SYNC_EXAMPLES.RUNNING;
    const crashed = STATE_SYNC_EXAMPLES.CRASHED.round;
    const settled = STATE_SYNC_EXAMPLES.SETTLED.round;
    for (const state of ['BETTING', 'RUNNING'] as const) {
      const candidates = [
        { ...crashed, state },
        { ...settled, state },
        { ...base.round, state, crashPoint: 250 },
        { ...base.round, state, seed: SEED_SHAPED },
        { ...base.round, state, voided: false },
        { ...base.round, state, crashPoint: null, seed: null },
      ];
      for (const round of candidates) {
        expect(parseServerMessage({ ...base, round }).ok, JSON.stringify(round)).toBe(false);
      }
    }
  });

  it('the state decides the variant: an unknown or missing state is refused, never guessed', () => {
    const base = STATE_SYNC_EXAMPLES.CRASHED;
    for (const state of ['running', 'ENDED', '', null, 3]) {
      expect(parseServerMessage({ ...base, round: { ...base.round, state } }).ok).toBe(false);
    }
    const { state: _state, ...withoutState } = base.round;
    expect(parseServerMessage({ ...base, round: withoutState }).ok).toBe(false);
  });

  it.fails('EC-38 — a RUNNING round with a bet already LOST (a status that only exists after the crash) should be refused', () => {
    const base = STATE_SYNC_EXAMPLES.RUNNING;
    const lost = { ...base.bets[0], status: 'LOST' };
    expect(parseServerMessage({ ...base, bets: [lost] }).ok).toBe(false);
  });
});

describe('messages that end a round or describe past rounds', () => {
  it('only four messages have a field for the crash point or the seed', () => {
    const carriers = SERVER_MESSAGE_CATALOG.filter((descriptor) =>
      walkSchema(descriptor.schema, descriptor.type).fieldNames.some((name) => name === 'crashPoint' || name === 'seed'),
    ).map((descriptor) => descriptor.type);
    expect(carriers.sort()).toEqual(['history.rounds', 'round.crashed', 'round.voided', 'state.sync']);
  });

  it.fails('EC-25 — every message with a crash-point field should be impossible to send while a round is running', () => {
    // `history.rounds` is sent right after `state.sync`, at ANY connection, so also in the middle
    // of a round (PROTOCOL.md §1, §6.8). Its schema has `crashPoint` and `seed`, and nothing in
    // it says which round an entry is about relative to the round in progress: that the current
    // round is never in the list is a run-time rule, written nowhere and unprovable here.
    const sentMidRound = SERVER_MESSAGE_CATALOG.filter(
      (descriptor) => WHEN[descriptor.type] === 'PAST_ROUNDS' || WHEN[descriptor.type] === 'BEFORE_END',
    );
    const carriers = sentMidRound.filter((descriptor) =>
      walkSchema(descriptor.schema, descriptor.type).fieldNames.some((name) => name === 'crashPoint' || name === 'seed'),
    );
    expect(carriers.map((descriptor) => descriptor.type)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Inside: what the engine and the bets service hand to each other and to the gateway
// ---------------------------------------------------------------------------

type InternalType = (typeof INTERNAL_MESSAGE_CATALOG)[number]['type'];

/** My reading of ARCHITECTURE §8.2: the two events emitted when the round is over. */
const REVEALING_INTERNAL: readonly InternalType[] = ['engine.round_crashed', 'engine.round_voided'];

/**
 * Field names of internal pre-crash messages that contain an "outcome word" and that I
 * reviewed. Each one is public or constant:
 * - `seedHash`: published when betting opens;
 * - `chainIndex`, `chainWatermark`: rank of the round's seed in consumption order. Worthless
 *   without the chain itself, which never leaves the engine (see gap EC-26 for `roundId`);
 * - `bettingDurationMs`, `crashedDurationMs`: configuration, the same for every round.
 */
const REVIEWED_INTERNAL_NAMES: readonly string[] = [
  'bettingDurationMs',
  'chainIndex',
  'chainWatermark',
  'crashedDurationMs',
  'seedHash',
];

describe('internal contracts: nothing emitted before the end of a round can carry the outcome', () => {
  const nonRevealing = INTERNAL_MESSAGE_CATALOG.filter((descriptor) => !REVEALING_INTERNAL.includes(descriptor.type));

  it('the catalogue flag `revealsOutcome` is true exactly for the two end-of-round events', () => {
    for (const descriptor of INTERNAL_MESSAGE_CATALOG) {
      expect(descriptor.revealsOutcome, descriptor.type).toBe(REVEALING_INTERNAL.includes(descriptor.type));
    }
    expect(nonRevealing).toHaveLength(13);
  });

  it('are strict objects only', () => {
    const findings = INTERNAL_MESSAGE_CATALOG.flatMap((descriptor) => walkSchema(descriptor.schema, descriptor.type).findings);
    expect(findings).toEqual([]);
  });

  it('only the reviewed names contain an outcome word', () => {
    const names = nonRevealing.flatMap((descriptor) => walkSchema(descriptor.schema, descriptor.type).fieldNames);
    const hits = [...new Set(names.filter((name) => outcomeWordsIn(name).length > 0))].sort();
    expect(hits).toEqual(REVIEWED_INTERNAL_NAMES);
  });

  it('the numeric fields of the engine events that precede the crash are the reviewed ones', () => {
    const engineBefore = nonRevealing.filter((descriptor) => descriptor.from === 'engine');
    const numeric = engineBefore.flatMap((descriptor) =>
      walkSchema(descriptor.schema, descriptor.type)
        .leaves.filter((leaf) => leaf.type === 'number' && !leaf.path.includes('/config/'))
        .map((leaf) => leaf.name),
    );
    expect([...new Set(numeric)].sort()).toEqual(
      [
        'chainIndex',
        'closesAtMs',
        'configVersion',
        'elapsedMs', // of a cashout already decided
        'emittedAtMs',
        'multiplierCents', // of a cashout already decided
        'openedAtMs',
        'registeredBetCount',
        'settledAtMs',
        'startedAtMs',
      ].sort(),
    );
  });

  it('refuse a planted outcome field at every depth of every example', () => {
    const examples: Readonly<Record<string, Json>> = {
      ...ENGINE_EVENT_EXAMPLES,
      ...BETS_EVENT_EXAMPLES,
      ...ENGINE_COMMAND_EXAMPLES,
    };
    let tried = 0;
    const accepted: string[] = [];
    for (const descriptor of nonRevealing) {
      const example = examples[descriptor.type];
      expect(example, descriptor.type).toBeDefined();
      expect(validate(descriptor.schema, example).ok, descriptor.type).toBe(true);
      const result = countPlants(example ?? null, (candidate) => validate(descriptor.schema, candidate).ok);
      tried += result.tried;
      // `chainIndex` is a legitimate field of `engine.round_opened`: planting skips existing names.
      accepted.push(...result.accepted);
    }
    expect(accepted).toEqual([]);
    expect(tried).toBeGreaterThan(13 * (PLANTED_NAMES.length - 1) * PLANTED_VALUES.length);
  });
});

describe('what the gateway reads: round snapshot, chain cursor, configuration, internal API', () => {
  it('the BETTING and RUNNING snapshots carry exactly the reviewed fields', () => {
    const leaves = describeLeaves(walkSchema(publicRoundSnapshotSchema, 'snapshot')).filter(
      (line) => line.includes('<BETTING>') || line.includes('<RUNNING>'),
    );
    expect(leaves).toEqual(
      [
        'snapshot<BETTING>/closesAtMs: number',
        'snapshot<BETTING>/configVersion: number',
        'snapshot<BETTING>/houseEdgeBps: number',
        'snapshot<BETTING>/maxMultiplierCents: number',
        'snapshot<BETTING>/openedAtMs: number',
        'snapshot<BETTING>/roundId: string',
        'snapshot<BETTING>/seedHash: string',
        'snapshot<BETTING>/state: literal',
        'snapshot<RUNNING>/closesAtMs: number',
        'snapshot<RUNNING>/configVersion: number',
        'snapshot<RUNNING>/houseEdgeBps: number',
        'snapshot<RUNNING>/maxMultiplierCents: number',
        'snapshot<RUNNING>/openedAtMs: number',
        'snapshot<RUNNING>/roundId: string',
        'snapshot<RUNNING>/seedHash: string',
        'snapshot<RUNNING>/startedAtMs: number',
        'snapshot<RUNNING>/state: literal',
      ].sort(),
    );
  });

  it('a BETTING or RUNNING snapshot refuses planted fields and the fields of the later variants', () => {
    let tried = 0;
    const accepted: string[] = [];
    for (const example of [ROUND_SNAPSHOT_EXAMPLES.BETTING, ROUND_SNAPSHOT_EXAMPLES.RUNNING]) {
      expect(validate(publicRoundSnapshotSchema, example).ok).toBe(true);
      const result = countPlants(example, (candidate) => validate(publicRoundSnapshotSchema, candidate).ok);
      tried += result.tried;
      accepted.push(...result.accepted);
      for (const later of [ROUND_SNAPSHOT_EXAMPLES.CRASHED, ROUND_SNAPSHOT_EXAMPLES.SETTLED]) {
        expect(validate(publicRoundSnapshotSchema, { ...later, state: example.state }).ok).toBe(false);
      }
    }
    expect(accepted).toEqual([]);
    expect(tried).toBe(2 * PLANTED_NAMES.length * PLANTED_VALUES.length);
  });

  it('the chain cursor, the configuration snapshot and the internal API have no field for the outcome', () => {
    const schemas: Readonly<Record<string, unknown>> = {
      chainCursor: chainCursorSchema,
      gameConfigSnapshot: gameConfigSnapshotSchema,
      placeBetRequest: placeBetRequestSchema,
      placeBetResponse: placeBetResponseSchema,
      cancelBetRequest: cancelBetRequestSchema,
      cancelBetResponse: cancelBetResponseSchema,
      playerStateRequest: playerStateRequestSchema,
      playerStateResponse: playerStateResponseSchema,
    };
    const hits = new Set<string>();
    for (const [label, schema] of Object.entries(schemas)) {
      const walk = walkSchema(schema, label);
      expect(walk.findings, label).toEqual([]);
      for (const name of walk.fieldNames) {
        if (outcomeWordsIn(name).length > 0) {
          hits.add(name);
        }
      }
    }
    // `outcome` is the discriminator of an API answer (`ACCEPTED` / `REJECTED`), a literal.
    expect([...hits].sort()).toEqual([
      'bettingDurationMs',
      'chainIndex',
      'chainWatermark',
      'crashedDurationMs',
      'outcome',
    ]);
    const outcomes = [placeBetResponseSchema, cancelBetResponseSchema].flatMap((schema) =>
      walkSchema(schema, 'response').leaves.filter((leaf) => leaf.name === 'outcome'),
    );
    expect(outcomes.every((leaf) => leaf.type === 'literal')).toBe(true);
  });

  it('the internal API and the chain cursor refuse planted fields at every depth', () => {
    const cases: readonly (readonly [unknown, Json])[] = [
      [chainCursorSchema, CHAIN_CURSOR_EXAMPLE],
      [placeBetResponseSchema, BETS_API_EXAMPLES.placeBetAccepted],
      [placeBetResponseSchema, BETS_API_EXAMPLES.placeBetRejected],
      [cancelBetResponseSchema, BETS_API_EXAMPLES.cancelBetAccepted],
      [cancelBetResponseSchema, BETS_API_EXAMPLES.cancelBetRejected],
      [playerStateResponseSchema, BETS_API_EXAMPLES.playerStateResponse],
    ];
    const accepted: string[] = [];
    for (const [schema, example] of cases) {
      const typed = schema as v.GenericSchema;
      expect(validate(typed, example).ok).toBe(true);
      accepted.push(...countPlants(example, (candidate) => validate(typed, candidate).ok).accepted);
    }
    expect(accepted).toEqual([]);
  });
});
