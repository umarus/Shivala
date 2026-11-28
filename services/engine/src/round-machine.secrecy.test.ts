import { inspect } from 'node:util';

import { elapsedMsToReach } from '@shivala/fairness';
import { ENGINE_COMMAND_EXAMPLES, TEST_GAME_CONFIG } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { RoundMachine } from './round-machine.js';
import { createSequentialRoundIdSource } from './round-ids.js';
import {
  betPlaced,
  cancelRequested,
  configSnapshot,
  crashPointOf,
  fictitiousSeed,
  scriptedSeedSource,
  sha256Hex,
} from './testing/fixtures.js';
import { ManualClock } from './testing/manual-clock.js';
import { Transcript } from './testing/transcript.js';

/**
 * Non-interference: the proof that nothing DEDUCIBLE from the outcome leaves the machine
 * before the crash (SPEC §3, CONVENTIONS §11: "rien dans une animation, un délai ou un message
 * ne permet de le déduire").
 *
 * Two machines are given the same clock, the same configuration, the same traffic and the
 * same identifiers; only the seed of the round differs, hence its crash point. Everything
 * each of them lets out is recorded with its instant: outputs, log lines, public status, and
 * renderings of the machine object. Up to the instant the EARLIER of the two rounds crashes,
 * the two records must be identical character for character, once the published fingerprint
 * (which is the commitment to the seed, SPEC §4) is masked.
 *
 * If any value before the crash depended on the seed, the crash point or the crash instant —
 * a field, a rounding, a planned duration, the timing or the order of an output, the text of
 * an error — the two records would differ. A scan for the seed itself would not see that.
 */

const STEP_MS = 50;
const BETTING_MS = TEST_GAME_CONFIG.bettingDurationMs;
const K = TEST_GAME_CONFIG.growthRatePerMs;
const FILLER_SEED = fictitiousSeed('non-interference-filler');

interface Observation {
  /** Everything observed at each tick, masked, in order; one string per tick. */
  readonly ticks: string[];
}

/** Traffic applied at fixed instants, identical in every run. */
function traffic(machine: RoundMachine, atMs: number): void {
  const roundId = 'r-000001';
  switch (atMs) {
    case 500:
      return machine.handle(betPlaced(roundId, 'b-1'));
    case 1_500:
      return machine.handle(betPlaced(roundId, 'b-2', { playerId: 'player-2', autoCashoutCents: 200, slot: 2 }));
    case 2_500:
      return machine.handle(cancelRequested(roundId, 'b-1'));
    case 3_000:
      return machine.handle({
        type: 'bets.config_published',
        emittedAtMs: 1,
        snapshot: configSnapshot({ houseEdgeBps: 700, maxMultiplierCents: 900 }, 2),
      });
    case 4_000:
      return machine.handle(betPlaced(roundId, 'b-3', { playerId: 'player-3', amount: 90_000, forcedCashoutCents: 5_555 }));
    case 6_050:
      return machine.handle(betPlaced(roundId, 'b-4'));
    case 6_100:
      return machine.handle(cancelRequested(roundId, 'b-2', 'player-2'));
    case 6_500:
      return machine.handle({ ...ENGINE_COMMAND_EXAMPLES['gateway.cashout_requested'], betId: 'b-3', playerId: 'player-3' });
    case 7_000:
      return machine.handle({ type: 'bets.round_closed', eventId: `bets.round_closed:${roundId}`, roundId, emittedAtMs: 1, voided: false });
    case 9_000:
      return machine.handle(betPlaced('r-000002', 'b-5'));
    default:
      return undefined;
  }
}

function observe(seed: string, untilMs: number, abortAtMs: number | null = null): Observation {
  const transcript = new Transcript();
  const clock = new ManualClock();
  const machine = new RoundMachine(
    {
      clock,
      seedSource: scriptedSeedSource([seed, FILLER_SEED]),
      roundIds: createSequentialRoundIdSource(),
      output: transcript.sink,
      logger: transcript.logger,
    },
    { engineEpoch: 3, lastEventSeq: 41, initialConfig: configSnapshot() },
  );
  const seedHash = sha256Hex(seed);
  const ticks: string[] = [];
  let cursor = 0;
  const flush = (): void => {
    const atMs = clock.monotonicMs();
    transcript.probe(
      [
        JSON.stringify(machine),
        JSON.stringify(machine.status),
        JSON.stringify(machine.roundSnapshot),
        inspect(machine, { depth: null, showHidden: true, getters: true }),
        inspect(machine.roundSnapshot, { depth: null }),
      ].join('\n'),
    );
    const lines = transcript.entries.slice(cursor).map((entry) => (entry.kind === 'PROBE' ? entry.text : JSON.stringify(entry)));
    cursor = transcript.entries.length;
    ticks.push(`@${String(atMs)}\n${lines.join('\n')}`.replaceAll(seedHash, '<published fingerprint>'));
  };
  machine.start();
  flush();
  while (clock.monotonicMs() + STEP_MS <= untilMs) {
    clock.advance(STEP_MS);
    machine.tick();
    traffic(machine, clock.monotonicMs());
    if (abortAtMs !== null && clock.monotonicMs() === abortAtMs) machine.abortRound();
    flush();
  }
  return { ticks };
}

/** Number of ticks (the initial observation included) strictly before the crash instant of a round. */
function ticksBeforeCrash(crashPointCents: number): number {
  const crashAtMs = BETTING_MS + elapsedMsToReach(crashPointCents, K);
  return Math.ceil(crashAtMs / STEP_MS);
}

describe('RoundMachine — non-interference: nothing that leaves the machine before the crash depends on the outcome (SPEC §3)', () => {
  const seeds = Array.from({ length: 121 }, (_, i) => fictitiousSeed(`non-interference-${String(i)}`));
  const crashPoints = seeds.map((seed) => crashPointOf(seed));

  it('the sample covers rounds at 1.00x, short, long and capped rounds', () => {
    expect(crashPoints.some((cents) => cents === 100)).toBe(true);
    expect(crashPoints.some((cents) => cents > 100 && cents < 150)).toBe(true);
    expect(crashPoints.some((cents) => cents > 1_000)).toBe(true);
    expect(new Set(crashPoints).size).toBeGreaterThan(80);
  });

  it('two rounds that differ only by their seed are indistinguishable until the earlier one crashes, over 120 pairs', () => {
    let comparedTicks = 0;
    let pairsThatDivergeAtTheCrash = 0;
    for (let i = 0; i + 1 < seeds.length; i += 1) {
      const [seedA, seedB] = [seeds[i] ?? '', seeds[i + 1] ?? ''];
      const [crashA, crashB] = [crashPoints[i] ?? 0, crashPoints[i + 1] ?? 0];
      const sealedTicks = Math.min(ticksBeforeCrash(crashA), ticksBeforeCrash(crashB));
      // Observe both a little beyond the first crash.
      const untilMs = (sealedTicks + 2) * STEP_MS;
      const a = observe(seedA, untilMs);
      const b = observe(seedB, untilMs);
      expect(a.ticks.length).toBe(sealedTicks + 3);
      expect(b.ticks.length).toBe(sealedTicks + 3);

      // Identical, character for character, as long as both rounds are sealed.
      for (let tick = 0; tick < sealedTicks; tick += 1) {
        if (a.ticks[tick] !== b.ticks[tick]) {
          expect(a.ticks[tick]).toBe(b.ticks[tick]);
        }
      }
      comparedTicks += sealedTicks;
      // And the comparison is able to see a difference: from the first crash on, the records
      // differ whenever the two rounds do not crash at the same tick.
      if (ticksBeforeCrash(crashA) !== ticksBeforeCrash(crashB)) {
        expect(a.ticks.slice(sealedTicks).join('\n')).not.toBe(b.ticks.slice(sealedTicks).join('\n'));
        pairsThatDivergeAtTheCrash += 1;
      }
    }
    expect(comparedTicks).toBeGreaterThan(15_000);
    expect(pairsThatDivergeAtTheCrash).toBeGreaterThan(100);
  }, 120_000);

  it('the same holds up to the instant a round is given up: only the void reveals', () => {
    let compared = 0;
    for (let i = 0; i + 1 < 40; i += 1) {
      const [crashA, crashB] = [crashPoints[i] ?? 0, crashPoints[i + 1] ?? 0];
      const sealedTicks = Math.min(ticksBeforeCrash(crashA), ticksBeforeCrash(crashB));
      // Give the round up three ticks before the earlier crash (during BETTING for a 1.00x round).
      const abortTick = sealedTicks - 3;
      const abortAtMs = abortTick * STEP_MS;
      const a = observe(seeds[i] ?? '', abortAtMs + STEP_MS, abortAtMs);
      const b = observe(seeds[i + 1] ?? '', abortAtMs + STEP_MS, abortAtMs);
      expect(a.ticks.slice(0, abortTick)).toEqual(b.ticks.slice(0, abortTick));
      expect(a.ticks[abortTick]).toContain('engine.round_voided');
      expect(a.ticks[abortTick]).toContain(seeds[i] ?? 'missing');
      expect(a.ticks[abortTick]).not.toBe(b.ticks[abortTick]);
      compared += abortTick;
    }
    expect(compared).toBeGreaterThan(4_000);
  }, 60_000);

  it('the comparison has teeth: a machine that let a planned duration out would be caught', () => {
    // Same harness, with a deliberate leak added to what is observed: the crash instant.
    const leaky = (seed: string, ticks: number): string[] =>
      observe(seed, ticks * STEP_MS).ticks.map((tick) => `${tick}\nplannedRunMs=${String(elapsedMsToReach(crashPointOf(seed), K))}`);
    const [first, second] = [seeds.find((seed) => crashPointOf(seed) > 300) ?? '', seeds.findLast((seed) => crashPointOf(seed) > 300) ?? ''];
    expect(first).not.toBe(second);
    expect(observe(first, 2_000).ticks).toEqual(observe(second, 2_000).ticks);
    expect(leaky(first, 40)).not.toEqual(leaky(second, 40));
  });
});

describe('RoundMachine — the public surface offers no way to question the outcome (SPEC §3)', () => {
  it('exposes exactly these members: no deadline, no planned duration, no access to the round object', () => {
    const members = Object.getOwnPropertyNames(RoundMachine.prototype).sort();
    expect(members).toEqual(['abortRound', 'constructor', 'handle', 'roundSnapshot', 'start', 'status', 'tick', 'toJSON']);
    const transcript = new Transcript();
    const machine = new RoundMachine(
      { clock: new ManualClock(), seedSource: scriptedSeedSource([FILLER_SEED]), roundIds: createSequentialRoundIdSource(), output: transcript.sink },
      { engineEpoch: 1, lastEventSeq: 0, initialConfig: configSnapshot() },
    );
    machine.start();
    expect(Object.keys(machine)).toEqual([]);
    expect(Object.keys(machine.status).sort()).toEqual([
      'configVersion',
      'engineEpoch',
      'haltCode',
      'lastEventSeq',
      'phase',
      'registeredBetCount',
      'roundId',
      'roundState',
      'unarbitratedCashoutRequests',
    ]);
    // What is handed out is plain data: mutating it does not reach the round.
    const snapshot = machine.roundSnapshot;
    expect(Object.getPrototypeOf(snapshot)).toBe(Object.prototype);
    expect(Object.keys(snapshot ?? {}).sort()).toEqual([
      'closesAtMs',
      'configVersion',
      'houseEdgeBps',
      'maxMultiplierCents',
      'openedAtMs',
      'publicConfig',
      'roundId',
      'seedHash',
      'state',
    ]);
  });

  it('the package exports neither the round object, nor its secret, nor the draw', async () => {
    const api = await import('./index.js');
    expect(Object.keys(api).sort()).toEqual([
      'EngineInvariantError',
      'EngineStartupError',
      'ManualClock',
      'MemoryLogger',
      'MemoryOutput',
      'RoundCloser',
      'RoundMachine',
      'VERSION',
      'assertValidOutput',
      'createChainSeedSource',
      'createRandomRoundIdSource',
      'createSequentialRoundIdSource',
      'createSystemClock',
      'driveRounds',
      'silentLogger',
    ]);
  });
});
