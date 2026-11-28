import { inspect } from 'node:util';

import { nodeHashProvider } from '@shivala/fairness/node';
import { publicRoundSnapshotSchema, TEST_GAME_CONFIG, validate } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { drawRound } from './round-draw.js';
import { Round } from './round.js';
import { crashPointOf, fictitiousSeed, sha256Hex, TEST_PUBLIC_SALT } from './testing/fixtures.js';

const SEED = fictitiousSeed('round-object');
const CRASH_POINT = crashPointOf(SEED);

function newRound(): Round {
  const draw = drawRound(TEST_GAME_CONFIG, { chainIndex: 12, seed: SEED, seedHash: sha256Hex(SEED) }, TEST_PUBLIC_SALT, nodeHashProvider);
  if (!draw.ok) throw new Error(draw.error);
  return new Round(
    {
      roundId: 'r-000012',
      chainIndex: 12,
      configVersion: 3,
      config: TEST_GAME_CONFIG,
      published: draw.value.published,
      openedAtMs: 1_000_000,
      closesAtMs: 1_006_000,
    },
    draw.value.secret,
  );
}

function renderings(round: Round): string {
  return [
    JSON.stringify(round),
    JSON.stringify({ wrapped: [round] }),
    inspect(round, { depth: null, showHidden: true, getters: true }),
    JSON.stringify(Object.entries(round)),
    JSON.stringify({ ...round }),
    JSON.stringify(structuredClone({ ...round })),
    String(round),
  ].join('\n');
}

/** Neither the seed nor a field able to carry the outcome. */
function expectSealed(text: string): void {
  expect(text).not.toContain(SEED);
  expect(text).not.toMatch(/crashPoint|crashElapsed|"seed"|seed:/);
}

describe('Round — the round object keeps its outcome sealed until CRASHED (SPEC §3, CONVENTIONS §6)', () => {
  it('is worth testing: the fictitious round does not stop at a value that appears elsewhere in it', () => {
    expect(CRASH_POINT).toBeGreaterThan(100);
    expect(JSON.stringify(TEST_GAME_CONFIG)).not.toContain(String(CRASH_POINT));
  });

  it('JSON.stringify and util.inspect show neither the crash point nor the seed in BETTING and in RUNNING', () => {
    const round = newRound();
    expect(round.state).toBe('BETTING');
    expectSealed(renderings(round));
    expect(validate(publicRoundSnapshotSchema, JSON.parse(JSON.stringify(round))).ok).toBe(true);
    expect(JSON.parse(JSON.stringify(round))).toMatchObject({ state: 'BETTING', seedHash: sha256Hex(SEED), houseEdgeBps: 300 });

    round.markStarted(1_006_000);
    expect(round.state).toBe('RUNNING');
    expectSealed(renderings(round));
    expect(renderings(round)).not.toContain(String(CRASH_POINT));
    expect(JSON.parse(JSON.stringify(round))).toMatchObject({ state: 'RUNNING', startedAtMs: 1_006_000 });
  });

  it('reveals both at CRASHED, and only then', () => {
    const round = newRound();
    round.markStarted(1_006_000);
    const outcome = round.markCrashed((revealed) => 1_006_000 + Math.round(revealed.crashElapsedMs));
    expect(outcome).toMatchObject({ seed: SEED, crashPointCents: CRASH_POINT });
    expect(JSON.parse(JSON.stringify(round))).toMatchObject({ state: 'CRASHED', seed: SEED, crashPointCents: CRASH_POINT });
    round.markSettled(1_020_000);
    expect(round.snapshot()).toMatchObject({ state: 'SETTLED', voided: false, seed: SEED, settledAtMs: 1_020_000 });
    expect(validate(publicRoundSnapshotSchema, round.snapshot()).ok).toBe(true);
  });

  it('a voided round reveals its seed and is SETTLED with the void marker, never CRASHED (D-037)', () => {
    const round = newRound();
    expect(round.markVoided(1_002_000)).toMatchObject({ seed: SEED, crashPointCents: CRASH_POINT });
    expect(round.snapshot()).toMatchObject({ state: 'SETTLED', voided: true, startedAtMs: null, seed: SEED, settledAtMs: 1_002_000 });
    expect(() => round.markVoided(1_003_000)).toThrow(/cannot be voided/);
    round.markSettled(1_004_000);
    expect(round.snapshot()).toMatchObject({ state: 'SETTLED', voided: true, settledAtMs: 1_004_000 });
  });

  it('refuses a transition out of order, with an error that says nothing of the outcome', () => {
    const round = newRound();
    const attempts = [
      (): unknown => round.markCrashed(() => 0),
      (): unknown => round.markSettled(0),
    ];
    for (const attempt of attempts) {
      try {
        attempt();
        throw new Error('should have thrown');
      } catch (error) {
        expect(String(error)).toMatch(/expected state/);
        expectSealed(String(error));
      }
    }
    round.markStarted(1);
    expect(() => round.markStarted(2)).toThrow(/expected state BETTING/);
    round.markCrashed(() => 3);
    expect(() => round.markVoided(4)).toThrow(/cannot be voided in state CRASHED/);
  });
});
