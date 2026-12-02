/**
 * @shivala/gateway — real-time gateway (J3-Y1, J3-Y2, J3-Y3). Documentation: README.md of this
 * workspace; protocol: docs/PROTOCOL.md. The process is `main.ts` (`npm run start -w @shivala/gateway`).
 */

/** Package version marker. */
export const VERSION = '0.0.0';

export type { BetsApi, BetsCallFailure, BetsCallResult, HttpBetsClientOptions } from './bets-client.js';
export { HttpBetsClient } from './bets-client.js';
export type { GatewayConfig, GatewayConfigRefusal } from './config.js';
export { GATEWAY_CONFIG_REFUSALS, GATEWAY_DEV_DEFAULTS, GatewayConfigError, readGatewayConfig } from './config.js';
export type { GatewayDependencies, GatewayMeasures, GatewayPubSub, GatewaySettings, GatewayStore } from './gateway.js';
export { DEFAULT_GATEWAY_SETTINGS, GATEWAY_HEALTH_PATH, GATEWAY_WS_PATH, Gateway, WS_CLOSE_GOING_AWAY, WS_CLOSE_TRY_AGAIN_LATER } from './gateway.js';
export type { InternalAuthHeaders, InternalCallToSign } from './internal-signature.js';
export { computeInternalSignatureHex, generateInternalNonce, sha256Hex, signInternalCall } from './internal-signature.js';
export type { GatewayLogger, JsonLoggerOptions, LogContext, LogLevel } from './logger.js';
export { createJsonLogger, silentLogger } from './logger.js';
export type { RunningGateway } from './main.js';
export { GatewayStartRefusedError, main, startGateway } from './main.js';
export { isOriginAllowed, parseOriginRules } from './origin.js';
export type { RedisGatewayPortsOptions } from './redis-adapters.js';
export { createRedisGatewayPorts } from './redis-adapters.js';
export type { AcceptOutcome, AcceptedSession, RereadOutcome, SessionRegistryOptions, SessionStore } from './session-registry.js';
export { SessionRegistry } from './session-registry.js';
export type { AdmissionClientCode, AdmissionRefusalReason, GatewayAlert, GatewayAlertSink, RealTokenVerifier, SessionAdmission, SessionSigningKey, SessionVerifier, SessionVerifierOptions } from './session-verifier.js';
export { createSessionVerifier, listSessionVerifierStartRefusals } from './session-verifier.js';
