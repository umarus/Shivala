import { describe, expect, it } from 'vitest';

import { OPERATIONAL_ALERTS, OPERATIONAL_ALERT_CODES, operationalAlertCodeSchema } from './alerts.js';
import { ERROR_CODES } from './error-codes.js';
import { validate } from './validation.js';

// Opening of milestone 3 (J3-A0): the four alert codes reserved by D-080 enter the contract.

describe('D-080 — the four reserved alert codes are in the contract', () => {
  const added = ['STREAM_ENTRY_REJECTED', 'WALLET_DEBIT_ANOMALY', 'GAME_CONFIG_NOT_PUBLISHED', 'ROUND_LEFT_OPEN'] as const;

  it('each is accepted by the schema and raised at its first occurrence', () => {
    for (const code of added) {
      expect(OPERATIONAL_ALERT_CODES).toContain(code);
      expect(validate(operationalAlertCodeSchema, code).ok).toBe(true);
      expect(OPERATIONAL_ALERTS[code]).toBe('IMMEDIATE');
    }
  });

  it('adds four codes and removes or renames none: nineteen codes at the opening of milestone 3 (a twentieth comes with D-097)', () => {
    expect(OPERATIONAL_ALERT_CODES.filter((code) => code !== 'SIMULATED_TOKEN_PRESENTED').sort()).toEqual(
      [
        'BET_SUBMISSION_UNANSWERED',
        'CREDIT_PENDING_TOO_LONG',
        'CREDIT_REFUSED_PAYOUT_DUE',
        'DEBIT_CANCELLED_UNRESOLVED',
        'DRAW_PARAMETER_NOTICE_VIOLATED',
        'ENGINE_DECISION_REJECTED',
        'ENGINE_EVENT_ANOMALY',
        'ENGINE_EVENT_GAP',
        'ENGINE_SEQUENCE_CONFLICT',
        'GAME_CONFIG_NOT_PUBLISHED',
        'LATE_DEBIT_REPORTED',
        'REFUSED_CREDIT_PAYOUT_OVERDUE',
        'REGISTERED_BET_COUNT_MISMATCH',
        'ROUND_LEFT_OPEN',
        'ROUND_VOIDED',
        'STALE_ENGINE_EPOCH',
        'STREAM_ENTRY_REJECTED',
        'WALLET_DEBIT_ANOMALY',
        'WALLET_MOVEMENT_REFUSED',
      ].sort(),
    );
  });

  it('an alert code is never an error code shown to a player', () => {
    const shown: readonly string[] = ERROR_CODES;
    expect(OPERATIONAL_ALERT_CODES.filter((code) => shown.includes(code))).toEqual([]);
  });
});
