/** Name of the environment variable that carries the PostgreSQL connection string. */
export const DATABASE_URL_VARIABLE = 'DATABASE_URL';

const ACCEPTED_PROTOCOLS: readonly string[] = ['postgres:', 'postgresql:'];

export type DatabaseUrlErrorCode = 'DATABASE_URL_MISSING' | 'DATABASE_URL_INVALID';

export type DatabaseUrlResult =
  | { readonly ok: true; readonly connectionString: string }
  | { readonly ok: false; readonly code: DatabaseUrlErrorCode; readonly message: string };

/**
 * Reads and validates the connection string from the environment.
 *
 * The value may contain a password: it is never echoed in an error message.
 */
export function readDatabaseUrl(env: Readonly<Record<string, string | undefined>>): DatabaseUrlResult {
  const raw = env[DATABASE_URL_VARIABLE];
  if (raw === undefined || raw.trim() === '') {
    return {
      ok: false,
      code: 'DATABASE_URL_MISSING',
      message: `${DATABASE_URL_VARIABLE} is not set. Copy .env.example to .env at the repository root, or export the variable.`,
    };
  }

  const invalid = (reason: string): DatabaseUrlResult => ({
    ok: false,
    code: 'DATABASE_URL_INVALID',
    message: `${DATABASE_URL_VARIABLE} is invalid: ${reason}. Expected postgres://user:password@host:port/database (value not shown).`,
  });

  if (!URL.canParse(raw)) {
    return invalid('not a URL');
  }
  const url = new URL(raw);
  if (!ACCEPTED_PROTOCOLS.includes(url.protocol)) {
    return invalid('the protocol must be postgres:// or postgresql://');
  }
  if (url.pathname.length <= 1) {
    return invalid('the database name is missing');
  }
  return { ok: true, connectionString: raw };
}
