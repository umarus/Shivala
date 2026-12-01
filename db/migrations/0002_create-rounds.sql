-- 0002_create-rounds.sql (task J2-M1)
--
-- Table `rounds` (SPEC §7) and the per-round exposure counter (D-061).
--
-- What the table archives beyond the "main fields" of SPEC §7:
--   * the two draw parameters of THIS round (D-039): house_edge_bps, max_multiplier_cents;
--   * the full configuration the round runs with (engine.round_opened.config, D-030);
--   * the voiding marker, its reason and the state the round was voided in (D-037, D-056).
--
-- Units. Columns named by SPEC §7 keep their name: `crash_point` is an integer of hundredths
-- (2.37x -> 237), as every multiplier of the game (CONVENTIONS §4). New columns carry their unit.
--
-- Secrecy (SPEC §3). `seed` and `crash_point` are NULL until the crash or the voiding of the
-- round is recorded; a CHECK ties them to the state, another one proves the revealed seed
-- against the published fingerprint.
--
-- Shared helper functions of the schema are created here because this is the first table.
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

-- ---------------------------------------------------------------------------
-- Helpers shared by every table of the schema
-- ---------------------------------------------------------------------------

-- Rows are never deleted (SPEC §7, D-027).
CREATE FUNCTION shivala_refuse_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'rows of % are never deleted (SPEC §7, D-027)', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END
$$;

-- Append-only tables: neither UPDATE nor DELETE nor TRUNCATE.
CREATE FUNCTION shivala_refuse_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is refused (SPEC §7, D-027)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END
$$;

-- ---------------------------------------------------------------------------
-- rounds
-- ---------------------------------------------------------------------------

CREATE TABLE rounds (
  id                    text        NOT NULL,
  -- Rank of the seed in consumption order: strictly increasing, never reused (D-030).
  chain_index           bigint      NOT NULL,
  seed_hash             text        NOT NULL,
  -- Revealed by engine.round_crashed or engine.round_voided, never before.
  seed                  text,
  -- Hundredths. For a voided round: the crash point it would have had (D-056).
  crash_point           bigint,
  state                 text        NOT NULL DEFAULT 'BETTING',
  -- Draw parameters of this round, published before betting opens (D-039).
  house_edge_bps        integer     NOT NULL,
  max_multiplier_cents  bigint      NOT NULL,
  -- Configuration of the round as carried by engine.round_opened (D-030).
  config_version        bigint      NOT NULL,
  config                jsonb       NOT NULL,
  opened_at             timestamptz NOT NULL,
  -- Indicative wall-clock end of betting; the engine's monotonic clock decides (D-035).
  closes_at             timestamptz NOT NULL,
  started_at            timestamptz,
  crashed_at            timestamptz,
  -- Voided round (D-037): no fifth state, a marker. Public log: D-056.
  voided                boolean     NOT NULL DEFAULT false,
  void_reason           text,
  voided_in_state       text,
  voided_at             timestamptz,
  settled_at            timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT rounds_pkey PRIMARY KEY (id),
  CONSTRAINT rounds_chain_index_key UNIQUE (chain_index),
  CONSTRAINT rounds_seed_hash_key UNIQUE (seed_hash),
  CONSTRAINT rounds_id_format CHECK (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT rounds_chain_index_range CHECK (chain_index >= 0 AND chain_index <= 9007199254740991),
  CONSTRAINT rounds_seed_hash_format CHECK (seed_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT rounds_seed_format CHECK (seed ~ '^[0-9a-f]{64}$'),
  -- FAIRNESS §3: the fingerprint is the SHA-256 of the 32 bytes of the seed.
  CONSTRAINT rounds_seed_matches_hash CHECK (seed IS NULL OR encode(sha256(decode(seed, 'hex')), 'hex') = seed_hash),
  CONSTRAINT rounds_crash_point_range CHECK (crash_point >= 100 AND crash_point <= max_multiplier_cents),
  -- ROUND_STATES of @shivala/protocol.
  CONSTRAINT rounds_state_valid CHECK (state IN ('BETTING', 'RUNNING', 'CRASHED', 'SETTLED')),
  CONSTRAINT rounds_house_edge_bps_range CHECK (house_edge_bps >= 0 AND house_edge_bps <= 9999),
  CONSTRAINT rounds_max_multiplier_cents_range CHECK (max_multiplier_cents >= 101 AND max_multiplier_cents <= 9007199254740991),
  CONSTRAINT rounds_config_version_range CHECK (config_version >= 1),
  CONSTRAINT rounds_config_is_object CHECK (jsonb_typeof(config) = 'object'),
  -- The archived pair is the pair of the round's configuration: there is no other source (D-039).
  CONSTRAINT rounds_draw_parameters_match_config CHECK (
    config -> 'houseEdgeBps' = to_jsonb(house_edge_bps) AND config -> 'maxMultiplierCents' = to_jsonb(max_multiplier_cents)
  ),
  -- ROUND_VOID_REASONS and VOIDABLE_ROUND_STATES of @shivala/protocol.
  CONSTRAINT rounds_void_reason_valid CHECK (void_reason IN ('ENGINE_FAILOVER', 'ENGINE_ABORT')),
  CONSTRAINT rounds_voided_in_state_valid CHECK (voided_in_state IN ('BETTING', 'RUNNING')),
  CONSTRAINT rounds_void_fields_together CHECK (
    voided = (void_reason IS NOT NULL) AND voided = (voided_in_state IS NOT NULL) AND voided = (voided_at IS NOT NULL)
  ),
  -- A voided round never goes through CRASHED (D-037).
  CONSTRAINT rounds_voided_never_crashed CHECK (NOT voided OR state <> 'CRASHED'),
  -- The outcome is in the database exactly when it is public: after the crash, or after the voiding.
  CONSTRAINT rounds_outcome_secret_until_end CHECK (
    (seed IS NOT NULL) = (crash_point IS NOT NULL) AND (seed IS NOT NULL) = (voided OR state IN ('CRASHED', 'SETTLED'))
  ),
  CONSTRAINT rounds_started_at_matches_state CHECK (
    (started_at IS NOT NULL)
      = (state IN ('RUNNING', 'CRASHED') OR (state = 'SETTLED' AND voided_in_state IS DISTINCT FROM 'BETTING'))
  ),
  CONSTRAINT rounds_crashed_at_matches_state CHECK ((crashed_at IS NOT NULL) = (NOT voided AND state IN ('CRASHED', 'SETTLED'))),
  CONSTRAINT rounds_settled_at_matches_state CHECK ((settled_at IS NOT NULL) = (state = 'SETTLED'))
);

COMMENT ON TABLE rounds IS
  'One row per round (SPEC §7). seed and crash_point stay NULL until the crash or the voiding is recorded. Never deleted.';
COMMENT ON COLUMN rounds.crash_point IS 'Integer hundredths (2.37x -> 237). For a voided round: the crash point it would have had.';
COMMENT ON COLUMN rounds.house_edge_bps IS 'House edge of this round in basis points, as published in round.betting (D-039).';
COMMENT ON COLUMN rounds.max_multiplier_cents IS 'Maximum multiplier of this round in hundredths, as published in round.betting (D-039).';

-- recentRounds (D-047): latest rounds whose crash or voiding is recorded, most recent first.
-- A round without a revealed seed is not in this index and cannot come out of the query.
CREATE INDEX rounds_outcome_recorded_idx ON rounds (chain_index DESC) WHERE seed IS NOT NULL;

-- voidedRounds (D-056): pages of the public log, by decreasing chain index.
CREATE INDEX rounds_voided_idx ON rounds (chain_index DESC) WHERE voided;

-- Identity, draw parameters and revealed values never change; the state follows
-- ROUND_STATE_TRANSITIONS of @shivala/protocol and nothing else.
CREATE FUNCTION rounds_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.chain_index IS DISTINCT FROM OLD.chain_index
    OR NEW.seed_hash IS DISTINCT FROM OLD.seed_hash
    OR NEW.house_edge_bps IS DISTINCT FROM OLD.house_edge_bps
    OR NEW.max_multiplier_cents IS DISTINCT FROM OLD.max_multiplier_cents
    OR NEW.config_version IS DISTINCT FROM OLD.config_version
    OR NEW.config IS DISTINCT FROM OLD.config
    OR NEW.opened_at IS DISTINCT FROM OLD.opened_at
    OR NEW.closes_at IS DISTINCT FROM OLD.closes_at
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'rounds: identity, draw parameters and configuration of a round are immutable (D-027, D-039)'
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF (OLD.seed IS NOT NULL AND NEW.seed IS DISTINCT FROM OLD.seed)
    OR (OLD.crash_point IS NOT NULL AND NEW.crash_point IS DISTINCT FROM OLD.crash_point)
    OR (OLD.started_at IS NOT NULL AND NEW.started_at IS DISTINCT FROM OLD.started_at)
    OR (OLD.crashed_at IS NOT NULL AND NEW.crashed_at IS DISTINCT FROM OLD.crashed_at)
    OR (OLD.settled_at IS NOT NULL AND NEW.settled_at IS DISTINCT FROM OLD.settled_at)
    OR (OLD.voided AND (
      NOT NEW.voided
      OR NEW.void_reason IS DISTINCT FROM OLD.void_reason
      OR NEW.voided_in_state IS DISTINCT FROM OLD.voided_in_state
      OR NEW.voided_at IS DISTINCT FROM OLD.voided_at
    ))
  THEN
    RAISE EXCEPTION 'rounds: a recorded outcome (seed, crash point, dates, voiding) is never rewritten (D-027)'
      USING ERRCODE = 'restrict_violation';
  END IF;

  -- A round is voided from BETTING or RUNNING only, and is recorded as voided in the state it was in.
  IF NEW.voided AND NOT OLD.voided AND (OLD.state NOT IN ('BETTING', 'RUNNING') OR NEW.voided_in_state <> OLD.state) THEN
    RAISE EXCEPTION 'rounds: a round is voided from BETTING or RUNNING only, in its current state (D-037)'
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF NEW.state IS DISTINCT FROM OLD.state AND NOT (
    (OLD.state = 'BETTING' AND NEW.state = 'RUNNING' AND NOT NEW.voided)
    OR (OLD.state = 'RUNNING' AND NEW.state = 'CRASHED' AND NOT NEW.voided)
    OR (OLD.state = 'CRASHED' AND NEW.state = 'SETTLED')
    OR (OLD.state IN ('BETTING', 'RUNNING') AND NEW.state = 'SETTLED' AND NEW.voided)
  ) THEN
    RAISE EXCEPTION 'rounds: transition % -> % is not allowed (SPEC §3, D-037)', OLD.state, NEW.state
      USING ERRCODE = 'restrict_violation';
  END IF;

  RETURN NEW;
END
$$;

-- A round is created in BETTING, with nothing revealed.
CREATE FUNCTION rounds_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state <> 'BETTING' OR NEW.voided THEN
    RAISE EXCEPTION 'rounds: a round is created in BETTING, not voided (SPEC §3)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER rounds_guard_insert BEFORE INSERT ON rounds FOR EACH ROW EXECUTE FUNCTION rounds_guard_insert();
CREATE TRIGGER rounds_guard_update BEFORE UPDATE ON rounds FOR EACH ROW EXECUTE FUNCTION rounds_guard_update();
CREATE TRIGGER rounds_no_delete BEFORE DELETE ON rounds FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER rounds_no_truncate BEFORE TRUNCATE ON rounds FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();

-- ---------------------------------------------------------------------------
-- round_exposure: the one arbiter of the per-round cap (D-061)
-- ---------------------------------------------------------------------------
--
-- A dedicated table, so that placing bets never competes with the application of the engine
-- events on the row of `rounds`. One row per round, created with the round. The counter is
-- moved by the triggers of `bets` only (0003): +exposure when a bet is recorded, -exposure
-- when it becomes CANCELLED (D-054, rule 6), in the transaction of the bet. The cap is a CHECK:
-- two replicas cannot exceed it together, whatever the code that writes.

CREATE TABLE round_exposure (
  round_id      text    NOT NULL,
  -- maxRoundExposure of the round's configuration, in XOF. Copied at creation, immutable.
  max_exposure  bigint  NOT NULL,
  -- Sum of the exposures (D-031) of the bets of the round that are not CANCELLED, in XOF.
  exposure      bigint  NOT NULL DEFAULT 0,

  CONSTRAINT round_exposure_pkey PRIMARY KEY (round_id),
  CONSTRAINT round_exposure_round_fkey FOREIGN KEY (round_id) REFERENCES rounds (id),
  CONSTRAINT round_exposure_max_positive CHECK (max_exposure > 0 AND max_exposure <= 9007199254740991),
  CONSTRAINT round_exposure_not_negative CHECK (exposure >= 0),
  -- The service maps a violation of this constraint to ROUND_EXPOSURE_EXCEEDED.
  CONSTRAINT round_exposure_within_cap CHECK (exposure <= max_exposure)
);

COMMENT ON TABLE round_exposure IS
  'Exposure counter of a round (D-061). Moved by the triggers of bets only; the cap is the CHECK round_exposure_within_cap.';

CREATE FUNCTION rounds_create_exposure() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cap jsonb := NEW.config -> 'maxRoundExposure';
BEGIN
  IF cap IS NULL OR jsonb_typeof(cap) <> 'number' OR cap::text !~ '^[1-9][0-9]{0,15}$' THEN
    RAISE EXCEPTION 'rounds: config.maxRoundExposure must be a positive integer of XOF (D-061)'
      USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO round_exposure (round_id, max_exposure) VALUES (NEW.id, cap::text::bigint);
  RETURN NULL;
END
$$;

CREATE TRIGGER rounds_create_exposure AFTER INSERT ON rounds FOR EACH ROW EXECUTE FUNCTION rounds_create_exposure();

-- The counter moves through the triggers of `bets` only; the cap and the round never change.
CREATE FUNCTION round_exposure_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'round_exposure is maintained by the triggers of rounds and bets only (D-061)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.round_id IS DISTINCT FROM OLD.round_id OR NEW.max_exposure IS DISTINCT FROM OLD.max_exposure) THEN
    RAISE EXCEPTION 'round_exposure: the round and its cap are immutable (D-061)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER round_exposure_guard BEFORE INSERT OR UPDATE ON round_exposure FOR EACH ROW EXECUTE FUNCTION round_exposure_guard();
CREATE TRIGGER round_exposure_no_delete BEFORE DELETE ON round_exposure FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER round_exposure_no_truncate BEFORE TRUNCATE ON round_exposure FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
