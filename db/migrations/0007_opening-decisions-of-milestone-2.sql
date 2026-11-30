-- 0007_opening-decisions-of-milestone-2.sql (tasks J2-M1 "Ajout J2-A1" and J2-M3)
--
-- What the opening decisions of milestone 2 ask of the schema, added WITHOUT editing an applied
-- migration (db/README.md):
--
--   D-063  the 24 h notice binds five keys of `game_config` instead of two
--          (NOTICE_BOUND_GAME_CONFIG_KEYS of @shivala/protocol);
--   D-064  a bet carries the mark "submitted to the engine", stamped by the database, and the
--          instant its `bets.bet_placed` event was last written (to space the re-emissions);
--   D-065  an engine event that claims an applied position without being the one recorded
--          there is kept in full (`engine_event_conflicts`);
--   D-066  the gains whose credit the wallet refused, owed by customer service within 24 h,
--          and the record of their payment.
--
-- Already in place since 0002 and 0006, nothing to add: `rounds.opened_at` (D-069, EC-46 b) and
-- one row per applied position with `seq` (key), `engine_epoch` and `event_id` (D-065).
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

-- ---------------------------------------------------------------------------
-- D-063: the notice period binds five keys
-- ---------------------------------------------------------------------------

-- The three limits are integers of XOF (amountXofSchema of @shivala/protocol).
ALTER TABLE game_config ADD CONSTRAINT game_config_notice_bound_limit_domain CHECK (
  key NOT IN ('maxPayoutPerBet', 'maxBet', 'maxRoundExposure')
    OR (jsonb_typeof(value) = 'number' AND value::text ~ '^[1-9][0-9]{0,15}$'
        AND value::text::numeric <= 9007199254740991)
);

CREATE OR REPLACE FUNCTION game_config_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- One insert at a time per key: "first of its key" cannot be claimed twice.
  PERFORM pg_advisory_xact_lock(hashtextextended('shivala.game_config:' || NEW.key, 0));
  NEW.created_at := clock_timestamp();
  NEW.first_of_key := NOT EXISTS (SELECT 1 FROM game_config WHERE key = NEW.key);
  IF NEW.key IN ('houseEdgeBps', 'maxMultiplierCents', 'maxPayoutPerBet', 'maxBet', 'maxRoundExposure')
    AND NOT NEW.first_of_key
    AND NOT game_config_notice_satisfied(NEW.created_at, NEW.valid_from)
  THEN
    RAISE EXCEPTION 'game_config: a change of % takes effect at least 24 hours after its announcement (D-055, D-063)', NEW.key
      USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_draw_parameter_notice';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION game_config_check_prompt_commit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.key IN ('houseEdgeBps', 'maxMultiplierCents', 'maxPayoutPerBet', 'maxBet', 'maxRoundExposure')
    AND NOT NEW.first_of_key
    AND clock_timestamp() > NEW.created_at + interval '5 seconds'
  THEN
    RAISE EXCEPTION 'game_config: the announcement of a change of % must be committed within 5 seconds (D-055, D-063)', NEW.key
      USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_draw_parameter_prompt_commit';
  END IF;
  RETURN NULL;
END
$$;

-- ---------------------------------------------------------------------------
-- D-064: the mark "submitted to the engine" of a bet
-- ---------------------------------------------------------------------------
--
-- `submitted_at` IS the mark (rule S-1): NULL for a bet never handed to the engine. It is the
-- outbox of `bets.bet_placed`: a PENDING bet whose mark is set owes its event (S-4).
-- `submission_last_sent_at` is the instant the event was last written to the stream; it only
-- spaces the re-emissions and proves nothing.
--
-- What the database enforces, whatever the code that writes:
--   * the mark is set once, on a PENDING bet, at the database clock, never removed;
--   * it is refused when the round is no longer in BETTING or is voided — the row of the round
--     is locked FOR SHARE, so the mark and the application of `engine.round_started` /
--     `engine.round_voided` (which update that row) are serialised (S-1, S-3, O-7);
--   * it is refused unless the debit of the bet succeeded (S-1);
--   * a bet becomes ACTIVE, or CANCELLED because the engine refused it, only if it is marked
--     (S-6); it is CANCELLED for a refused or unresolved debit only if it is NOT marked.
--
-- Lock order of every writer: the round first, then the bet.

ALTER TABLE bets ADD COLUMN submitted_at timestamptz;
ALTER TABLE bets ADD COLUMN submission_last_sent_at timestamptz;
ALTER TABLE bets ADD CONSTRAINT bets_submission_sent_after_mark CHECK (
  submission_last_sent_at IS NULL OR (submitted_at IS NOT NULL AND submission_last_sent_at >= submitted_at)
);

COMMENT ON COLUMN bets.submitted_at IS
  'Mark "submitted to the engine" (D-064, S-1), database clock. NULL: never handed to the engine. Set once, never removed.';
COMMENT ON COLUMN bets.submission_last_sent_at IS
  'Instant bets.bet_placed was last written to the stream (D-064, S-4). Spaces the re-emissions only.';

-- Bets that owe their event (S-4) and bets waiting for the answer of the engine (S-7).
CREATE INDEX bets_submission_owed_idx ON bets (submitted_at) WHERE status = 'PENDING' AND submitted_at IS NOT NULL;

CREATE FUNCTION bets_guard_submission_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.submitted_at IS NOT NULL OR NEW.submission_last_sent_at IS NOT NULL THEN
    RAISE EXCEPTION 'bets: a bet is created unsubmitted (D-064)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION bets_guard_submission() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  round_open boolean;
BEGIN
  IF OLD.submitted_at IS NOT NULL THEN
    IF NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
      RAISE EXCEPTION 'bets: the mark "submitted" is set once and never changes (D-064)'
        USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.submission_last_sent_at IS NULL AND OLD.submission_last_sent_at IS NOT NULL
      OR NEW.submission_last_sent_at < OLD.submission_last_sent_at
    THEN
      RAISE EXCEPTION 'bets: the instant of the last emission never goes back (D-064)'
        USING ERRCODE = 'restrict_violation';
    END IF;
  ELSIF NEW.submitted_at IS NOT NULL THEN
    -- S-1: the mark. Its own write: the status does not change with it.
    IF OLD.status <> 'PENDING' OR NEW.status <> 'PENDING' THEN
      RAISE EXCEPTION 'bets: only a PENDING bet is marked "submitted" (D-064, S-1)'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'bets_submission_of_pending_bet';
    END IF;
    SELECT state = 'BETTING' AND NOT voided INTO STRICT round_open FROM rounds WHERE id = NEW.round_id FOR SHARE;
    IF NOT round_open THEN
      RAISE EXCEPTION 'bets: no bet is marked "submitted" once its round started or was voided (D-064, S-1, S-3)'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'bets_submission_while_betting';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM wallet_tx WHERE bet_id = NEW.id AND type = 'DEBIT' AND status = 'SUCCEEDED') THEN
      RAISE EXCEPTION 'bets: a bet is marked "submitted" only after its debit succeeded (D-064, S-1)'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'bets_submission_after_debit';
    END IF;
    NEW.submitted_at := clock_timestamp();
    IF NEW.submission_last_sent_at IS NOT NULL THEN
      NEW.submission_last_sent_at := NEW.submitted_at;
    END IF;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status_trigger IN ('ENGINE_REGISTERED', 'ENGINE_REFUSED') AND OLD.submitted_at IS NULL THEN
      RAISE EXCEPTION 'bets: the engine answers a submitted bet only; % on an unsubmitted bet is an anomaly (D-064, S-6)', NEW.status_trigger
        USING ERRCODE = 'check_violation', CONSTRAINT = 'bets_engine_answer_needs_submission';
    END IF;
    IF NEW.status_trigger IN ('DEBIT_REFUSED', 'DEBIT_UNRESOLVED_AT_CLOSE') AND OLD.submitted_at IS NOT NULL THEN
      RAISE EXCEPTION 'bets: a submitted bet waits for the answer of the engine; % does not apply to it (D-058, O-6)', NEW.status_trigger
        USING ERRCODE = 'check_violation', CONSTRAINT = 'bets_submitted_bet_waits_for_engine';
    END IF;
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER bets_guard_submission_insert BEFORE INSERT ON bets FOR EACH ROW EXECUTE FUNCTION bets_guard_submission_insert();
-- Fires before `bets_guard_update` (alphabetical order), which still guards identity and transitions.
CREATE TRIGGER bets_guard_submission BEFORE UPDATE ON bets FOR EACH ROW EXECUTE FUNCTION bets_guard_submission();

-- ---------------------------------------------------------------------------
-- D-065: events set aside as CONFLICT, kept in full
-- ---------------------------------------------------------------------------
--
-- An event read at a position already applied that is not the one recorded there is neither
-- applied nor acknowledged; it is kept here for the person who decides (it may hold a cashout
-- decision). One row per (seq, epoch, event_id): the alert ENGINE_SEQUENCE_CONFLICT is raised
-- when the row is inserted, not at every reading.

CREATE TABLE engine_event_conflicts (
  seq            bigint      NOT NULL,
  engine_epoch   bigint      NOT NULL,
  event_id       text        NOT NULL,
  event_type     text        NOT NULL,
  event          jsonb       NOT NULL,
  first_seen_at  timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT engine_event_conflicts_pkey PRIMARY KEY (seq, engine_epoch, event_id),
  CONSTRAINT engine_event_conflicts_seq_range CHECK (seq >= 1),
  CONSTRAINT engine_event_conflicts_engine_epoch_range CHECK (engine_epoch >= 1),
  CONSTRAINT engine_event_conflicts_event_id_format CHECK (length(event_id) BETWEEN 1 AND 256),
  CONSTRAINT engine_event_conflicts_event_type_format CHECK (event_type ~ '^engine\.[a-z_]{1,48}$'),
  CONSTRAINT engine_event_conflicts_event_is_object CHECK (jsonb_typeof(event) = 'object')
);

COMMENT ON TABLE engine_event_conflicts IS
  'Engine events set aside as CONFLICT (D-065): kept in full, never applied by the service, never purged. Append-only.';

CREATE TRIGGER engine_event_conflicts_append_only BEFORE UPDATE OR DELETE ON engine_event_conflicts FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER engine_event_conflicts_no_truncate BEFORE TRUNCATE ON engine_event_conflicts FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();

-- ---------------------------------------------------------------------------
-- D-066: gains whose credit was refused, and the record of their payment
-- ---------------------------------------------------------------------------
--
-- `refused_credits` is written by the database, in the transaction that records the refusal:
-- a CREDIT row of `wallet_tx` that becomes REFUSED enters the state with its deadline (instant
-- of the refusal on the database clock, to the millisecond, + 24 hours — the constant of
-- REFUSED_CREDIT_PAYOUT_DEADLINE_MS in @shivala/protocol). Neither the `wallet_tx` row nor
-- the bet changes afterwards (D-027).
--
-- `refused_credit_payouts` is the record of the payment made by Bet360 customer service, added
-- by a controlled insert (no back-office: D-033): who, when (database clock), reference at
-- Bet360. One payment per refused credit; the insert leaves a line in `audit_log`. The game
-- issues no second credit.

CREATE TABLE refused_credits (
  tx_id                text        NOT NULL,
  bet_id               text        NOT NULL,
  round_id             text        NOT NULL,
  player_id            text        NOT NULL,
  -- The gain owed, in XOF: the amount of the refused credit.
  amount               bigint      NOT NULL,
  wallet_refusal_code  text        NOT NULL,
  refused_at           timestamptz NOT NULL,
  payout_due_at        timestamptz NOT NULL,

  CONSTRAINT refused_credits_pkey PRIMARY KEY (tx_id),
  CONSTRAINT refused_credits_tx_fkey FOREIGN KEY (tx_id) REFERENCES wallet_tx (tx_id),
  CONSTRAINT refused_credits_bet_fkey FOREIGN KEY (bet_id) REFERENCES bets (id),
  CONSTRAINT refused_credits_bet_key UNIQUE (bet_id),
  CONSTRAINT refused_credits_tx_id_is_the_credit CHECK (tx_id = bet_id || ':credit'),
  CONSTRAINT refused_credits_amount_positive CHECK (amount > 0 AND amount <= 9007199254740991),
  CONSTRAINT refused_credits_wallet_refusal_code_format CHECK (wallet_refusal_code ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  CONSTRAINT refused_credits_deadline CHECK (payout_due_at = refused_at + interval '24 hours')
);

COMMENT ON TABLE refused_credits IS
  'Gains whose credit the wallet refused for good (D-066). Written by the trigger of wallet_tx only. Append-only.';

CREATE INDEX refused_credits_refused_at_idx ON refused_credits (refused_at, tx_id);

CREATE FUNCTION refused_credits_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'refused_credits is written by the trigger of wallet_tx only (D-066)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER refused_credits_guard_insert BEFORE INSERT ON refused_credits FOR EACH ROW EXECUTE FUNCTION refused_credits_guard_insert();
CREATE TRIGGER refused_credits_append_only BEFORE UPDATE OR DELETE ON refused_credits FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER refused_credits_no_truncate BEFORE TRUNCATE ON refused_credits FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();

CREATE FUNCTION wallet_tx_record_refused_credit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  refused_instant timestamptz := date_trunc('milliseconds', clock_timestamp());
BEGIN
  IF NEW.wallet_code IS NULL THEN
    RAISE EXCEPTION 'wallet_tx: a refused credit keeps the refusal code of the wallet (D-066)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'wallet_tx_refused_credit_has_code';
  END IF;
  INSERT INTO refused_credits (tx_id, bet_id, round_id, player_id, amount, wallet_refusal_code, refused_at, payout_due_at)
    SELECT NEW.tx_id, b.id, b.round_id, b.player_id, NEW.amount, NEW.wallet_code, refused_instant, refused_instant + interval '24 hours'
      FROM bets b WHERE b.id = NEW.bet_id;
  RETURN NULL;
END
$$;

CREATE TRIGGER wallet_tx_record_refused_credit AFTER UPDATE ON wallet_tx FOR EACH ROW
  WHEN (NEW.type = 'CREDIT' AND NEW.status = 'REFUSED' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION wallet_tx_record_refused_credit();

CREATE TABLE refused_credit_payouts (
  tx_id              text        NOT NULL,
  -- Who recorded the payment (a person of Bet360 customer service, or the tool acting for one).
  paid_by            text        NOT NULL,
  -- Reference of the payment at Bet360, as typed by customer service.
  payment_reference  text        NOT NULL,
  -- Set by the database, never by the caller.
  paid_at            timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT refused_credit_payouts_pkey PRIMARY KEY (tx_id),
  CONSTRAINT refused_credit_payouts_refused_credit_fkey FOREIGN KEY (tx_id) REFERENCES refused_credits (tx_id),
  CONSTRAINT refused_credit_payouts_paid_by_format CHECK (length(paid_by) BETWEEN 1 AND 128),
  CONSTRAINT refused_credit_payouts_payment_reference_format CHECK (length(payment_reference) BETWEEN 1 AND 128)
);

COMMENT ON TABLE refused_credit_payouts IS
  'Payments made by Bet360 customer service for refused credits (D-066), one per refused credit. Append-only; each insert is traced in audit_log.';

CREATE FUNCTION refused_credit_payouts_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.paid_at := date_trunc('milliseconds', clock_timestamp());
  RETURN NEW;
END
$$;

CREATE FUNCTION refused_credit_payouts_trace() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_log (actor, action, payload)
    VALUES (NEW.paid_by, 'refused_credit.payout_recorded',
            jsonb_build_object('txId', NEW.tx_id, 'paymentReference', NEW.payment_reference));
  RETURN NULL;
END
$$;

CREATE TRIGGER refused_credit_payouts_guard_insert BEFORE INSERT ON refused_credit_payouts FOR EACH ROW EXECUTE FUNCTION refused_credit_payouts_guard_insert();
CREATE TRIGGER refused_credit_payouts_trace AFTER INSERT ON refused_credit_payouts FOR EACH ROW EXECUTE FUNCTION refused_credit_payouts_trace();
CREATE TRIGGER refused_credit_payouts_append_only BEFORE UPDATE OR DELETE ON refused_credit_payouts FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER refused_credit_payouts_no_truncate BEFORE TRUNCATE ON refused_credit_payouts FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
