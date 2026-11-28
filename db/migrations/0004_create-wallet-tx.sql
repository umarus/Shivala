-- 0004_create-wallet-tx.sql (task J2-M1)
--
-- Table `wallet_tx` (SPEC §7): one row per wallet movement of a bet, and the trace of its
-- changes (D-027). It is the persistent source of the credit queue and of the daily
-- reconciliation.
--
-- D-034: `tx_id` is derived from the bet and the movement type (<betId>:debit|credit|rollback):
-- a bet has at most one movement of each type, enforced here by the primary key and a CHECK.
-- D-027: identity and amount are immutable; `status`, `attempts` and `wallet_code` move, and
-- every change is traced in wallet_tx_history, written by the database itself.
--
-- Statuses (D-050, D-057, D-062) — exported as WALLET_TX_STATUSES by @shivala/db:
--   PENDING         no final answer yet: to send, or to replay with the same tx_id;
--   SUCCEEDED       the wallet answered OK;
--   REFUSED         final refusal of the wallet, or rejected request: not replayed (D-062);
--   NOT_APPLICABLE  nothing to move: rollback of a debit the wallet says it never applied (D-050);
--   UNRESOLVED      debit cancelled while its outcome was never known (D-057, W-4): on the
--                   watch list until the reconciliation settles it.
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

CREATE TABLE wallet_tx (
  tx_id        text        NOT NULL,
  bet_id       text        NOT NULL,
  type         text        NOT NULL,
  -- XOF. DEBIT and ROLLBACK: the stake of the bet. CREDIT: its payout.
  amount       bigint      NOT NULL,
  status       text        NOT NULL DEFAULT 'PENDING',
  -- Number of requests sent to the wallet for this tx_id.
  attempts     integer     NOT NULL DEFAULT 0,
  -- Code of the last wallet answer that carried one (refusal or rejected request), else NULL.
  wallet_code  text,
  created_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT wallet_tx_pkey PRIMARY KEY (tx_id),
  CONSTRAINT wallet_tx_bet_fkey FOREIGN KEY (bet_id) REFERENCES bets (id),
  -- WALLET_TX_TYPES of @shivala/protocol.
  CONSTRAINT wallet_tx_type_valid CHECK (type IN ('DEBIT', 'CREDIT', 'ROLLBACK')),
  -- deriveTxId of @shivala/protocol (D-034): never another identifier.
  CONSTRAINT wallet_tx_tx_id_derived CHECK (tx_id = bet_id || ':' || lower(type)),
  CONSTRAINT wallet_tx_amount_positive CHECK (amount > 0 AND amount <= 9007199254740991),
  CONSTRAINT wallet_tx_status_valid CHECK (status IN ('PENDING', 'SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE', 'UNRESOLVED')),
  CONSTRAINT wallet_tx_unresolved_is_a_debit CHECK (status <> 'UNRESOLVED' OR type = 'DEBIT'),
  -- A credit is always due (SPEC §6): it is never "not applicable".
  CONSTRAINT wallet_tx_credit_always_due CHECK (status <> 'NOT_APPLICABLE' OR type <> 'CREDIT'),
  CONSTRAINT wallet_tx_attempts_not_negative CHECK (attempts >= 0),
  CONSTRAINT wallet_tx_wallet_code_format CHECK (wallet_code ~ '^[A-Z][A-Z0-9_]{0,63}$')
);

COMMENT ON TABLE wallet_tx IS
  'Wallet movements of the bets (SPEC §7). Identity and amount immutable; status, attempts and wallet_code traced in wallet_tx_history (D-027). Never deleted.';

CREATE INDEX wallet_tx_bet_idx ON wallet_tx (bet_id);
-- Movements still to send or replay: rebuild of the credit queue (J2-M4).
CREATE INDEX wallet_tx_pending_idx ON wallet_tx (created_at) WHERE status = 'PENDING';
-- Watch list of the debits cancelled without a known outcome (D-057, W-5).
CREATE INDEX wallet_tx_debits_to_watch_idx ON wallet_tx (created_at) WHERE type = 'DEBIT' AND status = 'UNRESOLVED';
-- Daily reconciliation (SPEC §9).
CREATE INDEX wallet_tx_created_at_idx ON wallet_tx (created_at);

-- ---------------------------------------------------------------------------
-- Trace of every change (D-027), written by the database
-- ---------------------------------------------------------------------------

CREATE TABLE wallet_tx_history (
  id           bigint      GENERATED ALWAYS AS IDENTITY,
  tx_id        text        NOT NULL,
  -- NULL for the creation of the row.
  from_status  text,
  to_status    text        NOT NULL,
  attempts     integer     NOT NULL,
  wallet_code  text,
  changed_at   timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT wallet_tx_history_pkey PRIMARY KEY (id),
  CONSTRAINT wallet_tx_history_tx_fkey FOREIGN KEY (tx_id) REFERENCES wallet_tx (tx_id)
);

COMMENT ON TABLE wallet_tx_history IS
  'Append-only trace of status, attempts and wallet_code of each wallet movement (D-027). Written by the triggers of wallet_tx.';

CREATE INDEX wallet_tx_history_tx_idx ON wallet_tx_history (tx_id, id);

CREATE FUNCTION wallet_tx_history_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'wallet_tx_history is written by the triggers of wallet_tx only (D-027)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER wallet_tx_history_guard_insert BEFORE INSERT ON wallet_tx_history FOR EACH ROW EXECUTE FUNCTION wallet_tx_history_guard_insert();
CREATE TRIGGER wallet_tx_history_append_only BEFORE UPDATE OR DELETE ON wallet_tx_history FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER wallet_tx_history_no_truncate BEFORE TRUNCATE ON wallet_tx_history FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();

-- ---------------------------------------------------------------------------
-- Guards of `wallet_tx`
-- ---------------------------------------------------------------------------

-- A movement is recorded before it is sent: PENDING, no attempt yet.
CREATE FUNCTION wallet_tx_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'PENDING' OR NEW.attempts <> 0 OR NEW.wallet_code IS NOT NULL THEN
    RAISE EXCEPTION 'wallet_tx: a movement is created PENDING, with no attempt (SPEC §7)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION wallet_tx_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tx_id IS DISTINCT FROM OLD.tx_id
    OR NEW.bet_id IS DISTINCT FROM OLD.bet_id
    OR NEW.type IS DISTINCT FROM OLD.type
    OR NEW.amount IS DISTINCT FROM OLD.amount
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'wallet_tx: identity and amount of a movement are immutable (D-027)'
      USING ERRCODE = 'restrict_violation';
  END IF;

  -- A final status is final: a settled movement is never reopened nor rewritten.
  IF OLD.status IN ('SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE') AND (
    NEW.status IS DISTINCT FROM OLD.status
    OR NEW.attempts IS DISTINCT FROM OLD.attempts
    OR NEW.wallet_code IS DISTINCT FROM OLD.wallet_code
  ) THEN
    RAISE EXCEPTION 'wallet_tx: a movement in status % is final (D-027)', OLD.status
      USING ERRCODE = 'restrict_violation';
  END IF;

  -- An unresolved debit is never sent again (D-057, W-1, W-6): it leaves UNRESOLVED only
  -- when the reconciliation settles it, and never goes back to PENDING.
  IF OLD.status = 'UNRESOLVED' AND (NEW.status = 'PENDING' OR NEW.attempts IS DISTINCT FROM OLD.attempts) THEN
    RAISE EXCEPTION 'wallet_tx: an unresolved debit is never replayed (D-057)'
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF NEW.attempts < OLD.attempts THEN
    RAISE EXCEPTION 'wallet_tx: attempts never decreases (D-027)'
      USING ERRCODE = 'restrict_violation';
  END IF;

  RETURN NEW;
END
$$;

CREATE FUNCTION wallet_tx_after_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO wallet_tx_history (tx_id, from_status, to_status, attempts, wallet_code)
      VALUES (NEW.tx_id, NULL, NEW.status, NEW.attempts, NEW.wallet_code);
  ELSIF NEW.status IS DISTINCT FROM OLD.status
    OR NEW.attempts IS DISTINCT FROM OLD.attempts
    OR NEW.wallet_code IS DISTINCT FROM OLD.wallet_code
  THEN
    INSERT INTO wallet_tx_history (tx_id, from_status, to_status, attempts, wallet_code)
      VALUES (NEW.tx_id, OLD.status, NEW.status, NEW.attempts, NEW.wallet_code);
  END IF;
  RETURN NULL;
END
$$;

-- Last rampart, checked when the transaction commits: a movement agrees with its bet.
--   DEBIT, ROLLBACK: the stake of the bet. ROLLBACK: the bet is CANCELLED or REFUNDED.
--   CREDIT: the bet is CASHED and the amount is its payout.
-- A bet is never both CASHED and CANCELLED/REFUNDED, so it never has a credit and a rollback.
CREATE FUNCTION wallet_tx_check_bet() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  bet bets%ROWTYPE;
BEGIN
  SELECT * INTO STRICT bet FROM bets WHERE id = NEW.bet_id;
  IF NEW.type = 'DEBIT' AND NEW.amount = bet.amount THEN
    RETURN NULL;
  END IF;
  IF NEW.type = 'ROLLBACK' AND NEW.amount = bet.amount AND bet.status IN ('CANCELLED', 'REFUNDED') THEN
    RETURN NULL;
  END IF;
  IF NEW.type = 'CREDIT' AND bet.status = 'CASHED' AND NEW.amount = bet.payout THEN
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'wallet_tx: movement % does not agree with its bet (amount %, bet status %)',
    NEW.tx_id, NEW.amount, bet.status
    USING ERRCODE = 'check_violation', CONSTRAINT = 'wallet_tx_agrees_with_bet';
END
$$;

CREATE TRIGGER wallet_tx_guard_insert BEFORE INSERT ON wallet_tx FOR EACH ROW EXECUTE FUNCTION wallet_tx_guard_insert();
CREATE TRIGGER wallet_tx_guard_update BEFORE UPDATE ON wallet_tx FOR EACH ROW EXECUTE FUNCTION wallet_tx_guard_update();
CREATE TRIGGER wallet_tx_after_write AFTER INSERT OR UPDATE ON wallet_tx FOR EACH ROW EXECUTE FUNCTION wallet_tx_after_write();
CREATE CONSTRAINT TRIGGER wallet_tx_agrees_with_bet AFTER INSERT ON wallet_tx
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION wallet_tx_check_bet();
CREATE TRIGGER wallet_tx_no_delete BEFORE DELETE ON wallet_tx FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER wallet_tx_no_truncate BEFORE TRUNCATE ON wallet_tx FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
