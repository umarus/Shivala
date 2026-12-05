-- 0014_config-change-requests-and-export-files.sql (tasks J6-M3, end, and J6-M4; 2026-12-05)
--
-- 1. game_config: the change request a row comes from (D-106, D-108). The back-office API has a
--    change validated by two people; the bets service inserts its rows under `shivala_config`
--    (`/ops/v2/config/apply`) and writes here who proposed it and who approved it, so that the
--    settings screen and the audit read them from the row itself. NULL for a row inserted by
--    hand or by a seed (as before). A change request is applied once per key: the unique index
--    makes a replayed application a no-op found by the service.
-- 2. export_files: the content of a generic CSV export (D-116, BACKOFFICE.md §5.3 C5), next to
--    its metadata (`exports`, 0013). Written once with its SHA-256, which the database checks;
--    never changed, never removed. `exports.storage_ref` is then `export_files`. The operator of
--    the export is repeated for the wall between operators (row-level security, D-105).
-- Nothing is rewritten: no existing row changes.

ALTER TABLE game_config ADD COLUMN change_request_id text;
ALTER TABLE game_config ADD COLUMN proposed_by text;
ALTER TABLE game_config ADD COLUMN approved_by text;
COMMENT ON COLUMN game_config.change_request_id IS 'Change request of the back-office the row applies (D-106, D-108); NULL for a row inserted by hand or by a seed.';
COMMENT ON COLUMN game_config.proposed_by IS 'Back-office user who proposed the change (opaque identifier). Set exactly when change_request_id is.';
COMMENT ON COLUMN game_config.approved_by IS 'Back-office user who approved the change, never its author (D-108). Set exactly when change_request_id is.';
ALTER TABLE game_config ADD CONSTRAINT game_config_change_request CHECK (
  (change_request_id IS NULL) = (proposed_by IS NULL) AND (change_request_id IS NULL) = (approved_by IS NULL)
  AND (change_request_id IS NULL OR change_request_id ~ '^[A-Za-z0-9_-]{1,64}$')
  AND (proposed_by IS NULL OR proposed_by ~ '^[A-Za-z0-9_-]{1,64}$')
  AND (approved_by IS NULL OR approved_by ~ '^[A-Za-z0-9_-]{1,64}$')
  AND (proposed_by IS NULL OR proposed_by <> approved_by)
);
CREATE UNIQUE INDEX game_config_change_request_key ON game_config (change_request_id, key) WHERE change_request_id IS NOT NULL;

CREATE TABLE export_files (
  export_id    text        NOT NULL,
  -- exports.operator_id, repeated for the row-level security; NULL for an export of the platform.
  operator_id  text,
  content      bytea       NOT NULL,
  sha256       text        NOT NULL,
  byte_length  integer     NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT export_files_pkey PRIMARY KEY (export_id),
  CONSTRAINT export_files_export_fkey FOREIGN KEY (export_id) REFERENCES exports (id),
  CONSTRAINT export_files_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT export_files_length CHECK (byte_length = octet_length(content)),
  CONSTRAINT export_files_sha256 CHECK (sha256 = encode(sha256(content), 'hex'))
);
COMMENT ON TABLE export_files IS 'Content of a generic CSV export (D-116), written once with its SHA-256 (checked by the database). Append-only.';

CREATE FUNCTION export_files_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  export_operator text;
BEGIN
  SELECT operator_id INTO export_operator FROM exports WHERE id = NEW.export_id;
  IF NEW.operator_id IS DISTINCT FROM export_operator THEN
    RAISE EXCEPTION 'export_files: the operator of a file is the operator of its export' USING ERRCODE = 'check_violation', CONSTRAINT = 'export_files_operator_of_export';
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER export_files_guard_insert BEFORE INSERT ON export_files FOR EACH ROW EXECUTE FUNCTION export_files_guard_insert();
CREATE TRIGGER export_files_append_only BEFORE UPDATE OR DELETE ON export_files FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER export_files_no_truncate BEFORE TRUNCATE ON export_files FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();

-- The bets service writes the files (J6-M4); the back-office API writes them too (exports in the
-- background, J6-Y2) and serves them; the reader of the states reads them.
GRANT SELECT, INSERT ON export_files TO shivala_bets, shivala_backoffice;
GRANT SELECT ON export_files TO shivala_readonly;

ALTER TABLE export_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY export_files_services ON export_files TO shivala_bets, shivala_config, shivala_readonly USING (true) WITH CHECK (true);
CREATE POLICY export_files_backoffice_read ON export_files FOR SELECT TO shivala_backoffice USING (shivala_scope_allows(operator_id) OR (operator_id IS NULL AND shivala_scope_is_platform()));
CREATE POLICY export_files_backoffice_insert ON export_files FOR INSERT TO shivala_backoffice WITH CHECK (shivala_scope_allows(operator_id) OR (operator_id IS NULL AND shivala_scope_is_platform()));
SELECT shivala_adopt_schema_objects();
