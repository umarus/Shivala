import { createHash } from 'node:crypto';

/**
 * The chain of `audit_log` (D-108; migration 0013), written down so that someone else than the
 * database can check it (the back-office API, the tester): each line carries the SHA-256 of the
 * previous one (`previous_hash`) and its own (`hash`), computed by `audit_log_line_hash()`.
 *
 * The hashed text: the previous hash, then every field in the order of `AUDIT_LINE_FIELDS`,
 * each written `<length in characters>:<text>`, or `-` when NULL, joined by `|`, encoded in
 * UTF-8. `createdAtMicros` is the instant in integer microseconds since the epoch; `payload` is
 * the text PostgreSQL writes for the jsonb (`payload::text`), read from the database as is.
 */
export interface AuditLineFields {
  readonly previousHash: string;
  readonly sequence: bigint | number | string;
  readonly createdAtMicros: bigint | number | string;
  readonly actor: string;
  readonly action: string;
  /** `payload::text`, exactly as the database writes it. */
  readonly payloadText: string;
  readonly operatorId: string | null;
  readonly userId: string | null;
  readonly userScope: string | null;
  readonly userScopeOperatorId: string | null;
  readonly objectType: string | null;
  readonly objectId: string | null;
  readonly beforeValue: string | null;
  readonly afterValue: string | null;
  readonly reason: string | null;
  readonly requestId: string | null;
  readonly clientAddress: string | null;
}

const field = (value: string | null): string => (value === null ? '-' : `${String([...value].length)}:${value}`);

/** SHA-256 (hex) of one line, as `audit_log_line_hash()` computes it. */
export function auditLineHash(line: AuditLineFields): string {
  const text = [
    line.previousHash,
    String(line.sequence),
    String(line.createdAtMicros),
    line.actor,
    line.action,
    line.payloadText,
    line.operatorId,
    line.userId,
    line.userScope,
    line.userScopeOperatorId,
    line.objectType,
    line.objectId,
    line.beforeValue,
    line.afterValue,
    line.reason,
    line.requestId,
    line.clientAddress,
  ]
    .map(field)
    .join('|');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** What a line of `AUDIT_LOG_LINES_SQL` holds, as `pg` returns it. */
export interface AuditLogLineRow {
  readonly sequence: string;
  readonly previous_hash: string;
  readonly hash: string;
  readonly created_at_micros: string;
  readonly actor: string;
  readonly action: string;
  readonly payload_text: string;
  readonly operator_id: string | null;
  readonly user_id: string | null;
  readonly user_scope: string | null;
  readonly user_scope_operator_id: string | null;
  readonly object_type: string | null;
  readonly object_id: string | null;
  readonly before_value: string | null;
  readonly after_value: string | null;
  readonly reason: string | null;
  readonly request_id: string | null;
  readonly client_address: string | null;
}

/** Fields of a row of `AUDIT_LOG_LINES_SQL`, to hash. */
export function auditLineFieldsOf(row: AuditLogLineRow): AuditLineFields {
  return {
    previousHash: row.previous_hash,
    sequence: row.sequence,
    createdAtMicros: row.created_at_micros,
    actor: row.actor,
    action: row.action,
    payloadText: row.payload_text,
    operatorId: row.operator_id,
    userId: row.user_id,
    userScope: row.user_scope,
    userScopeOperatorId: row.user_scope_operator_id,
    objectType: row.object_type,
    objectId: row.object_id,
    beforeValue: row.before_value,
    afterValue: row.after_value,
    reason: row.reason,
    requestId: row.request_id,
    clientAddress: row.client_address,
  };
}

/**
 * Checks a run of consecutive lines read in order of `sequence`, starting after the line whose
 * hash is `previousHash` (the genesis for the first line): the sequence is contiguous, each
 * line points to the hash of the previous one, and each hash is the hash of its line. Returns
 * the first sequence where the chain breaks, or `null` when the run is intact.
 */
export function firstBrokenAuditLine(rows: readonly AuditLogLineRow[], previousHash: string, firstSequence: bigint): bigint | null {
  let expectedPrevious = previousHash;
  let expectedSequence = firstSequence;
  for (const row of rows) {
    const sequence = BigInt(row.sequence);
    if (sequence !== expectedSequence || row.previous_hash !== expectedPrevious || row.hash !== auditLineHash(auditLineFieldsOf(row))) {
      return sequence < expectedSequence ? sequence : expectedSequence;
    }
    expectedPrevious = row.hash;
    expectedSequence += 1n;
  }
  return null;
}
