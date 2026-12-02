-- 0011 — The bets service may READ the ledger of the migrations (task J3-M1).
--
-- The process of the bets service verifies, before it serves, that the schema of the database
-- is the one of its code: every migration file applied, none modified, none missing. Outside
-- development it connects with a login that is a member of shivala_bets only (D-075), which
-- could not read the ledger: the service then failed to start for a permission, not for a
-- pending migration.
--
-- SELECT only. The ledger holds the name and the fingerprint of each migration file, which the
-- repository publishes: nothing secret. The service still cannot write it, nor apply a
-- migration: it owns nothing and may create nothing (D-075).

GRANT SELECT ON migrations TO shivala_bets;
