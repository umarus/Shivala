import type { BetsEvent, BroadcastAudience, OperatorCurrency, ServerMessage } from '@shivala/protocol';
import { WALLET_CALL_TIMEOUTS_MS } from '@shivala/wallet-connector';

import type { BetsAlertCode } from './wallet-outcomes.js';

/**
 * What the bets service needs from the outside, as ports: the real adapters (Redis, the
 * journal, the alerting of the operator) are plugged in by the process (J3-M1), the tests plug
 * in-memory ones. A port never throws for an expected situation unless its comment says so.
 */

/** Writes the durable events bets service -> engine (`REDIS_STREAMS.betsEvents`). Rejects when the event could not be written. */
export interface BetsEventSink {
  write(event: BetsEvent): Promise<void>;
}

/**
 * Publishes a server -> client message on the broadcast (`REDIS_PUBSUB_CHANNELS.broadcast`,
 * D-053) for the gateways. Best effort by contract (D-014): nothing that is worth money relies
 * on it, a lost message is caught up by `state.sync`. Must not throw; the service validates
 * every message against the client protocol before it calls this port.
 */
export interface BetsBroadcaster {
  /**
   * `routing` (J6-M3): the operator and the currency the message is about, when it is about one
   * bet or one operator. The single-operator broadcast ignores it; the broadcast of a ROOM needs
   * it to name the player as (operator, player) and to give the feed its currency (Q-36, D-117).
   */
  publish(audience: BroadcastAudience, message: ServerMessage, routing?: BroadcastRouting): void;
}

/** Who a message is about, for the broadcast of a room (J6-M3): the operator of the bet or of the changed key, and its currency. */
export interface BroadcastRouting {
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
}

/**
 * Masked nickname of a player for the public feed (`feed.cashout`, `feed.bet`). Its format and
 * its source are an open product question (R-8): until it is plugged in, the service publishes
 * no public feed message. Returns `null` when the player has no name to show.
 */
export type PlayerNameMasker = (playerId: string) => string | null;

export type LogContext = Readonly<Record<string, string | number | boolean | null>>;

/** Journal of the service (no `console.*`, CONVENTIONS §3). Identifiers, codes and counters only. */
export interface BetsLogger {
  info(event: string, context: LogContext): void;
  warn(event: string, context: LogContext): void;
  error(event: string, context: LogContext): void;
}

export const silentLogger: BetsLogger = Object.freeze({
  info: (): void => undefined,
  warn: (): void => undefined,
  error: (): void => undefined,
});

/** An alert for the operator (`OPERATIONAL_ALERTS`): never shown to a player. Must not throw. */
export interface BetsAlert {
  readonly code: BetsAlertCode;
  readonly context: LogContext;
}

export interface AlertSink {
  raise(alert: BetsAlert): void;
}

/** Wall clock, Unix ms. For display fields and for the intake guard only: never for a money decision. */
export interface WallClock {
  nowMs(): number;
}

export const systemWallClock: WallClock = Object.freeze({ nowMs: (): number => Date.now() });

/**
 * Called after the transaction that made a bet `ACTIVE` committed: where the public feed
 * (`feed.bet`, D-053) is published. The message needs the masked nickname of the player, whose
 * format and source are an open product question (R-8): the publication itself is J3-M1.
 */
export interface BetActivationListener {
  onBetActive(bet: { readonly betId: string; readonly roundId: string; readonly playerId: string; readonly amount: number; readonly operatorId?: string; readonly currency?: OperatorCurrency }): void;
}

/**
 * Tunings of the service. Technical values, to be measured; none is a rule of the game.
 * `resubmitAfterMs` and `submissionUnansweredAlertMs` are the two thresholds D-064 leaves to
 * J2-M3 (S-4, S-7); `engineEventGapAlertMs` is the threshold of `ENGINE_EVENT_GAP` D-058 leaves
 * to J2-M4. They are recorded in the journal for ARCHITECTURE §8.9.
 */
export interface BetsSettings {
  /** S-4: a bet that owes its `bets.bet_placed` is re-emitted when the last emission is older than this. */
  readonly resubmitAfterMs: number;
  /** S-7: a submitted bet without an answer of the engine for longer raises `BET_SUBMISSION_UNANSWERED`. */
  readonly submissionUnansweredAlertMs: number;
  /** Pause before the same debit (`txId`) is replayed after an unknown outcome, while betting is open. */
  readonly debitRetryDelayMs: number;
  /**
   * W-2: upper bound of one debit attempt on our side (timeout of the call, plus a margin).
   * A rollback whose debit never answered is not sent earlier than this after the bet was
   * refused, unless this very process knows that its own attempt is over.
   */
  readonly debitAttemptBoundMs: number;
  /** How long a request waits for the outcome of its bet before answering "outcome unknown" (HTTP 503). */
  readonly answerTimeoutMs: number;
  /** Period of the database poll of a waiting request (another replica may apply the answer). */
  readonly outcomePollMs: number;
  /** First and largest pause between two attempts of the same rollback (W-4: replayed without limit of time). */
  readonly rollbackRetryInitialMs: number;
  readonly rollbackRetryMaxMs: number;
  /** Period of the background loop (rollbacks to replay, bets to re-emit) once `start()` was called. */
  readonly backgroundIntervalMs: number;
  /** First and largest pause between two attempts of the same credit (replayed until the wallet answers, SPEC §6). */
  readonly creditRetryInitialMs: number;
  readonly creditRetryMaxMs: number;
  /**
   * A credit still not delivered after this long raises `CREDIT_PENDING_TOO_LONG` (SPEC §6).
   * `null`: the `creditAlertAfterMs` of the configuration its round ran with (`game_config`).
   */
  readonly creditAlertAfterMs: number | null;
  /** `bets.round_closed` is written again when the engine has not settled the round after this long (D-025). */
  readonly roundClosedResendAfterMs: number;
  /**
   * O-9: an engine event read ahead of the cursor for longer raises `ENGINE_EVENT_GAP`; the
   * application stays stopped at the missing position.
   */
  readonly engineEventGapAlertMs: number;
  /** Longest wait of one blocking read of the engine events stream. */
  readonly engineEventReadBlockMs: number;
  /**
   * An entry of the engine events delivered to another replica and not acknowledged for this
   * long is taken over (`XAUTOCLAIM`): that replica stopped, or is stuck.
   */
  readonly engineEventClaimIdleMs: number;
  /**
   * D-076, EC-50 (a): a safety rollback follows every debit the wallet REFUSED, because a
   * refusal does not say which debit it answers. `true` until the wallet repeats the `txId` in
   * its refusals (Q-25); one more wallet call per refused bet. Optional (added by J2-M5): absent
   * means the default, like the two tunings below.
   */
  readonly safetyRollbackAfterRefusedDebit?: boolean;
  /**
   * EC-54: a bet that names a round this service does not know yet waits this long for the
   * `engine.round_opened` of that round before it is refused `ROUND_NOT_FOUND`. The engine
   * announces a round to the players in the same write as that event: the fastest clients bet
   * before this service has read it. 0: no wait.
   */
  readonly unknownRoundWaitMs?: number;
  /** Period at which the game configuration is read again (verdicts of the notice, entry into force of a change: J2-M5). */
  readonly configRefreshIntervalMs?: number;
}

export const DEFAULT_BETS_SETTINGS: Required<BetsSettings> = Object.freeze({
  resubmitAfterMs: 2_000,
  submissionUnansweredAlertMs: 30_000,
  debitRetryDelayMs: 150,
  debitAttemptBoundMs: WALLET_CALL_TIMEOUTS_MS.debit + 500,
  answerTimeoutMs: 15_000,
  outcomePollMs: 50,
  rollbackRetryInitialMs: 200,
  rollbackRetryMaxMs: 30_000,
  backgroundIntervalMs: 250,
  creditRetryInitialMs: 200,
  creditRetryMaxMs: 30_000,
  creditAlertAfterMs: null,
  roundClosedResendAfterMs: 1_000,
  engineEventGapAlertMs: 5_000,
  engineEventReadBlockMs: 1_000,
  engineEventClaimIdleMs: 5_000,
  safetyRollbackAfterRefusedDebit: true,
  unknownRoundWaitMs: 400,
  configRefreshIntervalMs: 1_000,
});
