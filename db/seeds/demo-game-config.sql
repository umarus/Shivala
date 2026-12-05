-- demo-game-config.sql — DEMONSTRATION configuration of `game_config` (task J3-M1, 2026-12-02).
--
-- DEMONSTRATION VALUES - NOT PRODUCT DECISIONS. The product has not decided the limits of the
-- game (D-038: minBet, maxBet, maxPayoutPerBet, maxMultiplierCents, maxRoundExposure,
-- requestsPerSecondLimit). These values exist so that the demonstration player "Jon Do"
-- (sim-jon-do, 5 000 000 XOF of play money, simulated Bet360: D-096 to D-098) can play in
-- development. They must never reach a real environment.
--
--   stake            100 to 100 000 XOF, two slots per player
--   payout           at most 5 000 000 XOF per bet; multiplier capped at 1 000.00x
--   round            at most 50 000 000 XOF of exposure
--   rhythm           6 s of betting, 3 s of pause after the crash; 2.00x after about 11.6 s
--   house edge       3 % (300 basis points)
--
-- They are, on purpose, the values of TEST_GAME_CONFIG (@shivala/protocol), which every test
-- of the engine and of the bets service runs with.
--
-- Not a migration: applied by `npm run seed:demo -w @shivala/db` only, which refuses to run
-- unless NODE_ENV is "development" or "test" AND BET360_INTEGRATION_MODE is "simulated".
-- An ordinary INSERT: the triggers of game_config apply, no role and no notice is bypassed
-- (the first row of a key is not a change). Idempotent: a key that has a row is left alone.
-- Since J6-M1 (0012) a row without scope takes the scope of its key: the room `main` for the
-- nine room keys, the operator `demo-xof` for the seven operator keys.

INSERT INTO game_config (key, value, valid_from, changed_by)
SELECT seed.key, seed.value::jsonb, now(), 'demo-seed: DEMONSTRATION VALUES - NOT PRODUCT DECISIONS (D-038, D-098)'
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
 WHERE NOT EXISTS (SELECT 1 FROM game_config existing WHERE existing.key = seed.key
                     AND (existing.room_id = 'main' OR existing.operator_id = 'demo-xof'));
