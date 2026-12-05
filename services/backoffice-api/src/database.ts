import { DB_BACKOFFICE_ROLE, SET_BACKOFFICE_SCOPE_SQL, backofficeScopeSettingValue } from '@shivala/db';
import type { UserScope } from '@shivala/protocol/backoffice';
import pg from 'pg';

/**
 * Every statement of the back-office API runs in a transaction that FIRST takes the role
 * `shivala_backoffice` (`SET LOCAL ROLE`: the login of a deployment is a member of that role
 * only; a development superuser becomes it too, so row-level security applies everywhere) and
 * THEN fixes the scope of the transaction (`SET_BACKOFFICE_SCOPE_SQL`, D-105): `*` for a user of
 * the platform, its operator for a user of an operator. Nothing is read before both.
 *
 * Two uses of the platform scope that are NOT a user's reading, said here once: finding a
 * session from the digest of its cookie, and writing the audit line of a failed login of an
 * unknown address or an expiry (the system acts, no user is known yet). Everything done for a
 * user is done under the user's scope.
 */
export interface Tx {
  query<TRow extends Record<string, unknown> = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<TRow[]>;
}

export const PLATFORM: UserScope = { kind: 'PLATFORM' };

export function scopeSetting(scope: UserScope): string {
  return backofficeScopeSettingValue(scope.kind === 'PLATFORM' ? { kind: 'PLATFORM' } : { kind: 'OPERATORS', operatorIds: [scope.operatorId] });
}

/** A database error with its SQLSTATE and constraint, for the mapping to the codes of the contract. */
export function sqlState(error: unknown): { readonly code: string | null; readonly constraint: string | null } {
  if (typeof error !== 'object' || error === null) return { code: null, constraint: null };
  const record = error as { code?: unknown; constraint?: unknown };
  return { code: typeof record.code === 'string' ? record.code : null, constraint: typeof record.constraint === 'string' ? record.constraint : null };
}

export class Database {
  readonly #pool: pg.Pool;

  constructor(connectionString: string, maxConnections = 8) {
    this.#pool = new pg.Pool({ connectionString, max: maxConnections, application_name: 'shivala-backoffice-api' });
    // An idle connection that breaks must not end the process; the next query reconnects.
    this.#pool.on('error', () => undefined);
  }

  /** Runs `work` in one transaction under `shivala_backoffice` and `scope`; rolls back on any error. */
  async inScope<T>(scope: UserScope, work: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.#pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE ${DB_BACKOFFICE_ROLE}`);
      await client.query(SET_BACKOFFICE_SCOPE_SQL, [scopeSetting(scope)]);
      const tx: Tx = {
        query: async <TRow extends Record<string, unknown>>(sql: string, params: readonly unknown[] = []) => (await client.query<TRow>(sql, params as unknown[])).rows,
      };
      const result = await work(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true;
      }
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async close(): Promise<void> {
    await this.#pool.end();
  }
}
