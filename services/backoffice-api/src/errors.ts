import { BACKOFFICE_ERROR_HTTP_STATUS } from '@shivala/protocol/backoffice';
import type { BackofficeErrorCode } from '@shivala/protocol/backoffice';

/**
 * An answer of the contract that is not a `200`: its code (`BACKOFFICE_ERROR_HTTP_STATUS`) and
 * nothing else. Never a message, a detail of a check or a stack (`backofficeErrorSchema`).
 */
export class ApiError extends Error {
  readonly status: number;

  constructor(readonly code: BackofficeErrorCode) {
    super(code);
    this.name = 'ApiError';
    this.status = BACKOFFICE_ERROR_HTTP_STATUS[code];
  }
}

export const fail = (code: BackofficeErrorCode): never => {
  throw new ApiError(code);
};

/**
 * A route of the contract whose data does not exist yet on the platform (tasks J6-M3, J6-M4 not
 * integrated, or a capability the contract does not give the API): `503 SERVICE_UNAVAILABLE`,
 * the code the contract has for "not now". The list is in the README of the service.
 */
export const unavailable = (): never => fail('SERVICE_UNAVAILABLE');
