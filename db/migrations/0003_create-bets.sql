-- 0003_create-bets.sql (task J2-M1)
--
-- Table `bets` (SPEC §7) and the trace of its status changes (D-027).
--
-- D-027: identity and amounts of a bet are immutable; only the status moves, along
-- BET_STATUS_TRANSITIONS of @shivala/protocol, and every change is traced (bet_status_history,
-- written by the database itself).
-- D-054: a CANCELLED bet releases its slot. The uniqueness of (round_id, player_id, slot) is a
-- partial unique index over the rows whose status is not CANCELLED.
-- D-061: the exposure counter of the round moves in the transaction of the bet, by trigger.
--
-- Units. Columns named by SPEC §7 keep their name: `auto_cashout` and `cashout_multiplier` are
-- integer hundredths; `amount`, `payout` and `exposure` are integers of XOF.
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

CREATE TABLE bets (
  id                    text        NOT NULL,
  round_id              text        NOT NULL,
  player_id             text        NOT NULL,
  slot                  smallint    NOT NULL,
  amount                bigint      NOT NULL,
  -- Auto-cashout target in hundredths, NULL when the player set none.
  auto_cashout          bigint,
  -- Multiplier at which the maximum payout per bet forces the cashout (bets.bet_placed, D-060).
  forced_cashout_cents  bigint      NOT NULL,
  -- Exposure of the bet for the per-round cap, in XOF (D-031).
  exposure              bigint      NOT NULL,
  status                text        NOT NULL DEFAULT 'PENDING',
  -- Trigger of the last status change (BetTransitionTrigger); NULL while PENDING.
  status_trigger        text,
  cashout_multiplier    bigint,
  payout                bigint,
  request_id            text        NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT bets_pkey PRIMARY KEY (id),
  CONSTRAINT bets_round_fkey FOREIGN KEY (round_id) REFERENCES rounds (id),
  -- SPEC §7, D-062: global uniqueness of the idempotency key of a bet.
  CONSTRAINT bets_request_id_key UNIQUE (request_id),
  CONSTRAINT bets_id_format CHECK (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT bets_request_id_format CHECK (request_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT bets_player_id_format CHECK (player_id ~ '^[\x21-\x7E]{1,128}$'),
  CONSTRAINT bets_slot_valid CHECK (slot IN (1, 2)),
  CONSTRAINT bets_amount_positive CHECK (amount > 0 AND amount <= 9007199254740991),
  CONSTRAINT bets_auto_cashout_range CHECK (auto_cashout >= 101 AND auto_cashout <= 9007199254740991),
  CONSTRAINT bets_forced_cashout_cents_range CHECK (forced_cashout_cents >= 100 AND forced_cashout_cents <= 9007199254740991),
  -- A payout is never below the stake (multiplier >= 1.00x), so neither is the exposure.
  CONSTRAINT bets_exposure_range CHECK (exposure >= amount AND exposure <= 9007199254740991),
  -- BET_STATUSES of @shivala/protocol.
  CONSTRAINT bets_status_valid CHECK (status IN ('PENDING', 'ACTIVE', 'CASHED', 'LOST', 'CANCELLED', 'REFUNDED')),
  -- BetTransitionTrigger of @shivala/protocol.
  CONSTRAINT bets_status_trigger_valid CHECK (
    status_trigger IN (
      'ENGINE_REGISTERED', 'DEBIT_REFUSED', 'DEBIT_UNRESOLVED_AT_CLOSE', 'ENGINE_REFUSED',
      'PLAYER_CANCELLED', 'CASHOUT_DECIDED', 'ROUND_CRASHED', 'ROUND_VOIDED'
    )
  ),
  CONSTRAINT bets_status_trigger_present CHECK ((status = 'PENDING') = (status_trigger IS NULL)),
  CONSTRAINT bets_cashout_multiplier_range CHECK (cashout_multiplier >= 100 AND cashout_multiplier <= 9007199254740991),
  CONSTRAINT bets_payout_positive CHECK (payout > 0 AND payout <= 9007199254740991),
  CONSTRAINT bets_cashout_fields_when_cashed CHECK (
    (status = 'CASHED') = (cashout_multiplier IS NOT NULL) AND (status = 'CASHED') = (payout IS NOT NULL)
  ),
  -- Last rampart on the payout (R-3): never above floor(amount x multiplier / 100).
  CONSTRAINT bets_payout_bounded CHECK (payout <= floor(amount::numeric * cashout_multiplier / 100))
);

COMMENT ON TABLE bets IS
  'One row per bet (SPEC §7). Identity and amounts immutable, status traced in bet_status_history (D-027). Never deleted.';
COMMENT ON COLUMN bets.auto_cashout IS 'Auto-cashout target in integer hundredths (1.50x -> 150), or NULL.';
COMMENT ON COLUMN bets.cashout_multiplier IS 'Multiplier of the cashout in integer hundredths; set when status is CASHED.';

-- D-054: one bet at most holds a slot; CANCELLED rows share it freely.
-- The service maps a violation of this index to SLOT_TAKEN.
CREATE UNIQUE INDEX bets_slot_holder_key ON bets (round_id, player_id, slot) WHERE status <> 'CANCELLED';

-- All the bets of a round by status (closing of a round, playerState).
CREATE INDEX bets_round_status_idx ON bets (round_id, status);
-- The bets of a player in a round (playerState, SLOT_TAKEN diagnostics).
CREATE INDEX bets_player_round_idx ON bets (player_id, round_id);

-- ---------------------------------------------------------------------------
-- Trace of every status change (D-027), written by the database
-- ---------------------------------------------------------------------------

CREATE TABLE bet_status_history (
  id              bigint      GENERATED ALWAYS AS IDENTITY,
  bet_id          text        NOT NULL,
  -- NULL for the creation of the bet.
  from_status     text,
  to_status       text        NOT NULL,
  status_trigger  text,
  changed_at      timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT bet_status_history_pkey PRIMARY KEY (id),
  CONSTRAINT bet_status_history_bet_fkey FOREIGN KEY (bet_id) REFERENCES bets (id)
);

COMMENT ON TABLE bet_status_history IS 'Append-only trace of the status of each bet (D-027). Written by the triggers of bets.';

CREATE INDEX bet_status_history_bet_idx ON bet_status_history (bet_id, id);

CREATE FUNCTION bet_status_history_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'bet_status_history is written by the triggers of bets only (D-027)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER bet_status_history_guard_insert BEFORE INSERT ON bet_status_history FOR EACH ROW EXECUTE FUNCTION bet_status_history_guard_insert();
CREATE TRIGGER bet_status_history_append_only BEFORE UPDATE OR DELETE ON bet_status_history FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER bet_status_history_no_truncate BEFORE TRUNCATE ON bet_status_history FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();

-- ---------------------------------------------------------------------------
-- Guards of `bets`
-- ---------------------------------------------------------------------------

-- A bet is created PENDING (INITIAL_BET_STATUS), with no outcome.
CREATE FUNCTION bets_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'PENDING' THEN
    RAISE EXCEPTION 'bets: a bet is created PENDING (SPEC §7)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

-- Identity and amounts never change; the status follows BET_STATUS_TRANSITIONS, each
-- transition with its own trigger name, and nothing else.
CREATE FUNCTION bets_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.round_id IS DISTINCT FROM OLD.round_id
    OR NEW.player_id IS DISTINCT FROM OLD.player_id
    OR NEW.slot IS DISTINCT FROM OLD.slot
    OR NEW.amount IS DISTINCT FROM OLD.amount
    OR NEW.auto_cashout IS DISTINCT FROM OLD.auto_cashout
    OR NEW.forced_cashout_cents IS DISTINCT FROM OLD.forced_cashout_cents
    OR NEW.exposure IS DISTINCT FROM OLD.exposure
    OR NEW.request_id IS DISTINCT FROM OLD.request_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'bets: identity and amounts of a bet are immutable (D-027)'
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF NEW.status = OLD.status THEN
    IF NEW.status_trigger IS DISTINCT FROM OLD.status_trigger
      OR NEW.cashout_multiplier IS DISTINCT FROM OLD.cashout_multiplier
      OR NEW.payout IS DISTINCT FROM OLD.payout
    THEN
      RAISE EXCEPTION 'bets: the outcome of a bet changes with its status only (D-027)'
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT (
    (OLD.status = 'PENDING' AND NEW.status = 'ACTIVE' AND NEW.status_trigger = 'ENGINE_REGISTERED')
    OR (OLD.status = 'PENDING' AND NEW.status = 'CANCELLED'
        AND NEW.status_trigger IN ('DEBIT_REFUSED', 'DEBIT_UNRESOLVED_AT_CLOSE', 'ENGINE_REFUSED'))
    OR (OLD.status = 'PENDING' AND NEW.status = 'REFUNDED' AND NEW.status_trigger = 'ROUND_VOIDED')
    OR (OLD.status = 'ACTIVE' AND NEW.status = 'CANCELLED' AND NEW.status_trigger = 'PLAYER_CANCELLED')
    OR (OLD.status = 'ACTIVE' AND NEW.status = 'CASHED' AND NEW.status_trigger = 'CASHOUT_DECIDED')
    OR (OLD.status = 'ACTIVE' AND NEW.status = 'LOST' AND NEW.status_trigger = 'ROUND_CRASHED')
    OR (OLD.status = 'ACTIVE' AND NEW.status = 'REFUNDED' AND NEW.status_trigger = 'ROUND_VOIDED')
  ) THEN
    RAISE EXCEPTION 'bets: transition % -> % (%) is not allowed (BET_STATUS_TRANSITIONS)',
      OLD.status, NEW.status, coalesce(NEW.status_trigger, 'no trigger')
      USING ERRCODE = 'restrict_violation';
  END IF;

  RETURN NEW;
END
$$;

-- Trace (D-027) and exposure counter of the round (D-061; D-054, rule 6).
CREATE FUNCTION bets_after_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO bet_status_history (bet_id, from_status, to_status, status_trigger)
      VALUES (NEW.id, NULL, NEW.status, NEW.status_trigger);
    -- Raises round_exposure_within_cap when the round is full: the bet is not recorded.
    UPDATE round_exposure SET exposure = exposure + NEW.exposure WHERE round_id = NEW.round_id;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO bet_status_history (bet_id, from_status, to_status, status_trigger)
      VALUES (NEW.id, OLD.status, NEW.status, NEW.status_trigger);
    IF NEW.status = 'CANCELLED' THEN
      UPDATE round_exposure SET exposure = exposure - NEW.exposure WHERE round_id = NEW.round_id;
    END IF;
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER bets_guard_insert BEFORE INSERT ON bets FOR EACH ROW EXECUTE FUNCTION bets_guard_insert();
CREATE TRIGGER bets_guard_update BEFORE UPDATE ON bets FOR EACH ROW EXECUTE FUNCTION bets_guard_update();
CREATE TRIGGER bets_after_write AFTER INSERT OR UPDATE ON bets FOR EACH ROW EXECUTE FUNCTION bets_after_write();
CREATE TRIGGER bets_no_delete BEFORE DELETE ON bets FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER bets_no_truncate BEFORE TRUNCATE ON bets FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
