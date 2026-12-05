import { OPERATOR_ID_PATTERN } from '../shared/operators.js';

/**
 * How the back-office API tells PostgreSQL the scope of the user of a transaction (D-105; J6-M1;
 * request of Mariam, J6-M1 point 2). Each transaction under the role `shivala_backoffice` starts
 * with `SET LOCAL ROLE shivala_backoffice` then `set_config(BACKOFFICE_DB_SCOPE_SETTING, <value>,
 * true)`; the row-level policies read that setting. Unset or malformed: no row of any operator.
 * The values are those of `@shivala/db` (`DB_BACKOFFICE_SCOPE_SETTING`, `DB_PLATFORM_SCOPE`,
 * `backofficeScopeSettingValue`), which mirrors this contract in its tests.
 */
export const BACKOFFICE_DB_SCOPE_SETTING = 'shivala.scope_operator_ids';

/** The value of the setting for a user of the PLATFORM: every operator (D-117: the platform is not an operator). */
export const BACKOFFICE_PLATFORM_SCOPE = '*';

/** Most operators one setting may name. */
export const BACKOFFICE_DB_SCOPE_MAX_OPERATORS = 64;

/**
 * The value of the setting: `*` for the platform, otherwise the operators separated by commas
 * (no space). Throws a `RangeError` on an empty list, a list too long, or an identifier the
 * database would refuse: a caller must never believe it set a scope it did not set.
 */
export function backofficeDbScopeValue(scope: { readonly kind: 'PLATFORM' } | { readonly kind: 'OPERATORS'; readonly operatorIds: readonly string[] }): string {
  if (scope.kind === 'PLATFORM') return BACKOFFICE_PLATFORM_SCOPE;
  if (scope.operatorIds.length < 1 || scope.operatorIds.length > BACKOFFICE_DB_SCOPE_MAX_OPERATORS) throw new RangeError('a scope names 1 to 64 operators');
  for (const operatorId of scope.operatorIds) if (!OPERATOR_ID_PATTERN.test(operatorId)) throw new RangeError('a scope names well-formed operator identifiers');
  return scope.operatorIds.join(',');
}
