-- 0006_create-engine-event-ledger.sql (task J2-M1)
--
-- What the bets service keeps of the engine events (D-058, D-059; ARCHITECTURE §8.9):
--   * engine_event_cursor: ONE row, the epoch and the `seq` of the last event applied;
--   * engine_events_applied: the memory of every position applied (`seq`, `event_id`, epoch),
--     with the whole event when it was an anomaly or a disputed gain (O-8, D-060, EC-43).
--
-- The two cannot drift apart: the cursor is advanced by the insertion of the applied event,
-- and by nothing else. Recording an applied event locks the cursor row (the lock shared by
-- the replicas, O-2), refuses any `seq` other than cursor + 1 (O-1, O-3, O-9) and any epoch
-- lower than the cursor's (D-059, E-5). The effect of the event on the bets belongs to the
-- same transaction (J2-M4): cursor and effect commit together or not at all.
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

CREATE TABLE engine_event_cursor (
  -- Always TRUE: the primary key allows one row only.
  singleton     boolean     NOT NULL DEFAULT true,
  -- Epoch of the last event applied; 0 when none (INITIAL_ENGINE_EVENT_CURSOR).
  engine_epoch  bigint      NOT NULL DEFAULT 0,
  -- `seq` of the last event applied; 0 when none.
  last_seq      bigint      NOT NULL DEFAULT 0,
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT engine_event_cursor_pkey PRIMARY KEY (singleton),
  CONSTRAINT engine_event_cursor_singleton CHECK (singleton),
  CONSTRAINT engine_event_cursor_engine_epoch_range CHECK (engine_epoch >= 0 AND engine_epoch <= 9007199254740991),
  CONSTRAINT engine_event_cursor_last_seq_range CHECK (last_seq >= 0 AND last_seq <= 9007199254740991)
);

COMMENT ON TABLE engine_event_cursor IS
  'Single row: epoch and seq of the last engine event applied (D-058). Advanced only by an insert into engine_events_applied.';

INSERT INTO engine_event_cursor (singleton, engine_epoch, last_seq) VALUES (true, 0, 0);

CREATE TABLE engine_events_applied (
  seq           bigint      NOT NULL,
  event_id      text        NOT NULL,
  engine_epoch  bigint      NOT NULL,
  event_type    text        NOT NULL,
  -- NULL for an event applied normally. Otherwise the alert it raised (OPERATIONAL_ALERTS):
  -- ENGINE_EVENT_ANOMALY (O-8) or ENGINE_DECISION_REJECTED (disputed gain, D-060).
  anomaly       text,
  -- The whole event, kept when `anomaly` is set; may be kept for any event.
  event         jsonb,
  applied_at    timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT engine_events_applied_pkey PRIMARY KEY (seq),
  CONSTRAINT engine_events_applied_seq_range CHECK (seq >= 1),
  CONSTRAINT engine_events_applied_engine_epoch_range CHECK (engine_epoch >= 1),
  CONSTRAINT engine_events_applied_event_id_format CHECK (length(event_id) BETWEEN 1 AND 256),
  CONSTRAINT engine_events_applied_event_type_format CHECK (event_type ~ '^engine\.[a-z_]{1,48}$'),
  CONSTRAINT engine_events_applied_anomaly_valid CHECK (anomaly IN ('ENGINE_EVENT_ANOMALY', 'ENGINE_DECISION_REJECTED')),
  -- An anomaly loses nothing (O-8): the event is kept in full.
  CONSTRAINT engine_events_applied_anomaly_keeps_event CHECK (anomaly IS NULL OR event IS NOT NULL),
  CONSTRAINT engine_events_applied_event_is_object CHECK (jsonb_typeof(event) = 'object')
);

COMMENT ON TABLE engine_events_applied IS
  'Append-only memory of the engine events applied, one row per seq (D-058, EC-43). Inserting a row advances engine_event_cursor.';

-- Anomalies and disputed gains, for the operator.
CREATE INDEX engine_events_applied_anomaly_idx ON engine_events_applied (seq) WHERE anomaly IS NOT NULL;

CREATE FUNCTION engine_events_applied_advance_cursor() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cursor_row engine_event_cursor%ROWTYPE;
BEGIN
  -- The lock shared by the replicas (O-2): held until the transaction of the effect ends.
  SELECT * INTO STRICT cursor_row FROM engine_event_cursor WHERE singleton FOR UPDATE;
  IF NEW.seq <> cursor_row.last_seq + 1 THEN
    RAISE EXCEPTION 'engine_events_applied: seq % is not the next event (cursor at %): events are applied in order, none skipped (D-058)',
      NEW.seq, cursor_row.last_seq
      USING ERRCODE = 'check_violation', CONSTRAINT = 'engine_events_applied_in_order';
  END IF;
  IF NEW.engine_epoch < cursor_row.engine_epoch THEN
    RAISE EXCEPTION 'engine_events_applied: epoch % is older than the cursor epoch %: stale engine (D-059)',
      NEW.engine_epoch, cursor_row.engine_epoch
      USING ERRCODE = 'check_violation', CONSTRAINT = 'engine_events_applied_epoch_not_stale';
  END IF;
  NEW.applied_at := clock_timestamp();
  UPDATE engine_event_cursor
    SET engine_epoch = NEW.engine_epoch, last_seq = NEW.seq, updated_at = NEW.applied_at
    WHERE singleton;
  RETURN NEW;
END
$$;

CREATE FUNCTION engine_event_cursor_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'engine_event_cursor has one row, advanced only by an insert into engine_events_applied (D-058)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER engine_events_applied_advance_cursor BEFORE INSERT ON engine_events_applied FOR EACH ROW EXECUTE FUNCTION engine_events_applied_advance_cursor();
CREATE TRIGGER engine_events_applied_append_only BEFORE UPDATE OR DELETE ON engine_events_applied FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER engine_events_applied_no_truncate BEFORE TRUNCATE ON engine_events_applied FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();

CREATE TRIGGER engine_event_cursor_guard BEFORE INSERT OR UPDATE ON engine_event_cursor FOR EACH ROW EXECUTE FUNCTION engine_event_cursor_guard();
CREATE TRIGGER engine_event_cursor_no_delete BEFORE DELETE ON engine_event_cursor FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER engine_event_cursor_no_truncate BEFORE TRUNCATE ON engine_event_cursor FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
