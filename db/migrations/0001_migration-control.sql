-- 0001_migration-control.sql (task J1-M2)
--
-- Control migration: proves that the migration chain works end to end.
-- It creates no business table (those come with J2-M1).
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted.
-- A correction is always a new migration with the next number (see db/README.md).

-- Text columns (player ids, request ids, audit payloads) assume a UTF8 database.
DO $$
BEGIN
  IF current_setting('server_encoding') <> 'UTF8' THEN
    RAISE EXCEPTION 'A UTF8 database is required, found %', current_setting('server_encoding');
  END IF;
END
$$;

COMMENT ON TABLE migrations IS
  'Ledger of applied migrations, written by the migration tool only. Never edit by hand (db/README.md).';
