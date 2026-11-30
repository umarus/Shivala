-- 0008_engine-event-lookup-by-event-id.sql (task J2-M3)
--
-- The bets service answers `bet.cancel` from what the engine decided (ARCHITECTURE §8.3): the
-- cancellation is confirmed by the status of the bet, and its refusal by the applied event
-- `engine.cancel_refused` of that bet. Any replica must find that event by its `eventId`
-- (derived from the round and the bet, `deriveEventId`), without scanning a table that is
-- never purged (D-065).
--
-- Not unique: the database does not decide how many answers the engine gives (S-5 allows a
-- second refusal after a takeover); the service reads the most recent one.
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

CREATE INDEX engine_events_applied_event_id_idx ON engine_events_applied (event_id, seq DESC);
