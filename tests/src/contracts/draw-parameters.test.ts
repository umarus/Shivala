import { createHash } from 'node:crypto';

import {
  ENGINE_EVENT_EXAMPLES,
  INTERNAL_MESSAGE_CATALOG,
  MAX_HOUSE_EDGE_BPS,
  ROUND_SNAPSHOT_EXAMPLES,
  SERVER_MESSAGE_CATALOG,
  SERVER_MESSAGE_EXAMPLES,
  STATE_SYNC_EXAMPLES,
  TEST_GAME_CONFIG,
  historyRoundSchema,
  parseServerMessage,
  publicRoundSnapshotSchema,
  roundDrawParametersSchema,
  validate,
} from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { basisPointsToHouseEdge, fairness } from '../fairness/fairness-adapter.js';
import { referenceCrashPointCents } from '../fairness/reference.js';
import { walkSchema } from './schema-walk.js';

/**
 * J1-S2, fourth point: product decision D-039. The house edge and the maximum multiplier of a
 * round are published with it, as integers (`houseEdgeBps`, `maxMultiplierCents`), in
 * `round.betting`, in `state.sync`, in the history, and in the internal state the gateway reads.
 *
 * The last block answers the other half of the question: does the contract GUARANTEE that the
 * published value is the one used for the draw? It does not, and cannot; what it gives is a
 * check any player can do after the reveal.
 */

type Json = Readonly<Record<string, unknown>>;

/** Values the two parameters must never take (floats, strings, old units, out of range). */
const BAD_EDGES: readonly unknown[] = [0.03, 300.5, '300', null, -1, MAX_HOUSE_EDGE_BPS + 1, 10_000, Number.NaN, Infinity];
const BAD_CAPS: readonly unknown[] = [1000.5, '100000', null, 0, 99, 100, -100_000, Number.MAX_SAFE_INTEGER + 1, Number.NaN];

/** `accepts(example)` holds, and fails as soon as one of the two parameters is missing or wrong. */
function expectIntegerParameters(label: string, accepts: (candidate: unknown) => boolean, example: Json): void {
  expect(accepts(example), `${label}: example`).toBe(true);
  expect(Number.isSafeInteger(example['houseEdgeBps']), `${label}: houseEdgeBps integer`).toBe(true);
  expect(Number.isSafeInteger(example['maxMultiplierCents']), `${label}: maxMultiplierCents integer`).toBe(true);
  for (const field of ['houseEdgeBps', 'maxMultiplierCents']) {
    const { [field]: _removed, ...rest } = example;
    expect(accepts(rest), `${label}: ${field} omitted`).toBe(false);
  }
  for (const bad of BAD_EDGES) {
    expect(accepts({ ...example, houseEdgeBps: bad }), `${label}: houseEdgeBps=${String(bad)}`).toBe(false);
  }
  for (const bad of BAD_CAPS) {
    expect(accepts({ ...example, maxMultiplierCents: bad }), `${label}: maxMultiplierCents=${String(bad)}`).toBe(false);
  }
  // The former names and units (fraction, multiplier without unit) are not accepted either.
  for (const legacy of [{ houseEdge: 0.03 }, { maxMultiplier: 1000 }, { rtp: 0.97 }]) {
    expect(accepts({ ...example, ...legacy }), `${label}: ${JSON.stringify(legacy)}`).toBe(false);
  }
  // Bounds that are valid stay valid: 0 % and 99.99 %, 1.01x.
  expect(accepts({ ...example, houseEdgeBps: 0 })).toBe(true);
  expect(accepts({ ...example, houseEdgeBps: MAX_HOUSE_EDGE_BPS })).toBe(true);
  expect(accepts({ ...example, maxMultiplierCents: 101 })).toBe(true);
}

describe('D-039: the draw parameters of a round are published as integers', () => {
  it('round.betting', () => {
    expectIntegerParameters('round.betting', (candidate) => parseServerMessage(candidate).ok, SERVER_MESSAGE_EXAMPLES['round.betting']);
  });

  it.each(['BETTING', 'RUNNING', 'CRASHED', 'SETTLED'] as const)('state.sync, round in %s', (state) => {
    const example = STATE_SYNC_EXAMPLES[state];
    expectIntegerParameters(`state.sync ${state}`, (round) => parseServerMessage({ ...example, round }).ok, example.round);
  });

  it('history.rounds, every entry', () => {
    const [entry] = SERVER_MESSAGE_EXAMPLES['history.rounds'].rounds;
    expectIntegerParameters('history entry', (candidate) => validate(historyRoundSchema, candidate).ok, entry);
    expectIntegerParameters(
      'history.rounds',
      (candidate) => parseServerMessage({ type: 'history.rounds', rounds: [entry, candidate] }).ok,
      entry,
    );
  });

  it.each(['BETTING', 'RUNNING', 'CRASHED', 'SETTLED'] as const)('internal round snapshot read by the gateway, %s', (state) => {
    expectIntegerParameters(
      `snapshot ${state}`,
      (candidate) => validate(publicRoundSnapshotSchema, candidate).ok,
      ROUND_SNAPSHOT_EXAMPLES[state],
    );
  });

  it('engine.round_opened carries them in the configuration of the round', () => {
    const descriptor = INTERNAL_MESSAGE_CATALOG.find((candidate) => candidate.type === 'engine.round_opened');
    const example = ENGINE_EVENT_EXAMPLES['engine.round_opened'];
    expectIntegerParameters(
      'engine.round_opened.config',
      (config) => descriptor !== undefined && validate(descriptor.schema, { ...example, config }).ok,
      example.config,
    );
  });

  it('the pair has a schema of its own, with exactly these two fields', () => {
    expect(walkSchema(roundDrawParametersSchema, 'params').fieldNames).toEqual(['houseEdgeBps', 'maxMultiplierCents']);
    expectIntegerParameters('roundDrawParameters', (candidate) => validate(roundDrawParametersSchema, candidate).ok, {
      houseEdgeBps: 300,
      maxMultiplierCents: 100_000,
    });
  });

  it('no other server message carries them, and the two names are the same everywhere', () => {
    const carriers = SERVER_MESSAGE_CATALOG.filter((descriptor) => {
      const names = walkSchema(descriptor.schema, descriptor.type).fieldNames;
      return names.includes('houseEdgeBps') || names.includes('maxMultiplierCents');
    }).map((descriptor) => descriptor.type);
    expect(carriers.sort()).toEqual(['history.rounds', 'round.betting', 'state.sync']);
    // No message uses another spelling for the same thing.
    const lookalikes = SERVER_MESSAGE_CATALOG.flatMap((descriptor) => walkSchema(descriptor.schema, descriptor.type).fieldNames).filter(
      (name) => /edge|rtp|margin|maxMult/i.test(name) && name !== 'houseEdgeBps' && name !== 'maxMultiplierCents',
    );
    expect(lookalikes).toEqual([]);
  });

  it('the published integers are the units of the draw: they go to @shivala/fairness as they are', () => {
    const { houseEdgeBps, maxMultiplierCents } = SERVER_MESSAGE_EXAMPLES['round.betting'];
    const seed = createHash('sha256').update('j1-s2 d-039 throwaway seed').digest('hex');
    const salt = 'j1-s2-test-salt';
    const fromLibrary = fairness.computeCrashPoint(seed, salt, houseEdgeBps, maxMultiplierCents);
    const fromOracle = referenceCrashPointCents(seed, salt, basisPointsToHouseEdge(houseEdgeBps), maxMultiplierCents);
    expect(fromLibrary).toBe(fromOracle);
    expect(houseEdgeBps).toBe(TEST_GAME_CONFIG.houseEdgeBps);
    expect(maxMultiplierCents).toBe(TEST_GAME_CONFIG.maxMultiplierCents);
  });
});

describe('D-039, consequence 2: "the published value is the one used for the draw"', () => {
  // A throwaway chain of two seeds; round 1 uses SEED, whose hash was published before.
  const NEXT = createHash('sha256').update('j1-s2 d-039 chain').digest('hex');
  const SEED = createHash('sha256').update(Buffer.from(NEXT, 'hex')).digest('hex');
  const SEED_HASH = createHash('sha256').update(Buffer.from(SEED, 'hex')).digest('hex');
  const SALT = 'j1-s2-test-salt';
  const published = { houseEdgeBps: 300, maxMultiplierCents: 100_000 };
  /** What a dishonest or buggy engine would actually draw with. */
  const used = { houseEdgeBps: 900, maxMultiplierCents: 100_000 };

  const honestCrash = fairness.computeCrashPoint(SEED, SALT, published.houseEdgeBps, published.maxMultiplierCents);
  const otherCrash = fairness.computeCrashPoint(SEED, SALT, used.houseEdgeBps, used.maxMultiplierCents);

  it('the two parameter sets give different crash points for this seed (the case is not vacuous)', () => {
    expect(otherCrash).not.toBe(honestCrash);
  });

  it('NOT guaranteed by the contract: a round published with one edge and drawn with another passes every schema', () => {
    const messages = [
      { type: 'round.betting', roundId: 'r-1', seedHash: SEED_HASH, ...published, closesAt: 1_795_000_006_000 },
      { type: 'round.started', roundId: 'r-1', startedAt: 1_795_000_006_000 },
      { type: 'round.crashed', roundId: 'r-1', crashPoint: otherCrash, seed: SEED },
    ];
    for (const message of messages) {
      expect(parseServerMessage(message).ok).toBe(true);
    }
    // Same thing inside: nothing in `engine.round_opened` or the snapshot can be compared with
    // what the engine fed to the draw, which stays in its memory.
  });

  it('but any player can detect it after the reveal, with the published values and the public salt', () => {
    const base = { seed: SEED, previousSeed: SEED_HASH, publicSalt: SALT, ...published };
    const cheated = fairness.verifyRound({ ...base, claimedCrashPointCents: otherCrash });
    expect(cheated.chainValid).toBe(true);
    expect(cheated.crashPointMatches).toBe(false);
    expect(cheated.valid).toBe(false);
    const honest = fairness.verifyRound({ ...base, claimedCrashPointCents: honestCrash });
    expect(honest.valid).toBe(true);
  });

  it('EC-20 (still open): without a claimed crash point the same check answers "valid" whatever the parameters', () => {
    const blind = fairness.verifyRound({ seed: SEED, previousSeed: SEED_HASH, publicSalt: SALT, ...used });
    expect(blind.valid).toBe(true);
    expect(blind.crashPointMatches).toBeNull();
    expect(blind.crashPointCents).toBe(otherCrash);
  });

  it.todo('J2-S1 — the engine draws with `engine.round_opened.config` and publishes the same two integers in round.betting, the snapshot and the archive (run-time test, engine not written yet)');
});
