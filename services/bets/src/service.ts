import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { DB_CONSTRAINTS } from '@shivala/db';
import type {
  BetRejectionCode,
  BetsBetPlaced,
  CancelBetRequest,
  CancelBetResponse,
  CancelRejectionCode,
  EngineEvent,
  PlaceBetRequest,
  PlaceBetResponse,
  PlayerStateRequest,
  PlayerStateResponse,
} from '@shivala/protocol';
import { CANCEL_REJECTION_CODES, PLAYER_STATE_ROUNDS, deriveEventId, deriveTxId, owesBetPlacedEvent } from '@shivala/protocol';
import type { DebitResponse, WalletCallResult, WalletClient } from '@shivala/wallet-connector';
import type pg from 'pg';

import type { EngineEventApplication } from './engine-events.js';
import { EngineEventApplier, orderingStateOf } from './engine-events.js';
import { betExposure, forcedCashoutCents } from './money.js';
import { BetNotifier } from './notifier.js';
import type { AlertSink, BetActivationListener, BetsAlert, BetsEventSink, BetsLogger, BetsSettings, WallClock } from './ports.js';
import { DEFAULT_BETS_SETTINGS, silentLogger, systemWallClock } from './ports.js';
import type { RollbackRunReport } from './rollbacks.js';
import { RollbackWorker } from './rollbacks.js';
import type { BetRow, NewBet, RoundRow } from './store.js';
import {
  appendAuditLog,
  betWasActive,
  countWalletTxAttempt,
  findBet,
  findBetByRequestId,
  findBetIdsOwingSubmission,
  findCancelRefusalCode,
  findPlayerBetsOfLatestRounds,
  findRound,
  findUnansweredSubmissions,
  findUnsubmittedBetIdsOfOpenRounds,
  findWalletTx,
  inTransaction,
  insertBetWithDebit,
  insertWalletTx,
  markBetSubmitted,
  recordWalletTxAnswer,
  toBetView,
  touchBetSubmissionSent,
  transitionBet,
  violatedConstraint,
} from './store.js';
import { validatePlacement } from './validation.js';
import type { DebitAnswerRule } from './wallet-outcomes.js';
import { DEBIT_ANSWER_RULES, debitAnswerKey, debitRuleRequiresRollback, rejectionCodeOfCancelledBet } from './wallet-outcomes.js';

/**
 * Placement and cancellation of bets (PLAN J2-M3; ARCHITECTURE §8.3, §8.7).
 *
 * The answer to `bet.place` and to `bet.cancel` is the RETURN VALUE of this class, the future
 * HTTP answer of the internal API: nothing is published to a player from here (D-053).
 *
 * Path of a bet:
 *  1. validation, then ONE transaction records the bet `PENDING` with its debit to send; the
 *     database arbitrates the slot (D-054), the `requestId` (SPEC §7) and the cap of the round (D-061);
 *  2. the debit is sent, and replayed with the same `txId` while its outcome is unknown and
 *     betting is open. Every attempt is counted, before it is sent, in a transaction that holds
 *     the round FOR SHARE: none is counted once `engine.round_started` is applied (W-1);
 *  3. debit applied: the bet is marked "submitted" in a transaction (S-1), THEN
 *     `bets.bet_placed` is written (S-2). The mark is the outbox: the event is written again at
 *     start-up and every `resubmitAfterMs` while the bet owes it (S-4);
 *  4. the request waits for what the engine events make of the bet (`engine.bet_registered`,
 *     `engine.bet_refused`, `engine.round_started`), applied by `applyEngineEvent`, on this
 *     replica or on another one: the database is read, never a memory of this process.
 *
 * A request that cannot learn the outcome in time throws `OutcomeUnknownError` (HTTP 503):
 * the caller replays the same `requestId` and gets the answer of the same bet.
 */

/** The outcome of the request is not known yet: neither accepted nor refused. Replay the same request. */
export class OutcomeUnknownError extends Error {
  override readonly name = 'OutcomeUnknownError';
}

export interface BetsServiceDependencies {
  readonly pool: pg.Pool;
  readonly wallet: WalletClient;
  /** Durable stream bets service -> engine. */
  readonly events: BetsEventSink;
  readonly alerts?: AlertSink;
  readonly logger?: BetsLogger;
  readonly clock?: WallClock;
  readonly settings?: Partial<BetsSettings>;
  readonly activation?: BetActivationListener;
  /** Identifier of a new bet. Default: a random UUID. Never derived from the request. */
  readonly generateBetId?: () => string;
  /**
   * S-4: applies every engine event that can be read now. Called before any re-emission: the
   * answer of the engine may already be in the stream. Plugged by the reader of the stream.
   */
  readonly drainEngineEvents?: () => Promise<void>;
}

type Recorded = { readonly kind: 'RECORDED' } | { readonly kind: 'REJECTED'; readonly code: BetRejectionCode } | { readonly kind: 'REQUEST_ID_EXISTS' };

type AttemptStart =
  | { readonly kind: 'SEND'; readonly bet: BetRow }
  /** The debit is already applied (previous life of the service): only the mark is missing. */
  | { readonly kind: 'MARK'; readonly bet: BetRow }
  | { readonly kind: 'STOP' };

type AnswerEffect = 'RETRY' | 'SUBMITTED' | 'DONE';

interface LocalAttempts {
  counted: number;
  inFlight: boolean;
}

const LOCAL_ATTEMPTS_KEPT = 50_000;
const KNOWN_BALANCES_KEPT = 50_000;

const isOpen = (round: RoundRow | null): round is RoundRow => round !== null && round.state === 'BETTING' && !round.voided;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const describe = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');

export class BetsService {
  readonly #pool: pg.Pool;
  readonly #wallet: WalletClient;
  readonly #events: BetsEventSink;
  readonly #alerts: AlertSink;
  readonly #logger: BetsLogger;
  readonly #clock: WallClock;
  readonly #settings: BetsSettings;
  readonly #generateBetId: () => string;
  readonly #drainEngineEvents: (() => Promise<void>) | undefined;

  readonly #notifier = new BetNotifier();
  readonly #applier: EngineEventApplier;
  readonly #rollbacks: RollbackWorker;

  /** Debit drivers of this process, by bet: one at most per bet. */
  readonly #drivers = new Map<string, Promise<void>>();
  /** Debit attempts this process counted, by bet (W-2). */
  readonly #localAttempts = new Map<string, LocalAttempts>();
  /** Last balance the wallet returned for a player (D-062, EC-42). Display only. */
  readonly #balances = new Map<string, number>();
  /** Bets already reported by `BET_SUBMISSION_UNANSWERED` (S-7): one alert per bet and process. */
  readonly #unansweredAlerted = new Set<string>();
  readonly #unreadableDebitAlerted = new Set<string>();

  /** A rollback was left unsent by the last run (W-2 wait, or a replay to come). */
  #rollbacksWaiting = false;
  #timer: NodeJS.Timeout | null = null;
  #ticking: Promise<void> | null = null;
  #stopped = false;

  constructor(deps: BetsServiceDependencies) {
    this.#pool = deps.pool;
    this.#wallet = deps.wallet;
    this.#events = deps.events;
    this.#alerts = deps.alerts ?? { raise: (): void => undefined };
    this.#logger = deps.logger ?? silentLogger;
    this.#clock = deps.clock ?? systemWallClock;
    this.#settings = { ...DEFAULT_BETS_SETTINGS, ...deps.settings };
    this.#generateBetId = deps.generateBetId ?? randomUUID;
    this.#drainEngineEvents = deps.drainEngineEvents;
    this.#rollbacks = new RollbackWorker({
      pool: this.#pool,
      wallet: this.#wallet,
      alerts: this.#alerts,
      logger: this.#logger,
      settings: this.#settings,
      localDebitAttempts: (betId) => this.#localAttempts.get(betId) ?? null,
      onBalance: (playerId, balance) => {
        this.#rememberBalance(playerId, balance);
      },
    });
    this.#applier = new EngineEventApplier({
      pool: this.#pool,
      notifier: this.#notifier,
      alerts: this.#alerts,
      logger: this.#logger,
      ...(deps.activation === undefined ? {} : { activation: deps.activation }),
      onRollbackRecorded: () => {
        this.#sendRollbacksSoon();
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Public API: the three routes of J2-M3, the engine events, the life cycle
  // ---------------------------------------------------------------------------

  /** `placeBet` of the internal API. Idempotent by `requestId`. */
  async placeBet(request: PlaceBetRequest): Promise<PlaceBetResponse> {
    const existing = await findBetByRequestId(this.#pool, request.requestId);
    if (existing !== null) return this.#replayPlacement(existing, request);

    const round = await findRound(this.#pool, request.roundId);
    const refusal = validatePlacement(request, round, this.#clock.nowMs());
    if (refusal !== null || round === null) return this.#rejected(refusal ?? 'ROUND_NOT_FOUND', null, request.playerId);

    const bet: NewBet = {
      id: this.#generateBetId(),
      roundId: round.id,
      playerId: request.playerId,
      slot: request.slot,
      amount: request.amount,
      autoCashoutCents: request.autoCashoutCents,
      forcedCashoutCents: forcedCashoutCents(request.amount, round.config.maxPayoutPerBet),
      exposure: betExposure(request.amount, request.autoCashoutCents, round.config),
      requestId: request.requestId,
    };
    const recorded = await this.#record(bet);
    if (recorded.kind === 'REQUEST_ID_EXISTS') {
      // Double click: the other copy of the request recorded the bet first. Same answer.
      const winner = await findBetByRequestId(this.#pool, request.requestId);
      if (winner === null) throw new OutcomeUnknownError('the requestId is taken by a bet that cannot be read yet');
      return this.#replayPlacement(winner, request);
    }
    if (recorded.kind === 'REJECTED') return this.#rejected(recorded.code, null, request.playerId);

    this.#drive(bet.id);
    return this.#awaitPlacement(bet.id);
  }

  /** `cancelBet` of the internal API. The bet is the idempotency key (D-062). */
  async cancelBet(request: CancelBetRequest): Promise<CancelBetResponse> {
    const first = await this.#cancelAnswer(request, false);
    if (first !== null) return first;

    const bet = await findBet(this.#pool, request.betId);
    if (bet === null) return { outcome: 'REJECTED', code: 'BET_NOT_FOUND' };
    try {
      await this.#events.write({
        type: 'bets.cancel_requested',
        eventId: deriveEventId('bets.cancel_requested', bet.roundId, bet.id),
        roundId: bet.roundId,
        emittedAtMs: this.#clock.nowMs(),
        betId: bet.id,
        playerId: bet.playerId,
      });
    } catch (error) {
      this.#logger.error('cancel_request_not_written', { betId: bet.id, error: describe(error) });
      throw new OutcomeUnknownError('the cancellation could not be handed to the engine');
    }

    const deadline = performance.now() + this.#settings.answerTimeoutMs;
    for (;;) {
      const answer = await this.#cancelAnswer(request, true);
      if (answer !== null) return answer;
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new OutcomeUnknownError('the engine has not answered the cancellation yet');
      await this.#notifier.wait(request.betId, Math.min(this.#settings.outcomePollMs, remaining));
    }
  }

  /** `playerState` of the internal API (D-068): bets that hold a slot in the two most recent rounds. */
  async playerState(request: PlayerStateRequest): Promise<PlayerStateResponse> {
    const bets = await findPlayerBetsOfLatestRounds(this.#pool, request.playerId, PLAYER_STATE_ROUNDS);
    const balance = await this.#wallet.getBalance({ playerId: request.playerId });
    if (balance.outcome === 'OK') this.#rememberBalance(request.playerId, balance.balance);
    return {
      playerId: request.playerId,
      bets: bets.map(toBetView),
      balance: balance.outcome === 'OK' ? balance.balance : null,
    };
  }

  /** Applies one durable engine event, in the order of `seq` (ARCHITECTURE §8.9). */
  applyEngineEvent(event: EngineEvent): Promise<EngineEventApplication> {
    return this.#applier.apply(event);
  }

  /**
   * What a (re)started service owes before it serves: the events of the bets already marked
   * (S-4), the debits of the bets left `PENDING` in a round that is still open, the rollbacks
   * still to send. Safe to call on a running service and on several replicas.
   */
  async recover(): Promise<void> {
    await this.resubmitOwedBets(0);
    for (const betId of await findUnsubmittedBetIdsOfOpenRounds(this.#pool)) this.#drive(betId);
    await this.#rollbacks.run();
  }

  /** Starts the background loop: rollbacks to replay (W-4), events to re-emit (S-4), S-7 alert. */
  start(): void {
    if (this.#timer !== null || this.#stopped) return;
    this.#timer = setInterval(() => {
      if (this.#ticking !== null) return;
      this.#ticking = this.#tick().finally(() => {
        this.#ticking = null;
      });
    }, this.#settings.backgroundIntervalMs);
    this.#timer.unref();
  }

  /** Stops the loop and waits for what this process has in flight. The service is not reusable. */
  async stop(): Promise<void> {
    this.#stopped = true;
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#timer = null;
    await this.#ticking;
    await Promise.allSettled([...this.#drivers.values()]);
  }

  /** Sends every rollback that is due now (W-2, W-4). */
  sendDueRollbacks(): Promise<RollbackRunReport> {
    return this.#rollbacks.run();
  }

  /**
   * S-4: writes `bets.bet_placed` again for every bet that owes it and whose last emission is
   * at least `minAgeMs` old, after having applied the engine events that can be read. Then
   * S-7: reports the submissions left without an answer. Returns the bets re-emitted.
   */
  async resubmitOwedBets(minAgeMs: number = this.#settings.resubmitAfterMs): Promise<readonly string[]> {
    await this.#drainEngineEvents?.();
    const emitted: string[] = [];
    for (const betId of await findBetIdsOwingSubmission(this.#pool, minAgeMs)) {
      const bet = await findBet(this.#pool, betId);
      if (bet === null || !owesBetPlacedEvent(orderingStateOf(bet))) continue;
      if (await this.#emitBetPlaced(bet)) emitted.push(bet.id);
    }
    for (const stalled of await findUnansweredSubmissions(this.#pool, this.#settings.submissionUnansweredAlertMs)) {
      if (this.#unansweredAlerted.has(stalled.betId)) continue;
      this.#unansweredAlerted.add(stalled.betId);
      this.#raise({ code: 'BET_SUBMISSION_UNANSWERED', context: { betId: stalled.betId, roundId: stalled.roundId, waitingMs: stalled.waitingMs } });
    }
    return emitted;
  }

  // ---------------------------------------------------------------------------
  // Placement
  // ---------------------------------------------------------------------------

  /** One transaction: the bet `PENDING` and its debit to send. The database arbitrates. */
  async #record(bet: NewBet): Promise<Recorded> {
    try {
      return await inTransaction<Recorded>(this.#pool, async (client) => {
        // FOR SHARE: the start of the round waits for us, or we see it (O-7).
        if (!isOpen(await findRound(client, bet.roundId, 'SHARE'))) return { kind: 'REJECTED', code: 'BETTING_CLOSED' };
        await insertBetWithDebit(client, bet);
        return { kind: 'RECORDED' };
      });
    } catch (error) {
      switch (violatedConstraint(error)) {
        case DB_CONSTRAINTS.betRequestId:
          return { kind: 'REQUEST_ID_EXISTS' };
        case DB_CONSTRAINTS.betSlotHolder:
          // Two copies of one request collide on the slot as well: the requestId decides first.
          return (await findBetByRequestId(this.#pool, bet.requestId)) === null ? { kind: 'REJECTED', code: 'SLOT_TAKEN' } : { kind: 'REQUEST_ID_EXISTS' };
        case DB_CONSTRAINTS.roundExposureCap:
          return { kind: 'REJECTED', code: 'ROUND_EXPOSURE_EXCEEDED' };
        default:
          throw error;
      }
    }
  }

  /** The `requestId` already designates a bet: same answer, nothing new (SPEC §1, D-062). */
  async #replayPlacement(existing: BetRow, request: PlaceBetRequest): Promise<PlaceBetResponse> {
    const sameRequest =
      existing.playerId === request.playerId &&
      existing.roundId === request.roundId &&
      existing.slot === request.slot &&
      existing.amount === request.amount &&
      existing.autoCashoutCents === request.autoCashoutCents;
    // Says nothing about the other request, not even whether it belongs to this player.
    if (!sameRequest) return this.#rejected('REQUEST_ID_CONFLICT', null, request.playerId);
    return this.#awaitPlacement(existing.id);
  }

  async #awaitPlacement(betId: string): Promise<PlaceBetResponse> {
    const deadline = performance.now() + this.#settings.answerTimeoutMs;
    for (;;) {
      const bet = await findBet(this.#pool, betId);
      if (bet === null) throw new OutcomeUnknownError('the bet cannot be read');
      const answer = await this.#placementAnswer(bet);
      if (answer !== null) return answer;
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new OutcomeUnknownError('the outcome of the bet is not known yet');
      await this.#notifier.wait(betId, Math.min(this.#settings.outcomePollMs, remaining));
    }
  }

  /** Answer of a recorded bet, rebuilt from the database alone; `null` while it is `PENDING`. */
  async #placementAnswer(bet: BetRow): Promise<PlaceBetResponse | null> {
    switch (bet.status) {
      case 'PENDING':
        return null;
      case 'ACTIVE':
      case 'CASHED':
      case 'LOST':
        return this.#accepted(bet);
      case 'REFUNDED':
        // Accepted then refunded with its round, or never registered by the engine.
        return (await betWasActive(this.#pool, bet.id)) ? this.#accepted(bet) : this.#rejected('BETTING_CLOSED', bet.id, bet.playerId);
      case 'CANCELLED': {
        // Accepted, then cancelled by the player: the placement itself was accepted.
        if (bet.statusTrigger === 'PLAYER_CANCELLED') return this.#accepted(bet);
        const debit = await findWalletTx(this.#pool, bet.id, 'DEBIT');
        const code = rejectionCodeOfCancelledBet(bet.statusTrigger ?? 'DEBIT_UNRESOLVED_AT_CLOSE', debit ?? { status: 'UNRESOLVED', walletCode: null });
        return this.#rejected(code, bet.id, bet.playerId);
      }
    }
  }

  #accepted(bet: BetRow): PlaceBetResponse {
    return { outcome: 'ACCEPTED', bet: toBetView(bet), balance: this.#balances.get(bet.playerId) ?? null };
  }

  #rejected(code: BetRejectionCode, betId: string | null, playerId: string): PlaceBetResponse {
    return { outcome: 'REJECTED', code, betId, balance: this.#balances.get(playerId) ?? null };
  }

  // ---------------------------------------------------------------------------
  // Debit, mark, event
  // ---------------------------------------------------------------------------

  /** Starts the debit driver of a bet unless this process already runs one. Never throws. */
  #drive(betId: string): void {
    if (this.#drivers.has(betId) || this.#stopped) return;
    const driver = this.#runDebit(betId)
      .catch((error: unknown) => {
        // The bet stays as the database has it: the close of betting or a restart settles it.
        this.#logger.error('debit_driver_failed', { betId, error: describe(error) });
      })
      .finally(() => {
        this.#drivers.delete(betId);
        this.#notifier.notify(betId);
      });
    this.#drivers.set(betId, driver);
  }

  async #runDebit(betId: string): Promise<void> {
    while (!this.#stopped) {
      const start = await this.#beginDebitAttempt(betId);
      if (start.kind === 'STOP') return;
      if (start.kind === 'MARK') {
        if (await this.#markSubmitted(betId)) await this.#emitBetPlaced(start.bet);
        return;
      }
      const { bet } = start;
      let answer: WalletCallResult<DebitResponse>;
      try {
        answer = await this.#wallet.debit({ txId: deriveTxId(bet.id, 'DEBIT'), playerId: bet.playerId, roundId: bet.roundId, betId: bet.id, amount: bet.amount });
      } finally {
        // W-2: from here this process has no debit request in flight for the bet.
        const local = this.#localAttempts.get(betId);
        if (local !== undefined) local.inFlight = false;
        if (this.#rollbacksWaiting) this.#sendRollbacksSoon();
      }
      const effect = await this.#applyDebitAnswer(bet, answer);
      this.#notifier.notify(betId);
      if (effect === 'SUBMITTED') await this.#emitBetPlaced(bet);
      if (effect !== 'RETRY') return;
      await sleep(this.#settings.debitRetryDelayMs);
    }
  }

  /**
   * W-1: an attempt exists only if it was counted here, in a transaction that holds the round
   * FOR SHARE and sees it open. The application of `engine.round_started` takes the same row
   * FOR UPDATE: after it, no attempt is counted, so none is sent.
   */
  async #beginDebitAttempt(betId: string): Promise<AttemptStart> {
    const local = this.#localAttempts.get(betId) ?? { counted: 0, inFlight: false };
    // Declared in flight BEFORE the attempt is counted: a rollback of this process waits (W-2).
    local.inFlight = true;
    this.#localAttempts.delete(betId);
    this.#localAttempts.set(betId, local);
    if (this.#localAttempts.size > LOCAL_ATTEMPTS_KEPT) {
      for (const [key, value] of this.#localAttempts) {
        if (this.#localAttempts.size <= LOCAL_ATTEMPTS_KEPT) break;
        if (!value.inFlight) this.#localAttempts.delete(key);
      }
    }
    let start: AttemptStart = { kind: 'STOP' };
    try {
      start = await inTransaction<AttemptStart>(this.#pool, async (client) => {
        const found = await findBet(client, betId);
        if (found === null) return { kind: 'STOP' };
        const round = await findRound(client, found.roundId, 'SHARE');
        if (!isOpen(round)) return { kind: 'STOP' };
        const bet = await findBet(client, betId, 'UPDATE');
        if (bet === null || bet.status !== 'PENDING' || bet.submitted) return { kind: 'STOP' };
        const debit = await findWalletTx(client, betId, 'DEBIT', 'UPDATE');
        if (debit === null) return { kind: 'STOP' };
        if (debit.status === 'SUCCEEDED') return { kind: 'MARK', bet };
        if (debit.status !== 'PENDING') return { kind: 'STOP' };
        // Intake guard (D-035, point 5): no REPLAY of a debit in the last instants of betting.
        if (debit.attempts > 0 && this.#clock.nowMs() >= round.closesAtMs - round.config.betIntakeGuardMs) return { kind: 'STOP' };
        if (!(await countWalletTxAttempt(client, debit.txId))) return { kind: 'STOP' };
        return { kind: 'SEND', bet };
      });
    } finally {
      if (start.kind === 'SEND') local.counted += 1;
      else local.inFlight = false;
    }
    return start;
  }

  /** Records a final answer of the wallet to the debit and what it makes of the bet, in one transaction. */
  async #applyDebitAnswer(bet: BetRow, answer: WalletCallResult<DebitResponse>): Promise<AnswerEffect> {
    if (answer.outcome === 'UNKNOWN') {
      if (answer.reason === 'INVALID_RESPONSE' && !this.#unreadableDebitAlerted.has(bet.id)) {
        // D-049: an unreadable answer is reported at once; the replay goes on.
        this.#unreadableDebitAlerted.add(bet.id);
        this.#raise({ code: 'WALLET_DEBIT_ANOMALY', context: { betId: bet.id, txId: deriveTxId(bet.id, 'DEBIT'), cause: 'UNREADABLE_ANSWER' } });
      }
      return 'RETRY';
    }
    if (answer.outcome === 'OK') this.#rememberBalance(bet.playerId, answer.balance);

    const rule: DebitAnswerRule = DEBIT_ANSWER_RULES[debitAnswerKey(answer)];
    const walletCode = answer.outcome === 'OK' ? null : answer.code;
    const txId = deriveTxId(bet.id, 'DEBIT');
    const alerts: BetsAlert[] = [];
    let rollbackRecorded = false;

    const effect = await inTransaction<AnswerEffect>(this.#pool, async (client) => {
      const round = await findRound(client, bet.roundId, 'SHARE');
      const current = await findBet(client, bet.id, 'UPDATE');
      const debit = await findWalletTx(client, bet.id, 'DEBIT', 'UPDATE');
      if (current === null || debit === null) return 'DONE';
      if (debit.status !== 'PENDING' || current.status !== 'PENDING') {
        // The bet was refused meanwhile (close of betting): its debit keeps the status it was
        // given then, the rollback is recorded, and this late answer is traced. Nothing moves.
        await appendAuditLog(client, 'debit.answer_after_refusal', { betId: bet.id, playerId: bet.playerId, txId, outcome: answer.outcome, walletCode, debitStatus: debit.status });
        return 'DONE';
      }
      await recordWalletTxAnswer(client, txId, rule.debitStatus, walletCode);
      if (rule.betTransition === null) {
        // Debit applied. S-1: the mark, under the lock shared with the start of the round.
        if (!isOpen(round)) return 'DONE';
        await markBetSubmitted(client, bet.id);
        return 'SUBMITTED';
      }
      await transitionBet(client, bet.id, 'CANCELLED', rule.betTransition);
      const context = { betId: bet.id, roundId: bet.roundId, txId, amount: bet.amount, walletCode };
      if (debitRuleRequiresRollback(rule)) {
        // D-067: handled as an unknown outcome. No further debit, rollback replayed, traced (W-5).
        await insertWalletTx(client, bet.id, 'ROLLBACK', bet.amount);
        await appendAuditLog(client, 'debit.cancelled_unresolved', { ...context, playerId: bet.playerId, cause: 'REQUEST_REJECTED' });
        rollbackRecorded = true;
      }
      if (rule.alert !== null) alerts.push({ code: rule.alert, context: { ...context, cause: answer.outcome } });
      return 'DONE';
    });

    for (const alert of alerts) this.#raise(alert);
    if (rollbackRecorded) this.#sendRollbacksSoon();
    return effect;
  }

  /** S-1 alone, for a bet whose debit was applied before a stop of the service. */
  async #markSubmitted(betId: string): Promise<boolean> {
    return inTransaction(this.#pool, async (client) => {
      const found = await findBet(client, betId);
      if (found === null || !isOpen(await findRound(client, found.roundId, 'SHARE'))) return false;
      const bet = await findBet(client, betId, 'UPDATE');
      if (bet === null || bet.status !== 'PENDING' || bet.submitted) return false;
      await markBetSubmitted(client, betId);
      return true;
    });
  }

  /**
   * S-2: `bets.bet_placed`, written after the transaction of the mark committed and never
   * before; no lock is held. A failure is not an error of the request: the mark is in the
   * database and the event is written again (S-4).
   */
  async #emitBetPlaced(bet: BetRow): Promise<boolean> {
    const event: BetsBetPlaced = {
      type: 'bets.bet_placed',
      eventId: deriveEventId('bets.bet_placed', bet.roundId, bet.id),
      roundId: bet.roundId,
      emittedAtMs: this.#clock.nowMs(),
      betId: bet.id,
      playerId: bet.playerId,
      slot: bet.slot,
      amount: bet.amount,
      autoCashoutCents: bet.autoCashoutCents,
      forcedCashoutCents: bet.forcedCashoutCents,
    };
    try {
      await this.#events.write(event);
      await touchBetSubmissionSent(this.#pool, bet.id);
      return true;
    } catch (error) {
      this.#logger.error('bet_placed_not_written', { betId: bet.id, roundId: bet.roundId, error: describe(error) });
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Cancellation
  // ---------------------------------------------------------------------------

  /**
   * Answer to `bet.cancel` from the database alone, or `null` when the engine must be asked
   * (`asked` false) or has not answered yet (`asked` true). A refusal is never remembered by
   * this service: it is the state of the bet, or the refusal the engine recorded for it.
   */
  async #cancelAnswer(request: CancelBetRequest, asked: boolean): Promise<CancelBetResponse | null> {
    const bet = await findBet(this.#pool, request.betId);
    // Unknown bet and bet of another player are not told apart, on purpose.
    if (bet === null || bet.playerId !== request.playerId) return { outcome: 'REJECTED', code: 'BET_NOT_FOUND' };
    if (bet.status === 'CANCELLED' && bet.statusTrigger === 'PLAYER_CANCELLED') {
      // D-062: every replay of a successful cancellation answers ACCEPTED; no second rollback.
      return { outcome: 'ACCEPTED', bet: toBetView(bet), balance: this.#balances.get(bet.playerId) ?? null };
    }
    if (bet.status !== 'ACTIVE') return { outcome: 'REJECTED', code: 'BET_NOT_ACTIVE' };
    const refusal = await findCancelRefusalCode(this.#pool, deriveEventId('engine.cancel_refused', bet.roundId, bet.id));
    if (refusal !== null) {
      const code = (CANCEL_REJECTION_CODES as readonly string[]).includes(refusal) ? (refusal as CancelRejectionCode) : 'INTERNAL_ERROR';
      return { outcome: 'REJECTED', code };
    }
    if (!asked && !isOpen(await findRound(this.#pool, bet.roundId))) return { outcome: 'REJECTED', code: 'BETTING_CLOSED' };
    return null;
  }

  // ---------------------------------------------------------------------------
  // Background
  // ---------------------------------------------------------------------------

  async #tick(): Promise<void> {
    try {
      await this.#rollbacks.run();
      await this.resubmitOwedBets();
    } catch (error) {
      this.#logger.error('background_tick_failed', { error: describe(error) });
    }
  }

  #sendRollbacksSoon(): void {
    this.#rollbacksWaiting = true;
    this.#rollbacks
      .run()
      .then((report) => {
        this.#rollbacksWaiting = report.pending > 0;
      })
      .catch((error: unknown) => {
        this.#logger.error('rollback_run_failed', { error: describe(error) });
      });
  }

  #raise(alert: BetsAlert): void {
    this.#logger.warn('alert', { code: alert.code, ...alert.context });
    this.#alerts.raise(alert);
  }

  #rememberBalance(playerId: string, balance: number): void {
    this.#balances.delete(playerId);
    this.#balances.set(playerId, balance);
    if (this.#balances.size > KNOWN_BALANCES_KEPT) {
      const oldest = this.#balances.keys().next();
      if (oldest.done !== true) this.#balances.delete(oldest.value);
    }
  }
}
