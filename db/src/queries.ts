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

/**
 * Bets that owe their `bets.bet_placed` event (D-064, S-4): marked "submitted", still PENDING,
 * and not written to the stream since `$1` milliseconds (or never). Oldest mark first.
 *
 * `$1`: minimum age of the last emission, in ms (0: every bet that owes its event).
 */
export const BETS_OWING_SUBMISSION_SQL = `
  SELECT id, round_id, player_id, slot, amount, auto_cashout, forced_cashout_cents, submitted_at, submission_last_sent_at
    FROM bets
   WHERE status = 'PENDING' AND submitted_at IS NOT NULL
     AND (submission_last_sent_at IS NULL OR submission_last_sent_at <= clock_timestamp() - make_interval(secs => $1::double precision / 1000))
   ORDER BY submitted_at, id`;

/**
 * State of the gains whose credit was refused, for Bet360 customer service (D-066): one row
 * per refused credit, oldest refusal first, with its payment when one is recorded. Instants
 * are integers of milliseconds; `payout_due_at_ms` is `refused_at_ms` + 24 h exactly.
 * The shape `refusedCreditSchema` of `@shivala/protocol` is built from these columns.
 *
 * `$1`: `true` for the gains still owed only (the list of the report), `false` for all.
 */
export const REFUSED_CREDITS_SQL = `
  SELECT r.tx_id, r.bet_id, r.round_id, r.player_id, r.amount, r.wallet_refusal_code,
         (extract(epoch FROM r.refused_at) * 1000)::bigint AS refused_at_ms,
         (extract(epoch FROM r.payout_due_at) * 1000)::bigint AS payout_due_at_ms,
         CASE WHEN p.tx_id IS NULL THEN 'DUE' ELSE 'PAID' END AS status,
         (extract(epoch FROM p.paid_at) * 1000)::bigint AS paid_at_ms,
         p.payment_reference
    FROM refused_credits r
    LEFT JOIN refused_credit_payouts p ON p.tx_id = r.tx_id
   WHERE NOT $1::boolean OR p.tx_id IS NULL
   ORDER BY r.refused_at, r.tx_id`;

/**
 * Counts of the report of refused credits (D-066), on the database clock: gains still owed,
 * owed past their deadline (alert `REFUSED_CREDIT_PAYOUT_OVERDUE`), and paid.
 */
export const REFUSED_CREDIT_TOTALS_SQL = `
  SELECT (extract(epoch FROM date_trunc('milliseconds', now_at.t)) * 1000)::bigint AS as_of_ms,
         count(r.tx_id) FILTER (WHERE p.tx_id IS NULL) AS due,
         count(r.tx_id) FILTER (WHERE p.tx_id IS NULL AND date_trunc('milliseconds', now_at.t) > r.payout_due_at) AS overdue,
         count(p.tx_id) AS paid
    FROM (SELECT clock_timestamp() AS t) AS now_at
    LEFT JOIN refused_credits r ON true
    LEFT JOIN refused_credit_payouts p ON p.tx_id = r.tx_id
   GROUP BY now_at.t`;

/**
 * Records the payment of a refused credit by customer service (D-066): an addition, traced in
 * `audit_log` by the database. A second record for the same credit is refused.
 *
 * `$1`: `tx_id` of the refused credit. `$2`: who records. `$3`: reference of the payment at Bet360.
 */
export const RECORD_REFUSED_CREDIT_PAYOUT_SQL = `
  INSERT INTO refused_credit_payouts (tx_id, paid_by, payment_reference) VALUES ($1, $2, $3)
  RETURNING tx_id, (extract(epoch FROM paid_at) * 1000)::bigint AS paid_at_ms`;
