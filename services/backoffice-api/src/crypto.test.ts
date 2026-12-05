import { describe, expect, it } from 'vitest';

import {
  backupCodeHash,
  base32Decode,
  base32Encode,
  csrfValueOf,
  decryptSecret,
  encryptSecret,
  generateBackupCode,
  hashPassword,
  hotp,
  matchTotp,
  randomToken,
  totpCode,
  totpStep,
  verifyPassword,
} from './crypto.js';

const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii');

describe('one-time codes', () => {
  it('follows the SHA-1 vectors of RFC 6238 appendix B', () => {
    for (const [seconds, code] of [
      [59, '94287082'],
      [1_111_111_109, '07081804'],
      [1_111_111_111, '14050471'],
      [1_234_567_890, '89005924'],
      [2_000_000_000, '69279037'],
    ] as const) {
      expect(hotp(RFC_SECRET, totpStep(seconds * 1_000), 8)).toBe(code);
    }
  });

  it('accepts the previous and next step, nothing further, and only six digits', () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, now), now)).toBe(step);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 30_000), now)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, now + 30_000), now)).toBe(step + 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, now - 90_000), now)).toBeNull();
    expect(matchTotp(RFC_SECRET, '12345', now)).toBeNull();
    expect(matchTotp(RFC_SECRET, 'ABCD-EFGH', now)).toBeNull();
  });

  it('round-trips base32 and refuses a foreign character', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('mzxw 6ytb oi')?.toString()).toBe('foobar');
    expect(base32Decode('MZXW1')).toBeNull();
  });
});

describe('passwords', () => {
  it('hashes in the format the database accepts and verifies only the right password', async () => {
    const encoded = await hashPassword('correct horse battery', { N: 1_024, r: 8, p: 1 });
    expect(encoded).toMatch(/^\$scrypt\$N=1024,r=8,p=1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(encoded.length).toBeGreaterThanOrEqual(24);
    expect(encoded).not.toContain('correct horse');
    await expect(verifyPassword('correct horse battery', encoded)).resolves.toBe(true);
    await expect(verifyPassword('correct horse batterY', encoded)).resolves.toBe(false);
    await expect(verifyPassword('anything', '$scrypt$garbage')).resolves.toBe(false);
  });
});

describe('second-factor secrets', () => {
  const key = Buffer.alloc(32, 7);

  it('opens only with the key and the account it was sealed for', () => {
    const sealed = encryptSecret(RFC_SECRET, key, 'user-a');
    expect(sealed.length).toBeGreaterThanOrEqual(32);
    expect(sealed.includes(RFC_SECRET)).toBe(false);
    expect(decryptSecret(sealed, key, 'user-a')).toEqual(RFC_SECRET);
    expect(decryptSecret(sealed, key, 'user-b')).toBeNull();
    expect(decryptSecret(sealed, Buffer.alloc(32, 8), 'user-a')).toBeNull();
    const tampered = Buffer.from(sealed);
    tampered[14] = (tampered[14] ?? 0) ^ 1;
    expect(decryptSecret(tampered, key, 'user-a')).toBeNull();
  });
});

describe('tokens', () => {
  it('gives 256-bit session values, backup codes of the contract, and a stable anti-forgery value', () => {
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(randomToken());
    const code = generateBackupCode();
    expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(backupCodeHash(code)).toMatch(/^[0-9a-f]{64}$/);
    expect(backupCodeHash(code.toLowerCase())).toBe(backupCodeHash(code));
    const key = Buffer.alloc(32, 1);
    expect(csrfValueOf('session-a', key)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(csrfValueOf('session-a', key)).toBe(csrfValueOf('session-a', key));
    expect(csrfValueOf('session-a', key)).not.toBe(csrfValueOf('session-b', key));
  });
});
