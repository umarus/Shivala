import type { WalletTxStatus } from '@shivala/db';
import { DB_LEGACY_OPERATOR_ID, RECENT_ROUNDS_SQL, RECORD_REFUSED_CREDIT_PAYOUT_SQL, REFUSED_CREDIT_TOTALS_SQL, REFUSED_CREDITS_SQL, ROUND_TOTALS_SQL, VOIDED_ROUNDS_SQL } from '@shivala/db';
import type {
  OperatorCurrency,
  ArchivedRoundView,
  BetStatus,
  BetTransitionTrigger,
  BetView,
  GameConfig,
  RefusedCredit,
  RoundState,
  RoundVoidReason,
  Slot,
  VoidedRoundView,
  WalletTxType,
} from '@shivala/protocol';
import { NOTICE_BOUND_GAME_CONFIG_KEYS, deriveTxId } from '@shivala/protocol';
import pg from 'pg';

/**
 * SQL of the bets service, and nothing else: no rule of the game lives here. Every function
 * takes the connection it runs on, so that the caller decides what shares a transaction.
 *
 * `bigint` columns come back from `pg` as strings; they are converted here. Every value is an
 * integer below `Number.MAX_SAFE_INTEGER`, enforced by the CHECK constraints of the schema.
 *
 * LOCK ORDER, for every transaction of the service: the cursor of the engine events (when
 * taken), then the round, then the bet, then its wallet movements. The database guard of the
 * mark "submitted" (migration 0007) takes the round FOR SHARE: a writer that held the bet
 * first would deadlock with the application of `engine.round_started`.
 */

export type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

export interface RoundRow {
  readonly id: string;
  readonly chainIndex: number;
  readonly state: RoundState;
  readonly voided: boolean;
  readonly config: GameConfig;
  /** Indicative wall-clock end of betting (`engine.round_opened.closesAtMs`). */
  readonly closesAtMs: number;
}

export interface BetRow {
  readonly id: string;
  /** J6-M3: the operator of the player, and its currency (D-114): every amount below is in its minor units. */
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  readonly roundId: string;
  readonly playerId: string;
  readonly slot: Slot;
  readonly amount: number;
  readonly autoCashoutCents: number | null;
  readonly forcedCashoutCents: number;
  readonly exposure: number;
  readonly status: BetStatus;
  readonly statusTrigger: BetTransitionTrigger | null;
  readonly cashoutMultiplierCents: number | null;
  readonly payout: number | null;
  readonly requestId: string;
  /** The mark "submitted to the engine" (D-064, S-1). */
  readonly submitted: boolean;
}

export interface WalletTxRow {
  readonly txId: string;
  readonly betId: string;
  readonly type: WalletTxType;
  readonly amount: number;
  readonly status: WalletTxStatus;
  readonly attempts: number;
  readonly walletCode: string | null;
}

interface RoundRecord {
  id: string;
  chain_index: string;
  state: RoundState;
  voided: boolean;
  config: GameConfig;
  closes_at_ms: string;
}

interface BetRecord {
  id: string;
  operator_id: string;
  currency: OperatorCurrency;
  round_id: string;
  player_id: string;
  slot: number;
  amount: string;
  auto_cashout: string | null;
  forced_cashout_cents: string;
  exposure: string;
  status: BetStatus;
  status_trigger: BetTransitionTrigger | null;
  cashout_multiplier: string | null;
  payout: string | null;
  request_id: string;
  submitted: boolean;
}

interface WalletTxRecord {
  tx_id: string;
  bet_id: string;
  type: WalletTxType;
  amount: string;
  status: WalletTxStatus;
  attempts: number;
  wallet_code: string | null;
}

const ROUND_COLUMNS = `id, chain_index, state, voided, config, round(extract(epoch FROM closes_at) * 1000)::bigint AS closes_at_ms`;
const BET_COLUMNS = `id, operator_id, currency, round_id, player_id, slot, amount, auto_cashout, forced_cashout_cents, exposure, status, status_trigger,
  cashout_multiplier, payout, request_id, submitted_at IS NOT NULL AS submitted`;
const WALLET_TX_COLUMNS = `tx_id, bet_id, type, amount, status, attempts, wallet_code`;

const toNumberOrNull = (value: string | null): number | null => (value === null ? null : Number(value));

const toRound = (row: RoundRecord): RoundRow => ({
  id: row.id,
  chainIndex: Number(row.chain_index),
  state: row.state,
  voided: row.voided,
  config: row.config,
  closesAtMs: Number(row.closes_at_ms),
});

const toBet = (row: BetRecord): BetRow => ({
  id: row.id,
  operatorId: row.operator_id,
  currency: row.currency,
  roundId: row.round_id,
  playerId: row.player_id,
  slot: row.slot === 2 ? 2 : 1,
  amount: Number(row.amount),
  autoCashoutCents: toNumberOrNull(row.auto_cashout),
  forcedCashoutCents: Number(row.forced_cashout_cents),
  exposure: Number(row.exposure),
  status: row.status,
  statusTrigger: row.status_trigger,
  cashoutMultiplierCents: toNumberOrNull(row.cashout_multiplier),
  payout: toNumberOrNull(row.payout),
  requestId: row.request_id,
  submitted: row.submitted,
});

const toWalletTx = (row: WalletTxRecord): WalletTxRow => ({
  txId: row.tx_id,
  betId: row.bet_id,
  type: row.type,
  amount: Number(row.amount),
  status: row.status,
  attempts: row.attempts,
  walletCode: row.wallet_code,
});

/** A bet as its owner sees it (`BetView` of the internal API). */
export const toBetView = (bet: BetRow): BetView => ({
  betId: bet.id,
  roundId: bet.roundId,
  slot: bet.slot,
  amount: bet.amount,
  autoCashoutCents: bet.autoCashoutCents,
  status: bet.status,
  cashoutMultiplierCents: bet.cashoutMultiplierCents,
  payout: bet.payout,
});

/** Runs `work` in one transaction on a dedicated connection; rolls back when it throws. */
export async function inTransaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Name of the violated constraint when the error is a refusal of the database, else `null`. */
export function violatedConstraint(error: unknown): string | null {
  return error instanceof pg.DatabaseError ? (error.constraint ?? null) : null;
}

// --- rounds -----------------------------------------------------------------

type RowLock = 'NONE' | 'SHARE' | 'UPDATE';
const LOCK_CLAUSE: Readonly<Record<RowLock, string>> = { NONE: '', SHARE: ' FOR SHARE', UPDATE: ' FOR UPDATE' };

/**
 * `SHARE` is what a placement holds while it records a bet, starts a debit attempt or marks a
 * bet: it lets other placements through and makes the application of `engine.round_started`
 * and `engine.round_voided` (which update the row) wait, and the other way round (O-7, S-1).
 */
export async function findRound(db: Queryable, roundId: string, lock: RowLock = 'NONE'): Promise<RoundRow | null> {
  const { rows } = await db.query<RoundRecord>(`SELECT ${ROUND_COLUMNS} FROM rounds WHERE id = $1${LOCK_CLAUSE[lock]}`, [roundId]);
  return rows[0] === undefined ? null : toRound(rows[0]);
}

// --- bets -------------------------------------------------------------------

export async function findBet(db: Queryable, betId: string, lock: Exclude<RowLock, 'SHARE'> = 'NONE'): Promise<BetRow | null> {
  const { rows } = await db.query<BetRecord>(`SELECT ${BET_COLUMNS} FROM bets WHERE id = $1${LOCK_CLAUSE[lock]}`, [betId]);
  return rows[0] === undefined ? null : toBet(rows[0]);
}

export async function findBetByRequestId(db: Queryable, requestId: string): Promise<BetRow | null> {
  const { rows } = await db.query<BetRecord>(`SELECT ${BET_COLUMNS} FROM bets WHERE request_id = $1`, [requestId]);
  return rows[0] === undefined ? null : toBet(rows[0]);
}

export interface NewBet {
  readonly id: string;
  /** J6-M3: named by the service, never left to the default of the database (D-118). */
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  readonly roundId: string;
  readonly playerId: string;
  readonly slot: Slot;
  readonly amount: number;
  readonly autoCashoutCents: number | null;
  readonly forcedCashoutCents: number;
  readonly exposure: number;
  readonly requestId: string;
}

/**
 * Records a `PENDING` bet and its debit, to send. The triggers of the schema add the exposure
 * of the bet to the counter of the round and refuse the insert when the cap would be exceeded
 * (D-061), when the slot is held (D-054) or when the `requestId` exists (SPEC §7).
 */
export async function insertBetWithDebit(db: Queryable, bet: NewBet): Promise<void> {
  await db.query(
    `INSERT INTO bets (id, round_id, player_id, slot, amount, auto_cashout, forced_cashout_cents, exposure, request_id, operator_id, currency)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [bet.id, bet.roundId, bet.playerId, bet.slot, bet.amount, bet.autoCashoutCents, bet.forcedCashoutCents, bet.exposure, bet.requestId, bet.operatorId, bet.currency],
  );
  await insertWalletTx(db, bet.id, 'DEBIT', bet.amount);
}

/** Moves a bet along `BET_STATUS_TRANSITIONS`. The database refuses any other change. */
export async function transitionBet(db: Queryable, betId: string, to: BetStatus, trigger: BetTransitionTrigger): Promise<void> {
  await db.query(`UPDATE bets SET status = $2, status_trigger = $3 WHERE id = $1`, [betId, to, trigger]);
}

/** S-1: the mark. The database stamps it and refuses it once the round started or was voided. */
export async function markBetSubmitted(db: Queryable, betId: string): Promise<void> {
  await db.query(`UPDATE bets SET submitted_at = clock_timestamp() WHERE id = $1`, [betId]);
}

/** S-4: remembers that `bets.bet_placed` was just written, to space the re-emissions. */
export async function touchBetSubmissionSent(db: Queryable, betId: string): Promise<void> {
  await db.query(`UPDATE bets SET submission_last_sent_at = clock_timestamp() WHERE id = $1 AND status = 'PENDING' AND submitted_at IS NOT NULL`, [betId]);
}

/** Bets of a round in a given status, locked, in a stable order. */
export async function lockBetsOfRound(db: Queryable, roundId: string, status: BetStatus): Promise<readonly BetRow[]> {
  const { rows } = await db.query<BetRecord>(`SELECT ${BET_COLUMNS} FROM bets WHERE round_id = $1 AND status = $2 ORDER BY id FOR UPDATE`, [roundId, status]);
  return rows.map(toBet);
}

/** Every bet of a round, locked, in a stable order: what an event about the whole round works on. */
export async function lockAllBetsOfRound(db: Queryable, roundId: string): Promise<readonly BetRow[]> {
  const { rows } = await db.query<BetRecord>(`SELECT ${BET_COLUMNS} FROM bets WHERE round_id = $1 ORDER BY id FOR UPDATE`, [roundId]);
  return rows.map(toBet);
}

/**
 * `ACTIVE` -> `CASHED` with the multiplier of the decision and the payout computed once
 * (`cashoutPayout`). The caller records the credit in the SAME transaction (D-070).
 */
export async function cashBet(db: Queryable, betId: string, multiplierCents: number, payout: number): Promise<void> {
  await db.query(`UPDATE bets SET status = 'CASHED', status_trigger = 'CASHOUT_DECIDED', cashout_multiplier = $2, payout = $3 WHERE id = $1`, [betId, multiplierCents, payout]);
}

export async function countBetsOfRound(db: Queryable, roundId: string): Promise<Readonly<Partial<Record<BetStatus, number>>>> {
  const { rows } = await db.query<{ status: BetStatus; n: number }>(`SELECT status, count(*)::int AS n FROM bets WHERE round_id = $1 GROUP BY status`, [roundId]);
  return Object.fromEntries(rows.map((row) => [row.status, row.n]));
}

/**
 * `playerState` (D-068): the bets of the player that hold a slot (D-054: never a `CANCELLED`
 * one) in the two most recent rounds recorded, whatever their state.
 */
export async function findPlayerBetsOfLatestRounds(db: Queryable, playerId: string, rounds: number, operatorId: string = DB_LEGACY_OPERATOR_ID): Promise<readonly BetRow[]> {
  const { rows } = await db.query<BetRecord>(
    `SELECT ${BET_COLUMNS}
       FROM bets
      WHERE player_id = $1 AND operator_id = $3 AND status <> 'CANCELLED'
        AND round_id IN (SELECT id FROM rounds ORDER BY chain_index DESC LIMIT $2)
      ORDER BY (SELECT chain_index FROM rounds WHERE rounds.id = bets.round_id) DESC, slot`,
    [playerId, rounds, operatorId],
  );
  return rows.map(toBet);
}

/** `true` when the bet was `ACTIVE` at some point: it was accepted, whatever became of it. */
export async function betWasActive(db: Queryable, betId: string): Promise<boolean> {
  const { rows } = await db.query(`SELECT 1 FROM bet_status_history WHERE bet_id = $1 AND to_status = 'ACTIVE' LIMIT 1`, [betId]);
  return rows.length > 0;
}

/**
 * S-4: identifiers of the bets that owe their `bets.bet_placed` — marked "submitted", still
 * `PENDING` — whose last emission (or, when the event was never written, whose mark) is at
 * least `minAgeMs` old on the database clock. `0`: every bet that owes its event (start-up).
 * Oldest mark first. Same population as `BETS_OWING_SUBMISSION_SQL` of `@shivala/db`, except
 * that a bet marked an instant ago is left to the request that is writing its event.
 */
export async function findBetIdsOwingSubmission(db: Queryable, minAgeMs: number): Promise<readonly string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id
       FROM bets
      WHERE status = 'PENDING' AND submitted_at IS NOT NULL
        AND coalesce(submission_last_sent_at, submitted_at) <= clock_timestamp() - make_interval(secs => $1::double precision / 1000)
      ORDER BY submitted_at, id`,
    [minAgeMs],
  );
  return rows.map((row) => row.id);
}

/** S-7: submitted bets still without an answer of the engine `olderThanMs` after their mark (database clock). */
export async function findUnansweredSubmissions(db: Queryable, olderThanMs: number): Promise<readonly { readonly betId: string; readonly roundId: string; readonly waitingMs: number }[]> {
  const { rows } = await db.query<{ id: string; round_id: string; waiting_ms: string }>(
    `SELECT id, round_id, round(extract(epoch FROM clock_timestamp() - submitted_at) * 1000)::bigint AS waiting_ms
       FROM bets
      WHERE status = 'PENDING' AND submitted_at IS NOT NULL
        AND submitted_at <= clock_timestamp() - make_interval(secs => $1::double precision / 1000)
      ORDER BY submitted_at, id`,
    [olderThanMs],
  );
  return rows.map((row) => ({ betId: row.id, roundId: row.round_id, waitingMs: Number(row.waiting_ms) }));
}

/** Recovery: `PENDING` bets never handed to the engine whose round is still open, oldest first. */
export async function findUnsubmittedBetIdsOfOpenRounds(db: Queryable): Promise<readonly string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT b.id
       FROM bets b
       JOIN rounds r ON r.id = b.round_id
      WHERE b.status = 'PENDING' AND b.submitted_at IS NULL AND r.state = 'BETTING' AND NOT r.voided
      ORDER BY b.created_at, b.id`,
  );
  return rows.map((row) => row.id);
}

// --- outcome of a round (J2-M4) --------------------------------------------------

/** `RUNNING` -> `CRASHED`: the outcome is recorded with the round. The database checks the seed against the published fingerprint. */
export async function recordRoundCrash(db: Queryable, roundId: string, crashPointCents: number, seed: string, crashedAtMs: number): Promise<void> {
  await db.query(`UPDATE rounds SET state = 'CRASHED', crash_point = $2, seed = $3, crashed_at = to_timestamp($4::double precision / 1000) WHERE id = $1`, [roundId, crashPointCents, seed, crashedAtMs]);
}

/** The round is voided in its current state (D-037): its seed is revealed, it never crashes. It becomes `SETTLED` with `engine.round_settled`. */
export async function recordRoundVoiding(
  db: Queryable,
  roundId: string,
  voiding: { readonly reason: RoundVoidReason; readonly voidedInState: 'BETTING' | 'RUNNING'; readonly crashPointCents: number; readonly seed: string; readonly voidedAtMs: number },
): Promise<void> {
  await db.query(
    `UPDATE rounds SET voided = true, void_reason = $2, voided_in_state = $3, crash_point = $4, seed = $5, voided_at = to_timestamp($6::double precision / 1000) WHERE id = $1`,
    [roundId, voiding.reason, voiding.voidedInState, voiding.crashPointCents, voiding.seed, voiding.voidedAtMs],
  );
}

export async function recordRoundSettled(db: Queryable, roundId: string, settledAtMs: number): Promise<void> {
  await db.query(`UPDATE rounds SET state = 'SETTLED', settled_at = to_timestamp($2::double precision / 1000) WHERE id = $1`, [roundId, settledAtMs]);
}

export interface RoundToClose {
  readonly roundId: string;
  readonly voided: boolean;
}

/**
 * Rounds that owe their `bets.round_closed` (D-025): the crash or the voiding is recorded,
 * the engine has not settled the round yet, and no bet of the round is `PENDING` any more
 * (ARCHITECTURE §8.9). Every gain of such a round has its `wallet_tx` row: a bet becomes
 * `CASHED` in the transaction that records its credit. This query IS the outbox of the event:
 * it is written again until `engine.round_settled` is applied.
 */
export async function findRoundsToClose(db: Queryable, roundId: string | null = null): Promise<readonly RoundToClose[]> {
  const { rows } = await db.query<{ id: string; voided: boolean }>(
    `SELECT r.id, r.voided
       FROM rounds r
      WHERE r.seed IS NOT NULL AND r.state <> 'SETTLED'
        AND ($1::text IS NULL OR r.id = $1)
        AND NOT EXISTS (SELECT 1 FROM bets b WHERE b.round_id = r.id AND b.status = 'PENDING')
      ORDER BY r.chain_index`,
    [roundId],
  );
  return rows.map((row) => ({ roundId: row.id, voided: row.voided }));
}

/** Highest `chain_index` recorded, or `null`: the `chainWatermark` the engine checks its chain cursor against (D-030). */
export async function findChainWatermark(db: Queryable): Promise<number | null> {
  const { rows } = await db.query<{ watermark: string | null }>(`SELECT max(chain_index) AS watermark FROM rounds`);
  return toNumberOrNull(rows[0]?.watermark ?? null);
}

/** `recentRounds` (D-047, D-071): rounds whose crash or voiding is recorded, most recent first. */
export async function findRecentRounds(db: Queryable, limit: number): Promise<readonly ArchivedRoundView[]> {
  const { rows } = await db.query<{
    id: string;
    chain_index: string;
    seed_hash: string;
    house_edge_bps: number;
    max_multiplier_cents: string;
    crash_point: string;
    seed: string;
    voided: boolean;
    opened_at: Date;
  }>(RECENT_ROUNDS_SQL, [limit]);
  return rows.map((row) => ({
    roundId: row.id,
    chainIndex: Number(row.chain_index),
    seedHash: row.seed_hash,
    // `timestamptz` keeps microseconds; the instant was written from an integer of milliseconds.
    openedAtMs: row.opened_at.getTime(),
    houseEdgeBps: row.house_edge_bps,
    maxMultiplierCents: Number(row.max_multiplier_cents),
    crashPointCents: Number(row.crash_point),
    seed: row.seed,
    voided: row.voided,
  }));
}

/** `voidedRounds` (D-056): one page of the public log, most recent first, and the totals. */
export async function findVoidedRounds(
  db: Queryable,
  limit: number,
  beforeChainIndex: number | null,
): Promise<{ readonly rounds: readonly VoidedRoundView[]; readonly totals: { readonly roundsRecorded: number; readonly roundsVoided: number } }> {
  const page = await db.query<{
    id: string;
    chain_index: string;
    seed_hash: string;
    house_edge_bps: number;
    max_multiplier_cents: string;
    void_reason: RoundVoidReason;
    voided_in_state: 'BETTING' | 'RUNNING';
    voided_at: Date;
    crash_point: string;
    seed: string;
  }>(VOIDED_ROUNDS_SQL, [limit, beforeChainIndex]);
  const totals = await db.query<{ rounds_recorded: string; rounds_voided: string }>(ROUND_TOTALS_SQL);
  return {
    rounds: page.rows.map((row) => ({
      roundId: row.id,
      chainIndex: Number(row.chain_index),
      seedHash: row.seed_hash,
      houseEdgeBps: row.house_edge_bps,
      maxMultiplierCents: Number(row.max_multiplier_cents),
      reason: row.void_reason,
      voidedInState: row.voided_in_state,
      voidedAtMs: row.voided_at.getTime(),
      crashPointCents: Number(row.crash_point),
      seed: row.seed,
    })),
    totals: { roundsRecorded: Number(totals.rows[0]?.rounds_recorded ?? 0), roundsVoided: Number(totals.rows[0]?.rounds_voided ?? 0) },
  };
}

/**
 * D-071: keys bound by the notice whose value, in the configuration of a round opened at
 * `openedAtMs`, is the value of a change that was NOT in force yet at that instant. Returns,
 * per key, the changes announced for later than `openedAtMs` and the value in force then.
 * Empty when `game_config` holds no row for the keys (the table is fed by J2-M5).
 * Mono-operator until J6-M3 (D-118): the room `main` and the legacy operator only (migration 0012).
 */
export async function findNoticeBoundValuesAt(
  db: Queryable,
  openedAtMs: number,
): Promise<readonly { readonly key: string; readonly inForce: unknown; readonly pending: readonly { readonly value: unknown; readonly effectiveAtMs: number }[] }[]> {
  const { rows } = await db.query<{ key: string; value: unknown; effective_at_ms: string; in_force: boolean }>(
    `SELECT key, value, round(extract(epoch FROM valid_from) * 1000)::bigint AS effective_at_ms,
            valid_from <= to_timestamp($1::double precision / 1000) AS in_force
       FROM game_config
      WHERE key = ANY($2::text[]) AND (room_id = 'main' OR operator_id = shivala_legacy_operator_id())
      ORDER BY key, valid_from`,
    [openedAtMs, [...NOTICE_BOUND_GAME_CONFIG_KEYS]],
  );
  const byKey = new Map<string, { key: string; inForce: unknown; pending: { value: unknown; effectiveAtMs: number }[] }>();
  for (const row of rows) {
    const entry = byKey.get(row.key) ?? { key: row.key, inForce: undefined, pending: [] };
    // Rows come by increasing `valid_from`: the last one in force wins.
    if (row.in_force) entry.inForce = row.value;
    else entry.pending.push({ value: row.value, effectiveAtMs: Number(row.effective_at_ms) });
    byKey.set(row.key, entry);
  }
  return [...byKey.values()];
}

// --- engine events ------------------------------------------------------------

/**
 * Code of the most recent `engine.cancel_refused` applied for a bet, or `null`. Found by the
 * `eventId` derived from the round and the bet (index of migration 0008): any replica reads it.
 */
export async function findCancelRefusalCode(db: Queryable, eventId: string): Promise<string | null> {
  const { rows } = await db.query<{ code: string | null }>(
    `SELECT event ->> 'code' AS code FROM engine_events_applied WHERE event_id = $1 AND anomaly IS NULL ORDER BY seq DESC LIMIT 1`,
    [eventId],
  );
  return rows[0]?.code ?? null;
}

// --- wallet_tx --------------------------------------------------------------

export async function insertWalletTx(db: Queryable, betId: string, type: WalletTxType, amount: number): Promise<void> {
  await db.query(`INSERT INTO wallet_tx (tx_id, bet_id, type, amount) VALUES ($1, $2, $3, $4)`, [deriveTxId(betId, type), betId, type, amount]);
}

export async function findWalletTx(db: Queryable, betId: string, type: WalletTxType, lock: Exclude<RowLock, 'SHARE'> = 'NONE'): Promise<WalletTxRow | null> {
  const { rows } = await db.query<WalletTxRecord>(`SELECT ${WALLET_TX_COLUMNS} FROM wallet_tx WHERE tx_id = $1${LOCK_CLAUSE[lock]}`, [deriveTxId(betId, type)]);
  return rows[0] === undefined ? null : toWalletTx(rows[0]);
}

/** Counts one more request sent for a movement that is still to settle. `false`: it is settled. */
export async function countWalletTxAttempt(db: Queryable, txId: string): Promise<boolean> {
  const result = await db.query(`UPDATE wallet_tx SET attempts = attempts + 1 WHERE tx_id = $1 AND status = 'PENDING'`, [txId]);
  return result.rowCount === 1;
}

/** Settles a pending movement, or records the code of an answer that leaves it pending. `false`: already settled. */
export async function recordWalletTxAnswer(db: Queryable, txId: string, status: WalletTxStatus, walletCode: string | null): Promise<boolean> {
  const result = await db.query(
    `UPDATE wallet_tx SET status = $2, wallet_code = coalesce($3, wallet_code) WHERE tx_id = $1 AND status = 'PENDING'`,
    [txId, status, walletCode],
  );
  return result.rowCount === 1;
}

export interface PendingRollbackRow {
  readonly txId: string;
  readonly betId: string;
  readonly playerId: string;
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  readonly attempts: number;
  readonly debitStatus: WalletTxStatus;
  readonly debitWalletCode: string | null;
  /** Number of debit requests counted for the bet, by every replica. */
  readonly debitAttempts: number;
  /** Time since the rollback was recorded, on the database clock. */
  readonly ageMs: number;
}

/** Rollbacks still to send or to replay (W-4), oldest first, with what W-2 needs to know of their debit. */
export async function findPendingRollbacks(db: Queryable): Promise<readonly PendingRollbackRow[]> {
  const { rows } = await db.query<{
    tx_id: string;
    bet_id: string;
    player_id: string;
    operator_id: string;
    currency: OperatorCurrency;
    attempts: number;
    debit_status: WalletTxStatus;
    debit_wallet_code: string | null;
    debit_attempts: number;
    age_ms: string;
  }>(
    `SELECT w.tx_id, w.bet_id, b.player_id, b.operator_id, b.currency, w.attempts, d.status AS debit_status, d.wallet_code AS debit_wallet_code, d.attempts AS debit_attempts,
            round(extract(epoch FROM clock_timestamp() - w.created_at) * 1000)::bigint AS age_ms
       FROM wallet_tx w
       JOIN bets b ON b.id = w.bet_id
       JOIN wallet_tx d ON d.tx_id = w.bet_id || ':debit'
      WHERE w.type = 'ROLLBACK' AND w.status = 'PENDING'
      ORDER BY w.created_at, w.tx_id`,
  );
  return rows.map((row) => ({
    txId: row.tx_id,
    betId: row.bet_id,
    playerId: row.player_id,
    operatorId: row.operator_id,
    currency: row.currency,
    attempts: row.attempts,
    debitStatus: row.debit_status,
    debitWalletCode: row.debit_wallet_code,
    debitAttempts: row.debit_attempts,
    ageMs: Number(row.age_ms),
  }));
}

export interface PendingCreditRow {
  readonly txId: string;
  readonly betId: string;
  readonly playerId: string;
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  readonly roundId: string;
  readonly amount: number;
  readonly attempts: number;
  /** Time since the credit was recorded, on the database clock. */
  readonly ageMs: number;
  /** `creditAlertAfterMs` of the configuration the round ran with. */
  readonly alertAfterMs: number;
}

/**
 * Credits still to send or to replay, oldest first: `wallet_tx` IS the persistent queue of the
 * credits (SPEC §6, D-007); whatever relaunches them is rebuilt from here.
 */
export async function findPendingCredits(db: Queryable, txId: string | null = null): Promise<readonly PendingCreditRow[]> {
  const { rows } = await db.query<{
    tx_id: string;
    bet_id: string;
    player_id: string;
    operator_id: string;
    currency: OperatorCurrency;
    round_id: string;
    amount: string;
    attempts: number;
    age_ms: string;
    alert_after_ms: string | null;
  }>(
    `SELECT w.tx_id, w.bet_id, b.player_id, b.operator_id, b.currency, b.round_id, w.amount, w.attempts,
            round(extract(epoch FROM clock_timestamp() - w.created_at) * 1000)::bigint AS age_ms,
            coalesce(r.config ->> 'creditAlertAfterMs', (
              SELECT g.value::text FROM game_config g
               WHERE g.key = 'creditAlertAfterMs' AND g.operator_id = b.operator_id AND g.valid_from <= r.opened_at
               ORDER BY g.valid_from DESC LIMIT 1)) AS alert_after_ms
       FROM wallet_tx w
       JOIN bets b ON b.id = w.bet_id
       JOIN rounds r ON r.id = b.round_id
      WHERE w.type = 'CREDIT' AND w.status = 'PENDING' AND ($1::text IS NULL OR w.tx_id = $1)
      ORDER BY w.created_at, w.tx_id`,
    [txId],
  );
  return rows.map((row) => ({
    txId: row.tx_id,
    betId: row.bet_id,
    playerId: row.player_id,
    operatorId: row.operator_id,
    currency: row.currency,
    roundId: row.round_id,
    amount: Number(row.amount),
    attempts: row.attempts,
    ageMs: Number(row.age_ms),
    alertAfterMs: Number(row.alert_after_ms ?? Number.POSITIVE_INFINITY),
  }));
}

// --- refused credits (D-066) ---------------------------------------------------

interface RefusedCreditRecord {
  tx_id: string;
  bet_id: string;
  round_id: string;
  player_id: string;
  amount: string;
  wallet_refusal_code: string;
  refused_at_ms: string;
  payout_due_at_ms: string;
  status: 'DUE' | 'PAID';
  paid_at_ms: string | null;
  payment_reference: string | null;
}

const toRefusedCredit = (row: RefusedCreditRecord): RefusedCredit => ({
  betId: row.bet_id,
  roundId: row.round_id,
  playerId: row.player_id,
  txId: row.tx_id,
  amount: Number(row.amount),
  walletRefusalCode: row.wallet_refusal_code,
  refusedAtMs: Number(row.refused_at_ms),
  payoutDueAtMs: Number(row.payout_due_at_ms),
  status: row.status,
  paidAtMs: toNumberOrNull(row.paid_at_ms),
  paymentReference: row.payment_reference,
});

/** Gains whose credit was refused, oldest refusal first: those still owed only, or all of them. */
export async function findRefusedCredits(db: Queryable, dueOnly: boolean): Promise<readonly RefusedCredit[]> {
  const { rows } = await db.query<RefusedCreditRecord>(REFUSED_CREDITS_SQL, [dueOnly]);
  return rows.map(toRefusedCredit);
}

/** Counts of the report of refused credits and the instant they were read at, on the database clock. */
export async function findRefusedCreditTotals(db: Queryable): Promise<{ readonly asOfMs: number; readonly due: number; readonly overdue: number; readonly paid: number }> {
  const { rows } = await db.query<{ as_of_ms: string; due: string; overdue: string; paid: string }>(REFUSED_CREDIT_TOTALS_SQL);
  const row = rows[0];
  if (row === undefined) throw new Error('the totals of the refused credits could not be read');
  return { asOfMs: Number(row.as_of_ms), due: Number(row.due), overdue: Number(row.overdue), paid: Number(row.paid) };
}

/** Records the payment made by customer service (an addition, traced by the database). Rejects when it is already recorded. */
export async function insertRefusedCreditPayout(db: Queryable, txId: string, paidBy: string, paymentReference: string): Promise<number> {
  const { rows } = await db.query<{ paid_at_ms: string }>(RECORD_REFUSED_CREDIT_PAYOUT_SQL, [txId, paidBy, paymentReference]);
  return Number(rows[0]?.paid_at_ms ?? 0);
}

// --- audit_log ----------------------------------------------------------------

/** Appends a line to `audit_log`. Identifiers, codes and amounts only: never a secret (CONVENTIONS §6). */
export async function appendAuditLog(db: Queryable, action: string, payload: Readonly<Record<string, string | number | null>>): Promise<void> {
  await db.query(`INSERT INTO audit_log (actor, action, payload) VALUES ('bets-service', $1, $2)`, [action, JSON.stringify(payload)]);
}

// --- measures (J3-M1) ----------------------------------------------------------

/** What the measures read in the database, in ONE statement (one snapshot). Amounts in XOF. */
export interface MoneyMeasuresRow {
  readonly asOfMs: number;
  /**
   * J6-M3: the measures of `/ops/v1` are those of the LEGACY operator, in its currency: no sum
   * mixes two currencies. The measures of another operator: `/ops/v2/measures` (`ops-v2.ts`).
   */
  readonly operatorId: string;
  readonly currency: 'XOF';
  /** The most recent round recorded, whatever its state; `null` before the first round. */
  readonly currentRound: { readonly roundId: string; readonly state: string; readonly voided: boolean; readonly exposure: number; readonly maxExposure: number; readonly stakes: number; readonly bets: number; readonly cancelledBets: number; readonly maxCancelledBetsOfOnePlayer: number } | null;
  /** Over the last `windowRounds` rounds whose outcome is recorded (crashed or voided). */
  readonly window: { readonly rounds: number; readonly voidedRounds: number; readonly stakes: number; readonly payouts: number };
  readonly voidedRoundsTotal: number;
  readonly pendingCredits: { readonly count: number; readonly amount: number; readonly oldestAgeMs: number | null };
  readonly refusedCredits: { readonly due: number; readonly dueAmount: number; readonly overdue: number };
  /** Debits whose outcome was never learnt (W-5): the list the reconciliation reads first (D-057). */
  readonly unresolvedDebits: number;
  readonly engineCursor: { readonly engineEpoch: number; readonly lastSeq: number };
}

const MONEY_MEASURES_SQL = `
WITH latest AS (
  SELECT r.id, r.state, r.voided, e.exposure, e.max_exposure
    FROM rounds r JOIN round_exposure e ON e.round_id = r.id AND e.operator_id = shivala_legacy_operator_id()
   ORDER BY r.chain_index DESC LIMIT 1
), recent AS (
  SELECT id, voided FROM rounds WHERE voided OR state IN ('CRASHED', 'SETTLED') ORDER BY chain_index DESC LIMIT $1
), legacy_bets AS (
  SELECT * FROM bets WHERE operator_id = shivala_legacy_operator_id()
), cancelled AS (
  SELECT b.player_id, count(*) AS n FROM legacy_bets b JOIN latest l ON l.id = b.round_id WHERE b.status = 'CANCELLED' GROUP BY b.player_id
), due AS (
  SELECT c.amount, c.payout_due_at FROM refused_credits c
   WHERE c.operator_id = shivala_legacy_operator_id() AND NOT EXISTS (SELECT 1 FROM refused_credit_payouts p WHERE p.tx_id = c.tx_id)
), legacy_tx AS (
  SELECT * FROM wallet_tx WHERE operator_id = shivala_legacy_operator_id()
)
SELECT
  floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS as_of_ms,
  (SELECT id FROM latest) AS round_id,
  (SELECT state FROM latest) AS round_state,
  (SELECT voided FROM latest) AS round_voided,
  (SELECT exposure FROM latest) AS round_exposure,
  (SELECT max_exposure FROM latest) AS round_max_exposure,
  (SELECT coalesce(sum(b.amount), 0) FROM legacy_bets b JOIN latest l ON l.id = b.round_id WHERE b.status <> 'CANCELLED') AS round_stakes,
  (SELECT count(*) FROM legacy_bets b JOIN latest l ON l.id = b.round_id WHERE b.status <> 'CANCELLED') AS round_bets,
  (SELECT coalesce(sum(n), 0) FROM cancelled) AS round_cancelled,
  (SELECT coalesce(max(n), 0) FROM cancelled) AS round_cancelled_max,
  (SELECT count(*) FROM recent) AS window_rounds,
  (SELECT count(*) FROM recent WHERE voided) AS window_voided,
  (SELECT coalesce(sum(b.amount), 0) FROM legacy_bets b JOIN recent r ON r.id = b.round_id WHERE b.status IN ('CASHED', 'LOST')) AS window_stakes,
  (SELECT coalesce(sum(b.payout), 0) FROM legacy_bets b JOIN recent r ON r.id = b.round_id WHERE b.status = 'CASHED') AS window_payouts,
  (SELECT count(*) FROM rounds WHERE voided) AS voided_total,
  (SELECT count(*) FROM legacy_tx WHERE type = 'CREDIT' AND status = 'PENDING') AS credits_pending,
  (SELECT coalesce(sum(amount), 0) FROM legacy_tx WHERE type = 'CREDIT' AND status = 'PENDING') AS credits_pending_amount,
  (SELECT floor(extract(epoch FROM clock_timestamp() - min(created_at)) * 1000)::bigint FROM legacy_tx WHERE type = 'CREDIT' AND status = 'PENDING') AS credits_oldest_age_ms,
  (SELECT count(*) FROM due) AS refused_due,
  (SELECT coalesce(sum(amount), 0) FROM due) AS refused_due_amount,
  (SELECT count(*) FROM due WHERE payout_due_at < clock_timestamp()) AS refused_overdue,
  (SELECT count(*) FROM legacy_tx WHERE type = 'DEBIT' AND status = 'UNRESOLVED') AS debits_unresolved,
  (SELECT engine_epoch FROM engine_event_cursor) AS engine_epoch,
  (SELECT last_seq FROM engine_event_cursor) AS last_seq`;

/** The measures the database holds (the same answer from any replica). `windowRounds`: size of the sliding window. */
export async function readMoneyMeasures(db: Queryable, windowRounds: number): Promise<MoneyMeasuresRow> {
  const { rows } = await db.query<Record<string, string | boolean | null>>(MONEY_MEASURES_SQL, [windowRounds]);
  const row = rows[0] ?? {};
  const n = (name: string): number => Number(row[name] ?? 0);
  return {
    asOfMs: n('as_of_ms'),
    operatorId: DB_LEGACY_OPERATOR_ID,
    currency: 'XOF',
    currentRound:
      typeof row['round_id'] !== 'string'
        ? null
        : {
            roundId: row['round_id'],
            state: String(row['round_state']),
            voided: row['round_voided'] === true,
            exposure: n('round_exposure'),
            maxExposure: n('round_max_exposure'),
            stakes: n('round_stakes'),
            bets: n('round_bets'),
            cancelledBets: n('round_cancelled'),
            maxCancelledBetsOfOnePlayer: n('round_cancelled_max'),
          },
    window: { rounds: n('window_rounds'), voidedRounds: n('window_voided'), stakes: n('window_stakes'), payouts: n('window_payouts') },
    voidedRoundsTotal: n('voided_total'),
    pendingCredits: { count: n('credits_pending'), amount: n('credits_pending_amount'), oldestAgeMs: row['credits_oldest_age_ms'] === null || row['credits_oldest_age_ms'] === undefined ? null : n('credits_oldest_age_ms') },
    refusedCredits: { due: n('refused_due'), dueAmount: n('refused_due_amount'), overdue: n('refused_overdue') },
    unresolvedDebits: n('debits_unresolved'),
    engineCursor: { engineEpoch: n('engine_epoch'), lastSeq: n('last_seq') },
  };
}

// --- operators (J6-M3) ---------------------------------------------------------

/** The limits of an operator a bet is judged with, in minor units of its currency (D-114). */
export interface OperatorLimits {
  readonly currency: OperatorCurrency;
  readonly minBet: number;
  readonly maxBet: number;
  readonly maxPayoutPerBet: number;
}

const OPERATOR_KEY_AT_SQL = (key: string): string => `(
  SELECT g.value::text FROM game_config g
   WHERE g.key = '${key}' AND g.operator_id = o.id AND g.valid_from <= r.opened_at
     AND NOT EXISTS (SELECT 1 FROM game_config_notice_verdicts v WHERE v.config_id = g.id AND v.verdict = 'REJECTED')
   ORDER BY g.valid_from DESC LIMIT 1)`;

/**
 * The limits of `operatorId` IN FORCE WHEN THE ROUND OPENED (D-030 for the operator's keys, as
 * `operator_round_exposure_cap_at` does for its cap): a change that enters into force during
 * the round applies from the next one. `null` when the operator or the round is unknown, or a
 * key has no row in force (the bet is then refused: no limit, no bet).
 */
export async function findOperatorLimitsAt(db: Queryable, operatorId: string, roundId: string): Promise<OperatorLimits | null> {
  const { rows } = await db.query<{ currency: OperatorCurrency; min_bet: string | null; max_bet: string | null; max_payout_per_bet: string | null }>(
    `SELECT o.currency, ${OPERATOR_KEY_AT_SQL('minBet')} AS min_bet, ${OPERATOR_KEY_AT_SQL('maxBet')} AS max_bet,
            ${OPERATOR_KEY_AT_SQL('maxPayoutPerBet')} AS max_payout_per_bet
       FROM operators o, rounds r
      WHERE o.id = $1 AND r.id = $2`,
    [operatorId, roundId],
  );
  const row = rows[0];
  if (row === undefined || row.min_bet === null || row.max_bet === null || row.max_payout_per_bet === null) return null;
  return { currency: row.currency, minBet: Number(row.min_bet), maxBet: Number(row.max_bet), maxPayoutPerBet: Number(row.max_payout_per_bet) };
}

/** The room of an operator and the limits a bet of its players placed NOW is checked against (D-122). */
export interface OperatorLimitsNow extends OperatorLimits {
  readonly roomId: string;
}

/** What `findOperatorLimitsNow` reads: the operator's rows of `game_config`, and the round of its room taking bets, if any. */
export interface OperatorLimitsReading {
  readonly roomId: string;
  readonly currency: OperatorCurrency;
  /** The limits of the operator's rows of `game_config` at that instant; `null` when a key has none. */
  readonly rows: Omit<OperatorLimits, 'currency'> | null;
  /** The configuration carried by `engine.round_opened` of the round in `BETTING` (D-030), or `null` between rounds. */
  readonly bettingRoundConfig: GameConfig | null;
}

/**
 * J6-A3 (D-122) — `playerState` v2: the room of `operatorId` and its public limits for a bet
 * placed now. A round of its room in `BETTING` (not voided): the limits in force when it opened,
 * those `findOperatorLimitsAt` judges the bet with (D-030), and the configuration of that round
 * (the legacy operator's bets are judged with it, as in `placeBet`). Otherwise, between two
 * rounds: the limits in force now (the database clock), those the next round will open with
 * unless a change enters into force in the meantime. `null` when the operator is unknown.
 */
export async function findOperatorLimitsNow(db: Queryable, operatorId: string): Promise<OperatorLimitsReading | null> {
  const { rows } = await db.query<{ currency: OperatorCurrency; room_id: string; round_config: GameConfig | null; min_bet: string | null; max_bet: string | null; max_payout_per_bet: string | null }>(
    `WITH o AS (SELECT id, currency, room_id FROM operators WHERE id = $1),
          b AS (SELECT b.opened_at, b.config FROM rounds b, o
                 WHERE b.room_id = o.room_id AND b.state = 'BETTING' AND NOT b.voided ORDER BY b.chain_index DESC LIMIT 1),
          r AS (SELECT coalesce((SELECT opened_at FROM b), clock_timestamp()) AS opened_at)
     SELECT o.currency, o.room_id, (SELECT config FROM b) AS round_config,
            ${OPERATOR_KEY_AT_SQL('minBet')} AS min_bet, ${OPERATOR_KEY_AT_SQL('maxBet')} AS max_bet,
            ${OPERATOR_KEY_AT_SQL('maxPayoutPerBet')} AS max_payout_per_bet
       FROM o, r`,
    [operatorId],
  );
  const row = rows[0];
  if (row === undefined) return null;
  const complete = row.min_bet !== null && row.max_bet !== null && row.max_payout_per_bet !== null;
  return {
    roomId: row.room_id,
    currency: row.currency,
    rows: complete ? { minBet: Number(row.min_bet), maxBet: Number(row.max_bet), maxPayoutPerBet: Number(row.max_payout_per_bet) } : null,
    bettingRoundConfig: row.round_config,
  };
}

/** What lets a player of an operator bet at all (D-107, D-108): the operator, its currency, its suspension, the player's block. */
export interface OperatorGate {
  readonly currency: OperatorCurrency;
  readonly suspended: boolean;
  readonly playerBlocked: boolean;
}

export async function findOperatorGate(db: Queryable, operatorId: string, playerId: string): Promise<OperatorGate | null> {
  const { rows } = await db.query<{ currency: OperatorCurrency; suspended: boolean; blocked: boolean }>(
    `SELECT o.currency,
            coalesce((SELECT s.state = 'SUSPENDED' FROM operator_play_states s WHERE s.operator_id = o.id), false) AS suspended,
            coalesce((SELECT b.blocked FROM player_block_states b WHERE b.operator_id = o.id AND b.player_id = $2), false) AS blocked
       FROM operators o WHERE o.id = $1`,
    [operatorId, playerId],
  );
  const row = rows[0];
  return row === undefined ? null : { currency: row.currency, suspended: row.suspended, playerBlocked: row.blocked };
}
