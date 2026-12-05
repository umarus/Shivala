import { OPERATOR_RANGED_GAME_CONFIG_KEYS, TEST_OPERATOR_GAME_CONFIGS } from '@shivala/protocol';
import type { BackofficeRole } from '@shivala/protocol/backoffice';

import type { BackofficeConfig } from './config.js';
import { base32Decode, encryptSecret, hashPassword, totpCode } from './crypto.js';
import { Database, PLATFORM } from './database.js';
import { appendAudit } from './users.js';

/**
 * DEMONSTRATION ACCOUNTS — DEVELOPMENT ONLY (README of the service). Refused outside
 * development (`NODE_ENV` = `development` or `test`). The password and the second-factor secret
 * below are PUBLIC: they are written in this file and in the README, on purpose, so that the
 * application of the back-office can be tried locally. Never on a real platform.
 *
 * Every demonstration account has the same password and the same authenticator secret: add
 * `DEMO_TOTP_SECRET_BASE32` to an authenticator application, or run `npm run totp -w
 * @shivala/backoffice-api` for the current code.
 */
export const DEMO_PASSWORD = 'demo-backoffice-2026';
export const DEMO_TOTP_SECRET_BASE32 = 'SHIVALADEMOBACKOFFICEDEVONLY2345';

export interface DemoAccount {
  readonly userId: string;
  readonly email: string;
  readonly displayName: string;
  readonly operatorId: string | null;
  readonly role: BackofficeRole;
}

/** Two super-administrators (two-person rules need two people, D-117), the staff of `demo-xof`, an administrator of `demo-eur`. */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { userId: 'u-demo-super-1', email: 'superadmin@demo.shivala.invalid', displayName: 'Super-admin démo 1', operatorId: null, role: 'PLATFORM_SUPER_ADMIN' },
  { userId: 'u-demo-super-2', email: 'superadmin2@demo.shivala.invalid', displayName: 'Super-admin démo 2', operatorId: null, role: 'PLATFORM_SUPER_ADMIN' },
  { userId: 'u-demo-xof-admin', email: 'admin.xof@demo.shivala.invalid', displayName: 'Admin démo XOF', operatorId: 'demo-xof', role: 'OPERATOR_ADMIN' },
  { userId: 'u-demo-xof-risk', email: 'risque.xof@demo.shivala.invalid', displayName: 'Risques démo XOF', operatorId: 'demo-xof', role: 'RISK' },
  { userId: 'u-demo-eur-admin', email: 'admin.eur@demo.shivala.invalid', displayName: 'Admin démo EUR', operatorId: 'demo-eur', role: 'OPERATOR_ADMIN' },
];

export class DemoRefusedError extends Error {
  constructor() {
    super('demonstration accounts are created in development only (NODE_ENV=development or test)');
    this.name = 'DemoRefusedError';
  }
}

export function demoSecret(): Buffer {
  const secret = base32Decode(DEMO_TOTP_SECRET_BASE32);
  if (secret === null) throw new Error('demo secret is not base32');
  return secret;
}

/** The current one-time code of the demonstration accounts. */
export function demoCode(nowMs: number = Date.now()): string {
  return totpCode(demoSecret(), nowMs);
}

export interface DemoResult {
  readonly created: readonly string[];
  readonly existing: readonly string[];
  readonly skipped: readonly string[];
}

/**
 * Creates the demonstration accounts that do not exist (idempotent), and allowed ranges for
 * the demonstration operators that have none (around their demonstration limits). An operator
 * that does not exist (`demo-eur` before `npm run seed:demo-operators -w @shivala/db`) is skipped.
 */
export async function createDemoAccounts(config: BackofficeConfig, db: Database = new Database(config.databaseUrl, 2)): Promise<DemoResult> {
  if (!config.development) throw new DemoRefusedError();
  const created: string[] = [];
  const existing: string[] = [];
  const skipped: string[] = [];
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  await db.inScope(PLATFORM, async (tx) => {
    const operators = new Set((await tx.query<{ id: string }>(`SELECT id FROM operators`)).map((row) => row.id));
    for (const account of DEMO_ACCOUNTS) {
      if (account.operatorId !== null && !operators.has(account.operatorId)) {
        skipped.push(account.email);
        continue;
      }
      const found = await tx.query(`SELECT 1 FROM backoffice_users WHERE id = $1 OR email = $2`, [account.userId, account.email]);
      if (found.length > 0) {
        existing.push(account.email);
        continue;
      }
      await tx.query(
        `INSERT INTO backoffice_users (id, email, display_name, operator_id, password_hash, totp_secret_ciphertext, totp_secret_key_ref, second_factor_enrolled_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, clock_timestamp(), 'demo-seed')`,
        [account.userId, account.email, account.displayName, account.operatorId, passwordHash, encryptSecret(demoSecret(), config.totpKey, account.userId), config.totpKeyRef],
      );
      await tx.query(`INSERT INTO backoffice_role_assignments (user_id, role, operator_id, granted_by) VALUES ($1, $2, $3, 'demo-seed')`, [account.userId, account.role, account.operatorId]);
      await appendAudit(tx, { event: 'MANAGE_USER', actor: null, operatorId: account.operatorId, objectType: 'backoffice_user', objectId: account.userId, after: JSON.stringify({ demonstration: true, role: account.role }), clientAddress: null });
      created.push(account.email);
    }
    for (const [operatorId, limits] of Object.entries(TEST_OPERATOR_GAME_CONFIGS)) {
      if (!operators.has(operatorId)) continue;
      const ranges = await tx.query(`SELECT 1 FROM operator_allowed_ranges WHERE operator_id = $1`, [operatorId]);
      if (ranges.length > 0) continue;
      const value = Object.fromEntries(OPERATOR_RANGED_GAME_CONFIG_KEYS.map((key) => [key, { min: Math.max(1, Math.floor(limits[key] / 10)), max: limits[key] * 10 }]));
      await tx.query(`INSERT INTO operator_allowed_ranges (operator_id, ranges, recorded_by) VALUES ($1, $2, 'demo-seed: DEMONSTRATION VALUES')`, [operatorId, JSON.stringify(value)]);
    }
  });
  return { created, existing, skipped };
}
