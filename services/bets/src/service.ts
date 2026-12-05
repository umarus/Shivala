import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { DB_CONSTRAINTS, DB_LEGACY_OPERATOR_ID } from '@shivala/db';
import type {
  BetRejectionCode,
  BetsBetPlaced,
  CancelBetRequest,
  CancelBetResponse,
  CancelRejectionCode,
  DrawParameterScheduleResponse,
  EngineEvent,
  PlaceBetRequest,
  PlaceBetResponse,
  PlayerStateRequest,
  PlayerStateResponse,
  RecentRoundsRequest,
  RecentRoundsResponse,
  RefusedCreditsReport,
  VoidedRoundsRequest,
  VoidedRoundsResponse,
} from '@shivala/protocol';
import { CANCEL_REJECTION_CODES, PLAYER_STATE_ROUNDS, deriveEventId, deriveTxId, owesBetPlacedEvent, refusedCreditsReportSchema } from '@shivala/protocol';
import type { OperatorCurrency } from '@shivala/protocol';
import type {
  BetView as MultiOperatorBetView,
  CancelBetRequest as MultiOperatorCancelBetRequest,
  CancelBetResponse as MultiOperatorCancelBetResponse,
  DrawParameterScheduleRequest as MultiOperatorDrawParameterScheduleRequest,
  DrawParameterScheduleResponse as MultiOperatorDrawParameterScheduleResponse,
  PlaceBetRequest as MultiOperatorPlaceBetRequest,
  PlaceBetResponse as MultiOperatorPlaceBetResponse,
  PlayerStateRequest as MultiOperatorPlayerStateRequest,
  PlayerStateResponse as MultiOperatorPlayerStateResponse,
} from '@shivala/protocol/multi-operator';
import type { DrawParameterScheduleResponseV2, PlayerStateResponseV2 } from '@shivala/protocol/multi-operator';
import { drawParameterScheduleResponseSchemaV2, playerStateResponseSchemaV2 } from '@shivala/protocol/multi-operator';
import type { DebitResponse, OperatorWallets, WalletCallResult, WalletClient } from '@shivala/wallet-connector';
import type pg from 'pg';
import * as v from 'valibot';

import type { BetsWallet, WalletTarget } from './bets-wallet.js';
import { operatorBetsWallet, singleOperatorBetsWallet } from './bets-wallet.js';
import type { GameConfigService } from './config-service.js';
import type { CreditDispatcher } from './credits.js';
import { CreditWorker, LocalCreditDispatcher } from './credits.js';
import type { AppliedCashout, ApplicationStep, EngineEventApplication } from './engine-events.js';
import { EngineEventApplier, orderingStateOf } from './engine-events.js';
import { betExposure, forcedCashoutCents } from './money.js';
import { BetNotifier } from './notifier.js';
import type { AlertSink, BetActivationListener, BetsAlert, BetsBroadcaster, BetsEventSink, BetsLogger, BetsSettings, PlayerNameMasker, WallClock } from './ports.js';
import { DEFAULT_BETS_SETTINGS, silentLogger, systemWallClock } from './ports.js';
import { balanceUpdatedMessage, feedBetMessage, publishCashout, publishValidated, silentBroadcaster } from './publications.js';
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
  findRecentRounds,
  findRefusedCreditTotals,
  findRefusedCredits,
  findRound,
  findRoundsToClose,
  findVoidedRounds,
  insertRefusedCreditPayout,
  findUnansweredSubmissions,
  findUnsubmittedBetIdsOfOpenRounds,
  findOperatorGate,
  findOperatorLimitsNow,
  findOperatorLimitsAt,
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
 * The bets service: placement and cancellation of bets (PLAN J2-M3; ARCHITECTURE §8.3, §8.7),
 * then cashouts, gains, delivery of the credits and closure of the rounds (PLAN J2-M4;
 * ARCHITECTURE §8.4, §8.5).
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
 *
 * End of a round (J2-M4), all of it driven by the engine events applied in order:
 *  5. `engine.cashout_decided`: the decision is cross-checked, the payout computed once, the
 *     bet made `CASHED` and its credit recorded in one transaction (`engine-events.ts`). After
 *     the commit: `bet.cashed` to the player, and the credit is handed to the dispatcher, which
 *     sends it and replays it until the wallet gives a final answer (`credits.ts`);
 *  6. `engine.round_crashed`: bets still active are `LOST`; `engine.round_voided`: bets still
 *     pending or active are `REFUNDED` and their stake is rolled back, confirmed cashouts stand;
 *  7. once the outcome of a round is recorded and none of its bets is `PENDING`, the service
 *     writes `bets.round_closed` (D-025: the gains are RECORDED, not necessarily delivered) and
 *     writes it again until `engine.round_settled` is applied.
 */

/** The outcome of the request is not known yet: neither accepted nor refused. Replay the same request. */
export class OutcomeUnknownError extends Error {
  override readonly name = 'OutcomeUnknownError';
}

export interface BetsServiceDependencies {
  readonly pool: pg.Pool;
  /**
   * The wallet of contract 1.0 (one operator, XOF): the legacy operator only (D-118). Give it,
   * or `operatorWallets`, or both: then it serves the legacy operator only when
   * `operatorWallets` has no client for it.
   */
  readonly wallet?: WalletClient;
  /** J6-M3: one wallet per operator (contract 1.1), chosen by the operator of each bet. */
  readonly operatorWallets?: OperatorWallets;
  /**
   * J6-M3: the state of the room the service plays in (`roomRedisKeys(room).playState`, J6-K1):
   * no new bet while a pause is requested or in force. Default: always `OPEN` (mono-operator).
   */
  readonly roomPlayState?: () => Promise<'OPEN' | 'PAUSE_REQUESTED' | 'PAUSED'>;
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
  /** Broadcast to the gateways (`bet.cashed`, `balance.updated`, `feed.cashout`). Default: publishes nothing. */
  readonly broadcaster?: BetsBroadcaster;
  /** Masked nickname of a player for the public feed (R-8, open; `feed.ts`). Without it neither `feed.bet` nor `feed.cashout` is published. */
  readonly maskPlayerName?: PlayerNameMasker;
  /**
   * What relaunches the pending credits (`BullCreditDispatcher` in production, D-007).
   * Default: the in-process dispatcher, which needs the database only.
   */
  readonly creditDispatcher?: (worker: CreditWorker) => CreditDispatcher;
  /**
   * The game configuration (J2-M5): read again by the background loop, and the source of
   * `drawParameterSchedule`. The process starts it (`config.start()`) before it serves.
   */
  readonly config?: GameConfigService;
  /** Test hook: simulates a stop inside the transaction that applies an engine event. Never set in production. */
  readonly beforeEngineEventStep?: (step: ApplicationStep, event: EngineEvent) => Promise<void> | void;
}

/**
 * J6-M3: a request of `/internal/v2` the gateway should never have sent (a currency that is not
 * the operator's, an unknown operator). HTTP 400: the gateway answers `INVALID_MESSAGE`; nothing
 * is recorded nor debited.
 */
export class BetRequestInvalidError extends Error {
  override readonly name = 'BetRequestInvalidError';
}

/** The operator of the code written for one operator (D-118), in its currency. */
export const LEGACY_WALLET_TARGET: WalletTarget = Object.freeze({ operatorId: DB_LEGACY_OPERATOR_ID, currency: 'XOF' });

const balanceKey = (operatorId: string, playerId: string): string => `${operatorId}\u0000${playerId}`;

const toMultiOperatorView = (view: ReturnType<typeof toBetView>, currency: OperatorCurrency): MultiOperatorBetView => ({ ...view, currency });

/**
 * J6-A3 (D-122) — the operator exists but has no limit in force (created, not yet configured:
 * `initializeOperatorConfig` has not run). Its players cannot bet; `playerState` v2 cannot
 * answer (HTTP 503: the gateway falls back to v1 for that call).
 */
export class OperatorNotConfiguredError extends Error {
  override readonly name = 'OperatorNotConfiguredError';
}

/** Customer service recorded the payment of a gain twice, or of a gain that is not owed. */
export class RefusedCreditPayoutError extends Error {
  override readonly name = 'RefusedCreditPayoutError';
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
  readonly #wallet: BetsWallet;
  readonly #roomPlayState: () => Promise<'OPEN' | 'PAUSE_REQUESTED' | 'PAUSED'>;
  readonly #events: BetsEventSink;
  readonly #alerts: AlertSink;
  readonly #logger: BetsLogger;
  readonly #clock: WallClock;
  readonly #settings: Required<BetsSettings>;
  readonly #generateBetId: () => string;
  readonly #drainEngineEvents: (() => Promise<void>) | undefined;

  readonly #broadcaster: BetsBroadcaster;
  readonly #maskPlayerName: PlayerNameMasker | undefined;
  readonly #config: GameConfigService | undefined;
  /** When this process last read the configuration again (monotonic clock). */
  #configRefreshedAt = Number.NEGATIVE_INFINITY;

  readonly #notifier = new BetNotifier();
  readonly #applier: EngineEventApplier;
  readonly #rollbacks: RollbackWorker;
  readonly #credits: CreditWorker;
  readonly #creditDispatcher: CreditDispatcher;

  /** Debit drivers of this process, by bet: one at most per bet. */
  readonly #drivers = new Map<string, Promise<void>>();
  /** Debit attempts this process counted, by bet (W-2). */
  readonly #localAttempts = new Map<string, LocalAttempts>();
  /** Last balance the wallet returned for a player (D-062, EC-42). Display only. */
  readonly #balances = new Map<string, number>();
  /** Bets already reported by `BET_SUBMISSION_UNANSWERED` (S-7): one alert per bet and process. */
  readonly #unansweredAlerted = new Set<string>();
  readonly #unreadableDebitAlerted = new Set<string>();
  /** Refused credits already reported as overdue (D-066): one alert per credit and process. */
  readonly #overdueAlerted = new Set<string>();
  /** When this process last wrote `bets.round_closed` for a round (monotonic clock). */
  readonly #roundClosedSentAt = new Map<string, number>();

  /** A rollback was left unsent by the last run (W-2 wait, or a replay to come). */
  #rollbacksWaiting = false;
  #timer: NodeJS.Timeout | null = null;
  #ticking: Promise<void> | null = null;
  #stopped = false;

  constructor(deps: BetsServiceDependencies) {
    this.#pool = deps.pool;
    this.#wallet = composeBetsWallet(deps.wallet, deps.operatorWallets);
    this.#roomPlayState = deps.roomPlayState ?? (() => Promise.resolve('OPEN'));
    this.#events = deps.events;
    this.#alerts = deps.alerts ?? { raise: (): void => undefined };
    this.#logger = deps.logger ?? silentLogger;
    this.#clock = deps.clock ?? systemWallClock;
    this.#settings = { ...DEFAULT_BETS_SETTINGS, ...deps.settings };
    this.#generateBetId = deps.generateBetId ?? randomUUID;
    this.#drainEngineEvents = deps.drainEngineEvents;
    this.#broadcaster = deps.broadcaster ?? silentBroadcaster;
    this.#maskPlayerName = deps.maskPlayerName;
    this.#config = deps.config;
    this.#credits = new CreditWorker({
      pool: this.#pool,
      wallet: this.#wallet,
      alerts: { raise: (alert) => this.#raise(alert) },
      logger: this.#logger,
      settings: this.#settings,
      onDelivered: (credit, balance) => {
        this.#onWalletMovementApplied('CREDIT', credit.operatorId, credit.playerId, credit.betId, balance);
      },
    });
    this.#creditDispatcher = deps.creditDispatcher?.(this.#credits) ?? new LocalCreditDispatcher(this.#credits, this.#settings, this.#logger);
    this.#rollbacks = new RollbackWorker({
      pool: this.#pool,
      wallet: this.#wallet,
      alerts: this.#alerts,
      logger: this.#logger,
      settings: this.#settings,
      localDebitAttempts: (betId) => this.#localAttempts.get(betId) ?? null,
      onBalance: (operatorId, playerId, balance, betId) => {
        this.#onWalletMovementApplied('ROLLBACK', operatorId, playerId, betId, balance);
      },
    });
    this.#applier = new EngineEventApplier({
      pool: this.#pool,
      notifier: this.#notifier,
      alerts: this.#alerts,
      logger: this.#logger,
      activation: {
        onBetActive: (bet) => {
          deps.activation?.onBetActive(bet);
          // `feed.bet` (D-053): published once the bet is ACTIVE, when the player has a public name (R-8, provisional).
          const maskedName = this.#maskPlayerName?.(bet.playerId) ?? null;
          const routing = bet.operatorId === undefined || bet.currency === undefined ? undefined : { operatorId: bet.operatorId, currency: bet.currency };
          if (maskedName !== null) publishValidated(this.#broadcaster, this.#logger, { kind: 'ALL' }, feedBetMessage(bet, maskedName), routing);
        },
      },
      onRollbackRecorded: () => {
        this.#sendRollbacksSoon();
      },
      onBetCashed: (cashout) => {
        this.#onBetCashed(cashout);
      },
      onRoundOutcome: (roundId) => {
        this.closeRounds(roundId).catch((error: unknown) => {
          this.#logger.error('round_close_failed', { roundId, error: describe(error) });
        });
      },
      ...(deps.beforeEngineEventStep === undefined ? {} : { beforeStep: deps.beforeEngineEventStep }),
    });
  }

  // ---------------------------------------------------------------------------
  // Public API: the three routes of J2-M3, the engine events, the life cycle
  // ---------------------------------------------------------------------------

  /** `placeBet` of the internal API `/internal/v1` (one operator: the legacy one, in XOF). Idempotent by `requestId`. */
  placeBet(request: PlaceBetRequest): Promise<PlaceBetResponse> {
    return this.#place(request, LEGACY_WALLET_TARGET);
  }

  /**
   * J6-M3 — `placeBet` of `/internal/v2`: the bet of a player OF AN OPERATOR, in its currency.
   * Refused before anything is recorded: a currency that is not the operator's
   * (`BetRequestInvalidError`, nothing debited), a suspended operator or a paused room
   * (`GAME_SUSPENDED`), a player blocked by the operator's staff (`PLAYER_EXCLUDED`). Judged
   * with the limits of the operator in force when the round opened (`findOperatorLimitsAt`).
   */
  async placeBetV2(request: MultiOperatorPlaceBetRequest): Promise<MultiOperatorPlaceBetResponse> {
    const gate = await findOperatorGate(this.#pool, request.operatorId, request.playerId);
    if (gate === null) throw new BetRequestInvalidError(`unknown operator ${request.operatorId}`);
    if (gate.currency !== request.currency) throw new BetRequestInvalidError(`the currency of operator ${request.operatorId} is ${gate.currency}, not ${request.currency}`);
    const target: WalletTarget = { operatorId: request.operatorId, currency: gate.currency };
    const existing = await findBetByRequestId(this.#pool, request.requestId);
    if (existing === null) {
      const balance = this.#balances.get(balanceKey(target.operatorId, request.playerId)) ?? null;
      if (gate.suspended || (await this.#roomPlayState()) !== 'OPEN') return { outcome: 'REJECTED', code: 'GAME_SUSPENDED', betId: null, balance };
      if (gate.playerBlocked) return { outcome: 'REJECTED', code: 'PLAYER_EXCLUDED', betId: null, balance };
    }
    const { operatorId: _operatorId, currency: _currency, ...single } = request;
    const answer = await this.#place(single, target);
    return answer.outcome === 'ACCEPTED' ? { ...answer, bet: toMultiOperatorView(answer.bet, target.currency) } : answer;
  }

  async #place(request: PlaceBetRequest, target: WalletTarget): Promise<PlaceBetResponse> {
    const existing = await findBetByRequestId(this.#pool, request.requestId);
    if (existing !== null) return this.#replayPlacement(existing, request, target);

    const round = await this.#findRoundJustOpened(request.roundId);
    // D-030 for the operator's keys: the legacy operator plays the configuration of its round
    // (mono-operator, as before); another one the limits it had when the round opened.
    const legacy = target.operatorId === LEGACY_WALLET_TARGET.operatorId;
    const limits = round === null || legacy ? null : await findOperatorLimitsAt(this.#pool, target.operatorId, round.id);
    if (round !== null && !legacy && (limits === null || limits.currency !== target.currency)) return this.#rejected('INTERNAL_ERROR', null, target, request.playerId);
    const config = round === null ? null : limits === null ? round.config : { ...round.config, minBet: limits.minBet, maxBet: limits.maxBet, maxPayoutPerBet: limits.maxPayoutPerBet };
    const refusal = validatePlacement(request, round === null || config === null ? null : { ...round, config }, this.#clock.nowMs());
    if (refusal !== null || round === null || config === null) return this.#rejected(refusal ?? 'ROUND_NOT_FOUND', null, target, request.playerId);

    const bet: NewBet = {
      id: this.#generateBetId(),
      operatorId: target.operatorId,
      currency: target.currency,
      roundId: round.id,
      playerId: request.playerId,
      slot: request.slot,
      amount: request.amount,
      autoCashoutCents: request.autoCashoutCents,
      forcedCashoutCents: forcedCashoutCents(request.amount, config.maxPayoutPerBet),
      exposure: betExposure(request.amount, request.autoCashoutCents, config),
      requestId: request.requestId,
    };
    const recorded = await this.#record(bet);
    if (recorded.kind === 'REQUEST_ID_EXISTS') {
      // Double click: the other copy of the request recorded the bet first. Same answer.
      const winner = await findBetByRequestId(this.#pool, request.requestId);
      if (winner === null) throw new OutcomeUnknownError('the requestId is taken by a bet that cannot be read yet');
      return this.#replayPlacement(winner, request, target);
    }
    if (recorded.kind === 'REJECTED') return this.#rejected(recorded.code, null, target, request.playerId);

    this.#drive(bet.id);
    return this.#awaitPlacement(bet.id);
  }

  /**
   * EC-54: the engine announces a round to the players in the same write as
   * `engine.round_opened`, which this service must read before it knows the round. A bet for
   * an unknown round therefore applies the engine events that can be read, then waits up to
   * `unknownRoundWaitMs` for the round to be recorded. Nothing is recorded or debited meanwhile;
   * a round that never existed is refused `ROUND_NOT_FOUND` after the wait.
   */
  async #findRoundJustOpened(roundId: string): Promise<RoundRow | null> {
    const known = await findRound(this.#pool, roundId);
    if (known !== null || this.#settings.unknownRoundWaitMs <= 0) return known;
    const deadline = performance.now() + this.#settings.unknownRoundWaitMs;
    for (;;) {
      await this.#drainEngineEvents?.().catch((error: unknown) => {
        this.#logger.warn('engine_events_not_drained', { error: describe(error) });
      });
      const round = await findRound(this.#pool, roundId);
      const remaining = deadline - performance.now();
      if (round !== null || remaining <= 0 || this.#stopped) return round;
      await sleep(Math.min(this.#settings.outcomePollMs, remaining));
    }
  }

  /**
   * `drawParameterSchedule` of the internal API (D-055, D-063, D-071): the values in force of
   * the five keys bound by the notice and their announced changes, every pending one included.
   */
  async drawParameterSchedule(): Promise<DrawParameterScheduleResponse> {
    if (this.#config === undefined) throw new Error('the game configuration is not plugged into this service');
    return this.#config.schedule();
  }

  /** J6-M3 — `drawParameterSchedule` of `/internal/v2`: the room's draw parameters and the limits of the player's operator, in its minor units. */
  async drawParameterScheduleV2(request: MultiOperatorDrawParameterScheduleRequest): Promise<MultiOperatorDrawParameterScheduleResponse> {
    if (this.#config === undefined) throw new Error('the game configuration is not plugged into this service');
    return this.#config.scheduleOfOperator(request.operatorId);
  }

  /**
   * J6-A3 (D-122) — `drawParameterScheduleV2` (`…/draw-parameters-v2`): the same schedule, each
   * change with its scope (`ROOM` for the draw parameters, `OPERATOR` for the limits).
   */
  async drawParameterScheduleWithScopes(request: MultiOperatorDrawParameterScheduleRequest): Promise<DrawParameterScheduleResponseV2> {
    const schedule = await this.drawParameterScheduleV2(request);
    const roomKeys: readonly string[] = ['houseEdgeBps', 'maxMultiplierCents'];
    return v.parse(drawParameterScheduleResponseSchemaV2, { ...schedule, changes: schedule.changes.map((change) => ({ ...change, scope: roomKeys.includes(change.key) ? 'ROOM' : 'OPERATOR' })) });
  }

  /** `cancelBet` of the internal API `/internal/v1` (legacy operator). The bet is the idempotency key (D-062). */
  cancelBet(request: CancelBetRequest): Promise<CancelBetResponse> {
    return this.#cancel(request, LEGACY_WALLET_TARGET.operatorId);
  }

  /** J6-M3 — `cancelBet` of `/internal/v2`: the bet of another operator is not found, like that of another player. */
  async cancelBetV2(request: MultiOperatorCancelBetRequest): Promise<MultiOperatorCancelBetResponse> {
    const { operatorId, ...single } = request;
    const answer = await this.#cancel(single, operatorId);
    if (answer.outcome !== 'ACCEPTED') return answer;
    const bet = await findBet(this.#pool, request.betId);
    return { ...answer, bet: toMultiOperatorView(answer.bet, bet?.currency ?? 'XOF') };
  }

  async #cancel(request: CancelBetRequest, operatorId: string): Promise<CancelBetResponse> {
    const first = await this.#cancelAnswer(request, false, operatorId);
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
      const answer = await this.#cancelAnswer(request, true, operatorId);
      if (answer !== null) return answer;
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new OutcomeUnknownError('the engine has not answered the cancellation yet');
      await this.#notifier.wait(request.betId, Math.min(this.#settings.outcomePollMs, remaining));
    }
  }

  /**
   * `playerState` of the internal API (D-068, D-077): the bets that hold a slot in the two most
   * recent rounds recorded, the most recent round first, then by slot. NEVER calls the wallet
   * (D-073): `balance` is the last balance a wallet answer gave this process for the player, or `null`.
   */
  async playerState(request: PlayerStateRequest): Promise<PlayerStateResponse> {
    const bets = await findPlayerBetsOfLatestRounds(this.#pool, request.playerId, PLAYER_STATE_ROUNDS);
    return { playerId: request.playerId, bets: bets.map(toBetView), balance: this.#balances.get(balanceKey(LEGACY_WALLET_TARGET.operatorId, request.playerId)) ?? null };
  }

  /** J6-M3 — `playerState` of `/internal/v2`: the bets of the player OF THIS OPERATOR only, in its currency. */
  async playerStateV2(request: MultiOperatorPlayerStateRequest): Promise<MultiOperatorPlayerStateResponse> {
    const gate = await findOperatorGate(this.#pool, request.operatorId, request.playerId);
    if (gate === null) throw new BetRequestInvalidError(`unknown operator ${request.operatorId}`);
    const bets = await findPlayerBetsOfLatestRounds(this.#pool, request.playerId, PLAYER_STATE_ROUNDS, request.operatorId);
    return {
      operatorId: request.operatorId,
      playerId: request.playerId,
      currency: gate.currency,
      bets: bets.map((bet) => toMultiOperatorView(toBetView(bet), bet.currency)),
      balance: this.#balances.get(balanceKey(request.operatorId, request.playerId)) ?? null,
    };
  }

  /**
   * J6-A3 (D-122) — `playerStateV2` (`/internal/v2/players/state-v2`): the answer of
   * `playerState` of `/internal/v2`, plus what the gateway needs to open a session of version 8
   * from this durable source: the room of the operator, its public limits for a bet placed now
   * (`findOperatorLimitsNow`) and the state of the game at its three levels — the room as its
   * engine publishes it (the same reading that refuses a bet), the operator's suspension and the
   * player's block as the back-office recorded them. Never a reason, never who decided.
   */
  async playerStateWithGame(request: MultiOperatorPlayerStateRequest): Promise<PlayerStateResponseV2> {
    const gate = await findOperatorGate(this.#pool, request.operatorId, request.playerId);
    if (gate === null) throw new BetRequestInvalidError(`unknown operator ${request.operatorId}`);
    const reading = await findOperatorLimitsNow(this.#pool, request.operatorId);
    if (reading === null) throw new BetRequestInvalidError(`unknown operator ${request.operatorId}`);
    // As `#place`: the legacy operator plays the configuration of its round, another its own rows.
    const legacy = request.operatorId === LEGACY_WALLET_TARGET.operatorId;
    const limits = legacy && reading.bettingRoundConfig !== null ? reading.bettingRoundConfig : reading.rows;
    if (limits === null) throw new OperatorNotConfiguredError(`operator ${request.operatorId} has no limit in force`);
    const state = await this.playerStateV2(request);
    return v.parse(playerStateResponseSchemaV2, {
      ...state,
      roomId: reading.roomId,
      operatorConfig: { currency: reading.currency, minBet: limits.minBet, maxBet: limits.maxBet, maxPayoutPerBet: limits.maxPayoutPerBet },
      gameState: {
        room: await this.#roomPlayState(),
        operator: gate.suspended ? 'SUSPENDED' : 'ACTIVE',
        player: gate.playerBlocked ? 'EXCLUDED' : 'ACTIVE',
      },
    });
  }

  /** `recentRounds` of the internal API (D-047, D-071): rounds whose crash or voiding is recorded, most recent first. */
  async recentRounds(request: RecentRoundsRequest): Promise<RecentRoundsResponse> {
    return { rounds: [...(await findRecentRounds(this.#pool, request.limit))] };
  }

  /** `voidedRounds` of the internal API (D-056): one page of the public log of voided rounds, and the totals. */
  async voidedRounds(request: VoidedRoundsRequest): Promise<VoidedRoundsResponse> {
    const page = await findVoidedRounds(this.#pool, request.limit, request.beforeChainIndex);
    return { rounds: [...page.rounds], totals: page.totals };
  }

  /**
   * D-066: the state Bet360 customer service consults — every gain whose credit the wallet
   * refused and that is not recorded as paid, oldest refusal first, with the counts. Never a
   * route of the gateway; how it is exposed to an operator is J3-M1.
   */
  async refusedCreditsReport(): Promise<RefusedCreditsReport> {
    return inTransaction(this.#pool, async (client) => {
      // One snapshot: the list and its counts cannot disagree.
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const due = await findRefusedCredits(client, true);
      const totals = await findRefusedCreditTotals(client);
      const asOfMs = Math.max(totals.asOfMs, ...due.map((entry) => entry.refusedAtMs));
      return v.parse(refusedCreditsReportSchema, {
        asOfMs,
        due,
        totals: { due: due.length, overdue: due.filter((entry) => asOfMs > entry.payoutDueAtMs).length, paid: totals.paid },
      });
    });
  }

  /**
   * D-066: records that customer service paid a gain whose credit was refused — an addition,
   * traced in `audit_log` by the database. Neither the bet nor its `wallet_tx` row changes and
   * NO second credit is issued. Rejects with `RefusedCreditPayoutError` when the gain is not
   * owed (unknown, or already recorded as paid).
   */
  async recordRefusedCreditPayout(input: { readonly txId: string; readonly paidBy: string; readonly paymentReference: string }): Promise<{ readonly txId: string; readonly paidAtMs: number }> {
    try {
      return { txId: input.txId, paidAtMs: await insertRefusedCreditPayout(this.#pool, input.txId, input.paidBy, input.paymentReference) };
    } catch (error) {
      if (violatedConstraint(error) !== null) throw new RefusedCreditPayoutError('this gain is not owed: unknown, or its payment is already recorded');
      throw error;
    }
  }

  /**
   * D-066: `REFUSED_CREDIT_PAYOUT_OVERDUE` for every gain still owed 24 hours after its refusal,
   * on the database clock. `clockAdvanceMs` moves that clock forward for this check only: it
   * exists for the tests. Returns the credits reported now.
   */
  async reportOverdueRefusedCredits(clockAdvanceMs = 0): Promise<readonly string[]> {
    const totals = await findRefusedCreditTotals(this.#pool);
    if (totals.due === 0) return [];
    const nowMs = totals.asOfMs + clockAdvanceMs;
    const reported: string[] = [];
    for (const entry of await findRefusedCredits(this.#pool, true)) {
      if (nowMs <= entry.payoutDueAtMs || this.#overdueAlerted.has(entry.txId)) continue;
      this.#overdueAlerted.add(entry.txId);
      this.#raise({ code: 'REFUSED_CREDIT_PAYOUT_OVERDUE', context: { ...entry, overdueMs: nowMs - entry.payoutDueAtMs } });
      reported.push(entry.txId);
    }
    return reported;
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
    // Gains recorded and not delivered when the service stopped; rounds whose closure the engine still waits for.
    await this.#creditDispatcher.rebuild();
    await this.closeRounds(null, true);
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
    await this.#creditDispatcher.close().catch(() => undefined);
  }

  /** Sends every rollback that is due now (W-2, W-4). */
  sendDueRollbacks(): Promise<RollbackRunReport> {
    return this.#rollbacks.run();
  }

  /**
   * Makes sure every credit still `PENDING` in `wallet_tx` is on its way to an attempt: the
   * queue of the credits is rebuilt from the database (D-007). Returns the credits still pending.
   */
  rebuildCreditQueue(): Promise<number> {
    return this.#creditDispatcher.rebuild();
  }

  /**
   * D-025: writes `bets.round_closed` for every round that owes it — outcome recorded, not yet
   * settled by the engine, no bet `PENDING` (so every gain has its `wallet_tx` row). Written
   * again every `roundClosedResendAfterMs` until `engine.round_settled` is applied; the engine
   * ignores a closure it does not wait for. Returns the rounds written now.
   */
  async closeRounds(roundId: string | null = null, force = false): Promise<readonly string[]> {
    const written: string[] = [];
    for (const round of await findRoundsToClose(this.#pool, roundId)) {
      const lastSentAt = this.#roundClosedSentAt.get(round.roundId);
      if (!force && lastSentAt !== undefined && performance.now() - lastSentAt < this.#settings.roundClosedResendAfterMs) continue;
      this.#roundClosedSentAt.set(round.roundId, performance.now());
      try {
        await this.#events.write({
          type: 'bets.round_closed',
          eventId: deriveEventId('bets.round_closed', round.roundId),
          roundId: round.roundId,
          emittedAtMs: this.#clock.nowMs(),
          voided: round.voided,
        });
        written.push(round.roundId);
      } catch (error) {
        // The round still owes its closure: the next turn of the background loop writes it.
        this.#roundClosedSentAt.delete(round.roundId);
        this.#logger.error('round_closed_not_written', { roundId: round.roundId, error: describe(error) });
      }
    }
    if (this.#roundClosedSentAt.size > 1_000) {
      const oldest = this.#roundClosedSentAt.keys().next();
      if (oldest.done !== true) this.#roundClosedSentAt.delete(oldest.value);
    }
    return written;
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
  async #replayPlacement(existing: BetRow, request: PlaceBetRequest, target: WalletTarget): Promise<PlaceBetResponse> {
    const sameRequest =
      existing.operatorId === target.operatorId &&
      existing.playerId === request.playerId &&
      existing.roundId === request.roundId &&
      existing.slot === request.slot &&
      existing.amount === request.amount &&
      existing.autoCashoutCents === request.autoCashoutCents;
    // Says nothing about the other request, not even whether it belongs to this player.
    if (!sameRequest) return this.#rejected('REQUEST_ID_CONFLICT', null, target, request.playerId);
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
        return (await betWasActive(this.#pool, bet.id)) ? this.#accepted(bet) : this.#rejected('BETTING_CLOSED', bet.id, bet, bet.playerId);
      case 'CANCELLED': {
        // Accepted, then cancelled by the player: the placement itself was accepted.
        if (bet.statusTrigger === 'PLAYER_CANCELLED') return this.#accepted(bet);
        const debit = await findWalletTx(this.#pool, bet.id, 'DEBIT');
        const code = rejectionCodeOfCancelledBet(bet.statusTrigger ?? 'DEBIT_UNRESOLVED_AT_CLOSE', debit ?? { status: 'UNRESOLVED', walletCode: null });
        return this.#rejected(code, bet.id, bet, bet.playerId);
      }
    }
  }

  #accepted(bet: BetRow): PlaceBetResponse {
    return { outcome: 'ACCEPTED', bet: toBetView(bet), balance: this.#balances.get(balanceKey(bet.operatorId, bet.playerId)) ?? null };
  }

  #rejected(code: BetRejectionCode, betId: string | null, of: { readonly operatorId: string }, playerId: string): PlaceBetResponse {
    return { outcome: 'REJECTED', code, betId, balance: this.#balances.get(balanceKey(of.operatorId, playerId)) ?? null };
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
        answer = await this.#wallet.debit(bet, { txId: deriveTxId(bet.id, 'DEBIT'), playerId: bet.playerId, roundId: bet.roundId, betId: bet.id, amount: bet.amount });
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
    if (answer.outcome === 'OK') this.#rememberBalance(bet.operatorId, bet.playerId, answer.balance);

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
      } else if (debitRuleRequiresRollback(rule, this.#settings.safetyRollbackAfterRefusedDebit)) {
        // D-076, EC-50 (a): the refusal does not name its debit. The bet is CANCELLED in this
        // very transaction, so the rollback recorded with it can only concern a bet that does
        // not play; it moves nothing if the wallet really refused the debit (D-051).
        await insertWalletTx(client, bet.id, 'ROLLBACK', bet.amount);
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
  async #cancelAnswer(request: CancelBetRequest, asked: boolean, operatorId: string): Promise<CancelBetResponse | null> {
    const bet = await findBet(this.#pool, request.betId);
    // Unknown bet and bet of another player (or of another operator) are not told apart, on purpose.
    if (bet === null || bet.playerId !== request.playerId || bet.operatorId !== operatorId) return { outcome: 'REJECTED', code: 'BET_NOT_FOUND' };
    if (bet.status === 'CANCELLED' && bet.statusTrigger === 'PLAYER_CANCELLED') {
      // D-062: every replay of a successful cancellation answers ACCEPTED; no second rollback.
      return { outcome: 'ACCEPTED', bet: toBetView(bet), balance: this.#balances.get(balanceKey(bet.operatorId, bet.playerId)) ?? null };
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
      await this.#creditDispatcher.rebuild();
      await this.#credits.reportLateCredits();
      await this.reportOverdueRefusedCredits();
      await this.closeRounds();
      await this.#refreshConfig();
    } catch (error) {
      this.#logger.error('background_tick_failed', { error: describe(error) });
    }
  }

  /** J2-M5: the configuration is read again every `configRefreshIntervalMs`; a failure is retried at the next turn. */
  async #refreshConfig(): Promise<void> {
    if (this.#config === undefined || performance.now() - this.#configRefreshedAt < this.#settings.configRefreshIntervalMs) return;
    this.#configRefreshedAt = performance.now();
    try {
      await this.#config.refresh();
    } catch (error) {
      this.#logger.error('config_refresh_failed', { error: describe(error) });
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

  /** After the commit of a cashout: the personal result to the player, then the credit on its way. */
  #onBetCashed(cashout: AppliedCashout): void {
    publishCashout(this.#broadcaster, this.#logger, cashout, this.#balances.get(balanceKey(cashout.bet.operatorId, cashout.bet.playerId)) ?? null, this.#maskPlayerName);
    this.#creditDispatcher.schedule(deriveTxId(cashout.bet.id, 'CREDIT'));
  }

  /**
   * The wallet applied a credit or a rollback: its balance is the last one known for the
   * player, and the player is told (`balance.updated`, protocol 4) with the bet as recorded.
   */
  #onWalletMovementApplied(cause: 'CREDIT' | 'ROLLBACK', operatorId: string, playerId: string, betId: string, balance: number): void {
    this.#rememberBalance(operatorId, playerId, balance);
    findBet(this.#pool, betId)
      .then((bet) => {
        if (bet !== null) publishValidated(this.#broadcaster, this.#logger, { kind: 'PLAYER', playerId }, balanceUpdatedMessage(cause, balance, toBetView(bet)), { operatorId: bet.operatorId, currency: bet.currency });
      })
      .catch((error: unknown) => {
        this.#logger.warn('balance_update_not_published', { betId, error: describe(error) });
      });
  }

  #raise(alert: BetsAlert): void {
    this.#logger.warn('alert', { code: alert.code, ...alert.context });
    this.#alerts.raise(alert);
  }

  #rememberBalance(operatorId: string, playerId: string, balance: number): void {
    const key = balanceKey(operatorId, playerId);
    this.#balances.delete(key);
    this.#balances.set(key, balance);
    if (this.#balances.size > KNOWN_BALANCES_KEPT) {
      const oldest = this.#balances.keys().next();
      if (oldest.done !== true) this.#balances.delete(oldest.value);
    }
  }
}

/** The wallet of each operator: 1.1 clients per operator, the 1.0 client for the legacy operator when given. */
function composeBetsWallet(single: WalletClient | undefined, perOperator: OperatorWallets | undefined): BetsWallet {
  if (single === undefined && perOperator === undefined) throw new Error('the bets service needs a wallet: `wallet`, `operatorWallets`, or both');
  const legacy = single === undefined ? null : singleOperatorBetsWallet(single, LEGACY_WALLET_TARGET.operatorId);
  const routed = perOperator === undefined ? null : operatorBetsWallet(perOperator);
  // An operator the per-operator wallets serve goes there, the legacy one included; the 1.0
  // client serves the legacy operator when the per-operator wallets do not.
  const pick = (target: WalletTarget): BetsWallet => {
    if (routed !== null && (legacy === null || perOperator?.operatorIds.includes(target.operatorId) === true)) return routed;
    if (legacy !== null) return legacy;
    throw new Error('unreachable: no wallet');
  };
  return {
    debit: (target, request) => pick(target).debit(target, request),
    credit: (target, request) => pick(target).credit(target, request),
    rollback: (target, request) => pick(target).rollback(target, request),
  };
}
