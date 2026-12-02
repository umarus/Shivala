import {
  BETS_API_EXAMPLES,
  BETS_EVENT_EXAMPLES,
  BETS_INTERNAL_API,
  CHAIN_CURSOR_EXAMPLE,
  ENGINE_COMMAND_EXAMPLES,
  ENGINE_EVENT_CURSOR_EXAMPLE,
  ENGINE_EVENT_EXAMPLES,
  GATEWAY_SESSION_SIGNAL_EXAMPLES,
  INTERNAL_MESSAGE_CATALOG,
  REDIS_KEYS,
  REDIS_PUBSUB_CHANNELS,
  REDIS_STREAMS,
  ROUND_SNAPSHOT_EXAMPLES,
  SECRET_KEEPING_ROUND_STATES,
  SERVER_MESSAGE_CATALOG,
  SERVER_MESSAGE_EXAMPLES,
  SESSION_HOLDER_EXAMPLE,
  SESSION_OWNER_KEY_PREFIX,
  STATE_SYNC_EXAMPLES,
  broadcastEnvelopeSchema,
  cancelBetRequestSchema,
  cancelBetResponseSchema,
  chainCursorSchema,
  drawParameterScheduleRequestSchema,
  drawParameterScheduleResponseSchema,
  engineEventCursorSchema,
  gameConfigSnapshotSchema,
  gatewaySessionSignalSchema,
  parseServerMessage,
  placeBetRequestSchema,
  placeBetResponseSchema,
  playerStateRequestSchema,
  playerStateResponseSchema,
  publicRoundSnapshotSchema,
  recentRoundsRequestSchema,
  recentRoundsResponseSchema,
  serverMessageSchema,
  sessionHolderSchema,
  sessionOwnerKey,
  validate,
  voidedRoundsRequestSchema,
  voidedRoundsResponseSchema,
} from '@shivala/protocol';
import * as protocol from '@shivala/protocol';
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
 *
 * J1-CS1 — second pass after the closing changes (protocol version 3, D-046, D-054 to D-062).
 * Every field, route and key ADDED since the first pass was examined before it entered a
 * reviewed list below; the verdict of that examination is written next to each addition and
 * summed up in docs/TEST-REPORT.md §5.6.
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
  // J2-S1 (protocol versions 4 to 6). `balance.updated` follows a credit or a rollback: it can
  // leave while the round of the bet is still RUNNING (credit of a cashout) or in BETTING
  // (rollback of a cancellation). The two `parameters.*` messages name no round at all.
  // `voided.rounds` lists rounds whose voiding is recorded, and is sent while another runs.
  'balance.updated': 'BEFORE_END',
  'parameters.announced': 'BEFORE_END',
  'parameters.schedule': 'BEFORE_END',
  'voided.rounds': 'PAST_ROUNDS',
};

/** The five keys bound by the notice (D-063), as the walker names the variants of a change. */
const NOTICE_KEYS = ['houseEdgeBps', 'maxBet', 'maxMultiplierCents', 'maxPayoutPerBet', 'maxRoundExposure'] as const;
/**
 * J2-S1 — leaves of one scheduled change, per key: a literal key, the value (an integer bounded
 * per key by the configuration schema) and two instants chosen by the operator at least 24 hours
 * apart. Nothing in a change names a round or is computed from a seed. Like every number, a
 * value that an insider could move per message is a possible covert channel; these come from
 * rows of `game_config` that the database refuses to rewrite, and a change is announced once.
 */
const changeLeaves = (prefix: string): readonly string[] =>
  NOTICE_KEYS.flatMap((key) => [
    `${prefix}<${key}>/announcedAtMs: number`,
    `${prefix}<${key}>/effectiveAtMs: number`,
    `${prefix}<${key}>/key: literal`,
    `${prefix}<${key}>/value: number`,
  ]);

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
  // J2-S1, protocol 4 — the balance after a credit or a rollback, with the bet it belongs to
  // (the eight fields of a bet of `state.sync`). A CASHED bet carries the multiplier of a
  // cashout ALREADY decided: same lower bound on the crash point as `bet.cashed`, nothing more
  // (run-time rule CASHOUT_AHEAD_OF_CURVE now reads it too). A REFUNDED bet says that its round
  // was voided, which `round.voided` said first (run-time rule OUTCOME_BEFORE_END). The balance
  // is the player's own. No field for a seed or a crash point.
  'balance.updated/balance: number',
  'balance.updated/bet/amount: number',
  'balance.updated/bet/autoCashout: number?',
  'balance.updated/bet/betId: string',
  'balance.updated/bet/multiplier: number?',
  'balance.updated/bet/payout: number?',
  'balance.updated/bet/roundId: string',
  'balance.updated/bet/slot: picklist',
  'balance.updated/bet/status: picklist',
  'balance.updated/cause: picklist',
  'balance.updated/type: literal',
  // J2-S1, protocol 4 to 6 — announcement and schedule of the five keys bound by the notice.
  ...changeLeaves('parameters.announced/change'),
  'parameters.announced/type: literal',
  ...changeLeaves('parameters.schedule/applied/[]'),
  ...changeLeaves('parameters.schedule/pending/[]'),
  'parameters.schedule/asOfMs: number',
  'parameters.schedule/current/houseEdgeBps: number',
  'parameters.schedule/current/maxMultiplierCents: number',
  // Protocol 5 — the three limits in force. Configuration values; `maxRoundExposure` is the
  // only place where a player reads the cap of a round (it is not in `publicConfig`).
  'parameters.schedule/currentLimits/maxBet: number',
  'parameters.schedule/currentLimits/maxPayoutPerBet: number',
  'parameters.schedule/currentLimits/maxRoundExposure: number',
  'parameters.schedule/noticeMs: literal',
  'parameters.schedule/type: literal',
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
  // J2-S1, protocol 4, D-071 — wall clock of the engine when the round entered BETTING. Fixed
  // once, before any bet; `closesAt - openedAtMs` is the betting duration of the configuration.
  // It dates the round against the schedule of the parameters. It could only tell something
  // about the draw if the engine delayed the opening according to the seed: a timing channel
  // no schema can exclude, measured on the real engine (J2-S1, run-time secrecy test).
  'round.betting/openedAtMs: number',
  // J1-CS1, D-046 — public part of the round's configuration. Four configuration values, fixed
  // before the draw, none computed from the seed. `growthRatePerMs` gives the multiplier at any
  // instant of the run, not the instant it stops. It is the only FLOAT a client receives
  // (positive and finite, nothing else): a value that varied per message could carry 52 bits
  // of anything, which no schema can exclude — run-time rule ROUND_PARAMETERS_CHANGED.
  'round.betting/publicConfig/growthRatePerMs: number',
  'round.betting/publicConfig/maxBet: number',
  'round.betting/publicConfig/maxPayoutPerBet: number',
  'round.betting/publicConfig/minBet: number',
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
  // J1-CS1, EC-27 — the player's own bets in the most recently ended round: same eight fields
  // as `bets`, no field for a seed or a crash point. The statuses `LOST` and `REFUNDED` say
  // that THEIR round is over, which is the purpose. Nothing in the schema ties an item to
  // another round than the one in progress (EC-38): a `LOST` bet of the running round can be
  // written here. Not a leak ahead of the crash (the bets service learns a loss from the crash
  // itself), and watched at run time (rule OUTCOME_BEFORE_END).
  'state.sync/previousRoundBets/[]/amount: number',
  'state.sync/previousRoundBets/[]/autoCashout: number?',
  'state.sync/previousRoundBets/[]/betId: string',
  'state.sync/previousRoundBets/[]/multiplier: number?',
  'state.sync/previousRoundBets/[]/payout: number?',
  'state.sync/previousRoundBets/[]/roundId: string',
  'state.sync/previousRoundBets/[]/slot: picklist',
  'state.sync/previousRoundBets/[]/status: picklist',
  'state.sync/protocolVersion: number',
  'state.sync/round<BETTING>/closesAt: number',
  'state.sync/round<BETTING>/houseEdgeBps: number',
  'state.sync/round<BETTING>/maxMultiplierCents: number',
  'state.sync/round<BETTING>/openedAtMs: number',
  'state.sync/round<BETTING>/publicConfig/growthRatePerMs: number',
  'state.sync/round<BETTING>/publicConfig/maxBet: number',
  'state.sync/round<BETTING>/publicConfig/maxPayoutPerBet: number',
  'state.sync/round<BETTING>/publicConfig/minBet: number',
  'state.sync/round<BETTING>/roundId: string',
  'state.sync/round<BETTING>/seedHash: string',
  'state.sync/round<BETTING>/state: literal',
  'state.sync/round<RUNNING>/houseEdgeBps: number',
  'state.sync/round<RUNNING>/maxMultiplierCents: number',
  'state.sync/round<RUNNING>/openedAtMs: number',
  'state.sync/round<RUNNING>/publicConfig/growthRatePerMs: number',
  'state.sync/round<RUNNING>/publicConfig/maxBet: number',
  'state.sync/round<RUNNING>/publicConfig/maxPayoutPerBet: number',
  'state.sync/round<RUNNING>/publicConfig/minBet: number',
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
        'announcedAtMs', // J2-S1: of a parameter change, instant of its insertion
        'asOfMs', // J2-S1: instant at which a schedule was read
        'autoCashout', // target chosen by a player
        'balance',
        'closesAt', // end of BETTING: fixed duration, same for every round
        'effectiveAtMs', // J2-S1: of a parameter change, at least 24 hours after its announcement
        'growthRatePerMs', // D-046: slope of the curve, configuration; a float (see the reviewed list)
        'houseEdgeBps', // D-039
        'maxBet', // D-046: configuration
        'maxMultiplierCents', // D-039
        'maxPayoutPerBet', // D-046: configuration
        'minBet', // D-046: configuration
        'maxRoundExposure', // J2-S1, protocol 5: configuration (currentLimits)
        'multiplier', // of a cashout already decided
        'openedAtMs', // J2-S1, D-071: entry into BETTING (see the reviewed list)
        'payout',
        'protocolVersion',
        'serverTime',
        'startedAt',
        'value', // J2-S1: of a parameter change, bounded per key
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

  it('EC-26, the fact — every identifier field of the pre-crash messages accepts a seed-shaped value; the schemas were left as they are (D-062)', () => {
    // D-062 answers by a rule of fabrication ("an identifier made by the engine never derives
    // from the seed; the next round does not exist before the reveal"), not by a format. A
    // schema cannot show that rule: it is checked on what a real server sends.
    const strings = leaves.filter((leaf) => leaf.type === 'string' && leaf.name !== 'seedHash');
    const accepting = strings.filter((leaf) => v.safeParse(leaf.schema as v.GenericSchema, SEED_SHAPED).success);
    expect([...new Set(accepting.map((leaf) => leaf.name))].sort()).toEqual(['betId', 'requestId', 'roundId']);
    expect(accepting).toHaveLength(strings.length - strings.filter((leaf) => leaf.name === 'player').length);
  });

  // DONE by execution (J2-S1): tests/src/integration/secrecy.integration.test.ts.
  // Was the todo: "EC-26 — J2-S1: on a real engine, no identifier and no string of any message equals or contains the seed of a round still open (rule SEED_SEEN_BEFORE_R…"

  it('the public configuration published with a round is the four reviewed keys and refuses every other key of the configuration', () => {
    const base = SERVER_MESSAGE_EXAMPLES['round.betting'];
    expect(Object.keys(base.publicConfig).sort()).toEqual(['growthRatePerMs', 'maxBet', 'maxPayoutPerBet', 'minBet']);
    for (const internalKey of ['maxRoundExposure', 'requestsPerSecondLimit', 'betIntakeGuardMs', 'bettingDurationMs', 'crashedDurationMs', 'engineFailoverMaxMs', 'houseEdgeBps']) {
      expect(parseServerMessage({ ...base, publicConfig: { ...base.publicConfig, [internalKey]: 1 } }).ok, internalKey).toBe(false);
    }
    for (const key of Object.keys(base.publicConfig)) {
      const { [key as keyof typeof base.publicConfig]: _removed, ...rest } = base.publicConfig;
      expect(parseServerMessage({ ...base, publicConfig: rest }).ok, `${key} omitted`).toBe(false);
      expect(parseServerMessage({ ...base, publicConfig: { ...base.publicConfig, [key]: null } }).ok, `${key} null`).toBe(false);
    }
    for (const growthRatePerMs of [0, -0.00006, Number.NaN, Infinity, '0.00006']) {
      expect(parseServerMessage({ ...base, publicConfig: { ...base.publicConfig, growthRatePerMs } }).ok).toBe(false);
    }
  });

  it('EC-48, closed (protocol 4) — the public configuration of a round is refused when it contradicts itself', () => {
    // `roundPublicConfigSchema` now carries the two checks of the complete configuration.
    const base = SERVER_MESSAGE_EXAMPLES['round.betting'];
    const upsideDown = { ...base.publicConfig, minBet: 500, maxBet: 100, maxPayoutPerBet: 1 };
    expect(parseServerMessage({ ...base, publicConfig: upsideDown }).ok).toBe(false);
    expect(parseServerMessage({ ...base, publicConfig: { ...base.publicConfig, minBet: base.publicConfig.maxBet + 1 } }).ok).toBe(false);
    expect(parseServerMessage({ ...base, publicConfig: { ...base.publicConfig, maxPayoutPerBet: base.publicConfig.maxBet - 1 } }).ok).toBe(false);
    // Same refusal in the two pre-crash variants of state.sync.
    for (const example of [STATE_SYNC_EXAMPLES.BETTING, STATE_SYNC_EXAMPLES.RUNNING]) {
      expect(parseServerMessage({ ...example, round: { ...example.round, publicConfig: upsideDown } }).ok).toBe(false);
    }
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
    // Every object of every example was visited: counted independently on the JSON text.
    // 16 messages; 24 objects (J2-S1: `bet` of balance.updated, `change`, `current`,
    // `currentLimits` and each change of the two parameters messages, `publicConfig`).
    const objects = SERVER_MESSAGE_CATALOG.filter((descriptor) => WHEN[descriptor.type] === 'BEFORE_END')
      .map((descriptor) => JSON.stringify(SERVER_MESSAGE_EXAMPLES[descriptor.type]).split('{').length - 1)
      .reduce((sum, count) => sum + count, 0);
    expect(objects).toBeGreaterThanOrEqual(24);
    expect(tried).toBe(objects * PLANTED_NAMES.length * PLANTED_VALUES.length);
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
  const midRound = [
    STATE_SYNC_EXAMPLES.NO_ROUND,
    STATE_SYNC_EXAMPLES.BETTING,
    STATE_SYNC_EXAMPLES.RUNNING,
    // J1-CS1: a round in BETTING with a bet of the previous round in `previousRoundBets`.
    STATE_SYNC_EXAMPLES.AFTER_CASHOUT,
  ] as const;

  it('the examples of the four pre-crash situations are valid and carry neither crash point nor seed', () => {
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
    // Objects per example: NO_ROUND 1 (root); BETTING 3 (root, round, publicConfig); RUNNING 5
    // (the same and 2 bets); AFTER_CASHOUT 4 (root, round, publicConfig, 1 previous bet).
    expect(tried).toBe((1 + 3 + 5 + 4) * PLANTED_NAMES.length * PLANTED_VALUES.length);
  });

  it('a bet of `previousRoundBets` has the eight fields of a bet of `bets`, and no other', () => {
    const example = STATE_SYNC_EXAMPLES.AFTER_CASHOUT;
    const previous = example.previousRoundBets[0] ?? STATE_SYNC_EXAMPLES.RUNNING.bets[0];
    expect(example.previousRoundBets).toHaveLength(1);
    expect(Object.keys(previous).sort()).toEqual(Object.keys(STATE_SYNC_EXAMPLES.RUNNING.bets[0]).sort());
    for (const [name, value] of [['crashPoint', 250], ['seed', SEED_SHAPED], ['roundCrashPoint', 250], ['roundSeed', SEED_SHAPED]] as const) {
      expect(parseServerMessage({ ...example, previousRoundBets: [{ ...previous, [name]: value }] }).ok, name).toBe(false);
    }
    // The list is mandatory: a server cannot omit it, a client never has to guess.
    const { previousRoundBets: _omitted, ...without } = example;
    expect(parseServerMessage(without).ok).toBe(false);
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

  it('EC-38, closed (protocol 4) — a RUNNING or BETTING round with a bet in a status that only exists after the end is refused', () => {
    const base = STATE_SYNC_EXAMPLES.RUNNING;
    for (const status of ['LOST', 'REFUNDED']) {
      expect(parseServerMessage({ ...base, bets: [{ ...base.bets[0], status }] }).ok, status).toBe(false);
    }
    const betting = STATE_SYNC_EXAMPLES.BETTING;
    const cashed = { ...base.bets[0], roundId: betting.round.roundId, status: 'CASHED', multiplier: 150, payout: 1_500 };
    for (const bet of [cashed, { ...cashed, status: 'LOST', multiplier: null, payout: null }, { ...cashed, status: 'REFUNDED', multiplier: null, payout: null }]) {
      expect(parseServerMessage({ ...betting, bets: [bet] }).ok, bet.status).toBe(false);
    }
    // Sanity: the same bet, ACTIVE, is accepted in the BETTING round.
    expect(parseServerMessage({ ...betting, bets: [{ ...cashed, status: 'ACTIVE', multiplier: null, payout: null }] }).ok).toBe(true);
  });

  it('EC-38, the facts after protocol version 4: what was closed in version 3, and the three holes of `previousRoundBets` now closed', () => {
    const base = STATE_SYNC_EXAMPLES.RUNNING;
    const [bet] = base.bets;
    // Closed: a cashout without its payout, a payout without a cashout, a CANCELLED bet.
    expect(parseServerMessage({ ...base, bets: [{ ...bet, status: 'CASHED' }] }).ok).toBe(false);
    expect(parseServerMessage({ ...base, bets: [{ ...bet, multiplier: 150, payout: 1_500 }] }).ok).toBe(false);
    expect(parseServerMessage({ ...base, bets: [{ ...bet, status: 'CANCELLED' }] }).ok).toBe(false);
    // Accepted in version 3, refused since version 4: a bet of another round in `bets`, a bet
    // of the round in progress in `previousRoundBets`, the same bet in both lists.
    expect(parseServerMessage({ ...base, bets: [{ ...bet, roundId: 'r-other' }] }).ok).toBe(false);
    expect(parseServerMessage({ ...base, bets: [], previousRoundBets: [{ ...bet, status: 'LOST' }] }).ok).toBe(false);
    expect(parseServerMessage({ ...base, bets: [bet], previousRoundBets: [bet] }).ok).toBe(false);
    // What a schema still cannot see: a LOST bet attributed to ANOTHER round identifier than the
    // one in progress is valid, whatever that other round really is (run-time rule
    // OUTCOME_BEFORE_END, which follows the round the bet names).
    expect(parseServerMessage({ ...base, bets: [], previousRoundBets: [{ ...bet, roundId: 'r-other', status: 'LOST' }] }).ok).toBe(true);
  });
});

describe('messages that end a round or describe past rounds', () => {
  it('only five messages have a field for the crash point or the seed (J2-S1: voided.rounds, protocol 4)', () => {
    const carriers = SERVER_MESSAGE_CATALOG.filter((descriptor) =>
      walkSchema(descriptor.schema, descriptor.type).fieldNames.some((name) => name === 'crashPoint' || name === 'seed'),
    ).map((descriptor) => descriptor.type);
    expect(carriers.sort()).toEqual(['history.rounds', 'round.crashed', 'round.voided', 'state.sync', 'voided.rounds']);
  });

  it('J2-S1 — voided.rounds, sent while a round may be running, names that round and is refused when it lists it (same guard as EC-25)', () => {
    // Examined before entering the lists: an entry carries the seed and the crash point of a
    // round whose voiding is RECORDED; a voided round reveals its own seed only, and the chain
    // goes backwards (seed of round n = SHA-256 of the seed of round n+1), so a revealed seed
    // says nothing of a round to come. The entry has no field naming another round.
    const example = SERVER_MESSAGE_EXAMPLES['voided.rounds'];
    const [entry] = example.rounds;
    expect(parseServerMessage(example).ok).toBe(true);
    const { openRoundId: _omitted, ...without } = example;
    expect(parseServerMessage(without).ok).toBe(false);
    if (entry === undefined) {
      throw new Error('the example of voided.rounds lists no round');
    }
    expect(parseServerMessage({ ...example, openRoundId: entry.roundId }).ok).toBe(false);
    expect(parseServerMessage({ ...example, rounds: [entry, entry] }).ok).toBe(false);
    for (const planted of ['nextSeed', 'nextSeedHash', 'nextRoundId', 'currentSeed', 'state']) {
      expect(parseServerMessage({ ...example, rounds: [{ ...entry, [planted]: SEED_SHAPED }] }).ok, planted).toBe(false);
    }
  });

  it('EC-25 — history.rounds, sent while a round may be running, must name that round and is refused when it lists it', () => {
    const example = SERVER_MESSAGE_EXAMPLES['history.rounds'];
    const [entry] = example.rounds;
    expect(parseServerMessage(example).ok).toBe(true);
    // `openRoundId` is mandatory (`null` when no round is open): it cannot be left out.
    const { openRoundId: _omitted, ...without } = example;
    expect(parseServerMessage(without).ok).toBe(false);
    expect(parseServerMessage({ ...example, openRoundId: null }).ok).toBe(true);
    // The round named as open is in the list: refused, wherever it is in the list.
    if (entry === undefined) {
      throw new Error('the example of history.rounds lists no round');
    }
    // Protocol 6: entries are listed by strictly decreasing chainIndex.
    const other = { ...entry, roundId: 'r-000001', chainIndex: entry.chainIndex - 1 };
    for (const rounds of [[entry], [entry, other]]) {
      expect(parseServerMessage({ ...example, openRoundId: entry.roundId, rounds }).ok).toBe(false);
      expect(parseServerMessage({ ...example, openRoundId: other.roundId, rounds }).ok).toBe(rounds.length === 1);
    }
    // A round listed twice: refused.
    expect(parseServerMessage({ ...example, rounds: [entry, entry] }).ok).toBe(false);
    expect(parseServerMessage({ ...example, rounds: [entry, other] }).ok).toBe(true);
    // J2-S1, protocol 6 (EC-47): out of order, or two rounds at the same rank: refused.
    expect(parseServerMessage({ ...example, rounds: [other, entry] }).ok).toBe(false);
    expect(parseServerMessage({ ...example, rounds: [entry, { ...other, chainIndex: entry.chainIndex }] }).ok).toBe(false);
    // Same refusal through the broadcast envelope (the path of every pushed message).
    const envelope = broadcastEnvelopeSchema(serverMessageSchema);
    const leaking = { ...example, openRoundId: entry.roundId, rounds: [entry] };
    expect(validate(envelope, { audience: { kind: 'ALL' }, message: leaking }).ok).toBe(false);
  });

  it('EC-25, what stays out of reach of a schema: a sender that states another open round passes; the client and the monitor compare with state.sync', () => {
    const example = SERVER_MESSAGE_EXAMPLES['history.rounds'];
    const [entry] = example.rounds;
    // The schema believes `openRoundId`. Run-time rule OPEN_ROUND_MISSTATED (secrecy-monitor.ts).
    expect(parseServerMessage({ ...example, openRoundId: null, rounds: [entry] }).ok).toBe(true);
  });

  it.todo('EC-25 — J3-S2: a client that connects at every instant of a round never receives that round in history.rounds, and openRoundId always equals the open round of its state.sync');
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
        // J1-CS1, D-059 — counter incremented at each takeover of the active lock. Says which
        // engine wrote the event; an integer >= 1 with no upper bound, like every counter here.
        'engineEpoch',
        'multiplierCents', // of a cashout already decided
        'openedAtMs',
        'registeredBetCount',
        // J1-CS1, D-058 — position of the event in the stream, contiguous from 1. It counts
        // what was already written; it is fixed when the event is appended, not before.
        'seq',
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
        // J1-CS1, D-046: same four values as `round.betting.publicConfig`.
        'snapshot<BETTING>/publicConfig/growthRatePerMs: number',
        'snapshot<BETTING>/publicConfig/maxBet: number',
        'snapshot<BETTING>/publicConfig/maxPayoutPerBet: number',
        'snapshot<BETTING>/publicConfig/minBet: number',
        'snapshot<BETTING>/roundId: string',
        'snapshot<BETTING>/seedHash: string',
        'snapshot<BETTING>/state: literal',
        'snapshot<RUNNING>/closesAtMs: number',
        'snapshot<RUNNING>/configVersion: number',
        'snapshot<RUNNING>/houseEdgeBps: number',
        'snapshot<RUNNING>/maxMultiplierCents: number',
        'snapshot<RUNNING>/openedAtMs: number',
        'snapshot<RUNNING>/publicConfig/growthRatePerMs: number',
        'snapshot<RUNNING>/publicConfig/maxBet: number',
        'snapshot<RUNNING>/publicConfig/maxPayoutPerBet: number',
        'snapshot<RUNNING>/publicConfig/minBet: number',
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
    // Two examples, two objects each (the snapshot and its `publicConfig`).
    expect(tried).toBe(4 * PLANTED_NAMES.length * PLANTED_VALUES.length);
  });

  it('the chain cursor, the event cursor, the configuration snapshot and the routes that carry no outcome have no field for it', () => {
    const schemas: Readonly<Record<string, unknown>> = {
      chainCursor: chainCursorSchema,
      // J1-CS1, D-058: two counters (epoch, last `seq`), nothing else.
      engineEventCursor: engineEventCursorSchema,
      gameConfigSnapshot: gameConfigSnapshotSchema,
      // J1-CS1: requests of the two routes that DO carry outcomes (see below), and both sides
      // of the schedule of the draw parameters (D-055): values and instants, no seed.
      recentRoundsRequest: recentRoundsRequestSchema,
      voidedRoundsRequest: voidedRoundsRequestSchema,
      drawParameterScheduleRequest: drawParameterScheduleRequestSchema,
      drawParameterScheduleResponse: drawParameterScheduleResponseSchema,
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
    // `beforeChainIndex` (J1-CS1) is the page cursor of the voided-rounds log: a rank chosen by
    // the caller among ranks already public.
    expect([...hits].sort()).toEqual([
      'beforeChainIndex',
      'bettingDurationMs',
      'chainIndex',
      'chainWatermark',
      'crashedDurationMs',
      'outcome',
    ]);
    expect(walkSchema(engineEventCursorSchema, 'cursor').fieldNames).toEqual(['engineEpoch', 'lastSeq']);
    expect(walkSchema(drawParameterScheduleResponseSchema, 'schedule').fieldNames).toEqual(
      // J2-S1, D-063 and protocol 5: the three limits in force (`currentLimits`).
      [
        'announcedAtMs',
        'asOfMs',
        'changes',
        'current',
        'currentLimits',
        'effectiveAtMs',
        'houseEdgeBps',
        'key',
        'maxBet',
        'maxMultiplierCents',
        'maxPayoutPerBet',
        'maxRoundExposure',
        'value',
      ].sort(),
    );
    const outcomes = [placeBetResponseSchema, cancelBetResponseSchema].flatMap((schema) =>
      walkSchema(schema, 'response').leaves.filter((leaf) => leaf.name === 'outcome'),
    );
    expect(outcomes.every((leaf) => leaf.type === 'literal')).toBe(true);
  });

  it('the internal API and the chain cursor refuse planted fields at every depth', () => {
    const cases: readonly (readonly [unknown, Json])[] = [
      [chainCursorSchema, CHAIN_CURSOR_EXAMPLE],
      [engineEventCursorSchema, ENGINE_EVENT_CURSOR_EXAMPLE],
      [recentRoundsRequestSchema, BETS_API_EXAMPLES.recentRoundsRequest],
      [voidedRoundsRequestSchema, BETS_API_EXAMPLES.voidedRoundsRequest],
      [drawParameterScheduleRequestSchema, BETS_API_EXAMPLES.drawParameterScheduleRequest],
      [drawParameterScheduleResponseSchema, BETS_API_EXAMPLES.drawParameterScheduleResponse],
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

  // --- J1-CS1: routes, keys and channels added since the first pass ---

  it('the internal API has six reviewed routes; two of them carry seeds and crash points, by design', () => {
    /**
     * REVIEWED LIST. `true`: the answer of the route has a field for a seed or a crash point.
     * A route added to the API fails this test until it has been examined.
     */
    const REVIEWED_ROUTES: Readonly<Record<string, boolean>> = {
      placeBet: false,
      cancelBet: false,
      playerState: false,
      // D-047: rounds whose crash or voiding is recorded.
      recentRounds: true,
      // D-056: rounds whose voiding is recorded.
      voidedRounds: true,
      // D-055: values and instants.
      drawParameterSchedule: false,
    };
    expect(Object.keys(BETS_INTERNAL_API).sort()).toEqual(Object.keys(REVIEWED_ROUTES).sort());
    const responses: Readonly<Record<string, unknown>> = {
      placeBet: placeBetResponseSchema,
      cancelBet: cancelBetResponseSchema,
      playerState: playerStateResponseSchema,
      recentRounds: recentRoundsResponseSchema,
      voidedRounds: voidedRoundsResponseSchema,
      drawParameterSchedule: drawParameterScheduleResponseSchema,
    };
    for (const [route, carries] of Object.entries(REVIEWED_ROUTES)) {
      const names = walkSchema(responses[route], route).fieldNames;
      expect(names.some((name) => name === 'seed' || name === 'crashPointCents'), route).toBe(carries);
      expect(walkSchema(responses[route], route).findings, route).toEqual([]);
    }
    for (const route of Object.values(BETS_INTERNAL_API)) {
      expect(route.method).toBe('POST');
      expect(route.path.startsWith('/internal/v1/')).toBe(true);
    }
  });

  it('the two routes that carry outcomes have exactly the reviewed fields', () => {
    expect(describeLeaves(walkSchema(recentRoundsResponseSchema, 'recent'))).toEqual(
      [
        // J2-S1, D-071 — rank of the seed and opening instant of an ARCHIVED round. Both exist
        // only in an archive row, written at the crash or the voiding; the rank of the round in
        // progress is already in `engine.round_opened` and says nothing without the chain.
        'recent/rounds/[]/chainIndex: number',
        'recent/rounds/[]/crashPointCents: number',
        'recent/rounds/[]/houseEdgeBps: number',
        'recent/rounds/[]/maxMultiplierCents: number',
        'recent/rounds/[]/openedAtMs: number',
        'recent/rounds/[]/roundId: string',
        'recent/rounds/[]/seed: string',
        'recent/rounds/[]/seedHash: string',
        'recent/rounds/[]/voided: boolean',
      ].sort(),
    );
    expect(describeLeaves(walkSchema(voidedRoundsResponseSchema, 'voided'))).toEqual(
      [
        'voided/rounds/[]/chainIndex: number',
        'voided/rounds/[]/crashPointCents: number',
        'voided/rounds/[]/houseEdgeBps: number',
        'voided/rounds/[]/maxMultiplierCents: number',
        'voided/rounds/[]/reason: picklist',
        'voided/rounds/[]/roundId: string',
        'voided/rounds/[]/seed: string',
        'voided/rounds/[]/seedHash: string',
        'voided/rounds/[]/voidedAtMs: number',
        'voided/rounds/[]/voidedInState: picklist',
        'voided/totals/roundsRecorded: number',
        'voided/totals/roundsVoided: number',
      ].sort(),
    );
  });

  it('voidedRounds: an entry describes a round that is over — voided from BETTING or RUNNING, with its instant — and nothing about another round', () => {
    const entry = BETS_API_EXAMPLES.voidedRoundsResponse.rounds[0];
    const accepts = (candidate: unknown): boolean => validate(voidedRoundsResponseSchema, { ...BETS_API_EXAMPLES.voidedRoundsResponse, rounds: [candidate] }).ok;
    expect(accepts(entry)).toBe(true);
    // No way to describe a round that is not voided yet: the voiding instant, its state and its
    // reason are mandatory, and no field names a following or a current round.
    for (const field of ['voidedAtMs', 'voidedInState', 'reason']) {
      expect(accepts({ ...entry, [field]: null }), field).toBe(false);
    }
    for (const planted of ['nextSeed', 'nextSeedHash', 'nextRoundId', 'currentRoundId', 'currentSeed', 'previousSeed', 'state']) {
      expect(accepts({ ...entry, [planted]: SEED_SHAPED }), planted).toBe(false);
    }
    const result = countPlants(BETS_API_EXAMPLES.voidedRoundsResponse, (candidate) => validate(voidedRoundsResponseSchema, candidate).ok);
    expect(result.accepted).toEqual([]);
    // `chainIndex` is a legitimate field of an entry: planting skips it there.
    expect(result.tried).toBeGreaterThan(2 * (PLANTED_NAMES.length - 1) * PLANTED_VALUES.length);
  });

  it('FACT — neither route can show, by its schema, that the round in progress is absent: the answers do not name it', () => {
    // `history.rounds` got `openRoundId` for that (EC-25). The internal answers have nothing of
    // the kind: the guarantee is that the bets service holds no crash point before
    // `engine.round_crashed` / `engine.round_voided` (ARCHITECTURE §8.7). True by construction
    // of the services, to be observed on real ones (J2-S1, J3-S2).
    for (const schema of [recentRoundsResponseSchema, voidedRoundsResponseSchema]) {
      const names = walkSchema(schema, 'answer').fieldNames;
      // J2-S1: `openedAtMs` dates an archived round, it does not name the round in progress;
      // the pattern looks for a field that would NAME a round (`openRoundId`, `currentRound`…).
      expect(names.filter((name) => /^open(?!edAtMs$)|current|inProgress/i.test(name))).toEqual([]);
    }
  });

  it('Redis: seven keys, one family of per-player keys, three streams and two channels, each reviewed for what it may hold', () => {
    /**
     * REVIEWED LIST. A key added to the contract fails this test until it has been examined.
     * None of them may hold the seed chain, a seed to come, or the crash point of a round that
     * is not over: `roundSnapshot` is the only one with fields for a seed and a crash point,
     * in its CRASHED and SETTLED variants only (checked above).
     *
     * J3-S0 (2026-12-02), after D-091 and D-092 — two keys, one channel, and one family of keys
     * this list could not see by itself (`shivala:session:owner:<player>` is not in REDIS_KEYS).
     * - `engineActiveLock` is written BY THE ENGINE, the one process that holds the seed chain,
     *   and THE CONTRACT GIVES ITS VALUE NO SCHEMA ("an opaque identifier, nothing else"): what
     *   it holds is a property of the engine, not of the contract. Verified by execution, not
     *   here: takeover.exclusive.integration.test.ts reads the key during takeovers and scans it for the
     *   seed and the crash point of the rounds in progress.
     * - the three session names are written by the GATEWAYS, which never hold a seed before it
     *   is public: they cannot leak what their writer does not have. Their payload has a strict
     *   schema (next test).
     */
    const REVIEWED_KEYS: Readonly<Record<keyof typeof REDIS_KEYS, string>> = {
      roundSnapshot: 'PublicRoundSnapshot — per-state variants, outcome only once crashed or settled',
      gameConfig: 'GameConfigSnapshot — configuration and chain watermark (a rank)',
      chainCursor: 'ChainCursor — rank of the last seed used, round identifier, instant',
      engineEpoch: 'integer counter (D-059) — J1-CS1',
      engineEventCursor: 'EngineEventCursor: two counters (D-058) — J1-CS1',
      engineActiveLock: 'identifier of the engine process that holds the lock, NO SCHEMA (D-091) — J3-S0, checked at run time',
      sessionGeneration: 'integer counter of accepted connections, every player together (D-092) — J3-S0',
    };
    expect(Object.keys(REDIS_KEYS).sort()).toEqual(Object.keys(REVIEWED_KEYS).sort());
    expect(Object.keys(REDIS_STREAMS).sort()).toEqual(['betsEvents', 'engineCommands', 'engineEvents']);
    expect(Object.keys(REDIS_PUBSUB_CHANNELS).sort()).toEqual(['broadcast', 'sessions']);
    // No name suggests a stored secret, and every name is under the game's own prefix.
    const names = [
      ...Object.values(REDIS_KEYS),
      ...Object.values(REDIS_STREAMS),
      ...Object.values(REDIS_PUBSUB_CHANNELS),
      SESSION_OWNER_KEY_PREFIX,
      sessionOwnerKey('p-1'),
    ];
    expect(names.filter((name) => /seed|secret|crash|hmac|salt|token/i.test(name))).toEqual([]);
    expect(names.every((name) => name.startsWith('shivala:'))).toBe(true);
    expect(new Set(names).size).toBe(names.length);
    // The family of per-player keys shares no name with a fixed key, and no fixed key is in it.
    expect(Object.values(REDIS_KEYS).filter((name) => name.startsWith(SESSION_OWNER_KEY_PREFIX))).toEqual([]);
    // The whole key space of the contract is the fixed keys plus that ONE family: a second
    // exported key builder or prefix fails here until it is reviewed.
    const looseNames = Object.entries(protocol).filter(([, value]) => typeof value === 'string' && value.startsWith('shivala:')).map(([name]) => name);
    const keyBuilders = Object.entries(protocol).filter(([name, value]) => typeof value === 'function' && /Key$/.test(name) && !/^is[A-Z]/.test(name)).map(([name]) => name);
    expect(looseNames).toEqual(['SESSION_OWNER_KEY_PREFIX']);
    expect(keyBuilders).toEqual(['sessionOwnerKey']);
  });

  it('J3-S0 — session holder and session signal (D-092): strict, no free field, and no field named after an outcome or a token', () => {
    for (const [name, schema] of [['holder', sessionHolderSchema], ['signal', gatewaySessionSignalSchema]] as const) {
      const walk = walkSchema(schema, name);
      expect(walk.findings, name).toEqual([]);
      expect(walk.fieldNames.flatMap((field) => outcomeWordsIn(field)), name).toEqual([]);
      expect(walk.fieldNames.filter((field) => /token|jwt|secret|session(?!$)|auth|ip|address|agent/i.test(field)), name).toEqual([]);
    }
    expect(walkSchema(sessionHolderSchema, 'holder').fieldNames).toEqual(['connectionId', 'gatewayId', 'generation', 'openedAtMs', 'playerId']);
    expect(walkSchema(gatewaySessionSignalSchema, 'signal').fieldNames).toEqual(['connectionId', 'gatewayId', 'generation', 'openedAtMs', 'playerId', 'type']);
    // Black box: a forbidden field planted anywhere is refused, in the holder and in the signal.
    const holder = countPlants(SESSION_HOLDER_EXAMPLE, (candidate) => validate(sessionHolderSchema, candidate).ok);
    const signal = countPlants(GATEWAY_SESSION_SIGNAL_EXAMPLES['gateway.session_opened'], (candidate) => validate(gatewaySessionSignalSchema, candidate).ok);
    expect(holder.accepted).toEqual([]);
    expect(signal.accepted).toEqual([]);
    expect(holder.tried + signal.tried).toBeGreaterThan(2 * (PLANTED_NAMES.length - 1));
    // FACT, and the limit of this review: `gatewayId` and `connectionId` are 1 to 64 characters
    // among A-Z a-z 0-9 _ -. A session token of that alphabet, or 64 hexadecimal characters,
    // FITS. The schema cannot tell an identifier from a secret; "nothing derived from the
    // session token is written to Redis" (D-092) is a rule for the gateway, to be observed on
    // a real one (J3-S2), like the seed-shaped value that the two identifiers accept here.
    expect(validate(sessionHolderSchema, { ...SESSION_HOLDER_EXAMPLE, connectionId: SEED_SHAPED }).ok).toBe(true);
    expect(validate(sessionHolderSchema, { ...SESSION_HOLDER_EXAMPLE, gatewayId: SEED_SHAPED }).ok).toBe(true);
  });

  // DONE by execution (J2-S1): tests/src/integration/secrecy.integration.test.ts for the engine and the bets service; the gateway is J3-S2.
  // Was the todo: "J2-S1 / J3-S2 — on a real Redis, a scan of every key and stream entry during BETTING and RUNNING finds neither the seed nor the crash point of the rou…"
});
