import { createHash } from 'node:crypto';

import { DEFAULT_ROOM_ID, DEVELOPMENT_SECRET_MARKER, INTERNAL_AUTH_KEY_ID_PATTERN, INTERNAL_AUTH_MIN_SECRET_BYTES, isDevelopmentEnvironment, isDevelopmentSecret, roomIdSchema } from '@shivala/protocol';
import * as v from 'valibot';

/**
 * Configuration of the back-office API, read from the environment once at start (README of the
 * service). Outside development (`NODE_ENV` other than `development` or `test`) every secret is
 * required and a development value is refused. A refusal names the variable, never its value.
 */
export class BackofficeConfigError extends Error {
  constructor(readonly variable: string, message: string) {
    super(message);
    this.name = 'BackofficeConfigError';
  }
}

export interface BackofficeConfig {
  readonly development: boolean;
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly redisUrl: string;
  /** Key the anti-forgery values are derived with (HMAC of the session value). */
  readonly sessionKey: Uint8Array;
  /** AES-256 key of the second-factor secrets, and the reference written next to each ciphertext. */
  readonly totpKey: Uint8Array;
  readonly totpKeyRef: string;
  readonly roomId: string;
  /** Operation routes of the bets service (`BETS_OPS_API`), or `null`: the routes that need them answer 503. */
  readonly betsOps: { readonly baseUrl: string; readonly keyId: string; readonly secret: Uint8Array } | null;
  /** Salt of the seed chain, public, for the verification of a round. */
  readonly publicSalt: string;
  /** Public page of verification; `?roundId=` is added. */
  readonly verificationPageUrl: string;
  /** Origins allowed to send a request that writes (`Origin` header); an absent header is accepted. */
  readonly allowedOrigins: readonly string[];
  /** Read the client address from `X-Forwarded-For` (behind a proxy of the platform only). */
  readonly trustProxy: boolean;
  /** Attempts of login, code and re-authentication per client address and 5 minutes (`429` beyond). */
  readonly authAttemptsPerWindow: number;
}

type Environment = Readonly<Record<string, string | undefined>>;

/** Development values: public by construction, each starts with the development marker. */
export const DEVELOPMENT_DEFAULTS = {
  databaseUrl: `postgres://shivala:${DEVELOPMENT_SECRET_MARKER}@127.0.0.1:5432/shivala_dev`,
  redisUrl: 'redis://127.0.0.1:6379',
  sessionKey: `${DEVELOPMENT_SECRET_MARKER}-backoffice-session-key-0001`,
  totpKeyText: `${DEVELOPMENT_SECRET_MARKER}-backoffice-totp-key-0001`,
  /** The public salt `npm run play` gives the engine (`scripts/play.sh`, `PUBLIC_SALT`): a real round verifies in development. */
  publicSalt: 'dev-public-salt-not-for-production',
  verificationPageUrl: 'https://verify.shivala.invalid/round',
  allowedOrigins: ['http://127.0.0.1:5473', 'http://localhost:5473'],
} as const;

export const BACKOFFICE_DEFAULT_PORT = 8090;
export const BETS_OPS_DEFAULT_URL = 'http://127.0.0.1:8081';

/** The 32 bytes of the development key of the second-factor secrets: SHA-256 of its public text. */
export function developmentTotpKey(): Buffer {
  return createHash('sha256').update(DEVELOPMENT_DEFAULTS.totpKeyText, 'utf8').digest();
}

export function readBackofficeConfig(env: Environment = process.env): BackofficeConfig {
  const development = isDevelopmentEnvironment(env);
  const text = (name: string): string | undefined => {
    const value = env[name];
    return value === undefined || value === '' ? undefined : value;
  };
  const required = (name: string, developmentDefault: string): string => {
    const value = text(name);
    if (value !== undefined) return value;
    if (!development) throw new BackofficeConfigError(name, `${name} must be set outside development`);
    return developmentDefault;
  };
  const secretText = (name: string, developmentDefault: string): string => {
    const value = required(name, developmentDefault);
    if (!development && isDevelopmentSecret(value)) throw new BackofficeConfigError(name, `${name} is a development value`);
    return value;
  };
  const integer = (name: string, fallback: number, min: number, max: number): number => {
    const value = text(name);
    if (value === undefined) return fallback;
    if (!/^\d{1,6}$/.test(value) || Number(value) < min || Number(value) > max) throw new BackofficeConfigError(name, `${name} must be an integer from ${String(min)} to ${String(max)}`);
    return Number(value);
  };

  const sessionKeyText = secretText('BACKOFFICE_SESSION_KEY', DEVELOPMENT_DEFAULTS.sessionKey);
  const sessionKey = Buffer.from(sessionKeyText, 'utf8');
  if (sessionKey.byteLength < 32) throw new BackofficeConfigError('BACKOFFICE_SESSION_KEY', 'BACKOFFICE_SESSION_KEY must be at least 32 bytes long');

  const totpHex = text('BACKOFFICE_TOTP_KEY');
  let totpKey: Buffer;
  if (totpHex === undefined) {
    if (!development) throw new BackofficeConfigError('BACKOFFICE_TOTP_KEY', 'BACKOFFICE_TOTP_KEY must be set outside development');
    totpKey = developmentTotpKey();
  } else {
    if (!/^[0-9a-f]{64}$/.test(totpHex)) throw new BackofficeConfigError('BACKOFFICE_TOTP_KEY', 'BACKOFFICE_TOTP_KEY must be 64 lower-case hexadecimal characters (256 bits)');
    totpKey = Buffer.from(totpHex, 'hex');
    if (!development && totpKey.equals(developmentTotpKey())) throw new BackofficeConfigError('BACKOFFICE_TOTP_KEY', 'BACKOFFICE_TOTP_KEY is a development value');
  }
  const totpKeyRef = text('BACKOFFICE_TOTP_KEY_REF') ?? (totpHex === undefined ? 'dev:backoffice-totp-key-0001' : 'env:BACKOFFICE_TOTP_KEY');
  if (!/^[a-z][a-z0-9+.-]{0,31}:[\x21-\x7E]{1,255}$/.test(totpKeyRef)) throw new BackofficeConfigError('BACKOFFICE_TOTP_KEY_REF', 'BACKOFFICE_TOTP_KEY_REF must be a reference scheme:path');

  const roomId = text('BACKOFFICE_ROOM_ID') ?? DEFAULT_ROOM_ID;
  if (!v.is(roomIdSchema, roomId)) throw new BackofficeConfigError('BACKOFFICE_ROOM_ID', 'BACKOFFICE_ROOM_ID is not a room identifier');

  const opsKeyId = text('BACKOFFICE_OPS_KEY_ID');
  const opsSecret = text('BACKOFFICE_OPS_KEY_SECRET');
  let betsOps: BackofficeConfig['betsOps'] = null;
  if ((opsKeyId === undefined) !== (opsSecret === undefined)) throw new BackofficeConfigError('BACKOFFICE_OPS_KEY_ID', 'BACKOFFICE_OPS_KEY_ID and BACKOFFICE_OPS_KEY_SECRET go together');
  if (opsKeyId !== undefined && opsSecret !== undefined) {
    if (!INTERNAL_AUTH_KEY_ID_PATTERN.test(opsKeyId)) throw new BackofficeConfigError('BACKOFFICE_OPS_KEY_ID', 'BACKOFFICE_OPS_KEY_ID is not a key identifier');
    const secret = Buffer.from(opsSecret, 'utf8');
    if (secret.byteLength < INTERNAL_AUTH_MIN_SECRET_BYTES) throw new BackofficeConfigError('BACKOFFICE_OPS_KEY_SECRET', 'BACKOFFICE_OPS_KEY_SECRET is too short');
    if (!development && isDevelopmentSecret(opsSecret)) throw new BackofficeConfigError('BACKOFFICE_OPS_KEY_SECRET', 'BACKOFFICE_OPS_KEY_SECRET is a development value');
    betsOps = { baseUrl: (text('BETS_OPS_URL') ?? BETS_OPS_DEFAULT_URL).replace(/\/+$/, ''), keyId: opsKeyId, secret };
  }

  const verificationPageUrl = required('BACKOFFICE_VERIFICATION_URL', DEVELOPMENT_DEFAULTS.verificationPageUrl);
  if (!/^https:\/\/[\x21-\x7E]{1,1900}$/.test(verificationPageUrl) || verificationPageUrl.includes('?')) {
    throw new BackofficeConfigError('BACKOFFICE_VERIFICATION_URL', 'BACKOFFICE_VERIFICATION_URL must be an https URL without query');
  }
  const origins = text('BACKOFFICE_ALLOWED_ORIGINS');
  if (origins === undefined && !development) throw new BackofficeConfigError('BACKOFFICE_ALLOWED_ORIGINS', 'BACKOFFICE_ALLOWED_ORIGINS must be set outside development');
  const allowedOrigins = origins === undefined ? [...DEVELOPMENT_DEFAULTS.allowedOrigins] : origins.split(',').map((origin) => origin.trim()).filter((origin) => origin !== '');

  return {
    development,
    host: text('BACKOFFICE_HTTP_HOST') ?? '127.0.0.1',
    port: integer('BACKOFFICE_HTTP_PORT', BACKOFFICE_DEFAULT_PORT, 0, 65_535),
    databaseUrl: required('DATABASE_URL', DEVELOPMENT_DEFAULTS.databaseUrl),
    redisUrl: required('REDIS_URL', DEVELOPMENT_DEFAULTS.redisUrl),
    sessionKey,
    totpKey,
    totpKeyRef,
    roomId,
    betsOps,
    // `PUBLIC_SALT` is the name the engine and `npm run play` use; `BACKOFFICE_PUBLIC_SALT` wins when both are set.
    publicSalt: text('BACKOFFICE_PUBLIC_SALT') ?? (development ? (text('PUBLIC_SALT') ?? DEVELOPMENT_DEFAULTS.publicSalt) : required('BACKOFFICE_PUBLIC_SALT', DEVELOPMENT_DEFAULTS.publicSalt)),
    verificationPageUrl,
    allowedOrigins,
    trustProxy: text('BACKOFFICE_TRUST_PROXY') === '1',
    authAttemptsPerWindow: integer('BACKOFFICE_AUTH_ATTEMPTS_PER_5_MIN', 30, 1, 100_000),
  };
}
