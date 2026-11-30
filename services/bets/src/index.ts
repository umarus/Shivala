/** Package version marker. */
export const VERSION = '0.0.0';

// J2-M3: placement and cancellation of bets, internal HTTP API (placeBet, cancelBet, playerState).
export type { EngineEventApplication } from './engine-events.js';
export { PLACEMENT_ENGINE_EVENT_TYPES, orderingStateOf } from './engine-events.js';
export type { BetsHttpServerOptions } from './http.js';
export { BETS_HTTP_ERRORS, createBetsHttpServer } from './http.js';
export { betExposure, forcedCashoutCents } from './money.js';
export type { AlertSink, BetActivationListener, BetsAlert, BetsEventSink, BetsLogger, BetsSettings, LogContext, WallClock } from './ports.js';
export { DEFAULT_BETS_SETTINGS, silentLogger, systemWallClock } from './ports.js';
export { BETS_EVENT_STREAM_FIELD, RedisBetsEventSink, readBetsEventStream } from './redis-events.js';
export type { RollbackRunReport } from './rollbacks.js';
export type { BetsServiceDependencies } from './service.js';
export { BetsService, OutcomeUnknownError } from './service.js';
export { validatePlacement } from './validation.js';
export type { BetsAlertCode, BetsLocalAlertCode, DebitAnswerKey, DebitAnswerRule, RollbackAnswerKey, RollbackAnswerRule } from './wallet-outcomes.js';
export { BETS_LOCAL_ALERTS, DEBIT_ANSWER_RULES, DEBIT_UNRESOLVED_AT_CLOSE_RULE, ROLLBACK_ANSWER_RULES } from './wallet-outcomes.js';

// The engine double of the tests of this task, for the tests of the next ones (J2-M4, J2-S1).
export type { EngineDoubleOptions, OpenRoundInput } from './testing/engine-double.js';
export { EngineDouble } from './testing/engine-double.js';
