import {
  DB_BET_STATUS_TRANSITIONS,
  DB_BET_STATUSES,
  DB_BET_TRANSITION_TRIGGERS,
  DB_DRAW_PARAMETER_NOTICE_HOURS,
  DB_ENGINE_EVENT_ANOMALIES,
  DB_NOTICE_BOUND_CONFIG_KEYS,
  DB_NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
  DB_REFUSED_CREDIT_PAYOUT_DEADLINE_HOURS,
  DB_ROUND_STATES,
  DB_ROUND_VOID_REASONS,
  DB_VOIDABLE_ROUND_STATES,
  DB_WALLET_TX_TYPES,
} from '@shivala/db';
import {
  BET_STATUS_TRANSITIONS,
  BET_STATUSES,
  DRAW_PARAMETER_NOTICE_MS,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
  OPERATIONAL_ALERT_CODES,
  REFUSED_CREDIT_PAYOUT_DEADLINE_MS,
  ROUND_STATES,
  ROUND_VOID_REASONS,
  VOIDABLE_ROUND_STATES,
  WALLET_TX_TYPES,
} from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

// `db/` may not depend on `@shivala/protocol` (ARCHITECTURE §5.8): the enumerations written in
// the SQL constraints are mirrored in `@shivala/db`, which checks its mirror against the SQL.
// This service depends on both: it is where the mirror is checked against the contract.

const sorted = (values: readonly string[]): string[] => [...values].sort();

describe('the database mirrors the enumerations of @shivala/protocol', () => {
  it.each([
    ['round states', DB_ROUND_STATES, ROUND_STATES],
    ['void reasons', DB_ROUND_VOID_REASONS, ROUND_VOID_REASONS],
    ['voidable round states', DB_VOIDABLE_ROUND_STATES, VOIDABLE_ROUND_STATES],
    ['bet statuses', DB_BET_STATUSES, BET_STATUSES],
    ['wallet movement types', DB_WALLET_TX_TYPES, WALLET_TX_TYPES],
    ['keys bound by the 24 h notice (D-063)', DB_NOTICE_BOUND_CONFIG_KEYS, NOTICE_BOUND_GAME_CONFIG_KEYS],
  ] as const)('%s', (_name, database, protocol) => {
    expect(sorted(database)).toEqual(sorted(protocol));
  });

  it('bet transitions and their triggers (BET_STATUS_TRANSITIONS)', () => {
    const key = (transition: { readonly from: string; readonly to: string; readonly trigger: string }): string => `${transition.from}>${transition.to}:${transition.trigger}`;
    expect(sorted(DB_BET_STATUS_TRANSITIONS.map(key))).toEqual(sorted(BET_STATUS_TRANSITIONS.map(key)));
    expect(sorted(DB_BET_TRANSITION_TRIGGERS)).toEqual(sorted([...new Set(BET_STATUS_TRANSITIONS.map((transition) => transition.trigger))]));
  });

  it('durations fixed by the code: notice (D-055) and payout deadline of a refused credit (D-066)', () => {
    expect(DB_DRAW_PARAMETER_NOTICE_HOURS * 3_600_000).toBe(DRAW_PARAMETER_NOTICE_MS);
    expect(DB_REFUSED_CREDIT_PAYOUT_DEADLINE_HOURS * 3_600_000).toBe(REFUSED_CREDIT_PAYOUT_DEADLINE_MS);
  });

  it('cap of the pending changes of one bound key (D-071): the trigger of 0010 and the contract agree', () => {
    expect(DB_NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY).toBe(NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY);
  });

  it('anomalies recorded with an engine event are alerts of the contract', () => {
    for (const anomaly of DB_ENGINE_EVENT_ANOMALIES) expect(OPERATIONAL_ALERT_CODES).toContain(anomaly);
  });
});
