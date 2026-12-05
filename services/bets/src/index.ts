/** Package version marker. */
export const VERSION = '0.0.0';

// J2-M3: placement and cancellation of bets, internal HTTP API (placeBet, cancelBet, playerState).
// J2-M4: cashouts, gains, delivery of the credits, closure of the rounds, recentRounds, voidedRounds.
// J2-M5: game configuration (reading, notice verdicts, publication to the engine), drawParameterSchedule.
export type { ConfigRefreshReport, ConfigStartRefusal, DatabaseSessionFacts, GameConfigServiceDependencies, GameConfigSnapshotStore } from './config-service.js';
export { CONFIG_START_REFUSALS, ConfigStartupError, GameConfigService, RedisGameConfigSnapshotStore, isDevelopmentEnvironment, readDatabaseSessionFacts, sessionRefusals } from './config-service.js';
export type { EngineConfigResolution, GameConfigRow, JudgementOptions, NoticeVerdict } from './game-config.js';
export { GameConfigIncompleteError, buildDrawParameterSchedule, judgeUnjudgedChanges, nextEngineConfigChangeAtMs, resolveEngineConfig } from './game-config.js';
export type { BullCreditDispatcherOptions } from './credit-queue.js';
export { BullCreditDispatcher, CREDIT_QUEUE_NAME, creditJobId } from './credit-queue.js';
export type { CreditAttemptResult, CreditDispatcher } from './credits.js';
export { CreditWorker, LocalCreditDispatcher } from './credits.js';
export type { AppliedCashout, ApplicationStep, EngineEventApplication } from './engine-events.js';
export { OUTCOME_ENGINE_EVENT_TYPES, PLACEMENT_ENGINE_EVENT_TYPES, orderingStateOf } from './engine-events.js';
export type { EngineEventReaderOptions, PumpReport } from './engine-stream.js';
export { RedisEngineEventReader } from './engine-stream.js';
export type { BetsHttpServerOptions } from './http.js';
export { BETS_HTTP_ERRORS, createBetsHttpServer } from './http.js';
export { betExposure, forcedCashoutCents } from './money.js';
export type { DecisionContext, DecisionRejectionReason } from './payout.js';
export { DECISION_REJECTION_REASONS, cashoutPayout, crossCheckCashoutDecision } from './payout.js';
export type { AlertSink, BetActivationListener, BetsAlert, BetsBroadcaster, BetsEventSink, BetsLogger, BetsSettings, LogContext, PlayerNameMasker, WallClock } from './ports.js';
export { DEFAULT_BETS_SETTINGS, silentLogger, systemWallClock } from './ports.js';
export { RedisBetsBroadcaster, silentBroadcaster } from './publications.js';
export { BETS_EVENT_STREAM_FIELD, RedisBetsEventSink, STREAM_PAYLOAD_FIELD, readBetsEventStream } from './redis-events.js';
export type { RollbackRunReport } from './rollbacks.js';
export type { BetsServiceDependencies } from './service.js';
export { BetsService, OutcomeUnknownError, RefusedCreditPayoutError } from './service.js';
export { validatePlacement } from './validation.js';
export type { BetsAlertCode, BetsLocalAlertCode, CreditAnswerKey, CreditAnswerRule, DebitAnswerKey, DebitAnswerRule, RollbackAnswerKey, RollbackAnswerRule } from './wallet-outcomes.js';
export { BETS_LOCAL_ALERTS, CREDIT_ANSWER_RULES, DEBIT_ANSWER_RULES, DEBIT_UNRESOLVED_AT_CLOSE_RULE, ROLLBACK_ANSWER_RULES } from './wallet-outcomes.js';

// The engine double of the tests of this task, for the tests of the next ones (J2-M4, J2-S1).
export type { EngineDoubleOptions, OpenRoundInput } from './testing/engine-double.js';
export { EngineDouble } from './testing/engine-double.js';

// J3-M2: daily reconciliation of wallet_tx against the statement of the wallet, one operator at a time.
export type { GameMovement, ReconciliationDiscrepancy, ReconciliationDiscrepancyKind, ReconciliationInput, ReconciliationReport, RefusedCreditEntry, RefusedCreditLine, WatchListSettlement } from './reconciliation.js';
export { RECONCILIATION_DISCREPANCY_KINDS, ReconciliationInputError, reconcile, renderReconciliationReport } from './reconciliation.js';
export type { OperatorDay } from './reconciliation-store.js';
export { RECONCILIATION_ACTOR, ReconciliationSetupError, loadReconciliationInput, readOperatorDay, recordReconciliation } from './reconciliation-store.js';
export type { ReconcileArguments, ReconcileRun } from './reconcile-command.js';
export { RECONCILE_USAGE, RECONCILIATION_EXIT_CODES, RECONCILIATION_STATEMENT_MARGINS_MS, parseReconcileArguments, readStatement, runReconciliation, statementPeriod } from './reconcile-command.js';

// J6-M3: the wallet of each operator, and the error of a /internal/v2 request that must never reach a wallet.
export type { BetsWallet, WalletTarget } from './bets-wallet.js';
export { WalletTargetError, operatorBetsWallet, singleOperatorBetsWallet } from './bets-wallet.js';
export { BetRequestInvalidError, LEGACY_WALLET_TARGET, OperatorNotConfiguredError } from './service.js';
