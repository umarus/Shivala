import { elapsedMsToReach, verifyRound } from '@shivala/fairness';
import {
  deriveEventId,
  ENGINE_COMMAND_EXAMPLES,
  PROTOCOL_VERSION,
  ROUND_STATE_TRANSITIONS,
  TEST_GAME_CONFIG,
  toPublicGameConfig,
} from '@shivala/protocol';
import type { BetsRoundClosed, EngineEvent, GameConfig } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import type { EngineOutput } from './output.js';
import { RoundMachine } from './round-machine.js';
import { createSequentialRoundIdSource } from './round-ids.js';
import { EngineStartupError } from './seed-source.js';
import {
  betPlaced,
  cancelRequested,
  configSnapshot,
  crashPointOf,
  createTestEngine,
  fictitiousSeed,
  findSeed,
  scriptedSeedSource,
  sha256Hex,
  TEST_PUBLIC_SALT,
} from './testing/fixtures.js';
import type { TestEngine } from './testing/fixtures.js';
import { MemoryOutput } from './testing/memory.js';
import { driveRounds } from './testing/round-driver.js';

const K = TEST_GAME_CONFIG.growthRatePerMs;
const BETTING_MS = TEST_GAME_CONFIG.bettingDurationMs;
const CRASHED_MS = TEST_GAME_CONFIG.crashedDurationMs;
/** Margin, in ms, around an instant computed in floating point. */
const EPSILON_MS = 1e-6;

function roundClosed(roundId: string, voided = false): BetsRoundClosed {
  return { type: 'bets.round_closed', eventId: `bets.round_closed:${roundId}`, roundId, emittedAtMs: 1, voided };
}

function describeOutput(output: EngineOutput): string {
  switch (output.kind) {
    case 'CHAIN_CURSOR':
      return 'cursor';
    case 'EVENT':
      return output.event.type;
    case 'SNAPSHOT':
      return `snapshot:${output.snapshot.state}`;
    case 'BROADCAST':
      return `broadcast:${output.envelope.message.type}`;
  }
}

function eventsOfType<T extends EngineEvent['type']>(engine: TestEngine, type: T): Extract<EngineEvent, { type: T }>[] {
  return engine.output.events.filter((event): event is Extract<EngineEvent, { type: T }> => event.type === type);
}

/** An engine whose first rounds use the given fictitious seeds; returns the crash instants too. */
function scripted(seeds: readonly string[], config: Partial<GameConfig> = {}): TestEngine {
  return createTestEngine({ seedSource: scriptedSeedSource(seeds), config });
}

function tickAt(engine: TestEngine, instantMs: number): void {
  engine.clock.advanceTo(instantMs);
  engine.machine.tick();
}

describe('RoundMachine — cycle of a round (SPEC §3)', () => {
  it('starts in BETTING and publishes the round: cursor first, then the event, the snapshot and round.betting (D-030)', () => {
    const engine = createTestEngine();
    expect(engine.machine.status.phase).toBe('IDLE');
    expect(engine.machine.start()).toBe(true);
    expect(engine.machine.start()).toBe(false);
    expect(engine.output.outputs.map(describeOutput)).toEqual([
      'cursor',
      'engine.round_opened',
      'snapshot:BETTING',
      'broadcast:round.betting',
    ]);
    expect(engine.machine.status).toMatchObject({ phase: 'BETTING', roundId: 'r-000001', roundState: 'BETTING', lastEventSeq: 1 });
  });

  it('round.betting and the snapshot carry the draw parameters and the public configuration of the round (D-039, D-046)', () => {
    const config = { houseEdgeBps: 450, maxMultiplierCents: 25_000, minBet: 200, growthRatePerMs: 0.00008 };
    const engine = createTestEngine({ config });
    engine.machine.start();
    const [opened] = eventsOfType(engine, 'engine.round_opened');
    const [betting] = engine.output.messages;
    const [snapshot] = engine.output.snapshots;
    const roundConfig = { ...TEST_GAME_CONFIG, ...config };
    expect(opened?.config).toEqual(roundConfig);
    expect(betting).toEqual({
      type: 'round.betting',
      roundId: 'r-000001',
      seedHash: opened?.seedHash,
      houseEdgeBps: 450,
      maxMultiplierCents: 25_000,
      publicConfig: toPublicGameConfig(roundConfig),
      openedAtMs: opened?.openedAtMs,
      closesAt: opened?.closesAtMs,
    });
    // Protocol version 4 (EC-46): one opening instant, the same in the three places it is published.
    expect(opened?.openedAtMs).toBe(engine.clock.wallClockMs());
    expect(snapshot?.openedAtMs).toBe(opened?.openedAtMs);
    expect(snapshot).toMatchObject({
      state: 'BETTING',
      houseEdgeBps: 450,
      maxMultiplierCents: 25_000,
      publicConfig: toPublicGameConfig(roundConfig),
      seedHash: opened?.seedHash,
    });
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(4);
  });

  it('BETTING lasts 6 000 ms on the monotonic clock with the default configuration', () => {
    const engine = createTestEngine();
    engine.machine.start();
    tickAt(engine, BETTING_MS - 0.001);
    expect(engine.machine.status.phase).toBe('BETTING');
    tickAt(engine, BETTING_MS);
    expect(engine.machine.status.roundState).not.toBe('BETTING');
    const [opened] = eventsOfType(engine, 'engine.round_opened');
    const [started] = eventsOfType(engine, 'engine.round_started');
    expect((started?.startedAtMs ?? 0) - (opened?.openedAtMs ?? 0)).toBe(6_000);
    expect(opened?.closesAtMs).toBe(started?.startedAtMs);
  });

  it('crashes at the instant given by the inverse of the curve, not before (elapsedMsToReach)', () => {
    const seed = findSeed((cents) => cents >= 250 && cents <= 400);
    const crashPointCents = crashPointOf(seed);
    const crashElapsedMs = elapsedMsToReach(crashPointCents, K);
    const engine = scripted([seed, fictitiousSeed('next')]);
    engine.machine.start();
    tickAt(engine, BETTING_MS + crashElapsedMs - 0.001);
    expect(engine.machine.status.phase).toBe('RUNNING');
    expect(eventsOfType(engine, 'engine.round_crashed')).toEqual([]);
    tickAt(engine, BETTING_MS + crashElapsedMs + EPSILON_MS);
    expect(engine.machine.status.phase).toBe('CRASHED');
    const [crashed] = eventsOfType(engine, 'engine.round_crashed');
    expect(crashed).toMatchObject({ crashPointCents, seed, elapsedMs: crashElapsedMs });
    expect(engine.output.outputs.slice(-3).map(describeOutput)).toEqual([
      'engine.round_crashed',
      'snapshot:CRASHED',
      'broadcast:round.crashed',
    ]);
    expect(engine.output.messages.at(-1)).toEqual({ type: 'round.crashed', roundId: 'r-000001', crashPoint: crashPointCents, seed });
  });

  it('CRASHED lasts 3 000 ms with the default configuration, then SETTLED and the next round at the same instant', () => {
    const seed = findSeed((cents) => cents >= 150 && cents <= 200);
    const crashAt = BETTING_MS + elapsedMsToReach(crashPointOf(seed), K);
    const engine = scripted([seed, fictitiousSeed('next')]);
    engine.machine.start();
    tickAt(engine, crashAt + EPSILON_MS);
    engine.machine.handle(roundClosed('r-000001'));
    tickAt(engine, crashAt + CRASHED_MS - 0.001);
    expect(engine.machine.status).toMatchObject({ phase: 'CRASHED', roundId: 'r-000001' });
    tickAt(engine, crashAt + CRASHED_MS + EPSILON_MS);
    expect(engine.machine.status).toMatchObject({ phase: 'BETTING', roundId: 'r-000002' });
    const [crashed] = eventsOfType(engine, 'engine.round_crashed');
    const [settled] = eventsOfType(engine, 'engine.round_settled');
    const opened = eventsOfType(engine, 'engine.round_opened');
    expect((settled?.settledAtMs ?? 0) - (crashed?.crashedAtMs ?? 0)).toBe(3_000);
    expect(settled?.voided).toBe(false);
    expect(opened[1]?.openedAtMs).toBe(settled?.settledAtMs);
    const tail = engine.output.outputs.map(describeOutput).slice(-6);
    expect(tail).toEqual(['engine.round_settled', 'snapshot:SETTLED', 'cursor', 'engine.round_opened', 'snapshot:BETTING', 'broadcast:round.betting']);
  });

  it('durations are those of the configuration of the round', () => {
    const seed = findSeed((cents) => cents === 100);
    const engine = scripted([seed, fictitiousSeed('next')], { bettingDurationMs: 2_500, crashedDurationMs: 700, betIntakeGuardMs: 100 });
    engine.machine.start();
    tickAt(engine, 2_499.999);
    expect(engine.machine.status.phase).toBe('BETTING');
    tickAt(engine, 2_500);
    expect(engine.machine.status.phase).toBe('CRASHED');
    engine.machine.handle(roundClosed('r-000001'));
    tickAt(engine, 3_199.999);
    expect(engine.machine.status.phase).toBe('CRASHED');
    tickAt(engine, 3_200);
    expect(engine.machine.status).toMatchObject({ phase: 'BETTING', roundId: 'r-000002' });
  });

  it('a round at 1.00x starts and crashes at the same instant, in that order (R-4)', () => {
    const seed = findSeed((cents) => cents === 100);
    const engine = scripted([seed]);
    engine.machine.start();
    tickAt(engine, BETTING_MS);
    expect(engine.output.events.map((event) => event.type)).toEqual(['engine.round_opened', 'engine.round_started', 'engine.round_crashed']);
    const [started] = eventsOfType(engine, 'engine.round_started');
    const [crashed] = eventsOfType(engine, 'engine.round_crashed');
    expect(crashed).toMatchObject({ crashPointCents: 100, elapsedMs: 0, crashedAtMs: started?.startedAtMs });
  });

  it('a late tick changes nothing: every transition is dated at its own instant', () => {
    const seed = findSeed((cents) => cents >= 300 && cents <= 500);
    const crashElapsedMs = elapsedMsToReach(crashPointOf(seed), K);
    const engine = scripted([seed, fictitiousSeed('next')]);
    engine.machine.start();
    // One single tick, long after the round has crashed.
    tickAt(engine, 120_000);
    const [opened] = eventsOfType(engine, 'engine.round_opened');
    const [started] = eventsOfType(engine, 'engine.round_started');
    const [crashed] = eventsOfType(engine, 'engine.round_crashed');
    expect(engine.output.events.map((event) => event.type)).toEqual(['engine.round_opened', 'engine.round_started', 'engine.round_crashed']);
    expect((started?.startedAtMs ?? 0) - (opened?.openedAtMs ?? 0)).toBe(BETTING_MS);
    expect(crashed?.elapsedMs).toBe(crashElapsedMs);
    expect((crashed?.crashedAtMs ?? 0) - (started?.startedAtMs ?? 0)).toBe(Math.round(crashElapsedMs));
    expect(crashed?.emittedAtMs).toBe((opened?.openedAtMs ?? 0) + 120_000);
  });

  it('follows the transitions of ROUND_STATE_TRANSITIONS and no other', () => {
    const allowed = new Set(ROUND_STATE_TRANSITIONS.map((transition) => `${transition.from}>${transition.to}`));
    const engine = createTestEngine({ chainLength: 70 });
    engine.machine.start();
    let ticks = 0;
    driveRounds({
      ...engine,
      stepMs: 100,
      rounds: 60,
      // Every seventh round is given up at some point of its life, to take the void path too.
      onTick: () => {
        ticks += 1;
        if (ticks % 977 === 0) engine.machine.abortRound();
      },
    });
    // One snapshot is published for every state a round enters.
    const statesByRound = new Map<string, string[]>();
    for (const snapshot of engine.output.snapshots) {
      const states = statesByRound.get(snapshot.roundId) ?? [];
      if (states.at(-1) !== snapshot.state) states.push(snapshot.state);
      statesByRound.set(snapshot.roundId, states);
    }
    const seen = new Set<string>();
    for (const states of statesByRound.values()) {
      expect(states[0]).toBe('BETTING');
      for (let i = 1; i < states.length; i += 1) {
        const transition = `${String(states[i - 1])}>${String(states[i])}`;
        expect(allowed.has(transition)).toBe(true);
        seen.add(transition);
      }
    }
    expect([...seen].sort()).toEqual([...allowed].sort());
  });

  it('holds its last instant if an injected clock goes backwards', () => {
    let now = 0;
    const clock = { monotonicMs: () => now, wallClockMs: () => 1_000_000 + Math.round(now) };
    const output = new MemoryOutput();
    const machine = new RoundMachine(
      { clock, seedSource: scriptedSeedSource([findSeed((cents) => cents > 1_000)]), roundIds: createSequentialRoundIdSource(), output },
      { engineEpoch: 1, lastEventSeq: 0, initialConfig: configSnapshot() },
    );
    machine.start();
    now = BETTING_MS + 10;
    machine.tick();
    expect(machine.status.phase).toBe('RUNNING');
    now = 100;
    machine.tick();
    machine.handle(betPlaced('r-000001', 'b-1'));
    expect(output.events.at(-1)).toMatchObject({ type: 'engine.bet_refused', code: 'BETTING_CLOSED' });
    now = Number.NaN;
    expect(() => machine.tick()).toThrow(/non-finite/);
  });
});

describe('RoundMachine — outcome revealed at CRASHED and verifiable (SPEC §4, D-039, D-052)', () => {
  it('round.crashed carries the crash point and the seed, and verifyRound says VERIFIED with the parameters of the round.betting of the same round', () => {
    const engine = createTestEngine({ chainLength: 210, config: { houseEdgeBps: 250, maxMultiplierCents: 5_000 } });
    engine.machine.start();
    driveRounds({ ...engine, stepMs: 500, rounds: 200 });
    const betting = new Map(engine.output.messages.flatMap((message) => (message.type === 'round.betting' ? [[message.roundId, message] as const] : [])));
    const crashed = engine.output.messages.filter((message) => message.type === 'round.crashed');
    expect(crashed).toHaveLength(200);
    let verifiedWithAnotherEdge = 0;
    for (const message of crashed) {
      const announced = betting.get(message.roundId);
      if (announced === undefined) throw new Error('round.crashed without round.betting');
      const verification = verifyRound({
        seed: message.seed,
        previousSeed: announced.seedHash,
        publicSalt: TEST_PUBLIC_SALT,
        houseEdgeBps: announced.houseEdgeBps,
        maxMultiplierCents: announced.maxMultiplierCents,
        claimedCrashPointCents: message.crashPoint,
      });
      expect(verification.verdict).toBe('VERIFIED');
      if (
        verifyRound({
          seed: message.seed,
          previousSeed: announced.seedHash,
          publicSalt: TEST_PUBLIC_SALT,
          houseEdgeBps: announced.houseEdgeBps + 300,
          maxMultiplierCents: announced.maxMultiplierCents,
          claimedCrashPointCents: message.crashPoint,
        }).verdict === 'VERIFIED'
      ) {
        verifiedWithAnotherEdge += 1;
      }
    }
    // The test has teeth: with another house edge most rounds do not verify (those that
    // still do stop at 1.00x or at the maximum under both edges).
    expect(verifiedWithAnotherEdge).toBeLessThan(40);
  });

  it('a configuration received during a round applies to the next round only, draw included (D-030, D-039)', () => {
    const seeds = [findSeed((cents) => cents >= 200 && cents <= 300), fictitiousSeed('second'), fictitiousSeed('third')];
    const engine = scripted(seeds);
    engine.machine.start();
    tickAt(engine, 1_000);
    const next = configSnapshot({ houseEdgeBps: 900, maxMultiplierCents: 2_000, minBet: 500, bettingDurationMs: 4_000 }, 2);
    engine.machine.handle({ type: 'bets.config_published', emittedAtMs: 1, snapshot: next });
    // A stale version afterwards is ignored.
    engine.machine.handle({ type: 'bets.config_published', emittedAtMs: 1, snapshot: configSnapshot({ houseEdgeBps: 0 }, 1) });
    expect(engine.machine.status.configVersion).toBe(2);
    expect(engine.machine.roundSnapshot?.configVersion).toBe(1);
    driveRounds({ ...engine, stepMs: 50, rounds: 2 });

    const opened = eventsOfType(engine, 'engine.round_opened');
    const started = eventsOfType(engine, 'engine.round_started');
    const crashed = eventsOfType(engine, 'engine.round_crashed');
    expect(opened.map((event) => [event.configVersion, event.config.houseEdgeBps, event.config.minBet])).toEqual([
      [1, 300, 100],
      [2, 900, 500],
      [2, 900, 500],
    ]);
    // First round: old betting duration and old draw; second round: new ones.
    expect((started[0]?.startedAtMs ?? 0) - (opened[0]?.openedAtMs ?? 0)).toBe(6_000);
    expect((started[1]?.startedAtMs ?? 0) - (opened[1]?.openedAtMs ?? 0)).toBe(4_000);
    expect(crashed[0]?.crashPointCents).toBe(crashPointOf(seeds[0] ?? ''));
    expect(crashed[1]?.crashPointCents).toBe(crashPointOf(seeds[1] ?? '', next.config));
    const betting = engine.output.messages.filter((message) => message.type === 'round.betting');
    expect(betting.map((message) => [message.houseEdgeBps, message.maxMultiplierCents, message.publicConfig.minBet])).toEqual([
      [300, 100_000, 100],
      [900, 2_000, 500],
      [900, 2_000, 500],
    ]);
  });
});

describe('RoundMachine — betting close: the engine has the last word (D-035)', () => {
  it('answers each submission exactly once: registered when read during BETTING, refused at the closing instant and after', () => {
    const engine = scripted([findSeed((cents) => cents > 2_000)]);
    engine.machine.start();
    tickAt(engine, 100);
    engine.machine.handle(betPlaced('r-000001', 'b-1'));
    engine.clock.advanceTo(BETTING_MS - 0.001);
    engine.machine.handle(betPlaced('r-000001', 'b-2', { playerId: 'player-2' }));
    // Read exactly at the closing instant: no tick has run yet, the machine starts the run first.
    engine.clock.advanceTo(BETTING_MS);
    engine.machine.handle(betPlaced('r-000001', 'b-3'));
    engine.clock.advanceTo(BETTING_MS + 500);
    engine.machine.handle(betPlaced('r-000001', 'b-4'));
    engine.machine.handle(betPlaced('r-999999', 'b-5'));

    expect(engine.output.events.map((event) => [event.type, 'betId' in event ? event.betId : null, 'code' in event ? event.code : null])).toEqual([
      ['engine.round_opened', null, null],
      ['engine.bet_registered', 'b-1', null],
      ['engine.bet_registered', 'b-2', null],
      ['engine.round_started', null, null],
      ['engine.bet_refused', 'b-3', 'BETTING_CLOSED'],
      ['engine.bet_refused', 'b-4', 'BETTING_CLOSED'],
      ['engine.bet_refused', 'b-5', 'ROUND_NOT_FOUND'],
    ]);
    const [started] = eventsOfType(engine, 'engine.round_started');
    expect(started?.registeredBetCount).toBe(2);
    expect(engine.output.events.at(-1)).toMatchObject({ roundId: 'r-999999', eventId: 'engine.bet_refused:r-999999:b-5' });
  });

  it('a registration is never written after engine.round_started (D-058, O-6)', () => {
    const engine = createTestEngine({ chainLength: 30 });
    engine.machine.start();
    let n = 0;
    driveRounds({
      ...engine,
      stepMs: 370,
      rounds: 25,
      onTick: () => {
        const roundId = engine.machine.status.roundId;
        if (roundId !== null) engine.machine.handle(betPlaced(roundId, `b-${String((n += 1))}`));
      },
    });
    const startedRounds = new Set<string>();
    const answered = new Set<string>();
    for (const event of engine.output.events) {
      if (event.type === 'engine.round_started') startedRounds.add(event.roundId);
      if (event.type === 'engine.bet_registered') expect(startedRounds.has(event.roundId)).toBe(false);
      if (event.type === 'engine.bet_registered' || event.type === 'engine.bet_refused') {
        expect(answered.has(event.betId)).toBe(false);
        answered.add(event.betId);
      }
    }
    expect(answered.size).toBe(n);
    for (const started of eventsOfType(engine, 'engine.round_started')) {
      const registered = eventsOfType(engine, 'engine.bet_registered').filter((event) => event.roundId === started.roundId);
      expect(started.registeredBetCount).toBe(registered.length);
    }
  });

  it('a submission delivered twice gets one answer (same eventId), and a known betId is not registered twice', () => {
    const engine = scripted([findSeed((cents) => cents > 2_000)]);
    engine.machine.start();
    const placed = betPlaced('r-000001', 'b-1');
    engine.machine.handle(placed);
    engine.machine.handle(placed);
    engine.machine.handle({ ...placed, eventId: 'bets.bet_placed:r-000001:other' });
    tickAt(engine, BETTING_MS);
    engine.machine.handle(placed);
    expect(eventsOfType(engine, 'engine.bet_registered')).toHaveLength(1);
    expect(eventsOfType(engine, 'engine.bet_refused')).toEqual([]);
    expect(eventsOfType(engine, 'engine.round_started')[0]?.registeredBetCount).toBe(1);
    expect(engine.logger.lines.map((line) => line.event)).toContain('duplicate_bet_ignored');
  });

  it('cancellation: confirmed during BETTING, refused once betting is closed; the slot is free again (D-054)', () => {
    const engine = scripted([findSeed((cents) => cents > 2_000)]);
    engine.machine.start();
    engine.machine.handle(betPlaced('r-000001', 'b-1', { slot: 1 }));
    engine.machine.handle(betPlaced('r-000001', 'b-2', { slot: 2 }));
    engine.machine.handle(cancelRequested('r-000001', 'b-1'));
    engine.machine.handle(cancelRequested('r-000001', 'b-1'));
    engine.machine.handle(cancelRequested('r-000001', 'b-unknown'));
    engine.machine.handle(cancelRequested('r-000001', 'b-2', 'player-2'));
    engine.machine.handle(cancelRequested('r-000000', 'b-9'));
    // Same player, same slot, same round: a new bet registers and plays.
    engine.machine.handle(betPlaced('r-000001', 'b-3', { slot: 1 }));
    // A second request for a bet already withdrawn, under another eventId.
    engine.machine.handle({ ...cancelRequested('r-000001', 'b-1'), eventId: 'bets.cancel_requested:r-000001:again' });
    tickAt(engine, BETTING_MS);
    engine.machine.handle(cancelRequested('r-000001', 'b-3'));

    expect(
      engine.output.events.slice(1).map((event) => [event.type, 'betId' in event ? event.betId : null, 'code' in event ? event.code : null]),
    ).toEqual([
      ['engine.bet_registered', 'b-1', null],
      ['engine.bet_registered', 'b-2', null],
      ['engine.bet_unregistered', 'b-1', null],
      ['engine.cancel_refused', 'b-unknown', 'BET_NOT_FOUND'],
      ['engine.cancel_refused', 'b-2', 'BET_NOT_FOUND'],
      ['engine.cancel_refused', 'b-9', 'BETTING_CLOSED'],
      ['engine.bet_registered', 'b-3', null],
      ['engine.cancel_refused', 'b-1', 'BET_NOT_ACTIVE'],
      ['engine.round_started', null, null],
      ['engine.cancel_refused', 'b-3', 'BETTING_CLOSED'],
    ]);
    expect(eventsOfType(engine, 'engine.round_started')[0]?.registeredBetCount).toBe(2);
  });

  it('the registry of a round does not leak into the next one', () => {
    const engine = scripted([findSeed((cents) => cents === 100), findSeed((cents) => cents === 100, TEST_GAME_CONFIG, 'again')]);
    engine.machine.start();
    engine.machine.handle(betPlaced('r-000001', 'b-1'));
    driveRounds({ ...engine, stepMs: 250, rounds: 1 });
    expect(engine.machine.status).toMatchObject({ roundId: 'r-000002', registeredBetCount: 0 });
    engine.machine.handle(betPlaced('r-000001', 'b-late'));
    engine.machine.handle(betPlaced('r-000002', 'b-1'));
    expect(engine.output.events.slice(-2).map((event) => [event.type, 'code' in event ? event.code : null])).toEqual([
      ['engine.bet_refused', 'ROUND_NOT_FOUND'],
      ['engine.bet_registered', null],
    ]);
  });
});

describe('RoundMachine — maximum multiplier (SPEC §8, R-1, D-019)', () => {
  const config = { maxMultiplierCents: 150 };
  const fullConfig = { ...TEST_GAME_CONFIG, ...config };

  it('the round stops at the maximum and every bet still active is cashed out at that multiplier, before the crash event', () => {
    const seed = findSeed((cents) => cents === 150, fullConfig);
    const engine = scripted([seed], config);
    engine.machine.start();
    engine.machine.handle(betPlaced('r-000001', 'b-1'));
    engine.machine.handle(betPlaced('r-000001', 'b-2', { playerId: 'player-2', autoCashoutCents: null }));
    engine.machine.handle(betPlaced('r-000001', 'b-3', { playerId: 'player-3' }));
    engine.machine.handle(cancelRequested('r-000001', 'b-3', 'player-3'));
    const crashElapsedMs = elapsedMsToReach(150, K);
    tickAt(engine, BETTING_MS + crashElapsedMs - 0.001);
    expect(eventsOfType(engine, 'engine.cashout_decided')).toEqual([]);
    tickAt(engine, BETTING_MS + crashElapsedMs + EPSILON_MS);

    const tail = engine.output.events.slice(-3);
    expect(tail.map((event) => event.type)).toEqual(['engine.cashout_decided', 'engine.cashout_decided', 'engine.round_crashed']);
    expect(tail.slice(0, 2)).toEqual([
      expect.objectContaining({
        eventId: deriveEventId('engine.cashout_decided', 'r-000001', 'b-1'),
        betId: 'b-1',
        playerId: 'player-1',
        kind: 'MAX_MULTIPLIER',
        multiplierCents: 150,
        elapsedMs: crashElapsedMs,
        requestId: null,
      }),
      expect.objectContaining({ betId: 'b-2', playerId: 'player-2', kind: 'MAX_MULTIPLIER', multiplierCents: 150 }),
    ]);
    expect(tail[2]).toMatchObject({ crashPointCents: 150, elapsedMs: crashElapsedMs });
    expect(engine.machine.status.registeredBetCount).toBe(0);
  });

  it('a round that stops below the maximum cashes nobody out: active bets are lost with the crash', () => {
    const seed = findSeed((cents) => cents > 100 && cents < 150, fullConfig);
    const engine = scripted([seed], config);
    engine.machine.start();
    engine.machine.handle(betPlaced('r-000001', 'b-1'));
    tickAt(engine, 60_000);
    expect(eventsOfType(engine, 'engine.cashout_decided')).toEqual([]);
    expect(eventsOfType(engine, 'engine.round_crashed')).toHaveLength(1);
  });

  it('no round ever goes beyond the maximum multiplier, and the share that reaches it is the expected one', () => {
    const engine = createTestEngine({ chainLength: 410, config });
    engine.machine.start();
    driveRounds({ ...engine, stepMs: 400, rounds: 400 });
    const crashed = eventsOfType(engine, 'engine.round_crashed');
    const atMax = crashed.filter((event) => event.crashPointCents === 150).length;
    expect(Math.max(...crashed.map((event) => event.crashPointCents))).toBe(150);
    // P(reach 1.50x) = 0.97 / 1.5 = 64.7 %; 400 rounds: a very wide band.
    expect(atMax).toBeGreaterThan(200);
    expect(atMax).toBeLessThan(320);
    for (const event of crashed) expect(event.elapsedMs).toBeLessThanOrEqual(elapsedMsToReach(150, K));
  });
});

describe('RoundMachine — SETTLED waits for the bets service (D-025)', () => {
  const seed = findSeed((cents) => cents === 100);

  it('does not settle, and opens no round, until bets.round_closed is received', () => {
    const engine = scripted([seed, fictitiousSeed('next')]);
    engine.machine.start();
    tickAt(engine, BETTING_MS);
    tickAt(engine, BETTING_MS + 600_000);
    expect(engine.machine.status).toMatchObject({ phase: 'CRASHED', roundId: 'r-000001' });
    expect(eventsOfType(engine, 'engine.round_opened')).toHaveLength(1);
    // Closed late: settled at the reception instant, and the next round opens then.
    engine.machine.handle(roundClosed('r-000001'));
    expect(engine.machine.status).toMatchObject({ phase: 'BETTING', roundId: 'r-000002' });
    const [settled] = eventsOfType(engine, 'engine.round_settled');
    const [crashed] = eventsOfType(engine, 'engine.round_crashed');
    expect((settled?.settledAtMs ?? 0) - (crashed?.crashedAtMs ?? 0)).toBe(600_000);
    tickAt(engine, BETTING_MS + 600_000 + BETTING_MS - 0.001);
    expect(engine.machine.status.phase).toBe('BETTING');
  });

  it('ignores a closure that is not the one it waits for', () => {
    const engine = scripted([findSeed((cents) => cents > 500), fictitiousSeed('next')]);
    engine.machine.start();
    engine.machine.handle(roundClosed('r-000001'));
    tickAt(engine, BETTING_MS + 1);
    engine.machine.handle(roundClosed('r-000001'));
    tickAt(engine, 200_000);
    expect(engine.machine.status.phase).toBe('CRASHED');
    engine.machine.handle(roundClosed('r-000000'));
    engine.machine.handle(roundClosed('r-000001', true));
    tickAt(engine, 300_000);
    expect(engine.machine.status).toMatchObject({ phase: 'CRASHED', roundId: 'r-000001' });
    expect(engine.logger.lines.filter((line) => line.event === 'round_closed_ignored')).toHaveLength(4);
    engine.machine.handle(roundClosed('r-000001'));
    expect(engine.machine.status.roundId).toBe('r-000002');
  });
});

describe('RoundMachine — voided round (SPEC §8, D-037, D-056)', () => {
  it('voided during BETTING: seed revealed anyway, no crash, SETTLED with the void marker after the closure', () => {
    const seed = findSeed((cents) => cents > 300);
    const engine = scripted([seed, fictitiousSeed('next')]);
    engine.machine.start();
    engine.machine.handle(betPlaced('r-000001', 'b-1'));
    tickAt(engine, 2_000);
    expect(engine.machine.abortRound()).toBe(true);
    expect(engine.machine.abortRound()).toBe(false);

    const [voided] = eventsOfType(engine, 'engine.round_voided');
    expect(voided).toMatchObject({
      eventId: 'engine.round_voided:r-000001',
      reason: 'ENGINE_ABORT',
      voidedInState: 'BETTING',
      seed,
      crashPointCents: crashPointOf(seed),
    });
    expect(engine.output.outputs.slice(-3).map(describeOutput)).toEqual(['engine.round_voided', 'snapshot:SETTLED', 'broadcast:round.voided']);
    expect(engine.output.snapshots.at(-1)).toMatchObject({ state: 'SETTLED', voided: true, startedAtMs: null, seed });
    expect(engine.output.messages.at(-1)).toEqual({
      type: 'round.voided',
      roundId: 'r-000001',
      reason: 'ENGINE_ABORT',
      voidedInState: 'BETTING',
      crashPoint: crashPointOf(seed),
      seed,
    });
    expect(engine.machine.status).toMatchObject({ phase: 'VOIDED', roundState: 'SETTLED' });

    // Nothing joins or leaves a voided round, and it never starts.
    engine.machine.handle(betPlaced('r-000001', 'b-2'));
    engine.machine.handle(cancelRequested('r-000001', 'b-1'));
    tickAt(engine, 60_000);
    expect(engine.output.events.slice(-2).map((event) => [event.type, 'code' in event ? event.code : null])).toEqual([
      ['engine.bet_refused', 'BETTING_CLOSED'],
      ['engine.cancel_refused', 'BETTING_CLOSED'],
    ]);
    expect(eventsOfType(engine, 'engine.round_started')).toEqual([]);
    expect(eventsOfType(engine, 'engine.round_opened')).toHaveLength(1);

    // The closure of a crashed round is not the one expected; the voided one is.
    engine.machine.handle(roundClosed('r-000001', false));
    expect(engine.machine.status.phase).toBe('VOIDED');
    engine.machine.handle(roundClosed('r-000001', true));
    expect(eventsOfType(engine, 'engine.round_settled')).toEqual([expect.objectContaining({ roundId: 'r-000001', voided: true })]);
    expect(eventsOfType(engine, 'engine.round_crashed')).toEqual([]);
    expect(engine.machine.status).toMatchObject({ phase: 'BETTING', roundId: 'r-000002' });
  });

  it('voided during RUNNING: the published seed and crash point verify with the parameters of round.betting', () => {
    const seed = findSeed((cents) => cents > 1_000);
    const engine = scripted([seed, fictitiousSeed('next')]);
    engine.machine.start();
    tickAt(engine, BETTING_MS + 2_000);
    expect(engine.machine.abortRound()).toBe(true);
    const [voided] = eventsOfType(engine, 'engine.round_voided');
    const [betting] = engine.output.messages;
    if (betting?.type !== 'round.betting' || voided === undefined) throw new Error('missing outputs');
    expect(voided).toMatchObject({ reason: 'ENGINE_ABORT', voidedInState: 'RUNNING' });
    expect(
      verifyRound({
        seed: voided.seed,
        previousSeed: betting.seedHash,
        publicSalt: TEST_PUBLIC_SALT,
        houseEdgeBps: betting.houseEdgeBps,
        maxMultiplierCents: betting.maxMultiplierCents,
        claimedCrashPointCents: voided.crashPointCents,
      }).verdict,
    ).toBe('VERIFIED');
    expect(engine.output.snapshots.at(-1)).toMatchObject({ state: 'SETTLED', voided: true });
    expect(engine.output.snapshots.at(-1)?.state === 'SETTLED' && engine.output.snapshots.at(-1)).toMatchObject({
      startedAtMs: eventsOfType(engine, 'engine.round_started')[0]?.startedAtMs,
    });
    engine.machine.handle(roundClosed('r-000001', true));
    expect(engine.machine.status.roundId).toBe('r-000002');
  });

  it('a round that has crashed cannot be voided: its result stands (D-037)', () => {
    const engine = scripted([findSeed((cents) => cents === 100), fictitiousSeed('next')]);
    engine.machine.start();
    // The abort comes after the crash instant, before any tick noticed the crash.
    engine.clock.advanceTo(BETTING_MS + 50);
    expect(engine.machine.abortRound()).toBe(false);
    expect(engine.machine.status.phase).toBe('CRASHED');
    expect(eventsOfType(engine, 'engine.round_voided')).toEqual([]);
    expect(eventsOfType(engine, 'engine.round_crashed')).toHaveLength(1);
  });

  it('there is nothing to void before the start', () => {
    const engine = createTestEngine();
    expect(engine.machine.abortRound()).toBe(false);
    expect(engine.output.outputs).toEqual([]);
  });
});

describe('RoundMachine — numbering and identity of the events (D-058, D-059)', () => {
  it('numbers its events from lastEventSeq + 1 without gap across rounds, stamps its epoch and derives the eventId', () => {
    const engine = createTestEngine({ chainLength: 60, machine: { engineEpoch: 7, lastEventSeq: 1_234 } });
    engine.machine.start();
    let n = 0;
    driveRounds({
      ...engine,
      stepMs: 333,
      rounds: 50,
      onTick: () => {
        const roundId = engine.machine.status.roundId;
        if (roundId !== null && n % 3 === 0) engine.machine.handle(betPlaced(roundId, `b-${String(n)}`));
        n += 1;
      },
    });
    const events = engine.output.events;
    expect(events.length).toBeGreaterThan(250);
    events.forEach((event, index) => {
      expect(event.seq).toBe(1_235 + index);
      expect(event.engineEpoch).toBe(7);
      expect(event.eventId).toBe(deriveEventId(event.type, event.roundId, 'betId' in event ? event.betId : undefined));
    });
    expect(engine.machine.status.lastEventSeq).toBe(1_234 + events.length);
    expect(new Set(events.map((event) => event.eventId)).size).toBe(events.length);
  });

  it('refuses to be built with an invalid position or without a valid configuration (D-030)', () => {
    const build = (machine: { engineEpoch?: number; lastEventSeq?: number }, config = configSnapshot()): TestEngine =>
      createTestEngine({ machine, initialConfig: config });
    expect(() => build({ engineEpoch: 0 })).toThrow(EngineStartupError);
    expect(() => build({ engineEpoch: 1.5 })).toThrow(/INVALID_ENGINE_POSITION/);
    expect(() => build({ lastEventSeq: -1 })).toThrow(/INVALID_ENGINE_POSITION/);
    expect(() => build({}, configSnapshot({ maxMultiplierCents: 100 }))).toThrow(/INVALID_GAME_CONFIG.*maxMultiplierCents/);
    expect(() => build({}, configSnapshot({ minBet: 10, maxBet: 5 }))).toThrow(/INVALID_GAME_CONFIG/);
    expect(() => build({}, { ...configSnapshot(), configVersion: 0 })).toThrow(/INVALID_GAME_CONFIG/);
  });
});

describe('RoundMachine — it stops rather than guess (D-030)', () => {
  const crashNow = findSeed((cents) => cents === 100);

  it('halts when the seed chain is exhausted, after settling the last round', () => {
    const engine = scripted([crashNow]);
    engine.machine.start();
    tickAt(engine, BETTING_MS);
    engine.machine.handle(roundClosed('r-000001'));
    tickAt(engine, BETTING_MS + CRASHED_MS);
    expect(engine.machine.status).toMatchObject({ phase: 'HALTED', haltCode: 'SEED_CHAIN_EXHAUSTED', roundId: null });
    const count = engine.output.outputs.length;
    expect(engine.output.events.at(-1)?.type).toBe('engine.round_settled');
    tickAt(engine, 1_000_000);
    engine.machine.handle(betPlaced('r-000001', 'b-1'));
    expect(engine.output.outputs).toHaveLength(count + 1);
    expect(engine.output.events.at(-1)).toMatchObject({ type: 'engine.bet_refused', code: 'ROUND_NOT_FOUND' });
    expect(engine.logger.lines.at(-1)).toEqual({ level: 'error', event: 'engine_halted', context: { code: 'SEED_CHAIN_EXHAUSTED' } });
  });

  it('never opens a round whose chain index is not above the watermark of the bets service', () => {
    const engine = createTestEngine({ seedSource: scriptedSeedSource([crashNow], 41), initialConfig: { ...configSnapshot(), chainWatermark: 41 } });
    engine.machine.start();
    expect(engine.machine.status).toMatchObject({ phase: 'HALTED', haltCode: 'CHAIN_INDEX_NOT_ABOVE_WATERMARK' });
    expect(engine.output.outputs).toEqual([]);

    const ok = createTestEngine({ seedSource: scriptedSeedSource([crashNow, crashNow], 42), initialConfig: { ...configSnapshot(), chainWatermark: 41 } });
    ok.machine.start();
    expect(ok.machine.status.phase).toBe('BETTING');
    // The watermark published later (same version, bets service restarted) is taken into account.
    ok.machine.handle({ type: 'bets.config_published', emittedAtMs: 1, snapshot: { ...configSnapshot(), chainWatermark: 43 } });
    tickAt(ok, BETTING_MS);
    ok.machine.handle(roundClosed('r-000001'));
    tickAt(ok, BETTING_MS + CRASHED_MS);
    expect(ok.machine.status.haltCode).toBe('CHAIN_INDEX_NOT_ABOVE_WATERMARK');
  });

  it('never uses a chain index twice, nor a seed whose fingerprint or shape is wrong, nor an invalid round identifier', () => {
    const repeating = { publicSalt: TEST_PUBLIC_SALT, next: () => ({ chainIndex: 5, seed: crashNow, seedHash: sha256Hex(crashNow) }) };
    const engine = createTestEngine({ seedSource: repeating });
    engine.machine.start();
    tickAt(engine, BETTING_MS);
    engine.machine.handle(roundClosed('r-000001'));
    tickAt(engine, BETTING_MS + CRASHED_MS);
    expect(engine.machine.status.haltCode).toBe('CHAIN_INDEX_NOT_INCREASING');

    const halted = (seedSource: Parameters<typeof createTestEngine>[0], expected: string): void => {
      const broken = createTestEngine(seedSource);
      broken.machine.start();
      expect(broken.machine.status.haltCode).toBe(expected);
      expect(broken.output.outputs).toEqual([]);
      expect(JSON.stringify(broken.logger.lines)).not.toContain(crashNow);
    };
    halted({ seedSource: { publicSalt: TEST_PUBLIC_SALT, next: () => ({ chainIndex: 0, seed: crashNow, seedHash: crashNow }) } }, 'SEED_FINGERPRINT_MISMATCH');
    halted({ seedSource: { publicSalt: TEST_PUBLIC_SALT, next: () => ({ chainIndex: 0, seed: crashNow.toUpperCase(), seedHash: sha256Hex(crashNow) }) } }, 'SEED_SOURCE_INVALID');
    halted({ seedSource: { publicSalt: TEST_PUBLIC_SALT, next: () => ({ chainIndex: -1, seed: crashNow, seedHash: sha256Hex(crashNow) }) } }, 'SEED_SOURCE_INVALID');
    halted({ seedSource: scriptedSeedSource([crashNow]), roundIds: { next: () => 'round:with.forbidden chars' } }, 'ROUND_ID_INVALID');
    halted({ seedSource: { publicSalt: '', next: () => ({ chainIndex: 0, seed: crashNow, seedHash: sha256Hex(crashNow) }) } }, 'DRAW_REJECTED');
  });
});

describe('RoundMachine — what J2-K1 does not do', () => {
  it('a cashout request is counted and left undecided: no decision and no refusal before J2-K2', () => {
    const engine = scripted([findSeed((cents) => cents > 1_000)]);
    engine.machine.start();
    engine.machine.handle(betPlaced('r-000001', 'b-1'));
    tickAt(engine, BETTING_MS + 1_000);
    const before = engine.output.outputs.length;
    engine.machine.handle(ENGINE_COMMAND_EXAMPLES['gateway.cashout_requested']);
    expect(engine.output.outputs).toHaveLength(before);
    expect(engine.machine.status.unarbitratedCashoutRequests).toBe(1);
    expect(engine.logger.lines.at(-1)?.event).toBe('cashout_request_not_arbitrated');
  });
});
