-- demo-operators.sql — the second DEMONSTRATION operator, `demo-eur` (task J6-M1, 2026-12-05).
--
-- DEMONSTRATION VALUES - NOT PRODUCT DECISIONS (D-038, D-098, D-114). The platform of
-- development plays two operators (BACKOFFICE.md §8.3): `demo-xof` (XOF, Jon Do), created by
-- migration 0012 because the rows written before J6 belong to it, and `demo-eur` (EUR, with
-- cents), created here. Its limits are those of TEST_OPERATOR_GAME_CONFIGS['demo-eur'] of
-- @shivala/protocol, in euro CENTS:
--
--   stake            0.10 to 150.00 EUR      (minBet 10, maxBet 15000)
--   payout           at most 7 500.00 EUR    (maxPayoutPerBet 750000)
--   round            at most 75 000.00 EUR   (maxRoundExposure 7500000)
--
-- Not a migration: applied by `npm run seed:demo-operators -w @shivala/db`, after `seed:demo`,
-- with the same refusal outside development and the simulated platform. Ordinary inserts: the
-- triggers apply. Idempotent: an operator or a key that exists is left alone.

INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status, demonstration)
SELECT 'demo-eur', 'Démonstration EUR', 'DEMONSTRATION - FICTITIOUS', 'FR', 'EUR', 'Europe/Paris', 'main', 'TEST', true
 WHERE NOT EXISTS (SELECT 1 FROM operators WHERE id = 'demo-eur');

INSERT INTO game_config (key, value, valid_from, changed_by, operator_id)
SELECT seed.key, seed.value::jsonb, now(), 'demo-seed: DEMONSTRATION VALUES - NOT PRODUCT DECISIONS (D-038, D-098)', 'demo-eur'
  FROM (VALUES
    ('currency',               '"EUR"'),
    ('creditAlertAfterMs',     '180000'),
    ('minBet',                 '10'),
    ('maxBet',                 '15000'),
    ('maxPayoutPerBet',        '750000'),
    ('maxRoundExposure',       '7500000'),
    ('requestsPerSecondLimit', '10')
  ) AS seed (key, value)
 WHERE NOT EXISTS (SELECT 1 FROM game_config existing WHERE existing.key = seed.key AND existing.operator_id = 'demo-eur');
