import * as v from 'valibot';

/** Typed outcome of an operation that can fail in an expected way (CONVENTIONS §7). */
export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** One reason why a value does not match its schema. Safe to log; never sent to a player. */
export interface ValidationIssue {
  /** Dot path of the faulty field (`config.minBet`), or an empty string for the root. */
  readonly path: string;
  readonly message: string;
}

/**
 * Validates an external value (WebSocket message, HTTP body, Redis event, database row,
 * environment variable) against a schema. Never throws: returns the typed value or the list
 * of issues. This is the only way a value from outside becomes a typed value (no `as`).
 */
export function validate<const TSchema extends v.GenericSchema>(
  schema: TSchema,
  input: unknown,
): Result<v.InferOutput<TSchema>, readonly ValidationIssue[]> {
  const result = v.safeParse(schema, input);
  if (result.success) {
    return { ok: true, value: result.output };
  }
  return {
    ok: false,
    error: result.issues.map((issue) => ({
      path: v.getDotPath(issue) ?? '',
      message: issue.message,
    })),
  };
}
