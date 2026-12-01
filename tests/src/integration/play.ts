import { createHash } from 'node:crypto';

import type { EngineEvent, GameConfig, PlaceBetRequest, PlaceBetResponse } from '@shivala/protocol';

import { basisPointsToHouseEdge } from '../fairness/fairness-adapter.js';
import type { TestPrng } from '../fairness/prng.js';
import { referenceCrashPointCents } from '../fairness/reference.js';
import { PUBLIC_SALT, curveCentsAt, forcedCentsOf, instantOfCents, payoutOf } from './bench.js';
import type { Bench } from './bench.js';

/**
 * J2-S1 — random play on the REAL engine driven by a manual clock, with the tester's own model
 * of every bet: what was staked, and what the bet must be worth once the seed is revealed.
 *
 * The model reads NOTHING from the services to decide an expected gain:
 * - the crash point comes from the revealed seed through the tester's oracle (`reference.ts`,
 *   exact integer arithmetic, J1-S1), never from `crashPointCents` of the event;
 * - the multiplier of a manual cashout comes from the instant at which the TEST moved the clock
 *   and sent the request, through the curve `m(t) = exp(k t)` of SPEC §2;
 * - thresholds (automatic target, forced cashout at the maximum payout, maximum multiplier),
 *   rounding (D-021) and caps (D-019, D-032) are recomputed here.
 *
 * What the services say (events, database rows, wallet books) is then COMPARED with the model.
 */

/** Requests whose instant is closer than this to a boundary of the curve are not judged (float noise). */
const BOUNDARY_GUARD_MS = 1e-6;

export type ExpectedStatus = 'CASHED' | 'LOST' | 'REFUNDED' | 'CANCELLED' | 'REJECTED';

export interface ModelBet {
  readonly requestId: string;
  readonly playerId: string;
  readonly roundId: string;
  readonly slot: 1 | 2;
  readonly amount: number;
  readonly autoCashoutCents: number | null;
  /** `null` when the placement was refused before a bet existed. */
  betId: string | null;
  accepted: boolean;
  rejectionCode: string | null;
  cancelled: boolean;
  /** Manual cashout requests sent for this bet: instant after the start of the run, and their key. */
  readonly manual: { elapsedMs: number; requestId: string }[];
  /** Filled by `judge()` once the round is over. */
  expected: { status: ExpectedStatus; multiplierCents: number | null; payout: number; kind: string | null; ambiguous: boolean } | null;
}

export interface ModelRound {
  readonly index: number;
  readonly roundId: string;
  readonly opened: Extract<EngineEvent, { type: 'engine.round_opened' }>;
  readonly config: GameConfig;
  /** Instant of the tester's model of the engine clock at which betting opened. */
  readonly openAt: number;
  readonly startAt: number;
  readonly bets: ModelBet[];
  /** `null`: played to its crash. Otherwise the state in which the test aborted it, and when. */
  voided: { inState: 'BETTING' | 'RUNNING'; elapsedMs: number } | null;
  seed: string | null;
  /** Crash point according to the tester's oracle, from the revealed seed. */
  crashPointCents: number | null;
}

export interface PlayStats {
  rounds: number;
  voidedRounds: number;
  placements: number;
  accepted: number;
  rejected: Record<string, number>;
  cancelled: number;
  replays: number;
  manualRequests: number;
  lateRequests: number;
  cashed: Record<string, number>;
  lost: number;
  refunded: number;
  staked: number;
  paid: number;
  ambiguous: number;
  maxMultiplierRounds: number;
}

export const emptyStats = (): PlayStats => ({
  rounds: 0,
  voidedRounds: 0,
  placements: 0,
  accepted: 0,
  rejected: {},
  cancelled: 0,
  replays: 0,
  manualRequests: 0,
  lateRequests: 0,
  cashed: {},
  lost: 0,
  refunded: 0,
  staked: 0,
  paid: 0,
  ambiguous: 0,
  maxMultiplierRounds: 0,
});

const sha256Hex = (hex: string): string => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

export interface PlayOptions {
  readonly players: readonly string[];
  readonly prng: TestPrng;
  /** Probability that a round is aborted by the engine (half in BETTING, half in RUNNING). */
  readonly voidProbability?: number;
  /** Largest stake drawn; defaults to `maxBet` of the configuration. */
  readonly maxStake?: number;
}

/** Plays rounds one after the other and keeps the model of each. */
export class Player {
  readonly rounds: ModelRound[] = [];
  readonly stats = emptyStats();
  readonly problems: string[] = [];
  readonly #bench: Bench;
  readonly #options: PlayOptions;
  #requests = 0;
  /** Instant of the model at which the next round opens (0: the engine starts with the clock at 0). */
  #nextOpenAt = 0;
  #previousSeed: string | null = null;

  constructor(bench: Bench, options: PlayOptions) {
    if (bench.clock === null) {
      throw new Error('the random play needs the manual clock');
    }
    this.#bench = bench;
    this.#options = options;
  }

  #random(): number {
    return this.#options.prng.nextUint32() / 0x1_0000_0000;
  }

  #int(min: number, max: number): number {
    return min + Math.floor(this.#random() * (max - min + 1));
  }

  #requestId(kind: string): string {
    this.#requests += 1;
    return `s1-${kind}-${String(this.#requests)}-${this.#options.prng.nextUint32().toString(16)}`;
  }

  #clockTo(instant: number): void {
    const clock = this.#bench.clock;
    if (clock !== null && instant > clock.monotonicMs()) {
      clock.advanceTo(instant);
    }
  }

  #now(): number {
    return this.#bench.clock?.monotonicMs() ?? 0;
  }

  #problem(text: string): void {
    this.problems.push(text);
  }

  /** Plays one complete round and judges it. */
  async playRound(): Promise<ModelRound> {
    const bench = this.#bench;
    const index = this.rounds.length;
    const { tap } = bench;
    this.#clockTo(this.#nextOpenAt);
    await bench.until(`round ${String(index)} opens`, () => tap.events('engine.round_opened').length > index);
    const opened = tap.events('engine.round_opened')[index];
    if (opened === undefined) {
      throw new Error('no opening event');
    }
    const config = opened.config;
    const openAt = this.#nextOpenAt;
    const startAt = openAt + config.bettingDurationMs;
    const round: ModelRound = { index, roundId: opened.roundId, opened, config, openAt, startAt, bets: [], voided: null, seed: null, crashPointCents: null };
    this.rounds.push(round);
    this.stats.rounds += 1;

    // The opening instant the engine publishes is the one of the tester's model (wall = origin + monotonic).
    const wallOrigin = 1_893_456_000_000;
    if (Math.abs(opened.openedAtMs - (wallOrigin + openAt)) > 1) {
      this.#problem(`round ${String(index)}: openedAtMs ${String(opened.openedAtMs)} is not the modelled opening ${String(wallOrigin + openAt)}`);
    }
    if (opened.closesAtMs - opened.openedAtMs !== config.bettingDurationMs) {
      this.#problem(`round ${String(index)}: closesAtMs - openedAtMs is not the betting duration`);
    }

    await this.#placeBets(round);
    await this.#cancelSome(round);

    const voidDraw = this.#random();
    const voidProbability = this.#options.voidProbability ?? 0;
    if (voidDraw < voidProbability / 2) {
      // Engine failure during BETTING: every bet is refunded (SPEC §8).
      await bench.engineIdle();
      const voided = await bench.engine?.abortRound();
      if (voided !== true) {
        throw new Error('the engine did not void a round in BETTING');
      }
      round.voided = { inState: 'BETTING', elapsedMs: 0 };
      this.#nextOpenAt = this.#now();
      await this.#finish(round);
      return round;
    }

    this.#clockTo(startAt);
    await bench.until(`round ${String(index)} starts`, () => tap.events('engine.round_started').some((event) => event.roundId === round.roundId));

    const crashed = (): boolean => tap.events('engine.round_crashed').some((event) => event.roundId === round.roundId);
    const k = config.growthRatePerMs;
    const maxRunMs = instantOfCents(config.maxMultiplierCents, k);

    // Manual cashouts at random instants of the run, in increasing order.
    const active = round.bets.filter((bet) => bet.accepted && !bet.cancelled);
    const plan: { bet: ModelBet; elapsedMs: number }[] = [];
    for (const bet of active) {
      if (this.#random() < 0.45) {
        const count = this.#random() < 0.2 ? 2 : 1;
        for (let n = 0; n < count; n += 1) {
          // Log-uniform target between 1.00x and 12x, then the instant at which the curve is there.
          const target = Math.exp(this.#random() * Math.log(12));
          plan.push({ bet, elapsedMs: Math.round((Math.log(target) / k) * 1_000) / 1_000 });
        }
      }
    }
    plan.sort((a, b) => a.elapsedMs - b.elapsedMs);
    const abortAfter = voidDraw < voidProbability ? this.#int(0, plan.length) : -1;
    let sent = 0;
    let late = 0;
    for (const step of plan) {
      if (sent === abortAfter) {
        break;
      }
      if (crashed()) {
        // The round is over: two more requests are still sent, WITHOUT moving the clock (it is
        // already past the crash instant); they must be refused and pay nothing.
        if (late >= 2) {
          break;
        }
        late += 1;
        this.stats.lateRequests += 1;
      } else {
        this.#clockTo(startAt + step.elapsedMs);
      }
      const requestId = this.#requestId('cash');
      step.bet.manual.push({ elapsedMs: this.#now() - startAt, requestId });
      await bench.requestCashout({ betId: step.bet.betId ?? '', playerId: step.bet.playerId, requestId });
      this.stats.manualRequests += 1;
      // A request replayed with the same key, now and then (same decision expected, one credit).
      if (this.#random() < 0.15) {
        await bench.requestCashout({ betId: step.bet.betId ?? '', playerId: step.bet.playerId, requestId });
        this.stats.replays += 1;
      }
      await bench.engineIdle();
      sent += 1;
    }

    if (abortAfter >= 0 && !crashed()) {
      await bench.engineIdle();
      const elapsedMs = this.#now() - startAt;
      const voided = await bench.engine?.abortRound();
      await bench.pump();
      if (voided === true && !crashed()) {
        round.voided = { inState: 'RUNNING', elapsedMs };
        this.#nextOpenAt = this.#now();
        await this.#finish(round);
        return round;
      }
    }

    if (crashed()) {
      // The crash was noticed at the present instant of the clock: the closure reaches the engine at that instant.
      await bench.until(`the bets service closes round ${String(index)}`, () => tap.betsOf('bets.round_closed').some((event) => event.roundId === round.roundId));
      await bench.engineIdle();
    } else {
      // Past the longest possible run and the pause: the crash and the closure are both seen there.
      this.#clockTo(Math.ceil(startAt + maxRunMs + config.crashedDurationMs + 1));
      await bench.until(`round ${String(index)} crashes`, crashed);
    }
    const closedAt = this.#now();
    const crash = tap.events('engine.round_crashed').find((event) => event.roundId === round.roundId);
    if (crash === undefined) {
      throw new Error('no crash event');
    }
    // The engine settles at the later of: the end of the pause, the reception of the closure.
    const crashAt = startAt + instantOfCents(this.#oracle(round, crash.seed), k);
    this.#nextOpenAt = Math.max(closedAt, crashAt + config.crashedDurationMs);
    this.#clockTo(this.#nextOpenAt);
    if (Math.abs(crash.elapsedMs - (crashAt - startAt)) > 1e-6) {
      this.#problem(`round ${String(index)}: the engine crashed after ${String(crash.elapsedMs)} ms, the curve reaches the crash point after ${String(crashAt - startAt)} ms`);
    }
    await this.#finish(round);
    return round;
  }

  /** The tester's oracle on a revealed seed; records the seed and the crash point in the model. */
  #oracle(round: ModelRound, seed: string): number {
    const cents = referenceCrashPointCents(seed, PUBLIC_SALT, basisPointsToHouseEdge(round.config.houseEdgeBps), round.config.maxMultiplierCents);
    round.seed = seed;
    round.crashPointCents = cents;
    return cents;
  }

  async #placeBets(round: ModelRound): Promise<void> {
    const bench = this.#bench;
    const { config } = round;
    const maxStake = this.#options.maxStake ?? config.maxBet;
    const requests: { model: ModelBet; request: PlaceBetRequest }[] = [];
    for (const playerId of this.#options.players) {
      for (const slot of [1, 2] as const) {
        if (this.#random() < 0.2) {
          continue;
        }
        const shape = this.#random();
        let amount: number;
        if (shape < 0.04) {
          amount = config.minBet - 1; // below the minimum: refused, no debit
        } else if (shape < 0.08) {
          amount = config.maxBet + 1; // above the maximum: refused, no debit
        } else if (shape < 0.2) {
          amount = maxStake; // the largest stake: reaches the maximum payout soonest
        } else if (shape < 0.3) {
          amount = config.minBet;
        } else {
          amount = this.#int(config.minBet, maxStake);
        }
        let autoCashoutCents: number | null = null;
        const auto = this.#random();
        if (auto < 0.12) {
          autoCashoutCents = 101;
        } else if (auto < 0.55) {
          autoCashoutCents = Math.min(config.maxMultiplierCents, Math.floor(100 * Math.exp(this.#random() * Math.log(15))) + 1);
        }
        const model: ModelBet = {
          requestId: this.#requestId('bet'),
          playerId,
          roundId: round.roundId,
          slot,
          amount,
          autoCashoutCents,
          betId: null,
          accepted: false,
          rejectionCode: null,
          cancelled: false,
          manual: [],
          expected: null,
        };
        round.bets.push(model);
        requests.push({ model, request: { requestId: model.requestId, playerId, roundId: round.roundId, slot, amount, autoCashoutCents } });
      }
    }
    this.stats.placements += requests.length;
    const answers = await bench.drive(Promise.all(requests.map(({ request }) => bench.bets.placeBet(request))));
    const replays: Promise<void>[] = [];
    requests.forEach(({ model, request }, at) => {
      const answer = answers[at] as PlaceBetResponse;
      if (answer.outcome === 'ACCEPTED') {
        model.accepted = true;
        model.betId = answer.bet.betId;
        this.stats.accepted += 1;
        this.stats.staked += model.amount;
      } else {
        model.rejectionCode = answer.code;
        model.betId = answer.betId;
        this.stats.rejected[answer.code] = (this.stats.rejected[answer.code] ?? 0) + 1;
      }
      // The same request again, one time in eight: same answer, no second bet, no second debit.
      if (this.#random() < 0.125) {
        this.stats.replays += 1;
        replays.push(
          bench.bets.placeBet(request).then((again) => {
            if (again.outcome !== answer.outcome || (again.outcome === 'ACCEPTED' && answer.outcome === 'ACCEPTED' && again.bet.betId !== answer.bet.betId)) {
              this.#problem(`replayed placement ${request.requestId}: ${JSON.stringify(again)} after ${JSON.stringify(answer)}`);
            }
          }),
        );
      }
    });
    await bench.drive(Promise.all(replays));
  }

  async #cancelSome(round: ModelRound): Promise<void> {
    const bench = this.#bench;
    const targets = round.bets.filter((bet) => bet.accepted && this.#random() < 0.15);
    const answers = await bench.drive(Promise.all(targets.map((bet) => bench.bets.cancelBet({ playerId: bet.playerId, betId: bet.betId ?? '' }))));
    targets.forEach((bet, at) => {
      const answer = answers[at];
      if (answer?.outcome === 'ACCEPTED') {
        bet.cancelled = true;
        this.stats.cancelled += 1;
        this.stats.staked -= bet.amount;
      } else {
        this.#problem(`cancellation of ${String(bet.betId)} during BETTING refused: ${JSON.stringify(answer)}`);
      }
    });
    // A cancellation replayed after its success (EC-28): accepted again, and nothing more moves.
    const [first] = targets;
    if (first !== undefined && first.cancelled) {
      const again = await bench.drive(bench.bets.cancelBet({ playerId: first.playerId, betId: first.betId ?? '' }));
      this.stats.replays += 1;
      if (again.outcome !== 'ACCEPTED') {
        this.#problem(`replayed cancellation of ${String(first.betId)}: ${JSON.stringify(again)}`);
      }
    }
  }

  /** Waits for the end of the round on both sides, then computes what each bet must be worth. */
  async #finish(round: ModelRound): Promise<void> {
    const bench = this.#bench;
    const { tap } = bench;
    if (round.voided !== null) {
      this.stats.voidedRounds += 1;
      await bench.until(`round ${String(round.index)} is voided`, () => tap.events('engine.round_voided').some((event) => event.roundId === round.roundId));
      const voided = tap.events('engine.round_voided').find((event) => event.roundId === round.roundId);
      if (voided !== undefined) {
        this.#oracle(round, voided.seed);
        if (voided.voidedInState !== round.voided.inState) {
          this.#problem(`round ${String(round.index)}: voided in ${voided.voidedInState}, the test aborted it in ${round.voided.inState}`);
        }
        if (voided.crashPointCents !== round.crashPointCents) {
          this.#problem(`round ${String(round.index)}: voided round reveals ${String(voided.crashPointCents)}, the oracle says ${String(round.crashPointCents)}`);
        }
      }
    }
    await bench.until(`round ${String(round.index)} is settled`, () => tap.events('engine.round_settled').some((event) => event.roundId === round.roundId));
    this.judge(round);
  }

  /** The tester's verdict on every bet of a finished round, and on what the engine revealed. */
  judge(round: ModelRound): void {
    const { tap } = this.#bench;
    const { config } = round;
    const k = config.growthRatePerMs;
    const seed = round.seed;
    const crashPoint = round.crashPointCents;
    if (seed === null || crashPoint === null) {
      throw new Error('judge() before the reveal');
    }
    // --- provable fairness of this very round, with the parameters of ITS opening (EC-34) ---
    if (sha256Hex(seed) !== round.opened.seedHash) {
      this.#problem(`round ${String(round.index)}: SHA-256 of the revealed seed is not the published seedHash`);
    }
    if (this.#previousSeed !== null && sha256Hex(seed) !== this.#previousSeed) {
      this.#problem(`round ${String(round.index)}: the revealed seed does not chain to the seed of the previous round`);
    }
    this.#previousSeed = seed;
    const crash = tap.events('engine.round_crashed').find((event) => event.roundId === round.roundId);
    if (crash !== undefined && crash.crashPointCents !== crashPoint) {
      this.#problem(`round ${String(round.index)}: the engine crashed at ${String(crash.crashPointCents)}, the oracle says ${String(crashPoint)}`);
    }
    if (crashPoint === config.maxMultiplierCents) {
      this.stats.maxMultiplierRounds += 1;
    }
    const crashElapsed = instantOfCents(crashPoint, k);

    for (const bet of round.bets) {
      if (!bet.accepted) {
        bet.expected = { status: 'REJECTED', multiplierCents: null, payout: 0, kind: null, ambiguous: false };
        continue;
      }
      if (bet.cancelled) {
        bet.expected = { status: 'CANCELLED', multiplierCents: null, payout: 0, kind: null, ambiguous: false };
        continue;
      }
      if (round.voided?.inState === 'BETTING') {
        bet.expected = { status: 'REFUNDED', multiplierCents: null, payout: 0, kind: null, ambiguous: false };
        this.stats.refunded += 1;
        this.stats.staked -= bet.amount;
        continue;
      }
      const forced = forcedCentsOf(bet.amount, config.maxPayoutPerBet);
      const threshold = Math.min(bet.autoCashoutCents ?? Number.POSITIVE_INFINITY, forced);
      const thresholdKind = bet.autoCashoutCents !== null && bet.autoCashoutCents <= forced ? 'AUTO' : 'MAX_PAYOUT';
      /** The run was seen up to this instant: its crash, or the instant the test voided it. */
      const horizon = round.voided === null ? crashElapsed : round.voided.elapsedMs;
      let ambiguous = false;
      let decided: { multiplierCents: number; kind: string } | null = null;
      for (const request of [...bet.manual].sort((a, b) => a.elapsedMs - b.elapsedMs)) {
        const exact = 100 * Math.exp(k * request.elapsedMs);
        const cents = curveCentsAt(request.elapsedMs, k);
        // A round at 1.00x crashes at the very start: a request at instant 0 is plainly "at or after".
        const nearCrash = crashElapsed !== 0 && Math.abs(request.elapsedMs - crashElapsed) < BOUNDARY_GUARD_MS;
        const nearCent = Math.abs(exact - Math.round(exact)) < 1e-7;
        if (round.voided === null && request.elapsedMs >= crashElapsed) {
          ambiguous ||= nearCrash;
          break; // received at or after the crash instant: refused (SPEC §8)
        }
        if (exact >= threshold) {
          ambiguous ||= nearCent;
          break; // the curve had already reached the threshold: the automatic decision came first
        }
        ambiguous ||= nearCrash || nearCent;
        decided = { multiplierCents: cents, kind: 'MANUAL' };
        break;
      }
      if (decided === null) {
        const reached = round.voided === null ? threshold <= crashPoint : 100 * Math.exp(k * horizon) >= threshold;
        if (reached && threshold <= crashPoint) {
          decided = { multiplierCents: threshold, kind: thresholdKind };
        } else if (round.voided === null && crashPoint === config.maxMultiplierCents) {
          decided = { multiplierCents: crashPoint, kind: 'MAX_MULTIPLIER' };
        }
      }
      if (decided !== null) {
        const payout = payoutOf(bet.amount, decided.multiplierCents, config.maxPayoutPerBet);
        bet.expected = { status: 'CASHED', multiplierCents: decided.multiplierCents, payout, kind: decided.kind, ambiguous };
        this.stats.cashed[decided.kind] = (this.stats.cashed[decided.kind] ?? 0) + 1;
        this.stats.paid += payout;
      } else if (round.voided !== null) {
        bet.expected = { status: 'REFUNDED', multiplierCents: null, payout: 0, kind: null, ambiguous };
        this.stats.refunded += 1;
        this.stats.staked -= bet.amount;
      } else {
        bet.expected = { status: 'LOST', multiplierCents: null, payout: 0, kind: null, ambiguous };
        this.stats.lost += 1;
      }
      if (ambiguous) {
        this.stats.ambiguous += 1;
      }
    }
  }

  /** What each player must hold at the end, from the model alone. */
  expectedBalances(start: Readonly<Record<string, number>>): Record<string, number> {
    const balances: Record<string, number> = { ...start };
    for (const round of this.rounds) {
      for (const bet of round.bets) {
        const expected = bet.expected;
        if (expected === null) {
          throw new Error(`bet ${bet.requestId} was never judged`);
        }
        if (expected.status === 'CASHED') {
          balances[bet.playerId] = (balances[bet.playerId] ?? 0) - bet.amount + expected.payout;
        } else if (expected.status === 'LOST') {
          balances[bet.playerId] = (balances[bet.playerId] ?? 0) - bet.amount;
        }
      }
    }
    return balances;
  }
}
