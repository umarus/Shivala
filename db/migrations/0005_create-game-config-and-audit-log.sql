-- 0005_create-game-config-and-audit-log.sql (task J2-M1)
--
-- Tables `game_config` and `audit_log` (SPEC §7): strictly append-only (D-027), enforced by
-- triggers: neither UPDATE nor DELETE nor TRUNCATE.
--
-- game_config (D-015): one row per change (`key`, `value`, `valid_from`, `changed_by`). The
-- configuration of a round is the latest valid value of every key when the round is created.
--
-- D-055 — notice period of the two draw parameters (`houseEdgeBps`, `maxMultiplierCents`):
--   * `created_at` (the announcement) is set by the database clock, whatever the caller sends;
--   * a row of one of the two keys that is not the first of its key is refused when
--     `valid_from < created_at + 24 hours`;
--   * two rows of a key never share a `valid_from`.
-- The 24 hours are written here as a constant, like DRAW_PARAMETER_NOTICE_MS in
-- @shivala/protocol: whoever may insert a configuration row may not shorten the notice.
--
-- Known limit, documented in db/README.md: the database sees the instant of the INSERT, not
-- the instant of the COMMIT. A deferred check refuses a transaction that stays open more than
-- 5 seconds after announcing a change, but a session with direct SQL access can force that
-- check early (SET CONSTRAINTS). The bets service re-checks every row before applying it
-- (D-055, level 2: J2-M5).
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

-- ---------------------------------------------------------------------------
-- game_config
-- ---------------------------------------------------------------------------

CREATE TABLE game_config (
  id            bigint      GENERATED ALWAYS AS IDENTITY,
  key           text        NOT NULL,
  -- Exactly the JSON value of the key (GAME_CONFIG_VALUE_SCHEMAS of @shivala/protocol).
  value         jsonb       NOT NULL,
  -- Instant from which a newly created round uses the value.
  valid_from    timestamptz NOT NULL,
  changed_by    text        NOT NULL,
  -- Instant of the announcement. Set by the database, never by the caller (D-055).
  created_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- TRUE for the very first row of a key: it is not a change and has no notice (D-055, rule 4).
  -- Set by the database, never by the caller.
  first_of_key  boolean     NOT NULL DEFAULT false,

  CONSTRAINT game_config_pkey PRIMARY KEY (id),
  -- D-055, rule 6.
  CONSTRAINT game_config_key_valid_from_key UNIQUE (key, valid_from),
  CONSTRAINT game_config_key_format CHECK (key ~ '^[a-z][A-Za-z0-9]{0,63}$'),
  CONSTRAINT game_config_value_not_null CHECK (jsonb_typeof(value) <> 'null'),
  CONSTRAINT game_config_changed_by_format CHECK (length(changed_by) BETWEEN 1 AND 128),
  CONSTRAINT game_config_valid_from_finite CHECK (isfinite(valid_from)),
  -- The two draw parameters are integers in the domain of the draw (D-040, D-041).
  CONSTRAINT game_config_house_edge_bps_domain CHECK (
    key <> 'houseEdgeBps' OR (jsonb_typeof(value) = 'number' AND value::text ~ '^[0-9]{1,4}$')
  ),
  CONSTRAINT game_config_max_multiplier_cents_domain CHECK (
    key <> 'maxMultiplierCents'
      OR (jsonb_typeof(value) = 'number' AND value::text ~ '^[1-9][0-9]{2,15}$'
          AND value::text::numeric BETWEEN 101 AND 9007199254740991)
  )
);

COMMENT ON TABLE game_config IS
  'Game parameters, one row per change (SPEC §7, D-015). Append-only. created_at and first_of_key are set by the database (D-055).';

-- One "first row" per key, whatever the isolation level of two concurrent inserts.
CREATE UNIQUE INDEX game_config_first_of_key_key ON game_config (key) WHERE first_of_key;
-- Latest valid value of a key (J2-M5).
CREATE INDEX game_config_key_valid_from_idx ON game_config (key, valid_from DESC);

-- The rule of D-055, alone and pure, so that its boundary can be tested exactly.
CREATE FUNCTION game_config_notice_satisfied(announced_at timestamptz, effective_at timestamptz) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT effective_at >= announced_at + interval '24 hours'
$$;

CREATE FUNCTION game_config_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- One insert at a time per key: "first of its key" cannot be claimed twice.
  PERFORM pg_advisory_xact_lock(hashtextextended('shivala.game_config:' || NEW.key, 0));
  NEW.created_at := clock_timestamp();
  NEW.first_of_key := NOT EXISTS (SELECT 1 FROM game_config WHERE key = NEW.key);
  IF NEW.key IN ('houseEdgeBps', 'maxMultiplierCents')
    AND NOT NEW.first_of_key
    AND NOT game_config_notice_satisfied(NEW.created_at, NEW.valid_from)
  THEN
    RAISE EXCEPTION 'game_config: a change of % takes effect at least 24 hours after its announcement (D-055)', NEW.key
      USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_draw_parameter_notice';
  END IF;
  RETURN NEW;
END
$$;

-- Runs when the transaction commits: the announcement must become visible right away.
CREATE FUNCTION game_config_check_prompt_commit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.key IN ('houseEdgeBps', 'maxMultiplierCents')
    AND NOT NEW.first_of_key
    AND clock_timestamp() > NEW.created_at + interval '5 seconds'
  THEN
    RAISE EXCEPTION 'game_config: the announcement of a change of % must be committed within 5 seconds (D-055)', NEW.key
      USING ERRCODE = 'check_violation', CONSTRAINT = 'game_config_draw_parameter_prompt_commit';
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER game_config_guard_insert BEFORE INSERT ON game_config FOR EACH ROW EXECUTE FUNCTION game_config_guard_insert();
CREATE CONSTRAINT TRIGGER game_config_prompt_commit AFTER INSERT ON game_config
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION game_config_check_prompt_commit();
CREATE TRIGGER game_config_append_only BEFORE UPDATE OR DELETE ON game_config FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER game_config_no_truncate BEFORE TRUNCATE ON game_config FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();

-- ---------------------------------------------------------------------------
-- audit_log
-- ---------------------------------------------------------------------------

CREATE TABLE audit_log (
  id          bigint      GENERATED ALWAYS AS IDENTITY,
  actor       text        NOT NULL,
  action      text        NOT NULL,
  payload     jsonb       NOT NULL,
  -- Set by the database, never by the caller.
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT audit_log_pkey PRIMARY KEY (id),
  CONSTRAINT audit_log_actor_format CHECK (length(actor) BETWEEN 1 AND 128),
  CONSTRAINT audit_log_action_format CHECK (action ~ '^[A-Za-z][A-Za-z0-9_.:-]{0,63}$'),
  CONSTRAINT audit_log_payload_is_object CHECK (jsonb_typeof(payload) = 'object')
);

COMMENT ON TABLE audit_log IS
  'Back-office actions, accesses to the seed chain, traced anomalies (SPEC §7). Append-only. Never a secret, a seed or a token in payload.';

CREATE INDEX audit_log_created_at_idx ON audit_log (created_at);
CREATE INDEX audit_log_action_idx ON audit_log (action, created_at);

CREATE FUNCTION audit_log_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER audit_log_guard_insert BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_guard_insert();
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
