import { performance } from 'node:perf_hooks';

import { deriveTxId } from '@shivala/protocol';
import type { OperatorCurrency } from '@shivala/protocol';
import type {
  ApplyConfigChangeRequest,
  ApplyConfigChangeResponse,
  InitializeOperatorConfigRequest,
  InitializeOperatorConfigResponse,
  OperatorMeasuresResponse,
  PlayerBalanceRequest,
  PlayerBalanceResponse,
  RefusedCredit,
  TestOperatorWalletRequest,
  TestOperatorWalletResponse,
  WALLET_ENVIRONMENTS,
} from '@shivala/protocol/multi-operator';
import { WALLET_TEST_PLAYER_ID } from '@shivala/protocol/multi-operator';
import type { OperatorWalletCallReport, OperatorWalletObserver, OperatorWallets, WalletClient } from '@shivala/wallet-connector';
import pg from 'pg';

import type { Queryable } from './store.js';
import { violatedConstraint } from './store.js';

/**
 * The OPERATION ROUTES of the bets service called by the back-office API (`BETS_OPS_API` of
 * `@shivala/protocol/multi-operator`, J6-M3; D-106, D-108, D-110): what touches a money rule
 * stays here. Pure functions over a database connection; `http.ts` serves them, signed (D-093).
 *
 * - `applyConfigChange`: a change validated by two people is written in `game_config` under the
 *   role `shivala_config` (a connection of its own: `BETS_CONFIG_DATABASE_URL`), with its change
 *   request, its author and its approver (0014). The database takes the announcement instant and
 *   enforces the notice of 24 hours and the four pending changes per (scope, key); the service
 *   checks the coherence of an operator's limits at every future instant (D-063 rule 5). Applied
 *   once per change request: a replay answers the same instants and writes nothing.
 * - `operatorMeasures`: the live figures of ONE operator, in minor units of its currency.
 * - `operatorRefusedCredits`, `recordOperatorRefusedCreditPayout`: the gains of D-066 of ONE
 *   operator; a payment recorded for the bet of another operator is `NOT_FOUND`.
 */

// ---------------------------------------------------------------------------
// applyConfigChange
// ---------------------------------------------------------------------------

const LIMIT_KEYS = ['minBet', 'maxBet', 'maxPayoutPerBet'] as const;

interface AppliedRow {
  readonly announced_at_ms: string;
  readonly effective_at_ms: string;
}

const applied = (rows: readonly AppliedRow[]): ApplyConfigChangeResponse => ({
  outcome: 'APPLIED',
  announcedAtMs: Math.min(...rows.map((row) => Number(row.announced_at_ms))),
  effectiveAtMs: Math.min(...rows.map((row) => Number(row.effective_at_ms))),
});

async function findApplied(db: Queryable, changeRequestId: string): Promise<readonly AppliedRow[]> {
  const { rows } = await db.query<AppliedRow>(
    `SELECT floor(extract(epoch FROM created_at) * 1000)::bigint AS announced_at_ms, floor(extract(epoch FROM valid_from) * 1000)::bigint AS effective_at_ms
       FROM game_config WHERE change_request_id = $1`,
    [changeRequestId],
  );
  return rows;
}

/**
 * D-063 rule 5 for one operator: `minBet` <= `maxBet` <= `maxPayoutPerBet` at the database
 * instant and at every future entry into force (rows rejected by the notice re-check excluded).
 */
export async function operatorLimitsCoherent(db: Queryable, operatorId: string): Promise<boolean> {
  const { rows } = await db.query<{ key: (typeof LIMIT_KEYS)[number]; value: string; valid_from_ms: string; now_ms: string }>(
    `SELECT g.key, g.value::text AS value, floor(extract(epoch FROM g.valid_from) * 1000)::bigint AS valid_from_ms,
            floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS now_ms
       FROM game_config g
      WHERE g.operator_id = $1 AND g.key = ANY ($2::text[])
        AND NOT EXISTS (SELECT 1 FROM game_config_notice_verdicts v WHERE v.config_id = g.id AND v.verdict = 'REJECTED')
      ORDER BY g.valid_from, g.id`,
    [operatorId, LIMIT_KEYS],
  );
  if (rows.length === 0) return true;
  const nowMs = Number(rows[0]?.now_ms ?? 0);
  const instants = [nowMs, ...rows.map((row) => Number(row.valid_from_ms)).filter((at) => at > nowMs)];
  for (const at of instants) {
    const inForce = (key: (typeof LIMIT_KEYS)[number]): bigint | null => {
      const row = rows.filter((candidate) => candidate.key === key && Number(candidate.valid_from_ms) <= at).at(-1);
      return row === undefined ? null : BigInt(row.value);
    };
    const min = inForce('minBet');
    const max = inForce('maxBet');
    const payout = inForce('maxPayoutPerBet');
    if (min !== null && max !== null && min > max) return false;
    if (max !== null && payout !== null && max > payout) return false;
  }
  return true;
}

const REFUSAL_BY_CONSTRAINT: Readonly<Record<string, Extract<ApplyConfigChangeResponse, { outcome: 'REJECTED' }>['code']>> = {
  game_config_draw_parameter_notice: 'NOTICE_TOO_SHORT',
  game_config_pending_changes_cap: 'PENDING_CHANGES_EXCEEDED',
  // Two values of one (scope, key) for the same instant: a fifth change in all but name.
  game_config_key_valid_from_key: 'PENDING_CHANGES_EXCEEDED',
  game_config_room_fkey: 'SCOPE_UNKNOWN',
  game_config_operator_fkey: 'SCOPE_UNKNOWN',
  game_config_currency_of_operator: 'SCOPE_UNKNOWN',
};

/** `/ops/v2/config/apply`. `configPool`: a connection whose login is a member of `shivala_config` only. */
export async function applyConfigChange(configPool: pg.Pool, request: ApplyConfigChangeRequest): Promise<ApplyConfigChangeResponse> {
  const already = await findApplied(configPool, request.changeRequestId);
  if (already.length > 0) return applied(already);
  const client = await configPool.connect();
  try {
    await client.query('BEGIN');
    const rows: AppliedRow[] = [];
    for (const entry of request.entries) {
      const scope = entry.scope.kind === 'ROOM' ? { room: entry.scope.roomId, operator: null } : { room: null, operator: entry.scope.operatorId };
      const { rows: inserted } = await client.query<AppliedRow>(
        `INSERT INTO game_config (key, value, valid_from, changed_by, room_id, operator_id, change_request_id, proposed_by, approved_by)
         VALUES ($1, $2, to_timestamp($3::double precision / 1000), $4, $5, $6, $7, $8, $9)
         RETURNING floor(extract(epoch FROM created_at) * 1000)::bigint AS announced_at_ms, floor(extract(epoch FROM valid_from) * 1000)::bigint AS effective_at_ms`,
        [entry.key, JSON.stringify(entry.value), request.effectiveAtMs, request.approvedBy, scope.room, scope.operator, request.changeRequestId, request.proposedBy, request.approvedBy],
      );
      rows.push(...inserted);
    }
    if (request.scope.kind === 'OPERATOR' && request.entries.some((entry) => (LIMIT_KEYS as readonly string[]).includes(entry.key)) && !(await operatorLimitsCoherent(client, request.scope.operatorId))) {
      await client.query('ROLLBACK');
      return { outcome: 'REJECTED', code: 'INCOHERENT_LIMITS' };
    }
    await client.query('COMMIT');
    return applied(rows);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    const constraint = violatedConstraint(error);
    // The same change request applied by a concurrent replay: the instants of that application.
    if (constraint === 'game_config_change_request_key') return applied(await findApplied(configPool, request.changeRequestId));
    const code = constraint === null ? undefined : REFUSAL_BY_CONSTRAINT[constraint];
    if (code !== undefined) return { outcome: 'REJECTED', code };
    throw error;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Measures of one operator
// ---------------------------------------------------------------------------

/** The operator is unknown: the back-office asked for something that does not exist (HTTP 400). */
export class UnknownOperatorError extends Error {
  override readonly name = 'UnknownOperatorError';
}

/**
 * 95th percentile of the delay of the wallet calls of each operator over a sliding window (one
 * minute by default), on the monotonic clock. An observer of the per-operator wallets (and of
 * the 1.0 client of the legacy operator, `recordLegacy`).
 */
export class OperatorWalletLatency implements OperatorWalletObserver {
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #calls = new Map<string, { at: number; durationMs: number }[]>();

  constructor(options: { readonly windowMs?: number; readonly now?: () => number } = {}) {
    this.#windowMs = options.windowMs ?? 60_000;
    this.#now = options.now ?? (() => performance.now());
  }

  onCall(report: Pick<OperatorWalletCallReport, 'operatorId' | 'durationMs'>): void {
    const list = this.#calls.get(report.operatorId) ?? [];
    list.push({ at: this.#now(), durationMs: report.durationMs });
    this.#calls.set(report.operatorId, list);
    this.#prune(list);
  }

  /** `null` without a call in the window. Nearest-rank percentile, rounded up to the millisecond. */
  p95Ms(operatorId: string): number | null {
    const list = this.#calls.get(operatorId) ?? [];
    this.#prune(list);
    if (list.length === 0) return null;
    const sorted = list.map((call) => call.durationMs).sort((a, b) => a - b);
    return Math.ceil(sorted[Math.ceil(0.95 * sorted.length) - 1] ?? 0);
  }

  #prune(list: { at: number }[]): void {
    const from = this.#now() - this.#windowMs;
    while (list.length > 0 && (list[0]?.at ?? 0) < from) list.shift();
  }
}

const OPERATOR_MEASURES_SQL = `
WITH op AS (
  SELECT id, currency, room_id FROM operators WHERE id = $1
), live AS (
  SELECT r.id, r.opened_at FROM rounds r JOIN op ON op.room_id = r.room_id
   WHERE NOT r.voided AND r.state IN ('BETTING', 'RUNNING') ORDER BY r.chain_index DESC LIMIT 1
)
SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS as_of_ms,
       (SELECT currency FROM op) AS currency,
       (SELECT id FROM live) AS round_id,
       (SELECT count(*) FROM bets b JOIN live l ON l.id = b.round_id WHERE b.operator_id = $1 AND b.status <> 'CANCELLED') AS bet_count,
       (SELECT coalesce(sum(b.amount), 0) FROM bets b JOIN live l ON l.id = b.round_id WHERE b.operator_id = $1 AND b.status <> 'CANCELLED') AS staked,
       (SELECT e.exposure FROM round_exposure e JOIN live l ON l.id = e.round_id WHERE e.operator_id = $1) AS exposure,
       coalesce((SELECT e.max_exposure FROM round_exposure e JOIN live l ON l.id = e.round_id WHERE e.operator_id = $1),
                (SELECT operator_round_exposure_cap_at($1, l.opened_at) FROM live l)) AS exposure_cap,
       (SELECT count(*) FROM wallet_tx WHERE operator_id = $1 AND type = 'CREDIT' AND status = 'PENDING') AS credits_pending,
       (SELECT count(*) FROM refused_credits c WHERE c.operator_id = $1 AND NOT EXISTS (SELECT 1 FROM refused_credit_payouts p WHERE p.tx_id = c.tx_id)) AS refused_due,
       (SELECT count(*) FROM refused_credits c WHERE c.operator_id = $1 AND c.payout_due_at < clock_timestamp()
           AND NOT EXISTS (SELECT 1 FROM refused_credit_payouts p WHERE p.tx_id = c.tx_id)) AS refused_overdue,
       (SELECT count(*) FROM wallet_tx WHERE operator_id = $1 AND type = 'DEBIT' AND status = 'UNRESOLVED') AS debits_unresolved`;

/** `/ops/v2/measures`: the live screen of ONE operator (A1), in minor units of its currency. */
export async function operatorMeasures(db: Queryable, operatorId: string, latencyP95Ms: (operatorId: string) => number | null = () => null): Promise<OperatorMeasuresResponse> {
  const { rows } = await db.query<Record<string, string | null>>(OPERATOR_MEASURES_SQL, [operatorId]);
  const row = rows[0];
  if (row === undefined || row['currency'] === null || row['currency'] === undefined) throw new UnknownOperatorError(`unknown operator ${operatorId}`);
  const n = (name: string): number => Number(row[name] ?? 0);
  return {
    asOfMs: n('as_of_ms'),
    operatorId,
    currency: row['currency'] as OperatorCurrency,
    round: row['round_id'] === null || row['round_id'] === undefined ? null : { roundId: row['round_id'], betCount: n('bet_count'), staked: n('staked'), exposure: n('exposure'), exposureCap: n('exposure_cap') },
    creditsPending: n('credits_pending'),
    refusedCreditsDue: n('refused_due'),
    refusedCreditsOverdue: n('refused_overdue'),
    debitsUnresolved: n('debits_unresolved'),
    walletLatencyP95Ms: latencyP95Ms(operatorId),
  };
}

// ---------------------------------------------------------------------------
// Refused credits of one operator (D-066)
// ---------------------------------------------------------------------------

interface RefusedCreditRecord {
  readonly tx_id: string;
  readonly bet_id: string;
  readonly round_id: string;
  readonly operator_id: string;
  readonly player_id: string;
  readonly currency: OperatorCurrency;
  readonly amount: string;
  readonly wallet_refusal_code: string;
  readonly refused_at_ms: string;
  readonly payout_due_at_ms: string;
  readonly paid_at_ms: string | null;
  readonly payment_reference: string | null;
  readonly paid_by: string | null;
}

const REFUSED_CREDITS_OF_OPERATOR_SQL = `
  SELECT r.tx_id, r.bet_id, r.round_id, r.operator_id, r.player_id, r.currency, r.amount, r.wallet_refusal_code,
         (extract(epoch FROM r.refused_at) * 1000)::bigint AS refused_at_ms,
         (extract(epoch FROM r.payout_due_at) * 1000)::bigint AS payout_due_at_ms,
         (extract(epoch FROM p.paid_at) * 1000)::bigint AS paid_at_ms,
         p.payment_reference, p.paid_by
    FROM refused_credits r
    LEFT JOIN refused_credit_payouts p ON p.tx_id = r.tx_id
   WHERE r.operator_id = $1 AND ($2::text IS NULL OR r.tx_id = $2) AND (NOT $3::boolean OR p.tx_id IS NULL)
   ORDER BY r.refused_at, r.tx_id`;

const toRefusedCredit = (row: RefusedCreditRecord): RefusedCredit => ({
  betId: row.bet_id,
  roundId: row.round_id,
  operatorId: row.operator_id,
  playerId: row.player_id,
  txId: row.tx_id,
  currency: row.currency,
  amount: Number(row.amount),
  walletRefusalCode: row.wallet_refusal_code,
  refusedAtMs: Number(row.refused_at_ms),
  payoutDueAtMs: Number(row.payout_due_at_ms),
  status: row.paid_at_ms === null ? 'DUE' : 'PAID',
  paidAtMs: row.paid_at_ms === null ? null : Number(row.paid_at_ms),
  paymentReference: row.payment_reference,
});

/** `/ops/v2/refused-credits`: the gains still owed by this operator, oldest refusal first. */
export async function operatorRefusedCredits(db: Queryable, operatorId: string): Promise<{ readonly asOfMs: number; readonly operatorId: string; readonly due: readonly RefusedCredit[] }> {
  const { rows } = await db.query<RefusedCreditRecord>(REFUSED_CREDITS_OF_OPERATOR_SQL, [operatorId, null, true]);
  const clock = await db.query<{ now_ms: string }>(`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS now_ms`);
  return { asOfMs: Number(clock.rows[0]?.now_ms ?? 0), operatorId, due: rows.map(toRefusedCredit) };
}

/**
 * `/ops/v2/refused-credits/payouts`: customer service of the operator paid the gain by hand
 * (D-066). No second credit is ever issued. Idempotent: the same payment recorded again (same
 * reference, same person) answers `RECORDED` with the first record; another one `ALREADY_PAID`.
 */
export async function recordOperatorRefusedCreditPayout(
  db: Queryable,
  request: { readonly operatorId: string; readonly betId: string; readonly paymentReference: string; readonly recordedBy: string },
): Promise<{ readonly outcome: 'RECORDED'; readonly refusedCredit: RefusedCredit } | { readonly outcome: 'REJECTED'; readonly code: 'NOT_FOUND' | 'ALREADY_PAID' }> {
  const txId = deriveTxId(request.betId, 'CREDIT');
  const read = async (): Promise<RefusedCreditRecord | undefined> => (await db.query<RefusedCreditRecord>(REFUSED_CREDITS_OF_OPERATOR_SQL, [request.operatorId, txId, false])).rows[0];
  const before = await read();
  if (before === undefined) return { outcome: 'REJECTED', code: 'NOT_FOUND' };
  const same = (row: RefusedCreditRecord): boolean => row.payment_reference === request.paymentReference && row.paid_by === request.recordedBy;
  if (before.paid_at_ms !== null) return same(before) ? { outcome: 'RECORDED', refusedCredit: toRefusedCredit(before) } : { outcome: 'REJECTED', code: 'ALREADY_PAID' };
  try {
    await db.query(`INSERT INTO refused_credit_payouts (tx_id, paid_by, payment_reference) VALUES ($1, $2, $3)`, [txId, request.recordedBy, request.paymentReference]);
  } catch (error) {
    if (!(error instanceof pg.DatabaseError) || violatedConstraint(error) !== 'refused_credit_payouts_pkey') throw error;
  }
  const after = await read();
  if (after === undefined || after.paid_at_ms === null) throw new Error('the payment of a refused credit was not recorded');
  return same(after) ? { outcome: 'RECORDED', refusedCredit: toRefusedCredit(after) } : { outcome: 'REJECTED', code: 'ALREADY_PAID' };
}

// ---------------------------------------------------------------------------
// Balance of a player, test of a wallet, first configuration of an operator (J6-A3, D-126, D-127)
// ---------------------------------------------------------------------------

/** The wallets the bets service holds: 1.1 per operator, and the 1.0 client of the legacy operator. */
export interface WalletProbes {
  readonly operatorWallets?: OperatorWallets;
  readonly legacy?: { readonly operatorId: string; readonly client: WalletClient };
  /** The environment of the wallets of this process (`TEST` in development). */
  readonly environment?: (typeof WALLET_ENVIRONMENTS)[number];
}

type BalanceProbe =
  | { readonly outcome: 'OK'; readonly balance: number; readonly latencyMs: number }
  | { readonly outcome: 'REFUSED'; readonly code: string; readonly latencyMs: number }
  | { readonly outcome: 'NOT_CONFIGURED' }
  | { readonly outcome: 'FAILED'; readonly failure: 'UNREACHABLE' | 'SIGNATURE_REFUSED' | 'ANSWER_INVALID'; readonly latencyMs: number | null };

const failureOf = (answer: { readonly outcome: string; readonly reason?: string; readonly code?: string }): 'UNREACHABLE' | 'SIGNATURE_REFUSED' | 'ANSWER_INVALID' => {
  if (answer.outcome === 'ERROR') return answer.code === 'INVALID_SIGNATURE' || answer.code === 'UNKNOWN_KEY' ? 'SIGNATURE_REFUSED' : 'ANSWER_INVALID';
  if (answer.outcome === 'CURRENCY_MISMATCH') return 'ANSWER_INVALID';
  return answer.reason === 'INVALID_RESPONSE' ? 'ANSWER_INVALID' : 'UNREACHABLE';
};

async function probeBalance(probes: WalletProbes, operatorId: string, currency: OperatorCurrency, playerId: string): Promise<BalanceProbe> {
  const started = performance.now();
  const elapsed = (): number => Math.round(performance.now() - started);
  let answer: { readonly outcome: string; readonly balance?: number; readonly currency?: string; readonly code?: string; readonly reason?: string };
  if (probes.operatorWallets?.operatorIds.includes(operatorId) === true) answer = await probes.operatorWallets.getBalance(operatorId, { playerId });
  else if (probes.legacy !== undefined && probes.legacy.operatorId === operatorId && currency === 'XOF') answer = await probes.legacy.client.getBalance({ playerId });
  else return { outcome: 'NOT_CONFIGURED' };
  if (answer.outcome === 'OK' && typeof answer.balance === 'number' && (answer.currency === undefined || answer.currency === currency)) return { outcome: 'OK', balance: answer.balance, latencyMs: elapsed() };
  if (answer.outcome === 'REFUSED' && answer.code !== undefined) return { outcome: 'REFUSED', code: answer.code, latencyMs: elapsed() };
  const failure = failureOf(answer.outcome === 'OK' ? { outcome: 'CURRENCY_MISMATCH' } : answer);
  return { outcome: 'FAILED', failure, latencyMs: failure === 'UNREACHABLE' ? null : elapsed() };
}

async function currencyOf(db: Queryable, operatorId: string): Promise<{ readonly currency: OperatorCurrency; readonly nowMs: number }> {
  const { rows } = await db.query<{ currency: OperatorCurrency; now_ms: string }>(`SELECT currency, floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS now_ms FROM operators WHERE id = $1`, [operatorId]);
  const row = rows[0];
  if (row === undefined) throw new UnknownOperatorError(`unknown operator ${operatorId}`);
  return { currency: row.currency, nowMs: Number(row.now_ms) };
}

/**
 * `/ops/v2/players/balance` (D2, `playerBalanceResponseSchema`): the balance of a player read now
 * at ITS operator's wallet, in minor units of its currency; `PLAYER_NOT_FOUND`, or
 * `WALLET_UNAVAILABLE` (no client, no answer, an answer out of the contract). Nothing is stored:
 * the game never keeps a balance (SPEC §6).
 */
export async function readPlayerBalance(db: Queryable, probes: WalletProbes, request: PlayerBalanceRequest): Promise<PlayerBalanceResponse> {
  const { currency, nowMs } = await currencyOf(db, request.operatorId);
  const probe = await probeBalance(probes, request.operatorId, currency, request.playerId);
  if (probe.outcome === 'OK') return { outcome: 'OK', operatorId: request.operatorId, playerId: request.playerId, currency, balance: probe.balance, readAtMs: nowMs };
  if (probe.outcome === 'REFUSED' && probe.code === 'PLAYER_NOT_FOUND') return { outcome: 'PLAYER_NOT_FOUND' };
  return { outcome: 'WALLET_UNAVAILABLE' };
}

/**
 * `/ops/v2/wallet/test` (E2, D-126): one signed `balance` call for `WALLET_TEST_PLAYER_ID`. A
 * well-formed answer of the contract (`PLAYER_NOT_FOUND` expected) is a success: address, key,
 * signature of the answer and currency are right; no money moves. The process holds the wallets
 * of ONE environment: another one is `NOT_CONFIGURED`.
 */
export async function testOperatorWallet(db: Queryable, probes: WalletProbes, request: TestOperatorWalletRequest): Promise<TestOperatorWalletResponse> {
  const { currency, nowMs } = await currencyOf(db, request.operatorId);
  const base = { operatorId: request.operatorId, environment: request.environment, atMs: nowMs };
  if (request.environment !== (probes.environment ?? 'TEST')) return { ...base, ok: false, failure: 'NOT_CONFIGURED', latencyMs: null };
  const probe = await probeBalance(probes, request.operatorId, currency, WALLET_TEST_PLAYER_ID);
  if (probe.outcome === 'NOT_CONFIGURED') return { ...base, ok: false, failure: 'NOT_CONFIGURED', latencyMs: null };
  if (probe.outcome === 'FAILED') return { ...base, ok: false, failure: probe.failure, latencyMs: probe.latencyMs };
  return { ...base, ok: true, failure: null, latencyMs: probe.latencyMs };
}

/**
 * `/ops/v2/operators/config/initialize` (D-126): the seven keys of a new operator, written at
 * once under `shivala_config` in one transaction, only if it has none yet; its currency must
 * be the one it was created with (D-114). Replayed (same change request): the same answer.
 */
export async function initializeOperatorConfig(configPool: pg.Pool, request: InitializeOperatorConfigRequest): Promise<InitializeOperatorConfigResponse> {
  const { rows: operators } = await configPool.query<{ currency: OperatorCurrency }>(`SELECT currency FROM operators WHERE id = $1`, [request.operatorId]);
  const operator = operators[0];
  if (operator === undefined) return { outcome: 'REJECTED', code: 'SCOPE_UNKNOWN' };
  if (operator.currency !== request.config.currency) return { outcome: 'REJECTED', code: 'CURRENCY_MISMATCH' };
  const appliedAt = async (): Promise<number | null> => {
    const { rows } = await configPool.query<{ at_ms: string | null }>(`SELECT floor(extract(epoch FROM min(created_at)) * 1000)::bigint AS at_ms FROM game_config WHERE change_request_id = $1 AND operator_id = $2`, [request.changeRequestId, request.operatorId]);
    return rows[0]?.at_ms === null || rows[0]?.at_ms === undefined ? null : Number(rows[0].at_ms);
  };
  const replayed = await appliedAt();
  if (replayed !== null) return { outcome: 'APPLIED', appliedAtMs: replayed };
  const client = await configPool.connect();
  try {
    await client.query('BEGIN');
    // One initialisation at a time per operator: the check below and the inserts are one step.
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended('shivala.initialize_operator:' || $1, 0))`, [request.operatorId]);
    const { rows } = await client.query<{ n: string }>(`SELECT count(*)::text AS n FROM game_config WHERE operator_id = $1`, [request.operatorId]);
    if (Number(rows[0]?.n ?? 0) > 0) {
      await client.query('ROLLBACK');
      const again = await appliedAt();
      return again === null ? { outcome: 'REJECTED', code: 'ALREADY_INITIALIZED' } : { outcome: 'APPLIED', appliedAtMs: again };
    }
    let appliedAtMs = 0;
    for (const [key, value] of Object.entries(request.config)) {
      const { rows: inserted } = await client.query<{ at_ms: string }>(
        `INSERT INTO game_config (key, value, valid_from, changed_by, operator_id, change_request_id, proposed_by, approved_by)
         VALUES ($1, $2, clock_timestamp(), $3, $4, $5, $6, $3) RETURNING floor(extract(epoch FROM created_at) * 1000)::bigint AS at_ms`,
        [key, JSON.stringify(value), request.approvedBy, request.operatorId, request.changeRequestId, request.proposedBy],
      );
      if (appliedAtMs === 0) appliedAtMs = Number(inserted[0]?.at_ms ?? 0);
    }
    await client.query('COMMIT');
    return { outcome: 'APPLIED', appliedAtMs };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
