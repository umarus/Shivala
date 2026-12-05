import { auditEventSchema } from '@shivala/protocol/backoffice';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { SERVICE_AUDIT_ACTIONS, serviceAuditLine } from './admin.js';

describe('audit lines written by the database for a service (defect 2 of Inès, J6-I2..I6)', () => {
  it('shows each one under an event of the contract, with what the service wrote', () => {
    const inserted = serviceAuditLine({ action: 'game_config.inserted', actor: 'seed:demo', operator_id: 'demo-xof', payload: { configId: 12, key: 'maxBet', value: 100_000, announcedAtMs: 1, effectiveAtMs: 2, firstOfKey: true, sessionUser: 'shivala' } });
    expect(inserted).toEqual({
      event: 'CHANGE_OPERATOR_SETTING',
      objectType: 'game_config',
      objectId: '12',
      after: JSON.stringify({ by: 'seed:demo', key: 'maxBet', value: 100_000, announcedAtMs: 1, effectiveAtMs: 2, firstOfKey: true }),
    });
    expect(serviceAuditLine({ action: 'game_config.inserted', actor: 'ops', operator_id: null, payload: { configId: 3, key: 'houseEdgeBps', value: 300 } })?.event).toBe('CHANGE_ROOM_SETTING');
    expect(serviceAuditLine({ action: 'refused_credit.payout_recorded', actor: 'u-1', operator_id: 'demo-xof', payload: { txId: 'b-1:credit', paymentReference: 'VIR-1' } })).toMatchObject({ event: 'RECORD_REFUSED_CREDIT_PAYOUT', objectId: 'b-1:credit' });
    for (const action of SERVICE_AUDIT_ACTIONS) {
      const line = serviceAuditLine({ action, actor: 'x', operator_id: 'demo-xof', payload: {} });
      expect(line === null ? false : v.is(auditEventSchema, line.event), action).toBe(true);
      expect(line?.objectType).toMatch(/^[a-z][a-z_]{0,40}$/);
    }
  });

  it('names no event for a line the contract cannot name', () => {
    expect(serviceAuditLine({ action: 'reconciliation.discrepancy', actor: 'bets-service', operator_id: 'demo-xof', payload: {} })).toBeNull();
  });
});
