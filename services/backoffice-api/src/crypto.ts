import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * The cryptography of the back-office API (D-110, BACKOFFICE.md §7.2), from `node:crypto` only:
 * passwords hashed by scrypt, second-factor secrets encrypted by AES-256-GCM, one-time codes of
 * RFC 6238, random session values, anti-forgery values derived from the session.
 *
 * Nothing here logs. No function returns a secret inside an error message.
 */

// ---------------------------------------------------------------------------
// Random values and digests
// ---------------------------------------------------------------------------

/** 256 random bits, base64url (43 characters): a session value, a backup-code seed. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256Hex(text: string | Uint8Array): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Constant-time comparison of two texts (`false` when their lengths differ). */
export function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

// ---------------------------------------------------------------------------
// Passwords: scrypt (BACKOFFICE.md §7.2)
// ---------------------------------------------------------------------------

/** Cost of scrypt: N = 2^15, r = 8, p = 1 (32 MiB, about 100 ms). Written in each hash. */
export const SCRYPT_PARAMETERS = { N: 32_768, r: 8, p: 1, keyLength: 64 } as const;
const SCRYPT_MAX_MEMORY = 64 * 1024 * 1024;

function scryptAsync(password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFC'), salt, keyLength, { ...options, maxmem: SCRYPT_MAX_MEMORY }, (error, key) => {
      if (error === null) resolve(key);
      else reject(new Error('scrypt failed'));
    });
  });
}

/** `$scrypt$N=32768,r=8,p=1$<salt base64url>$<key base64url>`: the format the database checks. */
export async function hashPassword(password: string, parameters: { N: number; r: number; p: number } = SCRYPT_PARAMETERS): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT_PARAMETERS.keyLength, parameters);
  return `$scrypt$N=${String(parameters.N)},r=${String(parameters.r)},p=${String(parameters.p)}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

const HASH_PATTERN = /^\$scrypt\$N=(\d{1,7}),r=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9_-]{16,64})\$([A-Za-z0-9_-]{32,128})$/;

/** `true` when `password` matches `encoded`. A malformed hash never matches. */
export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const match = HASH_PATTERN.exec(encoded);
  if (match === null) return false;
  const [, n, r, p, salt, key] = match as unknown as [string, string, string, string, string, string];
  const expected = Buffer.from(key, 'base64url');
  const N = Number(n);
  if (N < 1_024 || (N & (N - 1)) !== 0) return false;
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64url'), expected.length, { N, r: Number(r), p: Number(p) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * A hash nobody's password matches, computed once: an unknown address costs the same scrypt as
 * a known one (no timing oracle on the existence of an account).
 */
let decoyHash: Promise<string> | null = null;
export function decoyPasswordHash(): Promise<string> {
  decoyHash ??= hashPassword(randomToken());
  return decoyHash;
}

// ---------------------------------------------------------------------------
// Second-factor secrets: AES-256-GCM (the database keeps the ciphertext and a key reference)
// ---------------------------------------------------------------------------

/** `nonce (12) || ciphertext || tag (16)`. The user id is the associated data: a ciphertext moved to another account does not open. */
export function encryptSecret(secret: Uint8Array, key: Uint8Array, userId: string): Buffer {
  if (key.byteLength !== 32) throw new RangeError('encryptSecret: a 256-bit key is expected');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(userId, 'utf8'));
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([nonce, body, cipher.getAuthTag()]);
}

/** The secret, or `null` when the ciphertext does not open with this key for this user. */
export function decryptSecret(sealed: Uint8Array, key: Uint8Array, userId: string): Buffer | null {
  if (key.byteLength !== 32 || sealed.byteLength < 12 + 16 + 1) return null;
  const data = Buffer.from(sealed);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
    decipher.setAAD(Buffer.from(userId, 'utf8'));
    decipher.setAuthTag(data.subarray(data.length - 16));
    return Buffer.concat([decipher.update(data.subarray(12, data.length - 16)), decipher.final()]);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// One-time codes: RFC 4648 base32 and RFC 6238 TOTP (SHA-1, 30 s, 6 digits)
// ---------------------------------------------------------------------------

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

/** Decodes base32 (case and spaces ignored, no padding needed); `null` on a foreign character. */
export function base32Decode(text: string): Buffer | null {
  const clean = text.replace(/[\s=]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const character of clean) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) return null;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export const TOTP_STEP_MS = 30_000;
export const TOTP_DIGITS = 6;
/** Codes of the previous and next step are accepted too (clock drift of an authenticator). */
export const TOTP_WINDOW_STEPS = 1;

/** RFC 4226 HOTP value of `counter`, `digits` digits. */
export function hotp(secret: Uint8Array, counter: number, digits: number = TOTP_DIGITS): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(message).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary = (((digest[offset] ?? 0) & 0x7f) << 24) | ((digest[offset + 1] ?? 0) << 16) | ((digest[offset + 2] ?? 0) << 8) | (digest[offset + 3] ?? 0);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / TOTP_STEP_MS);
}

export function totpCode(secret: Uint8Array, nowMs: number): string {
  return hotp(secret, totpStep(nowMs));
}

/** The step a code belongs to within the window around `nowMs`, or `null`. Constant-time per candidate. */
export function matchTotp(secret: Uint8Array, code: string, nowMs: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = totpStep(nowMs);
  let found: number | null = null;
  for (let step = current - TOTP_WINDOW_STEPS; step <= current + TOTP_WINDOW_STEPS; step += 1) {
    if (sameText(hotp(secret, step), code) && found === null) found = step;
  }
  return found;
}

// ---------------------------------------------------------------------------
// Backup codes and anti-forgery values
// ---------------------------------------------------------------------------

const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A backup code `XXXX-XXXX` (`secondFactorCodeSchema`), 40 random bits. */
export function generateBackupCode(): string {
  const bytes = randomBytes(8);
  const characters = Array.from(bytes, (byte) => BACKUP_ALPHABET[byte & 31] ?? 'A');
  return `${characters.slice(0, 4).join('')}-${characters.slice(4).join('')}`;
}

/** What the database keeps of a backup code: its SHA-256, never the code. */
export function backupCodeHash(code: string): string {
  return sha256Hex(`shivala-backup-code:${code.toUpperCase()}`);
}

/**
 * The anti-forgery value of a session: HMAC-SHA256 of the session value under the key of the
 * service, base64url (43 characters, `meSchema.csrf`). Derived, so `me` can give it again
 * without the database keeping it (the database keeps its SHA-256 only).
 */
export function csrfValueOf(sessionValue: string, key: Uint8Array): string {
  return createHmac('sha256', key).update(`shivala-backoffice-csrf:${sessionValue}`, 'utf8').digest('base64url');
}
