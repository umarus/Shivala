-- 0010_config-notice-cap-audit-and-roles.sql (task J2-M5)
--
-- What J2-M5 asks of the schema, added WITHOUT editing an applied migration (db/README.md):
--
--   D-071, EC-46 (a)  a key bound by the notice never has more than FOUR pending changes
--                     (NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY of @shivala/protocol);
--   D-069, D-055      every insertion into `game_config` leaves a line in `audit_log`, written by
--                     the database itself: it cannot be forgotten by the code that inserts;
--   D-072             the verdict of the re-check of the notice (commit instant of the
--                     announcement), given once by the bets service and kept, append-only;
--   D-075             four group roles, of which one only owns the objects; the services connect
--                     with a role that can neither disable a trigger, nor delete, nor truncate.
--
-- Already in place since 0007: the 24 h notice on the FIVE bound keys.
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

-- ---------------------------------------------------------------------------
-- D-071: at most four pending changes per bound key; `valid_from` to the millisecond
-- ---------------------------------------------------------------------------
--
-- `valid_from` is cut to the millisecond BEFORE the notice is checked: it is published as an
-- integer of milliseconds (`effectiveAtMs`), and two rows of a key must not share one. The cut
-- never shortens the notice, since the notice is checked on the stored value.
--
-- A change is "pending" while its `valid_from` is later than the database clock. The count is
-- taken under the advisory lock of the key, which serialises the inserts of that key.

CREATE OR REPLACE FUNCTION game_config_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- One insert at a time per key: "first of its key" cannot be claimed twice.
  PERFORM pg_advisory_xact_lock(hashtextextended('shivala.game_config:' || NEW.key, 0));
  NEW.created_at := clock_timestamp();
  NEW.valid_from := date_trunc('milliseconds', NEW.valid_from);
  NEW.first_of_key := NOT EXISTS (SELECT 1 FROM game_config WHERE key = NEW.key);
  IF NEW.key IN ('houseEdgeBps', 'maxMultiplierCents', 'maxPayoutPerBet', 'maxBet', 'maxRoundExposure')
    AND NOT NEW.first_of_key
  THEN
    IF NOT game_config_notice_satisfied(NEW.created_at, NEW.valid_from) THEN
      RAISE EXCEPTION 'game_config: a change of % takes effect at least 24 hours after its announcement (D-055, D-063)', NEW.key
        USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_draw_parameter_notice';
    END IF;
    IF (SELECT count(*) FROM game_config WHERE key = NEW.key AND valid_from > NEW.created_at) >= 4 THEN
      RAISE EXCEPTION 'game_config: % already has four pending changes; a fifth waits until one of them is in force (D-071)', NEW.key
        USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_pending_changes_cap';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- D-069: every insertion into game_config is traced
-- ---------------------------------------------------------------------------
--
-- `sessionUser` is the login that inserted the row; `changed_by` is what that login declared.

CREATE FUNCTION game_config_trace() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_log (actor, action, payload)
    VALUES (NEW.changed_by, 'game_config.inserted',
            jsonb_build_object(
              'configId', NEW.id,
              'key', NEW.key,
              'value', NEW.value,
              'announcedAtMs', floor(extract(epoch FROM NEW.created_at) * 1000)::bigint,
              'effectiveAtMs', floor(extract(epoch FROM NEW.valid_from) * 1000)::bigint,
              'firstOfKey', NEW.first_of_key,
              'sessionUser', session_user::text));
  RETURN NULL;
END
$$;

CREATE TRIGGER game_config_trace AFTER INSERT ON game_config FOR EACH ROW EXECUTE FUNCTION game_config_trace();

-- ---------------------------------------------------------------------------
-- D-072: the verdict of the re-check of the notice, given once and kept
-- ---------------------------------------------------------------------------
--
-- PostgreSQL does not keep commit timestamps for ever. The bets service therefore judges a
-- change of a bound key the first time it reads it and records its verdict here; afterwards
-- the recorded verdict is the truth, whatever became of the commit timestamp. One row per
-- change, append-only. Who inserts the configuration (`shivala_config`) cannot write here.
--
-- The database checks what it can check alone: a verdict concerns a change of a bound key
-- (never the first row of a key, which is not a change), and a change that does not leave
-- 24 hours is never recorded as accepted.

CREATE TABLE game_config_notice_verdicts (
  config_id     bigint      NOT NULL,
  verdict       text        NOT NULL,
  reason        text        NOT NULL,
  -- Commit instant of the announcement as the service read it; NULL when the server had none.
  committed_at  timestamptz,
  recorded_by   text        NOT NULL,
  -- Set by the database, never by the caller.
  recorded_at   timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT game_config_notice_verdicts_pkey PRIMARY KEY (config_id),
  CONSTRAINT game_config_notice_verdicts_config_fkey FOREIGN KEY (config_id) REFERENCES game_config (id),
  CONSTRAINT game_config_notice_verdicts_verdict_valid CHECK (verdict IN ('ACCEPTED', 'REJECTED')),
  CONSTRAINT game_config_notice_verdicts_reason_valid CHECK (
    (verdict = 'ACCEPTED' AND reason IN ('NOTICE_RESPECTED', 'COMMIT_INSTANT_UNKNOWN_IN_DEVELOPMENT'))
    OR (verdict = 'REJECTED' AND reason IN ('NOTICE_TOO_SHORT', 'COMMITTED_TOO_LATE', 'COMMIT_INSTANT_UNKNOWN', 'PENDING_CAP_EXCEEDED', 'LIMITS_INCOHERENT', 'VALUE_INVALID'))
  ),
  CONSTRAINT game_config_notice_verdicts_recorded_by_format CHECK (length(recorded_by) BETWEEN 1 AND 128)
);

COMMENT ON TABLE game_config_notice_verdicts IS
  'Verdict of the bets service on each change of a key bound by the notice (D-072): given once, at the first reading, then authoritative. Append-only; each verdict is traced in audit_log.';

CREATE FUNCTION game_config_notice_verdicts_guard_insert() RETURNS trigger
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
    OR NOT EXISTS (SELECT 1 FROM game_config WHERE key = change.key AND id < change.id)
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

CREATE FUNCTION game_config_notice_verdicts_trace() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_log (actor, action, payload)
    VALUES (NEW.recorded_by, 'game_config.notice_verdict',
            jsonb_build_object(
              'configId', NEW.config_id,
              'verdict', NEW.verdict,
              'reason', NEW.reason,
              'committedAtMs', floor(extract(epoch FROM NEW.committed_at) * 1000)::bigint,
              'sessionUser', session_user::text));
  RETURN NULL;
END
$$;

CREATE TRIGGER game_config_notice_verdicts_guard_insert BEFORE INSERT ON game_config_notice_verdicts FOR EACH ROW EXECUTE FUNCTION game_config_notice_verdicts_guard_insert();
CREATE TRIGGER game_config_notice_verdicts_trace AFTER INSERT ON game_config_notice_verdicts FOR EACH ROW EXECUTE FUNCTION game_config_notice_verdicts_trace();
CREATE TRIGGER game_config_notice_verdicts_append_only BEFORE UPDATE OR DELETE ON game_config_notice_verdicts FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER game_config_notice_verdicts_no_truncate BEFORE TRUNCATE ON game_config_notice_verdicts FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();

-- ---------------------------------------------------------------------------
-- D-075: four group roles, one owner
-- ---------------------------------------------------------------------------
--
-- Roles are shared by every database of the server: they are created when missing, and two
-- migrations running at the same time on two databases must not fail on each other. No role
-- may log in and none has a password: the login accounts, members of these groups, are created
-- at deployment (J3-A1, J5-A1). No secret is written here.
--
-- Whoever runs this migration must be a superuser, or own the objects, hold CREATEROLE (when
-- the roles do not exist yet) and be allowed to hand the objects to `shivala_owner`.

DO $$
DECLARE
  role_name text;
  unsafe text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['shivala_owner', 'shivala_bets', 'shivala_config', 'shivala_readonly'] LOOP
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', role_name);
      END IF;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN
      NULL; -- created meanwhile by the migration of another database of this server
    END;
  END LOOP;

  SELECT string_agg(rolname, ', ') INTO unsafe
    FROM pg_roles
   WHERE rolname IN ('shivala_owner', 'shivala_bets', 'shivala_config', 'shivala_readonly')
     AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication OR rolcanlogin);
  IF unsafe IS NOT NULL THEN
    RAISE EXCEPTION 'roles % exist with attributes D-075 forbids (superuser, createrole, createdb, bypassrls, replication or login)', unsafe;
  END IF;

  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user)
    AND NOT pg_has_role(current_user, 'shivala_owner', 'MEMBER')
  THEN
    EXECUTE format('GRANT shivala_owner TO %I', current_user);
  END IF;
END
$$;

-- Hands every object of the schema to `shivala_owner`, removes what PUBLIC could do, and lets
-- the three other roles reach the schema. Idempotent: the migration command calls it again
-- after every run, so that an object created by a later migration is never left to the login
-- that ran it. The grants of a new table are written in the migration that creates it.
CREATE FUNCTION shivala_adopt_schema_objects() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  schema_name text := current_schema();
  item record;
BEGIN
  IF (SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = schema_name) <> 'shivala_owner' THEN
    EXECUTE format('ALTER SCHEMA %I OWNER TO shivala_owner', schema_name);
  END IF;

  -- Tables, views and free-standing sequences. An identity sequence follows its table.
  FOR item IN
    SELECT c.oid::regclass::text AS name, c.relkind
      FROM pg_class c
     WHERE c.relnamespace = schema_name::regnamespace
       AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
       AND pg_get_userbyid(c.relowner) <> 'shivala_owner'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype IN ('e', 'i', 'a'))
     ORDER BY c.relkind = 'S', c.relname
  LOOP
    IF item.relkind = 'S' THEN
      EXECUTE format('ALTER SEQUENCE %s OWNER TO shivala_owner', item.name);
    ELSIF item.relkind = 'v' THEN
      EXECUTE format('ALTER VIEW %s OWNER TO shivala_owner', item.name);
    ELSIF item.relkind = 'm' THEN
      EXECUTE format('ALTER MATERIALIZED VIEW %s OWNER TO shivala_owner', item.name);
    ELSE
      EXECUTE format('ALTER TABLE %s OWNER TO shivala_owner', item.name);
    END IF;
  END LOOP;

  FOR item IN
    SELECT p.oid::regprocedure::text AS name
      FROM pg_proc p
     WHERE p.pronamespace = schema_name::regnamespace
       AND p.prokind IN ('f', 'p')
       AND pg_get_userbyid(p.proowner) <> 'shivala_owner'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
     ORDER BY p.proname
  LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO shivala_owner', item.name);
  END LOOP;

  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC', schema_name);
  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM PUBLIC', schema_name);
  EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM PUBLIC', schema_name);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO shivala_bets, shivala_config, shivala_readonly', schema_name);
  EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO shivala_readonly', schema_name);
END
$$;

REVOKE ALL ON FUNCTION shivala_adopt_schema_objects() FROM PUBLIC;

-- Trigger functions that write to a table the service may only read (`round_exposure`, the
-- history tables, `engine_event_cursor`, `refused_credits`) or that trace in `audit_log`: they
-- run with the rights of their owner, on a fixed search path. A trigger function cannot be
-- called directly, so this gives no right to anyone outside the trigger it serves.
DO $$
DECLARE
  function_name text;
BEGIN
  FOREACH function_name IN ARRAY ARRAY[
    'rounds_create_exposure',
    'bets_after_write',
    'wallet_tx_after_write',
    'wallet_tx_record_refused_credit',
    'engine_events_applied_advance_cursor',
    'refused_credit_payouts_trace',
    'game_config_trace',
    'game_config_notice_verdicts_trace'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %I() SECURITY DEFINER SET search_path = %I, pg_temp', function_name, current_schema());
  END LOOP;
END
$$;

SELECT shivala_adopt_schema_objects();

-- shivala_bets: the bets service. Column by column where a row is updated: the service can
-- change the state of a round, of a bet and of a movement, never an amount, an owner or an
-- identifier. No DELETE, no TRUNCATE, no TRIGGER, no REFERENCES, nothing on the schema.
GRANT SELECT, INSERT ON rounds, bets, wallet_tx, engine_events_applied, engine_event_conflicts, audit_log,
  refused_credit_payouts, game_config_notice_verdicts TO shivala_bets;
GRANT UPDATE (state, started_at, crashed_at, crash_point, seed, voided, void_reason, voided_in_state, voided_at, settled_at) ON rounds TO shivala_bets;
GRANT UPDATE (status, status_trigger, cashout_multiplier, payout, submitted_at, submission_last_sent_at) ON bets TO shivala_bets;
GRANT UPDATE (status, attempts, wallet_code) ON wallet_tx TO shivala_bets;
GRANT SELECT ON game_config, round_exposure, bet_status_history, wallet_tx_history, engine_event_cursor, refused_credits TO shivala_bets;
-- The service LOCKS the cursor row (SELECT ... FOR UPDATE) to serialise the replicas (O-2), and
-- a row lock asks for an UPDATE right on one column at least. This one gives no way to move the
-- cursor: `engine_event_cursor_guard` refuses any UPDATE that is not made by the trigger of
-- `engine_events_applied`, and the service cannot disable it.
GRANT UPDATE (updated_at) ON engine_event_cursor TO shivala_bets;

-- shivala_config: the controlled insertion of the configuration (D-033) and the record of the
-- payments made by customer service (D-066). It reads what it needs to do both, nothing else.
GRANT SELECT, INSERT ON game_config, audit_log, refused_credit_payouts TO shivala_config;
GRANT SELECT ON game_config_notice_verdicts, refused_credits TO shivala_config;

-- shivala_readonly: reconciliation, reports, consultation (SELECT on every table, above).
