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

/**
 * Every row of `game_config` with what the bets service needs to judge it (J2-M5): the
 * announcement and the entry into force as integers of milliseconds, the instant the insertion
 * was COMMITTED (`pg_xact_commit_timestamp(xmin)`, D-072) — NULL when the server does not
 * track commit timestamps or no longer holds the one of that transaction —, and the verdict
 * already recorded for the row. Oldest row first. The table grows by one row per change.
 *
 * MONO-OPERATOR (D-118, until J6-M3): the rows of the room `main` and of the legacy operator
 * (`shivala_legacy_operator_id()`) only — the configuration the code written for one operator
 * runs with. The rows of another operator are not its business.
 */
export const GAME_CONFIG_ROWS_SQL = `
  SELECT g.id, g.key, g.value,
         floor(extract(epoch FROM g.created_at) * 1000)::bigint AS created_at_ms,
         floor(extract(epoch FROM g.valid_from) * 1000)::bigint AS valid_from_ms,
         CASE WHEN current_setting('track_commit_timestamp') = 'on'
              THEN floor(extract(epoch FROM pg_xact_commit_timestamp(g.xmin)) * 1000)::bigint
         END AS committed_at_ms,
         v.verdict, v.reason
    FROM game_config g
    LEFT JOIN game_config_notice_verdicts v ON v.config_id = g.id
   WHERE g.room_id = 'main' OR g.operator_id = shivala_legacy_operator_id()
   ORDER BY g.id`;

/**
 * J6-M3 — the rows a player of operator `$1` may consult (`drawParameterSchedule` of
 * `/internal/v2`): those of the room `main` and those of that operator, with the same columns as
 * `GAME_CONFIG_ROWS_SQL`. Oldest row first.
 */
export const GAME_CONFIG_ROWS_OF_OPERATOR_SQL = `
  SELECT g.id, g.key, g.value,
         floor(extract(epoch FROM g.created_at) * 1000)::bigint AS created_at_ms,
         floor(extract(epoch FROM g.valid_from) * 1000)::bigint AS valid_from_ms,
         CASE WHEN current_setting('track_commit_timestamp') = 'on'
              THEN floor(extract(epoch FROM pg_xact_commit_timestamp(g.xmin)) * 1000)::bigint
         END AS committed_at_ms,
         v.verdict, v.reason
    FROM game_config g
    LEFT JOIN game_config_notice_verdicts v ON v.config_id = g.id
   WHERE g.room_id = 'main' OR g.operator_id = $1
   ORDER BY g.id`;

/**
 * The database clock, as an integer of milliseconds, and the highest chain index recorded
 * (`chainWatermark` of the configuration snapshot, D-030). Read AFTER the rows: no row read
 * before can have been announced later than this instant.
 */
export const GAME_CONFIG_CLOCK_SQL = `
  SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS now_ms,
         (SELECT max(chain_index) FROM rounds) AS chain_watermark`;

/**
 * Records the verdict of the re-check of the notice for one change (D-072): given once. A
 * second verdict for the same row changes nothing (no row returned): the first one stands.
 *
 * `$1`: id of the `game_config` row. `$2`: `ACCEPTED` or `REJECTED`. `$3`: reason.
 * `$4`: commit instant read, in ms, or NULL. `$5`: who records (the service).
 */
export const RECORD_NOTICE_VERDICT_SQL = `
  INSERT INTO game_config_notice_verdicts (config_id, verdict, reason, committed_at, recorded_by)
  VALUES ($1, $2, $3, to_timestamp($4::double precision / 1000), $5)
  ON CONFLICT (config_id) DO NOTHING
  RETURNING config_id`;

/**
 * What a service checks about its own database session before it serves (D-072, D-075):
 * whether the server tracks commit timestamps, whether the session is a superuser, whether it
 * owns — directly or through a role it is a member of — a table of the schema, and whether it
 * holds a right no service needs (DELETE, TRUNCATE or TRIGGER on `wallet_tx`, CREATE on the
 * schema or on the database).
 */
export const DATABASE_SESSION_FACTS_SQL = `
  SELECT session_user::text AS session_user_name,
         current_user::text AS current_user_name,
         current_setting('track_commit_timestamp') = 'on' AS tracks_commit_timestamps,
         (SELECT bool_or(rolsuper) FROM pg_roles WHERE rolname IN (session_user, current_user)) AS superuser,
         EXISTS (
           SELECT 1 FROM pg_class c
            WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p')
              AND (pg_has_role(session_user, c.relowner, 'MEMBER') OR pg_has_role(current_user, c.relowner, 'MEMBER'))
         ) AS owns_tables,
         (has_table_privilege(current_user, 'wallet_tx', 'DELETE')
           OR has_table_privilege(current_user, 'wallet_tx', 'TRUNCATE')
           OR has_table_privilege(current_user, 'wallet_tx', 'TRIGGER')
           OR has_schema_privilege(current_user, current_schema(), 'CREATE')
           OR has_database_privilege(current_user, current_database(), 'CREATE')) AS excessive_rights`;

// ---------------------------------------------------------------------------
// Multi-operator platform and back-office (J6-M1, migrations 0012 and 0013)
// ---------------------------------------------------------------------------

/**
 * Fixes the scope of the CURRENT TRANSACTION of the back-office (D-105): `$1` is the value of
 * `backofficeScopeSettingValue` (`*`, or operators separated by commas). Lasts until the end of
 * the transaction, like `SET LOCAL`. Run it first in every transaction under `shivala_backoffice`.
 */
export const SET_BACKOFFICE_SCOPE_SQL = `SELECT set_config('shivala.scope_operator_ids', $1, true) AS scope`;

/**
 * `auditChainCheckSchema` of @shivala/protocol/backoffice: `$1`, `$2` the first and last
 * sequence of the range (clamped to what was written). Sees every line whatever the scope, and
 * returns nothing of their content.
 */
export const AUDIT_CHAIN_CHECK_SQL = `
  SELECT from_sequence, to_sequence, intact, first_broken_sequence FROM audit_log_verify_chain($1::bigint, $2::bigint)`;

/**
 * The lines of `audit_log` from `$1` to `$2` (sequences), with what their hash covers, in order
 * (`auditLineHash`, `firstBrokenAuditLine`). Under `shivala_backoffice`, only the lines of the scope.
 */
export const AUDIT_LOG_LINES_SQL = `
  SELECT sequence, previous_hash, hash, (extract(epoch FROM created_at) * 1000000)::bigint AS created_at_micros,
         actor, action, payload::text AS payload_text, operator_id, user_id, user_scope, user_scope_operator_id,
         object_type, object_id, before_value, after_value, reason, request_id, client_address
    FROM audit_log
   WHERE sequence BETWEEN $1::bigint AND $2::bigint
   ORDER BY sequence`;

/**
 * The value of an operator key in force at an instant, for one operator (D-106): `$1` operator,
 * `$2` key, `$3` instant in ms. Leaves out a change the bets service rejected (D-072). No row
 * when the operator has no value for the key.
 */
export const OPERATOR_CONFIG_VALUE_AT_SQL = `
  SELECT g.id, g.value, floor(extract(epoch FROM g.valid_from) * 1000)::bigint AS valid_from_ms
    FROM game_config g
   WHERE g.operator_id = $1 AND g.key = $2 AND g.valid_from <= to_timestamp($3::double precision / 1000)
     AND NOT EXISTS (SELECT 1 FROM game_config_notice_verdicts v WHERE v.config_id = g.id AND v.verdict = 'REJECTED')
   ORDER BY g.valid_from DESC
   LIMIT 1`;
