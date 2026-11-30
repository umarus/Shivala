/**
 * RTP THROUGH THE ENGINE (PLAN J2-S2). The REAL state machine of the engine (`RoundMachine` of
 * `@shivala/engine`: draw, cashout arbitration, automatic and forced cashouts, maximum
 * multiplier) plays rounds on a simulated clock, with simulated players that keep one fixed
 * strategy each. Nothing here computes a crash point for the engine or decides a cashout.
 *
 * For every round, the tester's own oracle (`@shivala/tests`, exact integer arithmetic) and the
 * tester's own rules say, from the REVEALED seed, what each strategy must have won: the
 * decisions of the engine are compared with it bet by bet ("direct simulation"), and the RTP
 * of each strategy is measured with a 99 % confidence interval.
 *
 * The engine moves no money (D-013): the gain of a decision is computed here with the rule of
 * the bets service (D-021, D-032): `min(floor(stake x multiplier / 100), maxPayoutPerBet)`.
 */
import { createHash } from 'node:crypto';

import { ManualClock, RoundMachine, createChainSeedSource, createSequentialRoundIdSource } from '@shivala/engine';
import type { EngineOutput, OutputSink } from '@shivala/engine';
import { buildSeedChain } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { deriveEventId } from '@shivala/protocol';
import type { EngineEvent, GameConfig } from '@shivala/protocol';
import { basisPointsToHouseEdge, createTestPrng, referenceCrashPointCents } from '@shivala/tests';

import { Z_99 } from './stats.js';
import type { Interval } from './stats.js';

export type Strategy =
  /** Automatic cashout at a fixed target (hundredths). */
  | { readonly kind: 'AUTO'; readonly name: string; readonly stake: number; readonly targetCents: number }
  /** Never cashes out: wins only when the round reaches the maximum multiplier (D-019) or the maximum payout (D-032). */
  | { readonly kind: 'HOLD'; readonly name: string; readonly stake: number }
  /** Manual cashout sent at the instant the curve reaches a fixed multiplier (hundredths). */
  | { readonly kind: 'MANUAL_AT'; readonly name: string; readonly stake: number; readonly atCents: number }
  /** Manual cashout sent at a random instant: the curve is then log-uniform between 1.00x and `upToCents`. */
  | { readonly kind: 'MANUAL_RANDOM'; readonly name: string; readonly stake: number; readonly upToCents: number };

export interface EngineRtpParameters {
  readonly rounds: number;
  readonly config: GameConfig;
  readonly publicSalt: string;
  readonly chainLabel: string;
  readonly strategies: readonly Strategy[];
  /** Seed of the deterministic generator of the random instants. */
  readonly prngSeed: number;
}

export interface StrategyResult {
  readonly name: string;
  readonly kind: Strategy['kind'];
  readonly stake: number;
  readonly bets: number;
  readonly wins: number;
  readonly staked: number;
  readonly paid: number;
  readonly rtp: number;
  /** 99 % confidence interval of the RTP (normal approximation on the return of one bet). */
  readonly rtpInterval: Interval;
  /** RTP the rules predict for this strategy; `null` when it has no closed form here. */
  readonly expectedRtp: number | null;
  readonly decisionsByKind: Readonly<Record<string, number>>;
}

export interface EngineRtpResult {
  readonly rounds: number;
  readonly strategies: readonly StrategyResult[];
  /** Bets whose outcome in the engine differs from the direct simulation, with the first cases. */
  readonly disagreements: number;
  readonly firstDisagreements: readonly string[];
  /** Rounds whose crash point in the engine differs from the tester's oracle. */
  readonly crashPointDisagreements: number;
  /** Bets left out of the comparison because their instant fell within 1e-6 ms of a boundary. */
  readonly ambiguous: number;
  readonly roundsAtFloor: number;
  readonly roundsAtMaximum: number;
  readonly events: number;
}

/** First hundredth at which `stake x multiplier` reaches the cap (D-032). */
export function forcedCashoutCentsOf(stake: number, maxPayoutPerBet: number): number {
  return Math.ceil((maxPayoutPerBet * 100) / stake);
}

export function payoutOf(stake: number, multiplierCents: number, maxPayoutPerBet: number): number {
  const exact = (BigInt(stake) * BigInt(multiplierCents)) / 100n;
  return Number(exact < BigInt(maxPayoutPerBet) ? exact : BigInt(maxPayoutPerBet));
}

/** RTP the rules give to a strategy, when it has a closed form (edge e, P(crash >= x) = (1 - e) / x). */
export function expectedRtpOf(strategy: Strategy, config: GameConfig): number | null {
  const reach = (cents: number): number => (cents <= 100 ? 1 : (1 - config.houseEdgeBps / 10_000) / (cents / 100));
  const forced = forcedCashoutCentsOf(strategy.stake, config.maxPayoutPerBet);
  const at = (cents: number): number => (payoutOf(strategy.stake, cents, config.maxPayoutPerBet) / strategy.stake) * reach(cents);
  switch (strategy.kind) {
    case 'AUTO':
      return at(Math.min(strategy.targetCents, forced, config.maxMultiplierCents));
    case 'HOLD':
      return at(Math.min(forced, config.maxMultiplierCents));
    case 'MANUAL_AT':
      // Sent at the instant the curve reaches m: accepted only if the round goes strictly beyond,
      // that is when the crash point is at least m + 0.01 (SPEC §8: a request at the crash instant is late).
      return strategy.atCents >= Math.min(forced, config.maxMultiplierCents) ? at(Math.min(forced, config.maxMultiplierCents)) : (payoutOf(strategy.stake, strategy.atCents, config.maxPayoutPerBet) / strategy.stake) * reach(strategy.atCents + 1);
    case 'MANUAL_RANDOM':
      return null;
  }
}

class RoundSink implements OutputSink {
  events: EngineEvent[] = [];
  total = 0;

  write(output: EngineOutput): void {
    if (output.kind === 'EVENT') {
      this.events.push(output.event);
      this.total += 1;
    }
  }
}

interface Tally {
  bets: number;
  wins: number;
  staked: number;
  paid: number;
  sumOfSquares: number;
  decisionsByKind: Record<string, number>;
}

const BOUNDARY_GUARD_MS = 1e-6;
const MANUAL_AT_OFFSET_MS = 1e-5;

export function runEngineRtp(parameters: EngineRtpParameters): EngineRtpResult {
  const { config, rounds, strategies, publicSalt } = parameters;
  const k = config.growthRatePerMs;
  const origin = createHash('sha256').update(`shivala-simulation-engine-chain:${parameters.chainLabel}`).digest('hex');
  const chain = buildSeedChain(origin, rounds + 1, { hash: nodeHashProvider });
  const clock = new ManualClock();
  const sink = new RoundSink();
  const machine = new RoundMachine(
    {
      clock,
      seedSource: createChainSeedSource(chain, { publicSalt, nextIndex: 0 }),
      roundIds: createSequentialRoundIdSource('sim'),
      output: sink,
    },
    { engineEpoch: 1, lastEventSeq: 0, initialConfig: { configVersion: 1, config, chainWatermark: null, publishedAtMs: clock.wallClockMs() } },
  );
  const prng = createTestPrng(parameters.prngSeed);
  const random = (): number => prng.nextUint32() / 0x1_0000_0000;
  const tallies: Tally[] = strategies.map(() => ({ bets: 0, wins: 0, staked: 0, paid: 0, sumOfSquares: 0, decisionsByKind: {} }));
  const maxRunMs = Math.log(config.maxMultiplierCents / 100) / k;
  const houseEdge = basisPointsToHouseEdge(config.houseEdgeBps);
  let disagreements = 0;
  let crashPointDisagreements = 0;
  let ambiguous = 0;
  let roundsAtFloor = 0;
  let roundsAtMaximum = 0;
  const firstDisagreements: string[] = [];

  machine.start();
  for (let round = 0; round < rounds; round += 1) {
    const opened = sink.events.find((event) => event.type === 'engine.round_opened');
    if (opened === undefined) {
      throw new Error(`round ${String(round)}: the engine opened no round (status ${JSON.stringify(machine.status)})`);
    }
    const roundId = opened.roundId;
    sink.events = [];
    // --- the bets of the strategies ---
    const requests: { strategy: number; elapsedMs: number }[] = [];
    strategies.forEach((strategy, at) => {
      const betId = `b${String(at)}`;
      machine.handle({
        type: 'bets.bet_placed',
        eventId: deriveEventId('bets.bet_placed', roundId, betId),
        roundId,
        emittedAtMs: clock.wallClockMs(),
        betId,
        playerId: `p${String(at)}`,
        slot: 1,
        amount: strategy.stake,
        autoCashoutCents: strategy.kind === 'AUTO' ? strategy.targetCents : null,
        forcedCashoutCents: forcedCashoutCentsOf(strategy.stake, config.maxPayoutPerBet),
      });
      if (strategy.kind === 'MANUAL_AT') {
        // A hair after the instant of the hundredth, so that no float rounding decides the multiplier.
        requests.push({ strategy: at, elapsedMs: Math.log(strategy.atCents / 100) / k + MANUAL_AT_OFFSET_MS });
      } else if (strategy.kind === 'MANUAL_RANDOM') {
        requests.push({ strategy: at, elapsedMs: Math.round(((random() * Math.log(strategy.upToCents / 100)) / k) * 1_000) / 1_000 });
      }
    });
    // --- the run ---
    const startAt = clock.monotonicMs() + config.bettingDurationMs;
    clock.advanceTo(startAt);
    machine.tick();
    requests.sort((a, b) => a.elapsedMs - b.elapsedMs);
    for (const request of requests) {
      const instant = startAt + request.elapsedMs;
      if (instant > clock.monotonicMs()) {
        clock.advanceTo(instant);
      }
      request.elapsedMs = clock.monotonicMs() - startAt;
      machine.handle({ type: 'gateway.cashout_requested', requestId: `c${String(round)}-${String(request.strategy)}`, playerId: `p${String(request.strategy)}`, betId: `b${String(request.strategy)}`, gatewayReceivedAtMs: clock.wallClockMs() });
    }
    clock.advanceTo(Math.max(clock.monotonicMs(), Math.ceil(startAt + maxRunMs + config.crashedDurationMs + 1)));
    machine.tick();
    const crash = sink.events.find((event) => event.type === 'engine.round_crashed');
    if (crash?.type !== 'engine.round_crashed') {
      throw new Error(`round ${String(round)}: no crash (status ${JSON.stringify(machine.status)})`);
    }
    // --- the tester's direct simulation of this round, from the revealed seed ---
    const crashPoint = referenceCrashPointCents(crash.seed, publicSalt, houseEdge, config.maxMultiplierCents);
    if (crashPoint !== crash.crashPointCents) {
      crashPointDisagreements += 1;
    }
    if (crashPoint === 100) {
      roundsAtFloor += 1;
    }
    if (crashPoint === config.maxMultiplierCents) {
      roundsAtMaximum += 1;
    }
    const crashElapsed = Math.log(crashPoint / 100) / k;
    const decisions = new Map<string, Extract<EngineEvent, { type: 'engine.cashout_decided' }>>();
    for (const event of sink.events) {
      if (event.type === 'engine.cashout_decided') {
        decisions.set(event.betId, event);
      }
    }
    strategies.forEach((strategy, at) => {
      const tally = tallies[at];
      if (tally === undefined) {
        return;
      }
      const forced = forcedCashoutCentsOf(strategy.stake, config.maxPayoutPerBet);
      const threshold = Math.min(strategy.kind === 'AUTO' ? strategy.targetCents : Number.POSITIVE_INFINITY, forced);
      let expectedCents: number | null = null;
      let uncertain = false;
      const request = requests.find((candidate) => candidate.strategy === at);
      if (request !== undefined) {
        const exact = 100 * Math.exp(k * request.elapsedMs);
        const nearCrash = crashElapsed !== 0 && Math.abs(request.elapsedMs - crashElapsed) < BOUNDARY_GUARD_MS;
        if (request.elapsedMs < crashElapsed && exact < threshold) {
          expectedCents = Math.floor(exact);
        }
        uncertain = nearCrash;
      }
      if (expectedCents === null) {
        if (threshold <= crashPoint) {
          expectedCents = threshold;
        } else if (crashPoint === config.maxMultiplierCents) {
          expectedCents = crashPoint;
        }
      }
      const decision = decisions.get(`b${String(at)}`);
      const engineCents = decision?.multiplierCents ?? null;
      if (uncertain) {
        ambiguous += 1;
      } else if (engineCents !== expectedCents) {
        disagreements += 1;
        if (firstDisagreements.length < 10) {
          firstDisagreements.push(`round ${String(round)}, ${strategy.name}: engine ${String(engineCents)}, direct simulation ${String(expectedCents)}, crash point ${String(crashPoint)}`);
        }
      }
      const payout = engineCents === null ? 0 : payoutOf(strategy.stake, engineCents, config.maxPayoutPerBet);
      tally.bets += 1;
      tally.staked += strategy.stake;
      tally.paid += payout;
      tally.sumOfSquares += (payout / strategy.stake) ** 2;
      if (decision !== undefined) {
        tally.wins += 1;
        tally.decisionsByKind[decision.kind] = (tally.decisionsByKind[decision.kind] ?? 0) + 1;
      }
    });
    // --- the closure by the bets service, then the next round ---
    sink.events = [];
    machine.handle({ type: 'bets.round_closed', eventId: deriveEventId('bets.round_closed', roundId), roundId, emittedAtMs: clock.wallClockMs(), voided: false });
    machine.tick();
  }

  return {
    rounds,
    strategies: strategies.map((strategy, at) => {
      const tally = tallies[at] ?? { bets: 0, wins: 0, staked: 0, paid: 0, sumOfSquares: 0, decisionsByKind: {} };
      const rtp = tally.staked === 0 ? 0 : tally.paid / tally.staked;
      const variance = tally.bets < 2 ? 0 : Math.max(0, tally.sumOfSquares / tally.bets - rtp * rtp);
      const halfWidth = tally.bets === 0 ? 0 : Z_99 * Math.sqrt(variance / tally.bets);
      return {
        name: strategy.name,
        kind: strategy.kind,
        stake: strategy.stake,
        bets: tally.bets,
        wins: tally.wins,
        staked: tally.staked,
        paid: tally.paid,
        rtp,
        rtpInterval: { low: rtp - halfWidth, high: rtp + halfWidth },
        expectedRtp: expectedRtpOf(strategy, config),
        decisionsByKind: tally.decisionsByKind,
      };
    }),
    disagreements,
    firstDisagreements,
    crashPointDisagreements,
    ambiguous,
    roundsAtFloor,
    roundsAtMaximum,
    events: sink.total,
  };
}

/** The strategies of the J2-S2 report. Stakes in XOF. */
export function defaultStrategies(config: GameConfig): Strategy[] {
  return [
    { kind: 'AUTO', name: 'auto 1.01x', stake: 1_000, targetCents: 101 },
    { kind: 'AUTO', name: 'auto 1.50x', stake: 1_000, targetCents: 150 },
    { kind: 'AUTO', name: 'auto 2.00x', stake: 1_000, targetCents: 200 },
    { kind: 'AUTO', name: 'auto 10x', stake: 1_000, targetCents: 1_000 },
    { kind: 'AUTO', name: 'auto 100x', stake: 1_000, targetCents: 10_000 },
    { kind: 'HOLD', name: 'never cashes out (small stake)', stake: 100 },
    { kind: 'AUTO', name: `auto 100x, stake ${String(config.maxBet)} (maximum payout)`, stake: config.maxBet, targetCents: 10_000 },
    { kind: 'HOLD', name: 'never cashes out, stake 70 000 (maximum payout)', stake: 70_000 },
    { kind: 'MANUAL_AT', name: 'manual at the instant of 2.00x', stake: 1_000, atCents: 200 },
    { kind: 'MANUAL_RANDOM', name: 'manual at a random instant (curve 1x to 20x)', stake: 1_000, upToCents: 2_000 },
  ];
}
