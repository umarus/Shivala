-- dev-game-config.sql — development data set for `game_config` (task J2-M1).
--
-- TEST VALUES - FICTITIOUS. These are the values of TEST_GAME_CONFIG (@shivala/protocol) and
-- of docs/GAME-RULES.md §5.1 and §5.2. The limits (minBet, maxBet, maxPayoutPerBet,
-- maxMultiplierCents, maxRoundExposure, requestsPerSecondLimit) are NOT product decisions
-- (D-038): they exist to exercise the code and must never reach a real environment.
--
-- Not a migration: applied by `npm run seed:dev -w @shivala/db` only, which refuses to run
-- when NODE_ENV is "production". Idempotent: a key that already has a row is left alone.

INSERT INTO game_config (key, value, valid_from, changed_by)
SELECT seed.key, seed.value::jsonb, now(), 'dev-seed: TEST VALUES - FICTITIOUS (D-038)'
  FROM (VALUES
    ('bettingDurationMs',      '6000'),
    ('crashedDurationMs',      '3000'),
    ('growthRatePerMs',        '0.00006'),
    ('houseEdgeBps',           '300'),
    ('slotsPerPlayer',         '2'),
    ('syncIntervalMs',         '1000'),
    ('currency',               '"XOF"'),
    ('engineFailoverMaxMs',    '10000'),
    ('betIntakeGuardMs',       '200'),
    ('creditAlertAfterMs',     '180000'),
    ('minBet',                 '100'),
    ('maxBet',                 '100000'),
    ('maxPayoutPerBet',        '5000000'),
    ('maxMultiplierCents',     '100000'),
    ('maxRoundExposure',       '50000000'),
    ('requestsPerSecondLimit', '10')
  ) AS seed (key, value)
 WHERE NOT EXISTS (SELECT 1 FROM game_config existing WHERE existing.key = seed.key);
