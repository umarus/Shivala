import * as v from 'valibot';

import { requestIdSchema } from '../shared/primitives.js';

/**
 * Error codes of the back-office API, with their HTTP status (BACKOFFICE.md §7.3). Stable: never
 * renamed nor reused. A `403` never says whether the object exists elsewhere.
 */
export const BACKOFFICE_ERROR_HTTP_STATUS = {
  INVALID_REQUEST: 400,
  UNAUTHENTICATED: 401,
  SECOND_FACTOR_REQUIRED: 401,
  REAUTHENTICATION_REQUIRED: 401,
  FORBIDDEN: 403,
  CSRF_REJECTED: 403,
  NOT_FOUND: 404,
  STATE_CONFLICT: 409,
  REQUEST_ID_CONFLICT: 409,
  /** Nobody approves their own request (D-108). */
  OWN_REQUEST: 422,
  /** Earlier than the 24 hours owed to the players (D-055, D-063). */
  NOTICE_TOO_SHORT: 422,
  /** A draw parameter of a room earlier than the 30 days owed to the operators (D-117). */
  OPERATOR_NOTICE_TOO_SHORT: 422,
  OUT_OF_ALLOWED_RANGE: 422,
  INCOHERENT_LIMITS: 422,
  PENDING_CHANGES_EXCEEDED: 422,
  /** The currency of an operator never changes (D-114). */
  CURRENCY_FIXED: 422,
  /** Would leave fewer than two active super-administrators (D-117). */
  LAST_SUPER_ADMINS: 422,
  /** No rate for a consolidation at that date (D-115). */
  NO_FX_RATE: 422,
  ACCOUNT_LOCKED: 423,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
} as const satisfies Record<string, number>;

export type BackofficeErrorCode = keyof typeof BACKOFFICE_ERROR_HTTP_STATUS;
export const BACKOFFICE_ERROR_CODES = Object.freeze(Object.keys(BACKOFFICE_ERROR_HTTP_STATUS)) as readonly BackofficeErrorCode[];
export const backofficeErrorCodeSchema = v.picklist(BACKOFFICE_ERROR_CODES);

/** Body of every error answer. No message, no detail of a check, no stack. */
export const backofficeErrorSchema = v.strictObject({
  error: backofficeErrorCodeSchema,
  requestId: v.nullable(requestIdSchema),
});
export type BackofficeError = v.InferOutput<typeof backofficeErrorSchema>;
