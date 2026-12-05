/**
 * @shivala/gateway — real-time gateway (J3-Y1, J3-Y2, J3-Y3) and launcher of the operators,
 * multi-operator (J6-Y1). Documentation: README.md of this workspace; protocol: docs/PROTOCOL.md
 * (§9 for version 8). The process is `main.ts` (`npm run start -w @shivala/gateway`).
 */

/** Package version marker. */
export const VERSION = '0.0.0';

export type { BetsApi, BetsCallFailure, BetsCallResult, HttpBetsClientOptions, LegacyBetsApi, LegacyOperator } from './bets-client.js';
export { HttpBetsClient, HttpLegacyBetsClient, legacyBetsApi } from './bets-client.js';
export type { BetsApiVersion, GatewayConfig, GatewayConfigRefusal, LaunchKeyConfig, OperatorConfig } from './config.js';
export { BETS_API_VERSIONS, GATEWAY_CONFIG_REFUSALS, GATEWAY_DEV_DEFAULTS, GatewayConfigError, readGatewayConfig } from './config.js';
export type { EngineGeneration, GatewayDependencies, GatewayMeasures, GatewayPubSub, GatewaySettings, GatewayStore, PublicStateRead, SpokenVersion } from './gateway.js';
export { DEFAULT_GATEWAY_SETTINGS, GATEWAY_HEALTH_PATH, GATEWAY_WS_PATH, Gateway, SPOKEN_PROTOCOL_VERSIONS, WS_CLOSE_GOING_AWAY, WS_CLOSE_TRY_AGAIN_LATER } from './gateway.js';
export { GameStateBook } from './game-state.js';
export type { LaunchKey, LaunchRefusalReason, LauncherSettings, TicketRedemption, TicketRefusalReason, TicketStore } from './launcher.js';
export { LAUNCH_BODY_MAX_BYTES, Launcher, buildLaunchUrl, gameUrlDefect, generateLaunchTicket, sha256HexOf } from './launcher.js';
export type { GatewayOperator, OperatorRegistry } from './operators.js';
export { createOperatorRegistry } from './operators.js';
export type { InternalAuthHeaders, InternalCallToSign } from './internal-signature.js';
export { computeInternalSignatureHex, generateInternalNonce, sha256Hex, signInternalCall } from './internal-signature.js';
export type { GatewayLogger, JsonLoggerOptions, LogContext, LogLevel } from './logger.js';
export { createJsonLogger, silentLogger } from './logger.js';
export type { RunningGateway } from './main.js';
export { GatewayStartRefusedError, main, startGateway } from './main.js';
export { isOriginAllowed, parseOriginRules } from './origin.js';
export { GATEWAY_PRESENCE_KEY_PREFIX, PRESENCE_INTERVAL_MS, PRESENCE_TTL_MS, publishPresence, startPresence } from './presence.js';
export type { PresenceRedis } from './presence.js';
export type { RedisGatewayPortsOptions } from './redis-adapters.js';
export { LAUNCH_TICKET_KEY_PREFIX, createRedisGatewayPorts, createRedisTicketStore } from './redis-adapters.js';
export type { AcceptInput, AcceptOutcome, AcceptedSession, RereadOutcome, SessionRegistryOptions, SessionStore } from './session-registry.js';
export { SessionRegistry } from './session-registry.js';
export type { AdmissionClientCode, AdmissionRefusalReason, GatewayAlert, GatewayAlertSink, RealTokenVerifier, SessionAdmission, SessionSigningKey, SessionVerifier, SessionVerifierOptions } from './session-verifier.js';
export { createSessionVerifier, listSessionVerifierStartRefusals } from './session-verifier.js';
export type { Envelope, EnvelopeRead, ServerMessageV8 } from './versions.js';
export { toVersion7, upgradeLegacyEnvelope, upgradeLegacySnapshot } from './versions.js';
