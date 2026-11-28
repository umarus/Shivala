/**
 * Reference queries of the schema: the ones a decision describes and an index was built for.
 * Plain SQL text with positional parameters, run by the services with `pg`. Integer columns
 * of type `bigint` come back from `pg` as strings: the caller validates and converts them.
 */

/**
 * `recentRounds` (D-047): the latest rounds whose crash or voiding is RECORDED, most recent
 * first. A round whose seed is not revealed cannot come out of it: the filter is the
 * predicate of the index `rounds_outcome_recorded_idx`, and a CHECK keeps `seed` NULL while
 * the round is in BETTING or RUNNING and not voided.
 *
 * `$1`: limit (1 to 50).
 */
export const RECENT_ROUNDS_SQL = `
  SELECT id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, crash_point, seed, voided, opened_at
    FROM rounds
   WHERE seed IS NOT NULL
   ORDER BY chain_index DESC
   LIMIT $1`;

/**
 * `voidedRounds` (D-056): one page of the public log of voided rounds, most recent first.
 * Complete and permanent: every voided round is reachable by walking the pages.
 *
 * `$1`: limit (1 to 50). `$2`: only rounds whose chain index is lower, or NULL for the first page.
 */
export const VOIDED_ROUNDS_SQL = `
  SELECT id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents,
         void_reason, voided_in_state, voided_at, crash_point, seed
    FROM rounds
   WHERE voided AND ($2::bigint IS NULL OR chain_index < $2::bigint)
   ORDER BY chain_index DESC
   LIMIT $1`;

/**
 * Totals published with the log of voided rounds (D-056): rounds whose outcome is recorded
 * (crashed or voided), and voided rounds among them. A round still in play is not counted.
 */
export const ROUND_TOTALS_SQL = `
  SELECT count(*) FILTER (WHERE seed IS NOT NULL) AS rounds_recorded,
         count(*) FILTER (WHERE voided) AS rounds_voided
    FROM rounds`;

/**
 * Watch list of D-057 (W-5): the debits cancelled while their outcome was never known. A row
 * leaves the list when the reconciliation settles its status.
 */
export const DEBITS_TO_WATCH_SQL = `
  SELECT w.tx_id, w.bet_id, w.amount, w.attempts, w.created_at, b.player_id, b.round_id
    FROM wallet_tx w
    JOIN bets b ON b.id = w.bet_id
   WHERE w.type = 'DEBIT' AND w.status = 'UNRESOLVED'
   ORDER BY w.created_at, w.tx_id`;

/**
 * Wallet movements still to send or to replay, oldest first: the persistent source of the
 * credit queue (SPEC §6), rebuilt from here when Redis lost it (J2-M4).
 */
export const PENDING_WALLET_TX_SQL = `
  SELECT tx_id, bet_id, type, amount, attempts, created_at
    FROM wallet_tx
   WHERE status = 'PENDING'
   ORDER BY created_at, tx_id`;
