import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { auditLineFieldsOf, auditLineHash, firstBrokenAuditLine } from './audit-chain.js';
import type { AuditLogLineRow } from './audit-chain.js';
import { DB_AUDIT_CHAIN_GENESIS } from './schema.js';

// No database: the hash written by `audit_log_line_hash()` is compared with this code in
// `multi-operator.integration.test.ts`. Here: the encoding itself, and the walk of a chain.

const line = (sequence: number, previousHash: string, actor = 'bets-service'): AuditLogLineRow => {
  const row: Omit<AuditLogLineRow, 'hash'> = {
    sequence: String(sequence),
    previous_hash: previousHash,
    created_at_micros: String(1_764_892_800_000_000 + sequence),
    actor,
    action: 'round.voided',
    payload_text: '{"roundId": "r-1"}',
    operator_id: null,
    user_id: null,
    user_scope: null,
    user_scope_operator_id: null,
    object_type: null,
    object_id: null,
    before_value: null,
    after_value: null,
    reason: null,
    request_id: null,
    client_address: null,
  };
  return { ...row, hash: auditLineHash(auditLineFieldsOf({ ...row, hash: '' })) };
};

const chainOf = (count: number): AuditLogLineRow[] => {
  const rows: AuditLogLineRow[] = [];
  for (let sequence = 1; sequence <= count; sequence += 1) rows.push(line(sequence, rows.at(-1)?.hash ?? DB_AUDIT_CHAIN_GENESIS));
  return rows;
};

describe('the hash of an audit line (D-108, migration 0013)', () => {
  it('is the SHA-256 of the fields written <length in characters>:<text>, `-` for NULL, joined by |', () => {
    const fields = auditLineFieldsOf({ ...line(1, DB_AUDIT_CHAIN_GENESIS), reason: 'déjà | vu' });
    const text = [
      `64:${DB_AUDIT_CHAIN_GENESIS}`,
      '1:1',
      '16:1764892800000001',
      '12:bets-service',
      '12:round.voided',
      '18:{"roundId": "r-1"}',
      '-',
      '-',
      '-',
      '-',
      '-',
      '-',
      '-',
      '-',
      // Characters, not bytes: "é" is one.
      '9:déjà | vu',
      '-',
      '-',
    ].join('|');
    expect(auditLineHash(fields)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'));
  });

  it('tells an empty text from NULL, and a separator inside a field from a field boundary', () => {
    const base = auditLineFieldsOf(line(1, DB_AUDIT_CHAIN_GENESIS));
    expect(auditLineHash({ ...base, reason: '' })).not.toBe(auditLineHash({ ...base, reason: null }));
    expect(auditLineHash({ ...base, objectType: 'a|1:b', objectId: null })).not.toBe(auditLineHash({ ...base, objectType: 'a', objectId: 'b' }));
  });
});

describe('the walk of a chain', () => {
  it('finds an intact chain intact', () => {
    expect(firstBrokenAuditLine(chainOf(5), DB_AUDIT_CHAIN_GENESIS, 1n)).toBeNull();
    const rows = chainOf(5);
    expect(firstBrokenAuditLine(rows.slice(2), rows[1]?.hash ?? '', 3n)).toBeNull();
  });

  it('points to a line modified, a line removed, a line rewritten with its own hash', () => {
    const modified = chainOf(5).map((row) => (row.sequence === '3' ? { ...row, actor: 'someone-else' } : row));
    expect(firstBrokenAuditLine(modified, DB_AUDIT_CHAIN_GENESIS, 1n)).toBe(3n);
    const removed = chainOf(5).filter((row) => row.sequence !== '2');
    expect(firstBrokenAuditLine(removed, DB_AUDIT_CHAIN_GENESIS, 1n)).toBe(2n);
    const rewritten = chainOf(5).map((row) => (row.sequence === '3' ? line(3, row.previous_hash, 'someone-else') : row));
    expect(firstBrokenAuditLine(rewritten, DB_AUDIT_CHAIN_GENESIS, 1n)).toBe(4n);
  });
});
