-- 0012_multi-operator-money-and-scopes.sql (task J6-M1, part 1 of 2)
--
-- The multi-operator platform (BACKOFFICE.md §10.2 points 1 to 6; D-101, D-102, D-105, D-106,
-- D-114), added WITHOUT editing an applied migration (db/README.md):
--
--   * ROOMS (`rooms`, one room `main` in V1) and `rounds.room_id`; the chain index is unique
--     per room (D-102);
--   * OPERATORS (`operators`): currency (XOF, EUR, USD) and time zone fixed at creation, never
--     changed; status DRAFT -> TEST -> LIVE -> CLOSED (D-114, BACKOFFICE.md §8.2);
--   * every MONEY table carries `operator_id` and `currency`, both mandatory and immutable:
--     `bets`, `wallet_tx`, `round_exposure`, `refused_credits`, `refused_credit_payouts`. The
--     currency of a row is the currency of its operator (trigger): a bet in EUR for an
--     operator in XOF is refused by the database. Amounts stay BIGINT, now in MINOR units of
--     that currency (the franc for XOF, the cent for EUR and USD; D-114). No NUMERIC, no float;
--   * one slot holder per (round, OPERATOR, player, slot): a player is the pair (operator,
--     player) (D-101);
--   * the exposure cap per (round, OPERATOR): one `round_exposure` row per pair, created at the
--     first bet of the operator in the round with the operator's `maxRoundExposure` in force
--     when the round OPENED; same CHECK, same arbiter (D-061);
--   * `game_config` gets a SCOPE: a room (`room_id`) or an operator (`operator_id`), exactly
--     one, according to the key (GAME_CONFIG_KEY_SCOPES of @shivala/protocol). The 24 h notice,
--     the "first row" rule and the cap of four pending changes apply per (scope, key) (D-106);
--   * `players`: (operator, player), first and last bet, last nickname.
--
-- MIGRATION OF THE EXISTING ROWS (development only; nothing is deleted): every existing bet,
-- movement, exposure counter, refused credit and payout belongs to the demonstration operator
-- `demo-xof` (XOF), created here; every existing round to the room `main`; the existing
-- configuration rows are split between the room `main` and `demo-xof` by the scope of their key.
--
-- TRANSITION (D-118): the services still written for one operator keep working unchanged.
-- `bets.operator_id` defaults to the LEGACY operator (`shivala_legacy_operator_id()`, that is
-- `demo-xof`), the other money tables take the operator and the currency of their bet, a
-- configuration row inserted without scope takes the scope of its key (room `main`, or the
-- legacy operator), and a round whose configuration still carries `maxRoundExposure` (the
-- mono-operator configuration of D-030) gets the counter of the legacy operator at once, as
-- before. These defaults go when the bets service passes the operator (J6-M3, J6-A2).
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

-- The operator of the code that does not name one yet (D-118). One place in the schema.
CREATE FUNCTION shivala_legacy_operator_id() RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT 'demo-xof'::text $$;

-- Identifier of an operator or a room (OPERATOR_ID_PATTERN of @shivala/protocol).
CREATE FUNCTION shivala_is_scope_identifier(value text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$ SELECT value ~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$' $$;

-- `operator_id` and `currency` of a money row never change (D-105, D-114).
CREATE FUNCTION shivala_guard_operator_columns() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.operator_id IS DISTINCT FROM OLD.operator_id OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION '%: the operator and the currency of a row are immutable (D-105, D-114)', TG_TABLE_NAME
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- rooms
-- ---------------------------------------------------------------------------

CREATE TABLE rooms (
  id          text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT rooms_pkey PRIMARY KEY (id),
  CONSTRAINT rooms_id_format CHECK (shivala_is_scope_identifier(id))
);

COMMENT ON TABLE rooms IS
  'Rooms (D-102): one engine, one seed chain, one draw configuration. V1 runs one room, main, shared by every operator. Never deleted.';

CREATE FUNCTION rooms_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'rooms: a room is immutable (D-102)' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER rooms_guard_update BEFORE UPDATE ON rooms FOR EACH ROW EXECUTE FUNCTION rooms_guard_update();
CREATE TRIGGER rooms_no_delete BEFORE DELETE ON rooms FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER rooms_no_truncate BEFORE TRUNCATE ON rooms FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();

INSERT INTO rooms (id) VALUES ('main');

-- ---------------------------------------------------------------------------
-- operators
-- ---------------------------------------------------------------------------

CREATE TABLE operators (
  id            text        NOT NULL,
  name          text        NOT NULL,
  legal_entity  text        NOT NULL,
  -- ISO 3166-1 alpha-2.
  country       text        NOT NULL,
  -- CURRENCIES of @shivala/protocol. Fixed at creation, never changed (D-114).
  currency      text        NOT NULL,
  -- IANA time zone of the accounting day (BACKOFFICE.md §6.5). Fixed at creation.
  time_zone     text        NOT NULL,
  -- Free text, informational only (no regulatory feature in V1, D-116).
  regulator     text,
  room_id       text        NOT NULL,
  -- OPERATOR_STATUSES of @shivala/protocol/backoffice.
  status        text        NOT NULL DEFAULT 'DRAFT',
  -- A demonstration operator of the simulated platform (D-098): never a real one.
  demonstration boolean     NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT operators_pkey PRIMARY KEY (id),
  CONSTRAINT operators_room_fkey FOREIGN KEY (room_id) REFERENCES rooms (id),
  CONSTRAINT operators_id_format CHECK (shivala_is_scope_identifier(id)),
  CONSTRAINT operators_name_format CHECK (length(name) BETWEEN 1 AND 80),
  CONSTRAINT operators_legal_entity_format CHECK (length(legal_entity) BETWEEN 1 AND 160),
  CONSTRAINT operators_country_format CHECK (country ~ '^[A-Z]{2}$'),
  CONSTRAINT operators_currency_valid CHECK (currency IN ('XOF', 'EUR', 'USD')),
  CONSTRAINT operators_time_zone_format CHECK (time_zone ~ '^(UTC|[A-Z][A-Za-z_]+(/[A-Za-z0-9_+-]+){1,2})$'),
  CONSTRAINT operators_regulator_format CHECK (length(regulator) BETWEEN 1 AND 160),
  CONSTRAINT operators_status_valid CHECK (status IN ('DRAFT', 'TEST', 'LIVE', 'CLOSED'))
);

COMMENT ON TABLE operators IS
  'Operators (D-101): a betting site with its wallet, its currency and its limits. Currency, time zone and room fixed at creation. Never deleted.';

-- The time zone is one PostgreSQL knows (it computes the accounting days, J6-M4).
CREATE FUNCTION operators_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.time_zone) THEN
    RAISE EXCEPTION 'operators: unknown time zone %', NEW.time_zone
      USING ERRCODE = 'check_violation', CONSTRAINT = 'operators_time_zone_known';
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END
$$;

-- Identity, currency, time zone and room never change; the status moves forward only.
CREATE FUNCTION operators_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.currency IS DISTINCT FROM OLD.currency
    OR NEW.time_zone IS DISTINCT FROM OLD.time_zone
    OR NEW.room_id IS DISTINCT FROM OLD.room_id
    OR NEW.demonstration IS DISTINCT FROM OLD.demonstration
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'operators: identifier, currency, time zone and room of an operator are fixed at its creation (D-114)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
    (OLD.status = 'DRAFT' AND NEW.status IN ('TEST', 'CLOSED'))
    OR (OLD.status = 'TEST' AND NEW.status IN ('LIVE', 'CLOSED'))
    OR (OLD.status = 'LIVE' AND NEW.status = 'CLOSED')
  ) THEN
    RAISE EXCEPTION 'operators: status % -> % is not allowed (BACKOFFICE.md §8.2)', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'operators_status_transition';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER operators_guard_insert BEFORE INSERT ON operators FOR EACH ROW EXECUTE FUNCTION operators_guard_insert();
CREATE TRIGGER operators_guard_update BEFORE UPDATE ON operators FOR EACH ROW EXECUTE FUNCTION operators_guard_update();
CREATE TRIGGER operators_no_delete BEFORE DELETE ON operators FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER operators_no_truncate BEFORE TRUNCATE ON operators FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();

-- The demonstration operator that the existing rows belong to (BACKOFFICE.md §8.3, D-098).
INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status, demonstration)
VALUES ('demo-xof', 'Démonstration XOF', 'DEMONSTRATION - FICTITIOUS', 'CI', 'XOF', 'Africa/Abidjan', 'main', 'TEST', true);

-- ---------------------------------------------------------------------------
-- rounds: the room
-- ---------------------------------------------------------------------------

ALTER TABLE rounds ADD COLUMN room_id text NOT NULL DEFAULT 'main';
ALTER TABLE rounds ADD CONSTRAINT rounds_room_fkey FOREIGN KEY (room_id) REFERENCES rooms (id);
-- The chain is per room: same constraint name, now on (room, index).
ALTER TABLE rounds DROP CONSTRAINT rounds_chain_index_key;
ALTER TABLE rounds ADD CONSTRAINT rounds_chain_index_key UNIQUE (room_id, chain_index);
COMMENT ON COLUMN rounds.room_id IS 'Room of the round (D-102). Default main: the engine of V1 runs that room only.';

CREATE FUNCTION rounds_guard_room() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.room_id IS DISTINCT FROM OLD.room_id THEN
    RAISE EXCEPTION 'rounds: the room of a round is immutable (D-102)' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER rounds_guard_room BEFORE UPDATE ON rounds FOR EACH ROW EXECUTE FUNCTION rounds_guard_room();

-- ---------------------------------------------------------------------------
-- bets: operator and currency
-- ---------------------------------------------------------------------------

-- Existing rows: demo-xof, XOF. The default of operator_id stays for the mono-operator code.
ALTER TABLE bets ADD COLUMN operator_id text NOT NULL DEFAULT shivala_legacy_operator_id();
ALTER TABLE bets ADD COLUMN currency text NOT NULL DEFAULT 'XOF';
ALTER TABLE bets ALTER COLUMN currency DROP DEFAULT;
ALTER TABLE bets ADD CONSTRAINT bets_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id);
ALTER TABLE bets ADD CONSTRAINT bets_currency_valid CHECK (currency IN ('XOF', 'EUR', 'USD'));
COMMENT ON COLUMN bets.operator_id IS 'Operator of the player (D-101). Immutable. Default: the legacy operator, until the bets service names it (J6-M3).';
COMMENT ON COLUMN bets.currency IS 'Currency of the operator (D-114): amount, payout and exposure are integers of its MINOR units. Immutable.';
COMMENT ON COLUMN bets.amount IS 'Stake, integer of minor units of `currency` (the franc for XOF, the cent for EUR and USD; D-114).';

-- D-054, D-101: one holder per (round, operator, player, slot). Same index name.
DROP INDEX bets_slot_holder_key;
CREATE UNIQUE INDEX bets_slot_holder_key ON bets (round_id, operator_id, player_id, slot) WHERE status <> 'CANCELLED';
DROP INDEX bets_player_round_idx;
CREATE INDEX bets_player_round_idx ON bets (operator_id, player_id, round_id);
-- Per-operator figures of a round (live view, reports).
CREATE INDEX bets_round_operator_idx ON bets (round_id, operator_id, status);

-- The currency of a bet is the currency of its operator; its round is in the operator's room.
CREATE FUNCTION bets_guard_operator_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  operator_currency text;
  operator_room text;
  round_room text;
BEGIN
  SELECT currency, room_id INTO operator_currency, operator_room FROM operators WHERE id = NEW.operator_id;
  IF NOT FOUND THEN
    -- The foreign key refuses the row; NOT NULL must not answer first.
    NEW.currency := coalesce(NEW.currency, 'XOF');
    RETURN NEW;
  END IF;
  IF NEW.currency IS NULL THEN
    NEW.currency := operator_currency;
  ELSIF NEW.currency <> operator_currency THEN
    RAISE EXCEPTION 'bets: a bet is in the currency of its operator (% for %), not % (D-114)', operator_currency, NEW.operator_id, NEW.currency
      USING ERRCODE = 'check_violation', CONSTRAINT = 'bets_currency_of_operator';
  END IF;
  SELECT room_id INTO round_room FROM rounds WHERE id = NEW.round_id;
  IF FOUND AND round_room <> operator_room THEN
    RAISE EXCEPTION 'bets: operator % plays in room %, the round is in room %', NEW.operator_id, operator_room, round_room
      USING ERRCODE = 'check_violation', CONSTRAINT = 'bets_round_in_operator_room';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER bets_guard_operator_insert BEFORE INSERT ON bets FOR EACH ROW EXECUTE FUNCTION bets_guard_operator_insert();
CREATE TRIGGER bets_guard_operator_columns BEFORE UPDATE ON bets FOR EACH ROW EXECUTE FUNCTION shivala_guard_operator_columns();

-- ---------------------------------------------------------------------------
-- wallet_tx: the operator and the currency of its bet
-- ---------------------------------------------------------------------------

ALTER TABLE wallet_tx ADD COLUMN operator_id text NOT NULL DEFAULT shivala_legacy_operator_id();
ALTER TABLE wallet_tx ADD COLUMN currency text NOT NULL DEFAULT 'XOF';
ALTER TABLE wallet_tx ALTER COLUMN operator_id DROP DEFAULT;
ALTER TABLE wallet_tx ALTER COLUMN currency DROP DEFAULT;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id);
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_currency_valid CHECK (currency IN ('XOF', 'EUR', 'USD'));
COMMENT ON COLUMN wallet_tx.amount IS 'Integer of minor units of `currency` (D-114). DEBIT and ROLLBACK: the stake of the bet. CREDIT: its payout.';
COMMENT ON COLUMN wallet_tx.operator_id IS 'Operator of the bet: the movement goes to ITS wallet only (D-101). Immutable.';
-- Per-operator queue of the credits and reconciliation per operator (J3-M2, J6-M4).
CREATE INDEX wallet_tx_operator_created_at_idx ON wallet_tx (operator_id, created_at);

-- Filled from the bet when absent; refused when it differs from the bet.
CREATE FUNCTION wallet_tx_guard_operator_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  bet_operator text;
  bet_currency text;
BEGIN
  SELECT operator_id, currency INTO bet_operator, bet_currency FROM bets WHERE id = NEW.bet_id;
  IF NOT FOUND THEN
    -- The foreign key refuses the row; NOT NULL must not answer first.
    NEW.operator_id := coalesce(NEW.operator_id, shivala_legacy_operator_id());
    NEW.currency := coalesce(NEW.currency, 'XOF');
    RETURN NEW;
  END IF;
  IF NEW.operator_id IS NULL THEN
    NEW.operator_id := bet_operator;
  ELSIF NEW.operator_id <> bet_operator THEN
    RAISE EXCEPTION 'wallet_tx: a movement belongs to the operator of its bet (%)', bet_operator
      USING ERRCODE = 'check_violation', CONSTRAINT = 'wallet_tx_operator_of_bet';
  END IF;
  IF NEW.currency IS NULL THEN
    NEW.currency := bet_currency;
  ELSIF NEW.currency <> bet_currency THEN
    RAISE EXCEPTION 'wallet_tx: a movement is in the currency of its bet (%), not % (D-114)', bet_currency, NEW.currency
      USING ERRCODE = 'check_violation', CONSTRAINT = 'wallet_tx_currency_of_bet';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER wallet_tx_guard_operator_insert BEFORE INSERT ON wallet_tx FOR EACH ROW EXECUTE FUNCTION wallet_tx_guard_operator_insert();
CREATE TRIGGER wallet_tx_guard_operator_columns BEFORE UPDATE ON wallet_tx FOR EACH ROW EXECUTE FUNCTION shivala_guard_operator_columns();

-- ---------------------------------------------------------------------------
-- round_exposure: one counter per (round, operator) (D-061 per operator)
-- ---------------------------------------------------------------------------

ALTER TABLE round_exposure ADD COLUMN operator_id text NOT NULL DEFAULT shivala_legacy_operator_id();
ALTER TABLE round_exposure ADD COLUMN currency text NOT NULL DEFAULT 'XOF';
ALTER TABLE round_exposure ALTER COLUMN operator_id DROP DEFAULT;
ALTER TABLE round_exposure ALTER COLUMN currency DROP DEFAULT;
ALTER TABLE round_exposure DROP CONSTRAINT round_exposure_pkey;
ALTER TABLE round_exposure ADD CONSTRAINT round_exposure_pkey PRIMARY KEY (round_id, operator_id);
ALTER TABLE round_exposure ADD CONSTRAINT round_exposure_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id);
ALTER TABLE round_exposure ADD CONSTRAINT round_exposure_currency_valid CHECK (currency IN ('XOF', 'EUR', 'USD'));
COMMENT ON TABLE round_exposure IS
  'Exposure counter of an operator in a round (D-061, D-105). Moved by the triggers of bets only; the cap (maxRoundExposure of the operator in force when the round opened) is the CHECK round_exposure_within_cap.';
COMMENT ON COLUMN round_exposure.max_exposure IS 'maxRoundExposure of the operator in force when the round opened, minor units of `currency`. Immutable.';

-- Created by the triggers only, at depth 2 (rounds or bets); cap, round, operator immutable.
CREATE OR REPLACE FUNCTION round_exposure_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'round_exposure is maintained by the triggers of rounds and bets only (D-061)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.round_id IS DISTINCT FROM OLD.round_id
    OR NEW.operator_id IS DISTINCT FROM OLD.operator_id
    OR NEW.currency IS DISTINCT FROM OLD.currency
    OR NEW.max_exposure IS DISTINCT FROM OLD.max_exposure
  ) THEN
    RAISE EXCEPTION 'round_exposure: the round, the operator and the cap are immutable (D-061)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

-- A round of the mono-operator configuration (D-030, which carries maxRoundExposure) opens the
-- counter of the legacy operator at once, as before; a round of the room configuration
-- (J6-K1) opens none: each operator's counter is created by its first bet.
CREATE OR REPLACE FUNCTION rounds_create_exposure() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cap jsonb := NEW.config -> 'maxRoundExposure';
BEGIN
  IF cap IS NULL THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(cap) <> 'number' OR cap::text !~ '^[1-9][0-9]{0,15}$' THEN
    RAISE EXCEPTION 'rounds: config.maxRoundExposure must be a positive integer of XOF (D-061)'
      USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO round_exposure (round_id, operator_id, currency, max_exposure)
    SELECT NEW.id, o.id, o.currency, cap::text::bigint FROM operators o WHERE o.id = shivala_legacy_operator_id();
  RETURN NULL;
END
$$;

-- Trace (D-027) and exposure counter of the (round, operator) (D-061; D-054, rule 6).
CREATE OR REPLACE FUNCTION bets_after_write() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  opened timestamptz;
  cap bigint;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO bet_status_history (bet_id, from_status, to_status, status_trigger)
      VALUES (NEW.id, NULL, NEW.status, NEW.status_trigger);
    IF NOT EXISTS (SELECT 1 FROM round_exposure WHERE round_id = NEW.round_id AND operator_id = NEW.operator_id) THEN
      SELECT opened_at INTO opened FROM rounds WHERE id = NEW.round_id;
      cap := operator_round_exposure_cap_at(NEW.operator_id, opened);
      IF cap IS NULL THEN
        RAISE EXCEPTION 'bets: operator % has no maxRoundExposure in force when round % opened (D-061)', NEW.operator_id, NEW.round_id
          USING ERRCODE = 'check_violation', CONSTRAINT = 'round_exposure_cap_in_force';
      END IF;
      INSERT INTO round_exposure (round_id, operator_id, currency, max_exposure)
        VALUES (NEW.round_id, NEW.operator_id, NEW.currency, cap)
        ON CONFLICT (round_id, operator_id) DO NOTHING;
    END IF;
    -- Raises round_exposure_within_cap when the operator's share of the round is full.
    UPDATE round_exposure SET exposure = exposure + NEW.exposure WHERE round_id = NEW.round_id AND operator_id = NEW.operator_id;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO bet_status_history (bet_id, from_status, to_status, status_trigger)
      VALUES (NEW.id, OLD.status, NEW.status, NEW.status_trigger);
    IF NEW.status = 'CANCELLED' THEN
      UPDATE round_exposure SET exposure = exposure - NEW.exposure WHERE round_id = NEW.round_id AND operator_id = NEW.operator_id;
    END IF;
  END IF;
  RETURN NULL;
END
$$;

-- ---------------------------------------------------------------------------
-- audit_log: the operator a line concerns (NULL: the platform, or a line of before J6)
-- ---------------------------------------------------------------------------

ALTER TABLE audit_log ADD COLUMN operator_id text;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id);
COMMENT ON COLUMN audit_log.operator_id IS 'Operator the line concerns (D-108); NULL for an action of the platform. The back-office reads its scope only.';

-- ---------------------------------------------------------------------------
-- refused_credits and refused_credit_payouts: operator and currency
-- ---------------------------------------------------------------------------

ALTER TABLE refused_credits ADD COLUMN operator_id text NOT NULL DEFAULT shivala_legacy_operator_id();
ALTER TABLE refused_credits ADD COLUMN currency text NOT NULL DEFAULT 'XOF';
ALTER TABLE refused_credits ALTER COLUMN operator_id DROP DEFAULT;
ALTER TABLE refused_credits ALTER COLUMN currency DROP DEFAULT;
ALTER TABLE refused_credits ADD CONSTRAINT refused_credits_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id);
ALTER TABLE refused_credits ADD CONSTRAINT refused_credits_currency_valid CHECK (currency IN ('XOF', 'EUR', 'USD'));
COMMENT ON COLUMN refused_credits.amount IS 'The gain owed: the amount of the refused credit, minor units of `currency` (D-114).';
CREATE INDEX refused_credits_operator_idx ON refused_credits (operator_id, refused_at);

CREATE OR REPLACE FUNCTION wallet_tx_record_refused_credit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  refused_instant timestamptz := date_trunc('milliseconds', clock_timestamp());
BEGIN
  IF NEW.wallet_code IS NULL THEN
    RAISE EXCEPTION 'wallet_tx: a refused credit keeps the refusal code of the wallet (D-066)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'wallet_tx_refused_credit_has_code';
  END IF;
  INSERT INTO refused_credits (tx_id, bet_id, round_id, player_id, operator_id, currency, amount, wallet_refusal_code, refused_at, payout_due_at)
    SELECT NEW.tx_id, b.id, b.round_id, b.player_id, b.operator_id, b.currency, NEW.amount, NEW.wallet_code, refused_instant, refused_instant + interval '24 hours'
      FROM bets b WHERE b.id = NEW.bet_id;
  RETURN NULL;
END
$$;

ALTER TABLE refused_credit_payouts ADD COLUMN operator_id text NOT NULL DEFAULT shivala_legacy_operator_id();
ALTER TABLE refused_credit_payouts ADD COLUMN currency text NOT NULL DEFAULT 'XOF';
ALTER TABLE refused_credit_payouts ALTER COLUMN operator_id DROP DEFAULT;
ALTER TABLE refused_credit_payouts ALTER COLUMN currency DROP DEFAULT;
ALTER TABLE refused_credit_payouts ADD CONSTRAINT refused_credit_payouts_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id);
ALTER TABLE refused_credit_payouts ADD CONSTRAINT refused_credit_payouts_currency_valid CHECK (currency IN ('XOF', 'EUR', 'USD'));

-- The operator and the currency of the refused credit; the instant of the database.
CREATE OR REPLACE FUNCTION refused_credit_payouts_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  credit_operator text;
  credit_currency text;
BEGIN
  NEW.paid_at := date_trunc('milliseconds', clock_timestamp());
  SELECT operator_id, currency INTO credit_operator, credit_currency FROM refused_credits WHERE tx_id = NEW.tx_id;
  IF NOT FOUND THEN
    -- The foreign key refuses the row; NOT NULL must not answer first.
    NEW.operator_id := coalesce(NEW.operator_id, shivala_legacy_operator_id());
    NEW.currency := coalesce(NEW.currency, 'XOF');
    RETURN NEW;
  END IF;
  IF (NEW.operator_id IS NOT NULL AND NEW.operator_id <> credit_operator) OR (NEW.currency IS NOT NULL AND NEW.currency <> credit_currency) THEN
    RAISE EXCEPTION 'refused_credit_payouts: a payment belongs to the operator and the currency of its refused credit'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'refused_credit_payouts_operator_of_credit';
  END IF;
  NEW.operator_id := credit_operator;
  NEW.currency := credit_currency;
  RETURN NEW;
END
$$;

-- The trace names the operator (column of 0013), the payload stays as before.
CREATE OR REPLACE FUNCTION refused_credit_payouts_trace() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_log (actor, action, payload, operator_id)
    VALUES (NEW.paid_by, 'refused_credit.payout_recorded',
            jsonb_build_object('txId', NEW.tx_id, 'paymentReference', NEW.payment_reference), NEW.operator_id);
  RETURN NULL;
END
$$;

-- ---------------------------------------------------------------------------
-- game_config: a scope per row (D-106)
-- ---------------------------------------------------------------------------

ALTER TABLE game_config ADD COLUMN room_id text;
ALTER TABLE game_config ADD COLUMN operator_id text;
ALTER TABLE game_config ADD CONSTRAINT game_config_room_fkey FOREIGN KEY (room_id) REFERENCES rooms (id);
ALTER TABLE game_config ADD CONSTRAINT game_config_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id);
COMMENT ON COLUMN game_config.room_id IS 'Scope ROOM: the room the value applies to (ROOM_GAME_CONFIG_KEYS). NULL for an operator key.';
COMMENT ON COLUMN game_config.operator_id IS 'Scope OPERATOR: the operator the value applies to (OPERATOR_GAME_CONFIG_KEYS), money in minor units of its currency. NULL for a room key.';

-- maxRoundExposure of an operator in force at an instant: its latest configuration row whose
-- entry into force is not later, unless the bets service rejected that change (D-072). NULL
-- when the operator has none.
CREATE FUNCTION operator_round_exposure_cap_at(p_operator_id text, p_at timestamptz) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT g.value::text::bigint
    FROM game_config g
   WHERE g.key = 'maxRoundExposure' AND g.operator_id = p_operator_id AND g.valid_from <= p_at
     AND NOT EXISTS (SELECT 1 FROM game_config_notice_verdicts v WHERE v.config_id = g.id AND v.verdict = 'REJECTED')
   ORDER BY g.valid_from DESC
   LIMIT 1
$$;

-- Existing rows: the room main for the room keys, demo-xof for the operator keys.
ALTER TABLE game_config DISABLE TRIGGER game_config_append_only;
UPDATE game_config SET room_id = 'main'
 WHERE key IN ('bettingDurationMs', 'crashedDurationMs', 'growthRatePerMs', 'houseEdgeBps', 'slotsPerPlayer',
               'syncIntervalMs', 'betIntakeGuardMs', 'engineFailoverMaxMs', 'maxMultiplierCents');
UPDATE game_config SET operator_id = shivala_legacy_operator_id()
 WHERE key IN ('currency', 'creditAlertAfterMs', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'requestsPerSecondLimit');
ALTER TABLE game_config ENABLE TRIGGER game_config_append_only;

-- GAME_CONFIG_KEY_SCOPES of @shivala/protocol: every key has exactly one scope.
ALTER TABLE game_config ADD CONSTRAINT game_config_key_scope CHECK (
  (key IN ('bettingDurationMs', 'crashedDurationMs', 'growthRatePerMs', 'houseEdgeBps', 'slotsPerPlayer',
           'syncIntervalMs', 'betIntakeGuardMs', 'engineFailoverMaxMs', 'maxMultiplierCents')
    AND room_id IS NOT NULL AND operator_id IS NULL)
  OR (key IN ('currency', 'creditAlertAfterMs', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'requestsPerSecondLimit')
    AND operator_id IS NOT NULL AND room_id IS NULL)
);
ALTER TABLE game_config ADD CONSTRAINT game_config_currency_domain CHECK (
  key <> 'currency' OR value IN ('"XOF"'::jsonb, '"EUR"'::jsonb, '"USD"'::jsonb)
);

-- D-055 rule 6, per scope: a (scope, key) has one value at an instant. Same constraint name.
ALTER TABLE game_config DROP CONSTRAINT game_config_key_valid_from_key;
ALTER TABLE game_config ADD CONSTRAINT game_config_key_valid_from_key UNIQUE NULLS NOT DISTINCT (key, room_id, operator_id, valid_from);
DROP INDEX game_config_first_of_key_key;
CREATE UNIQUE INDEX game_config_first_of_key_key ON game_config (key, room_id, operator_id) NULLS NOT DISTINCT WHERE first_of_key;
DROP INDEX game_config_key_valid_from_idx;
CREATE INDEX game_config_key_valid_from_idx ON game_config (key, room_id, operator_id, valid_from DESC);

-- A row inserted without scope takes the scope of its key (transition, D-118): the room main, or
-- the legacy operator. Its own trigger, which fires before the guard (alphabetical order).
CREATE FUNCTION game_config_default_scope() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.room_id IS NULL AND NEW.operator_id IS NULL THEN
    IF NEW.key IN ('bettingDurationMs', 'crashedDurationMs', 'growthRatePerMs', 'houseEdgeBps', 'slotsPerPlayer',
                   'syncIntervalMs', 'betIntakeGuardMs', 'engineFailoverMaxMs', 'maxMultiplierCents') THEN
      NEW.room_id := 'main';
    ELSIF NEW.key IN ('currency', 'creditAlertAfterMs', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'requestsPerSecondLimit') THEN
      NEW.operator_id := shivala_legacy_operator_id();
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER game_config_default_scope BEFORE INSERT ON game_config FOR EACH ROW EXECUTE FUNCTION game_config_default_scope();

-- The guard of 0010, per (scope, key).
CREATE OR REPLACE FUNCTION game_config_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  operator_currency text;
BEGIN
  -- One insert at a time per (scope, key): "first of its key" cannot be claimed twice.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'shivala.game_config:' || coalesce('room/' || NEW.room_id, 'operator/' || NEW.operator_id, '-') || ':' || NEW.key, 0));
  NEW.created_at := clock_timestamp();
  NEW.valid_from := date_trunc('milliseconds', NEW.valid_from);
  NEW.first_of_key := NOT EXISTS (
    SELECT 1 FROM game_config
     WHERE key = NEW.key AND room_id IS NOT DISTINCT FROM NEW.room_id AND operator_id IS NOT DISTINCT FROM NEW.operator_id);
  -- The currency of an operator is the one it was created with, for ever (D-114).
  IF NEW.key = 'currency' AND NEW.operator_id IS NOT NULL THEN
    SELECT currency INTO operator_currency FROM operators WHERE id = NEW.operator_id;
    IF FOUND AND NEW.value IS DISTINCT FROM to_jsonb(operator_currency) THEN
      RAISE EXCEPTION 'game_config: the currency of operator % is %, fixed at its creation (D-114)', NEW.operator_id, operator_currency
        USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_currency_of_operator';
    END IF;
  END IF;
  IF NEW.key IN ('houseEdgeBps', 'maxMultiplierCents', 'maxPayoutPerBet', 'maxBet', 'maxRoundExposure')
    AND NOT NEW.first_of_key
  THEN
    IF NOT game_config_notice_satisfied(NEW.created_at, NEW.valid_from) THEN
      RAISE EXCEPTION 'game_config: a change of % takes effect at least 24 hours after its announcement (D-055, D-063)', NEW.key
        USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_draw_parameter_notice';
    END IF;
    IF (SELECT count(*) FROM game_config
         WHERE key = NEW.key AND room_id IS NOT DISTINCT FROM NEW.room_id AND operator_id IS NOT DISTINCT FROM NEW.operator_id
           AND valid_from > NEW.created_at) >= 4 THEN
      RAISE EXCEPTION 'game_config: % already has four pending changes in this scope; a fifth waits until one of them is in force (D-071, D-106)', NEW.key
        USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_pending_changes_cap';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- The trace names the operator (column of 0013), the payload stays as before.
CREATE OR REPLACE FUNCTION game_config_trace() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_log (actor, action, payload, operator_id)
    VALUES (NEW.changed_by, 'game_config.inserted',
            jsonb_build_object(
              'configId', NEW.id,
              'key', NEW.key,
              'value', NEW.value,
              'announcedAtMs', floor(extract(epoch FROM NEW.created_at) * 1000)::bigint,
              'effectiveAtMs', floor(extract(epoch FROM NEW.valid_from) * 1000)::bigint,
              'firstOfKey', NEW.first_of_key,
              'sessionUser', session_user::text), NEW.operator_id);
  RETURN NULL;
END
$$;

-- A verdict concerns a change: a row that is not the first of its (scope, key).
CREATE OR REPLACE FUNCTION game_config_notice_verdicts_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  change game_config%ROWTYPE;
BEGIN
  NEW.recorded_at := clock_timestamp();
  SELECT * INTO change FROM game_config WHERE id = NEW.config_id;
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key refuses the row
  END IF;
  IF change.key NOT IN ('houseEdgeBps', 'maxMultiplierCents', 'maxPayoutPerBet', 'maxBet', 'maxRoundExposure')
    OR NOT EXISTS (
      SELECT 1 FROM game_config
       WHERE key = change.key AND room_id IS NOT DISTINCT FROM change.room_id AND operator_id IS NOT DISTINCT FROM change.operator_id
         AND id < change.id)
  THEN
    RAISE EXCEPTION 'game_config_notice_verdicts: a verdict concerns a change of a key bound by the notice (D-072)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_notice_verdicts_of_bound_change';
  END IF;
  IF NEW.verdict = 'ACCEPTED' AND NOT game_config_notice_satisfied(change.created_at, change.valid_from) THEN
    RAISE EXCEPTION 'game_config_notice_verdicts: a change that leaves less than 24 hours is never accepted (D-055, D-063)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_notice_verdicts_accepts_full_notice';
  END IF;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- players: (operator, player) (D-101)
-- ---------------------------------------------------------------------------

CREATE TABLE players (
  operator_id    text        NOT NULL,
  player_id      text        NOT NULL,
  first_seen_at  timestamptz NOT NULL,
  last_seen_at   timestamptz NOT NULL,
  -- Last nickname given by the operator (display only); NULL until a service records one.
  last_nickname  text,

  CONSTRAINT players_pkey PRIMARY KEY (operator_id, player_id),
  CONSTRAINT players_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT players_player_id_format CHECK (player_id ~ '^[\x21-\x7E]{1,128}$'),
  CONSTRAINT players_last_nickname_format CHECK (length(last_nickname) BETWEEN 1 AND 64),
  CONSTRAINT players_seen_order CHECK (last_seen_at >= first_seen_at)
);

COMMENT ON TABLE players IS
  'Players (D-101): the pair (operator, player id at the operator). Opaque identifier and nickname only, no identity data (BACKOFFICE.md §3.5). Never deleted.';
COMMENT ON COLUMN players.last_seen_at IS 'Instant of the last bet, to the minute (written by the trigger of bets at most once a minute).';

CREATE INDEX players_nickname_idx ON players (operator_id, last_nickname text_pattern_ops);

CREATE FUNCTION players_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.operator_id IS DISTINCT FROM OLD.operator_id OR NEW.player_id IS DISTINCT FROM OLD.player_id
    OR NEW.first_seen_at IS DISTINCT FROM OLD.first_seen_at
  THEN
    RAISE EXCEPTION 'players: identity and first passage of a player are immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER players_guard_update BEFORE UPDATE ON players FOR EACH ROW EXECUTE FUNCTION players_guard_update();
CREATE TRIGGER players_no_delete BEFORE DELETE ON players FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER players_no_truncate BEFORE TRUNCATE ON players FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();

-- Every bet makes its player known, at the database clock. The last passage moves to the
-- minute: a player who bets twice in a minute costs one write, not two.
CREATE FUNCTION bets_record_player() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO players (operator_id, player_id, first_seen_at, last_seen_at)
    VALUES (NEW.operator_id, NEW.player_id, NEW.created_at, NEW.created_at)
    ON CONFLICT (operator_id, player_id) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at
      WHERE players.last_seen_at < EXCLUDED.last_seen_at - interval '1 minute';
  RETURN NULL;
END
$$;

CREATE TRIGGER bets_record_player AFTER INSERT ON bets FOR EACH ROW EXECUTE FUNCTION bets_record_player();

-- Existing players.
INSERT INTO players (operator_id, player_id, first_seen_at, last_seen_at)
  SELECT operator_id, player_id, min(created_at), max(created_at) FROM bets GROUP BY operator_id, player_id;

-- ---------------------------------------------------------------------------
-- Rights (D-075): functions of the owner, grants of the services
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  function_name text;
BEGIN
  -- Replaced above: CREATE OR REPLACE resets SECURITY DEFINER; set again, with the new writers.
  FOREACH function_name IN ARRAY ARRAY[
    'rounds_create_exposure',
    'bets_after_write',
    'wallet_tx_record_refused_credit',
    'refused_credit_payouts_trace',
    'game_config_trace',
    'bets_record_player',
    'bets_guard_operator_insert',
    'wallet_tx_guard_operator_insert'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %I() SECURITY DEFINER SET search_path = %I, pg_temp', function_name, current_schema());
  END LOOP;
  EXECUTE format('ALTER FUNCTION operator_round_exposure_cap_at(text, timestamptz) SET search_path = %I, pg_temp', current_schema());
END
$$;

GRANT SELECT ON rooms, operators, players TO shivala_bets, shivala_config;
-- The bets service records the nickname a session carries (J6-M3); the passage is the trigger's.
GRANT UPDATE (last_nickname, last_seen_at) ON players TO shivala_bets;
