import type { BackofficeUser } from '@shivala/protocol/backoffice';
import type { OperatorCurrency } from '@shivala/protocol';

/**
 * The scope shown (BACKOFFICE.md §5, conventions): a user of the platform chooses one operator,
 * or « tous » ; a user of an operator is fixed to its operator and is never offered another one.
 * The list of operators comes from the API (`GET /bo/v1/operators`), already filtered by scope.
 */
export interface OperatorOption {
  readonly operatorId: string;
  readonly name: string;
  readonly currency: OperatorCurrency;
  readonly timeZone: string;
}

export interface ScopeState {
  /** `true` for a user of an operator: no choice at all. */
  readonly fixed: boolean;
  /** Operator shown; `null` = every operator of the platform. */
  readonly operatorId: string | null;
  readonly options: readonly OperatorOption[];
}

export const ALL_OPERATORS_LABEL = 'Tous les opérateurs';

export function initialScope(user: BackofficeUser, options: readonly OperatorOption[]): ScopeState {
  if (user.belongsTo.kind === 'OPERATOR') {
    const own = user.belongsTo.operatorId;
    return { fixed: true, operatorId: own, options: options.filter((option) => option.operatorId === own) };
  }
  return { fixed: false, operatorId: null, options };
}

/** Choose an operator (or `null` for every one). A fixed scope never moves; an unknown operator is refused. */
export function chooseOperator(scope: ScopeState, operatorId: string | null): ScopeState {
  if (scope.fixed) return scope;
  if (operatorId !== null && !scope.options.some((option) => option.operatorId === operatorId)) return scope;
  return { ...scope, operatorId };
}

export function scopeLabel(scope: ScopeState): string {
  if (scope.operatorId === null) return ALL_OPERATORS_LABEL;
  const option = scope.options.find((candidate) => candidate.operatorId === scope.operatorId);
  return option === undefined ? scope.operatorId : `${option.name} (${option.currency})`;
}

/** The time zone to write instants in: the operator's accounting zone, or none (default) for every operator. */
export function scopeTimeZone(scope: ScopeState): string | null {
  return scope.options.find((option) => option.operatorId === scope.operatorId)?.timeZone ?? null;
}
