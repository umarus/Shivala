import { inspect } from 'node:util';

import { elapsedMsToReach, roundHmac, verifyRound } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { deriveEventId, TEST_GAME_CONFIG, toPublicGameConfig } from '@shivala/protocol';
import type { EngineEvent, PublicRoundSnapshot, ServerMessage } from '@shivala/protocol';
import { beforeAll, describe, expect, it } from 'vitest';

import { RoundMachine } from './round-machine.js';
import { createRandomRoundIdSource, createSequentialRoundIdSource } from './round-ids.js';
import type { RoundIdSource } from './round-ids.js';
import { createChainSeedSource } from './seed-source.js';
import { betPlaced, cancelRequested, configSnapshot, TEST_PUBLIC_SALT, testChain } from './testing/fixtures.js';
import { ManualClock } from './testing/manual-clock.js';
import { driveRounds } from './testing/round-driver.js';
import { scanTranscript, Transcript } from './testing/transcript.js';
import type { TranscriptEntry } from './testing/transcript.js';

/**
 * The validation of PLAN J2-K1 on a large number of rounds, simulated clock, no real waiting.
 * One run of 10 000 rounds is observed entirely: every output, every log line, and renderings
 * of the machine taken while rounds are in progress.
 */

const ROUNDS = 10_000;
const STEP_MS = 250;
/** The scans of 10 000 rounds take several seconds on a small machine: not the default 5 s. */
const SCAN_TIMEOUT_MS = 120_000;

interface Run {
  readonly transcript: Transcript;
  readonly seedIndex: Map<string, number>;
  readonly seeds: readonly string[];
  readonly probes: number;
  readonly ticks: number;
}

interface RunOptions {
  readonly rounds: number;
  readonly label: string;
  readonly roundIds?: RoundIdSource;
  /** Rounds during which the machine is rendered at every tick; afterwards, never. */
  readonly probedRounds: number;
  /** Give the round up every N ticks (0: never). */
  readonly abortEveryTicks: number;
  /** Publish a new configuration when this many rounds are settled. */
  readonly configChanges: ReadonlyMap<number, Parameters<typeof configSnapshot>[0]>;
}

function run(options: RunOptions): Run {
  const chain = testChain(options.rounds + 5, options.label);
  const seeds = Array.from(chain.seeds(), (entry) => entry.seed);
  const seedIndex = new Map(seeds.map((seed, index) => [seed, index] as const));
  const transcript = new Transcript();
  const clock = new ManualClock();
  const machine = new RoundMachine(
    {
      clock,
      seedSource: createChainSeedSource(chain, { publicSalt: TEST_PUBLIC_SALT, nextIndex: 0 }),
      roundIds: options.roundIds ?? createSequentialRoundIdSource(),
      output: transcript.sink,
      logger: transcript.logger,
    },
    { engineEpoch: 1, lastEventSeq: 0, initialConfig: configSnapshot() },
  );
  machine.start();

  let ticks = 0;
  let probes = 0;
  let bets = 0;
  let settled = 0;
  let scanned = 0;
  let configVersion = 1;
  const total = driveRounds({
    machine,
    clock,
    output: transcript.output,
    stepMs: STEP_MS,
    rounds: options.rounds,
    onTick: () => {
      ticks += 1;
      const { roundId } = machine.status;
      // Traffic of the bets service and of the gateways, at a pace unrelated to the rounds.
      if (roundId !== null && ticks % 5 === 0) {
        bets += 1;
        const betId = `b-${String(bets)}`;
        machine.handle(betPlaced(roundId, betId, { playerId: `p-${String(bets % 97)}`, slot: bets % 2 === 0 ? 1 : 2 }));
        if (bets % 4 === 0) machine.handle(cancelRequested(roundId, betId, `p-${String(bets % 97)}`));
        if (bets % 11 === 0) {
          machine.handle({
            type: 'gateway.cashout_requested',
            requestId: `req-${String(bets)}`,
            playerId: `p-${String(bets % 97)}`,
            betId,
            gatewayReceivedAtMs: clock.wallClockMs(),
          });
        }
      }
      if (options.abortEveryTicks > 0 && ticks % options.abortEveryTicks === 0) machine.abortRound();
      for (; scanned < transcript.output.outputs.length; scanned += 1) {
        const entry = transcript.output.outputs[scanned];
        if (entry?.kind === 'EVENT' && entry.event.type === 'engine.round_settled') {
          settled += 1;
          const change = options.configChanges.get(settled);
          if (change !== undefined) {
            configVersion += 1;
            machine.handle({ type: 'bets.config_published', emittedAtMs: clock.wallClockMs(), snapshot: configSnapshot(change, configVersion) });
          }
        }
      }
      if (settled < options.probedRounds) {
        probes += 1;
        transcript.probe(
          [
            JSON.stringify(machine),
            JSON.stringify(machine.status),
            JSON.stringify(machine.roundSnapshot),
            inspect(machine, { depth: null, showHidden: true, getters: true }),
            String(machine),
          ].join('\n'),
        );
      }
    },
  });
  return { transcript, seedIndex, seeds, probes, ticks: total };
}

function events(entries: readonly TranscriptEntry[]): EngineEvent[] {
  return entries.flatMap((entry) => (entry.kind === 'OUTPUT' && entry.output.kind === 'EVENT' ? [entry.output.event] : []));
}

function messages(entries: readonly TranscriptEntry[]): ServerMessage[] {
  return entries.flatMap((entry) => (entry.kind === 'OUTPUT' && entry.output.kind === 'BROADCAST' ? [entry.output.envelope.message] : []));
}

function snapshots(entries: readonly TranscriptEntry[]): PublicRoundSnapshot[] {
  return entries.flatMap((entry) => (entry.kind === 'OUTPUT' && entry.output.kind === 'SNAPSHOT' ? [entry.output.snapshot] : []));
}

const LIFECYCLE = ['engine.round_opened', 'engine.round_started', 'engine.round_crashed', 'engine.round_settled'];

describe(`RoundMachine — ${String(ROUNDS)} simulated rounds (PLAN J2-K1, validation)`, () => {
  let result: Run;
  let all: EngineEvent[];

  beforeAll(() => {
    result = run({
      rounds: ROUNDS,
      label: 'soak',
      probedRounds: 400,
      abortEveryTicks: 0,
      configChanges: new Map([
        [3_000, { houseEdgeBps: 450, maxMultiplierCents: 20_000, minBet: 200 }],
        [6_000, { houseEdgeBps: 100, maxMultiplierCents: 1_000_000, maxPayoutPerBet: 9_000_000 }],
      ]),
    });
    all = events(result.transcript.entries);
  }, 300_000);

  it('the four states follow one another in order, round after round, and no round overlaps another (SPEC §3)', () => {
    const lifecycle = all.filter((event) => LIFECYCLE.includes(event.type));
    expect(lifecycle).toHaveLength(ROUNDS * 4 + 1);
    for (let round = 0; round < ROUNDS; round += 1) {
      const four = lifecycle.slice(round * 4, round * 4 + 4);
      expect(four.map((event) => event.type)).toEqual(LIFECYCLE);
      expect(new Set(four.map((event) => event.roundId)).size).toBe(1);
    }
    expect(lifecycle.at(-1)?.type).toBe('engine.round_opened');

    const states = snapshots(result.transcript.entries);
    expect(states).toHaveLength(ROUNDS * 4 + 1);
    for (let round = 0; round < ROUNDS; round += 1) {
      const four = states.slice(round * 4, round * 4 + 4);
      expect(four.map((snapshot) => snapshot.state)).toEqual(['BETTING', 'RUNNING', 'CRASHED', 'SETTLED']);
      expect(new Set(four.map((snapshot) => snapshot.roundId)).size).toBe(1);
    }
    // Messages to everyone; the refusals of cashout requests go to one player each (J2-K2).
    const broadcast = messages(result.transcript.entries).filter((message) => message.type !== 'bet.cashout_rejected');
    expect(broadcast).toHaveLength(ROUNDS * 3 + 1);
    for (let round = 0; round < ROUNDS; round += 1) {
      expect(broadcast.slice(round * 3, round * 3 + 3).map((message) => message.type)).toEqual(['round.betting', 'round.started', 'round.crashed']);
    }
  }, SCAN_TIMEOUT_MS);

  it('BETTING lasts 6 000 ms and CRASHED 3 000 ms, and the crash is at the instant given by the inverse of the curve', () => {
    const byRound = new Map<string, Partial<Record<EngineEvent['type'], EngineEvent>>>();
    for (const event of all) {
      const entry = byRound.get(event.roundId) ?? {};
      entry[event.type] = event;
      byRound.set(event.roundId, entry);
    }
    let checked = 0;
    for (const round of byRound.values()) {
      const opened = round['engine.round_opened'];
      const started = round['engine.round_started'];
      const crashed = round['engine.round_crashed'];
      const settled = round['engine.round_settled'];
      if (opened?.type !== 'engine.round_opened' || started?.type !== 'engine.round_started') continue;
      if (crashed?.type !== 'engine.round_crashed' || settled?.type !== 'engine.round_settled') continue;
      checked += 1;
      // Wall-clock stamps are whole milliseconds of exact monotonic instants: at most 1 ms of rounding.
      expect(Math.abs(started.startedAtMs - opened.openedAtMs - 6_000)).toBeLessThanOrEqual(1);
      expect(opened.closesAtMs - opened.openedAtMs).toBe(6_000);
      expect(Math.abs(settled.settledAtMs - crashed.crashedAtMs - 3_000)).toBeLessThanOrEqual(1);
      expect(crashed.elapsedMs).toBe(elapsedMsToReach(crashed.crashPointCents, opened.config.growthRatePerMs));
      expect(Math.abs(crashed.crashedAtMs - started.startedAtMs - crashed.elapsedMs)).toBeLessThanOrEqual(1);
      // The tick that noticed the crash came after the crash instant, never before.
      expect(crashed.emittedAtMs).toBeGreaterThanOrEqual(crashed.crashedAtMs - 1);
      expect(crashed.emittedAtMs - crashed.crashedAtMs).toBeLessThanOrEqual(STEP_MS + 1);
    }
    expect(checked).toBe(ROUNDS);
  }, SCAN_TIMEOUT_MS);

  it('round.crashed carries the crash point and the seed, verified with the parameters of the round.betting of the same round (D-039, D-052, EC-34)', () => {
    const betting = new Map<string, Extract<ServerMessage, { type: 'round.betting' }>>();
    const parameters = new Set<string>();
    let verified = 0;
    for (const message of messages(result.transcript.entries)) {
      if (message.type === 'round.betting') {
        betting.set(message.roundId, message);
        parameters.add(`${String(message.houseEdgeBps)}/${String(message.maxMultiplierCents)}`);
      } else if (message.type === 'round.crashed') {
        const announced = betting.get(message.roundId);
        if (announced === undefined) throw new Error(`round.crashed without round.betting: ${message.roundId}`);
        const verification = verifyRound(
          {
            seed: message.seed,
            previousSeed: announced.seedHash,
            publicSalt: TEST_PUBLIC_SALT,
            houseEdgeBps: announced.houseEdgeBps,
            maxMultiplierCents: announced.maxMultiplierCents,
            claimedCrashPointCents: message.crashPoint,
          },
          nodeHashProvider,
        );
        if (verification.verdict === 'VERIFIED') verified += 1;
      }
    }
    expect(verified).toBe(ROUNDS);
    // The run crossed two changes of the draw parameters.
    expect([...parameters].sort()).toEqual(['100/1000000', '300/100000', '450/20000']);
  }, SCAN_TIMEOUT_MS);

  it('round.betting, the snapshots and engine.round_opened publish toPublicGameConfig of the configuration of the round, and nothing else (D-046)', () => {
    const configs = new Map<string, Extract<EngineEvent, { type: 'engine.round_opened' }>>();
    for (const event of all) if (event.type === 'engine.round_opened') configs.set(event.roundId, event);
    for (const message of messages(result.transcript.entries)) {
      if (message.type !== 'round.betting') continue;
      const opened = configs.get(message.roundId);
      expect(message.publicConfig).toEqual(toPublicGameConfig(opened?.config ?? TEST_GAME_CONFIG));
      expect(message.houseEdgeBps).toBe(opened?.config.houseEdgeBps);
      expect(message.maxMultiplierCents).toBe(opened?.config.maxMultiplierCents);
      expect(message.seedHash).toBe(opened?.seedHash);
    }
    for (const snapshot of snapshots(result.transcript.entries)) {
      const opened = configs.get(snapshot.roundId);
      expect(snapshot.publicConfig).toEqual(toPublicGameConfig(opened?.config ?? TEST_GAME_CONFIG));
      expect([snapshot.houseEdgeBps, snapshot.maxMultiplierCents, snapshot.seedHash]).toEqual([
        opened?.config.houseEdgeBps,
        opened?.config.maxMultiplierCents,
        opened?.seedHash,
      ]);
    }
  }, SCAN_TIMEOUT_MS);

  it('events are numbered 1, 2, 3... without gap or duplicate, and chain indices follow one another (D-058, D-030)', () => {
    all.forEach((event, index) => {
      if (event.seq !== index + 1 || event.engineEpoch !== 1) throw new Error(`event ${String(index)}: seq ${String(event.seq)}`);
      if (event.eventId !== deriveEventId(event.type, event.roundId, 'betId' in event ? event.betId : undefined)) {
        throw new Error(`event ${String(index)}: eventId ${event.eventId}`);
      }
    });
    expect(new Set(all.map((event) => event.eventId)).size).toBe(all.length);
    const opened = all.filter((event) => event.type === 'engine.round_opened');
    opened.forEach((event, index) => expect(event.chainIndex).toBe(index));
    // The chain cursor of a round is written before the round is announced.
    const outputs = result.transcript.output.outputs;
    outputs.forEach((output, index) => {
      if (output.kind !== 'EVENT' || output.event.type !== 'engine.round_opened') return;
      const before = outputs[index - 1];
      expect(before?.kind === 'CHAIN_CURSOR' && before.cursor.roundId === output.event.roundId && before.cursor.chainIndex === output.event.chainIndex).toBe(true);
    });
  }, SCAN_TIMEOUT_MS);

  it('every submission got exactly one answer, written before the start of its round when it is a registration (D-035)', () => {
    const answers = new Map<string, number>();
    const started = new Set<string>();
    const registeredByRound = new Map<string, number>();
    for (const event of all) {
      if (event.type === 'engine.round_started') {
        started.add(event.roundId);
        expect(event.registeredBetCount).toBe(registeredByRound.get(event.roundId) ?? 0);
      } else if (event.type === 'engine.bet_registered') {
        expect(started.has(event.roundId)).toBe(false);
        registeredByRound.set(event.roundId, (registeredByRound.get(event.roundId) ?? 0) + 1);
        answers.set(event.betId, (answers.get(event.betId) ?? 0) + 1);
      } else if (event.type === 'engine.bet_unregistered') {
        expect(started.has(event.roundId)).toBe(false);
        registeredByRound.set(event.roundId, (registeredByRound.get(event.roundId) ?? 0) - 1);
      } else if (event.type === 'engine.bet_refused') {
        answers.set(event.betId, (answers.get(event.betId) ?? 0) + 1);
      }
    }
    expect(answers.size).toBeGreaterThan(100_000);
    expect([...answers.values()].every((count) => count === 1)).toBe(true);
  }, SCAN_TIMEOUT_MS);

  it('bets still active are cashed out at the maximum multiplier when a round reaches it, and never otherwise (D-019)', () => {
    const maxOf = new Map<string, number>();
    const forced = new Map<string, number>();
    let roundsAtMax = 0;
    for (const event of all) {
      if (event.type === 'engine.round_opened') maxOf.set(event.roundId, event.config.maxMultiplierCents);
      if (event.type === 'engine.cashout_decided' && event.kind === 'MAX_MULTIPLIER') {
        expect(event.multiplierCents).toBe(maxOf.get(event.roundId));
        forced.set(event.roundId, (forced.get(event.roundId) ?? 0) + 1);
      }
      if (event.type === 'engine.round_crashed') {
        const atMax = event.crashPointCents === maxOf.get(event.roundId);
        expect(event.crashPointCents).toBeLessThanOrEqual(maxOf.get(event.roundId) ?? 0);
        if (atMax) roundsAtMax += 1;
        else expect(forced.has(event.roundId)).toBe(false);
      }
    }
    // 3 000 rounds capped at 1 000x, 3 000 at 200x, 4 000 at 10 000x: about 20 are expected.
    expect(roundsAtMax).toBeGreaterThan(3);
    expect(forced.size).toBeGreaterThan(0);
    expect(forced.size).toBeLessThanOrEqual(roundsAtMax);
  }, SCAN_TIMEOUT_MS);

  it('no cashout decision carries a multiplier above the crash point of its round, whatever its kind (J2-K2, SPEC §8)', () => {
    const decisions = new Map<string, Extract<EngineEvent, { type: 'engine.cashout_decided' }>[]>();
    const kinds = new Map<string, number>();
    let checked = 0;
    for (const event of all) {
      if (event.type === 'engine.cashout_decided') {
        decisions.set(event.roundId, [...(decisions.get(event.roundId) ?? []), event]);
        kinds.set(event.kind, (kinds.get(event.kind) ?? 0) + 1);
      }
      if (event.type === 'engine.round_crashed') {
        for (const decision of decisions.get(event.roundId) ?? []) {
          expect(decision.multiplierCents).toBeLessThanOrEqual(event.crashPointCents);
          expect(decision.elapsedMs).toBeLessThanOrEqual(event.elapsedMs);
          expect(decision.seq).toBeLessThan(event.seq);
          checked += 1;
        }
        decisions.delete(event.roundId);
      }
    }
    // Every decision was written before the crash of its round, and matched to it.
    expect([...decisions.keys()]).toEqual([]);
    // Few here: the traffic of this run asks for its cashouts during BETTING. The arbitration has
    // its own tests (`cashout-arbitration.test.ts`, and 100 000 rounds in the property test).
    expect(checked).toBeGreaterThan(50);
    expect(kinds.get('MAX_PAYOUT') ?? 0).toBeGreaterThan(0);
  }, SCAN_TIMEOUT_MS);

  it('SECRECY — neither the seed nor the crash point of a round appears anywhere before its reveal: outputs, logs, renderings of the machine (SPEC §3)', () => {
    const scan = scanTranscript(result.transcript.entries, result.seedIndex);
    expect(scan.violations).toEqual([]);
    // What was looked at: every round revealed once, each seed seen at least 6 times AFTER
    // its reveal (event, snapshots, message, fingerprint of the next round), tens of thousands
    // of renderings of the machine, and several hundred thousand entries observed while a
    // round was sealed.
    expect(scan.reveals).toBe(ROUNDS);
    expect(scan.seedOccurrences).toBeGreaterThan(ROUNDS * 6);
    expect(result.probes).toBeGreaterThan(30_000);
    expect(scan.sealedEntries).toBeGreaterThan(150_000);
    expect(result.transcript.entries.length).toBeGreaterThan(400_000);
  }, SCAN_TIMEOUT_MS);

  it('SECRECY — the fingerprint of round N+1 never appears before the seed of round N is revealed (D-062)', () => {
    const entries = result.transcript.entries;
    const revealAt = new Map<string, number>();
    const firstSeen = new Map<string, number>();
    entries.forEach((entry, index) => {
      if (entry.kind !== 'OUTPUT') return;
      const { output } = entry;
      if (output.kind === 'EVENT' && output.event.type === 'engine.round_crashed') revealAt.set(output.event.seed, index);
      const seedHash =
        output.kind === 'EVENT' && output.event.type === 'engine.round_opened'
          ? output.event.seedHash
          : output.kind === 'SNAPSHOT'
            ? output.snapshot.seedHash
            : output.kind === 'BROADCAST' && output.envelope.message.type === 'round.betting'
              ? output.envelope.message.seedHash
              : null;
      if (seedHash !== null && !firstSeen.has(seedHash)) firstSeen.set(seedHash, index);
    });
    let compared = 0;
    for (let n = 0; n < ROUNDS - 1; n += 1) {
      const seedOfN = result.seeds[n] ?? '';
      // The fingerprint of round N+1 is the seed of round N.
      const announced = firstSeen.get(seedOfN);
      const reveal = revealAt.get(seedOfN);
      if (announced === undefined || reveal === undefined) throw new Error(`round ${String(n)}: not observed`);
      expect(announced).toBeGreaterThan(reveal);
      compared += 1;
    }
    expect(compared).toBe(ROUNDS - 1);
  }, SCAN_TIMEOUT_MS);

  it('SECRECY — no identifier made by the engine contains or derives from the seed, its fingerprint, the HMAC or the crash point (D-062, EC-26)', () => {
    const opened = all.filter((event) => event.type === 'engine.round_opened');
    expect(new Set(opened.map((event) => event.roundId)).size).toBe(ROUNDS + 1);
    // With the counter source, identifiers are made of the event type, the round counter and
    // the bet identifier given by the bets service, and of nothing else: no room for a secret.
    for (const event of all) {
      expect(event.roundId).toMatch(/^r-\d{6}$/);
      expect(event.eventId).toMatch(/^engine\.[a-z_]+:r-\d{6}(:b-\d+)?$/);
    }
  }, SCAN_TIMEOUT_MS);
});

describe('RoundMachine — secrecy with rounds given up along the way and random identifiers', () => {
  it('voided rounds reveal their seed with engine.round_voided and nothing leaks before, over 1 500 rounds', () => {
    const result = run({ rounds: 1_500, label: 'voids', probedRounds: 1_500, abortEveryTicks: 61, configChanges: new Map() });
    const scan = scanTranscript(result.transcript.entries, result.seedIndex);
    expect(scan.violations).toEqual([]);
    const all = events(result.transcript.entries);
    const voided = all.filter((event) => event.type === 'engine.round_voided');
    const crashed = all.filter((event) => event.type === 'engine.round_crashed');
    expect(voided.length).toBeGreaterThan(300);
    expect(crashed.length).toBeGreaterThan(300);
    expect(voided.length + crashed.length).toBe(scan.reveals);
    expect(new Set(voided.map((event) => event.voidedInState))).toEqual(new Set(['BETTING', 'RUNNING']));
    // A voided round is settled with the marker and never crashes; the others never carry it.
    const voidedIds = new Set(voided.map((event) => event.roundId));
    for (const event of all) {
      if (event.type === 'engine.round_crashed') expect(voidedIds.has(event.roundId)).toBe(false);
      if (event.type === 'engine.round_settled') expect(event.voided).toBe(voidedIds.has(event.roundId));
    }
    // Every voided round still verifies with what it published.
    const opened = new Map(all.flatMap((event) => (event.type === 'engine.round_opened' ? [[event.roundId, event] as const] : [])));
    for (const event of voided) {
      const announced = opened.get(event.roundId);
      expect(
        verifyRound(
          {
            seed: event.seed,
            previousSeed: announced?.seedHash ?? '',
            publicSalt: TEST_PUBLIC_SALT,
            houseEdgeBps: announced?.config.houseEdgeBps ?? -1,
            maxMultiplierCents: announced?.config.maxMultiplierCents ?? -1,
            claimedCrashPointCents: event.crashPointCents,
          },
          nodeHashProvider,
        ).verdict,
      ).toBe('VERIFIED');
    }
    all.forEach((event, index) => expect(event.seq).toBe(index + 1));
  }, 120_000);

  it('random round identifiers share nothing with the seed, the fingerprint or the HMAC of their round', () => {
    const result = run({
      rounds: 300,
      label: 'uuids',
      roundIds: createRandomRoundIdSource(),
      probedRounds: 0,
      abortEveryTicks: 0,
      configChanges: new Map(),
    });
    const opened = events(result.transcript.entries).filter((event) => event.type === 'engine.round_opened');
    expect(new Set(opened.map((event) => event.roundId)).size).toBe(opened.length);
    let shared = 0;
    for (const event of opened) {
      const seed = result.seeds[event.chainIndex] ?? '';
      const id = event.roundId.replaceAll('-', '');
      for (const secret of [seed, event.seedHash, roundHmac(seed, TEST_PUBLIC_SALT, nodeHashProvider)]) {
        // 10 hexadecimal characters in common would be a 1-in-10^9 accident per round.
        for (let offset = 0; offset + 10 <= id.length; offset += 1) {
          if (secret.includes(id.slice(offset, offset + 10))) shared += 1;
        }
      }
    }
    expect(shared).toBe(0);
    expect(scanTranscript(result.transcript.entries, result.seedIndex).violations).toEqual([]);
  }, 60_000);
});

describe('scanTranscript — the scanner itself sees a leak when there is one', () => {
  const chain = testChain(3, 'scanner');
  const seeds = Array.from(chain.seeds(), (entry) => entry.seed);
  const seedIndex = new Map(seeds.map((seed, index) => [seed, index] as const));
  const cursor = (roundId: string, chainIndex: number): TranscriptEntry => ({
    kind: 'OUTPUT',
    output: { kind: 'CHAIN_CURSOR', cursor: { chainIndex, roundId, updatedAtMs: 1 } },
  });

  it('a seed in a log line, in a rendering or in an identifier before the reveal', () => {
    for (const leak of [
      { kind: 'LOG', level: 'info', event: 'oops', context: { detail: `seed=${seeds[0] ?? ''}` } },
      { kind: 'PROBE', text: `RoundMachine { secret: '${(seeds[0] ?? '').toUpperCase()}' }` },
      { kind: 'LOG', level: 'info', event: 'oops', context: { roundId: `r-${seeds[1] ?? ''}` } },
    ] satisfies TranscriptEntry[]) {
      const scan = scanTranscript([cursor('r-1', 0), leak], seedIndex);
      expect(scan.violations.map((violation) => violation.rule)).toEqual(['SEED_BEFORE_REVEAL']);
    }
  });

  it('the fingerprint of the next round (the seed of the current one) announced too early', () => {
    const scan = scanTranscript([cursor('r-1', 0), cursor('r-2', 1), { kind: 'PROBE', text: `{"seedHash":"${seeds[0] ?? ''}"}` }], seedIndex);
    expect(scan.violations).toEqual([expect.objectContaining({ rule: 'SEED_BEFORE_REVEAL', index: 2 })]);
  });

  it('a field named like the outcome while the round is sealed, even with a harmless value', () => {
    for (const text of ['{"crashPointCents":250}', '{"crashPoint":100}', 'Round { seed: null }', '{"crashElapsedMs":1}']) {
      const scan = scanTranscript([cursor('r-1', 0), { kind: 'PROBE', text }], seedIndex);
      expect(scan.violations.map((violation) => violation.rule)).toEqual(['OUTCOME_FIELD_WHILE_SEALED']);
    }
    expect(scanTranscript([cursor('r-1', 0), { kind: 'PROBE', text: '{"seedHash":"x","houseEdgeBps":300}' }], seedIndex).violations).toEqual([]);
  });
});
