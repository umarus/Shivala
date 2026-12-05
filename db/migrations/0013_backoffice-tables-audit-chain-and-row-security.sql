-- 0013_backoffice-tables-audit-chain-and-row-security.sql (task J6-M1, part 2 of 2)
--
-- What the back-office stores, and the wall between operators (BACKOFFICE.md §10.2 points 1,
-- 6 to 11; D-105, D-107, D-108, D-109, D-110, D-115, D-117), added WITHOUT editing an applied
-- migration (db/README.md):
--
--   * per operator: allowed ranges and platform fee (append-only, dated), wallet (URL per
--     environment) and key REFERENCES (identifier, vault reference, short fingerprint: never a
--     secret; two valid keys at most per use; a fingerprint is never shared between keys);
--   * game state (pause of a room, suspension of an operator), player blocks, case notes:
--     append-only, the current state derived;
--   * change requests at two people and their decision: the database refuses that the author
--     approves or refuses their own request, and any decision after 72 hours but the expiry;
--   * back-office users, roles with their scope, backup codes (hashed), sessions (hashed), the
--     second-factor secret ENCRYPTED (ciphertext and key reference only); at least two
--     platform super-administrators once there are two;
--   * `audit_log` enriched (operator, user and scope, object, before and after, reason,
--     request, address) and CHAINED: each line carries the SHA-256 of the previous one,
--     computed by the database; `audit_log_verify_chain` says where the chain breaks;
--   * consolidation rates (append-only, dated, decimal TEXT, never read by a money rule),
--     closed accounting days and their adjustments, monthly statements, exports;
--   * the role `shivala_backoffice` and ROW-LEVEL SECURITY: under that role, a transaction sees
--     the rows of the operators named by `SET LOCAL shivala.scope_operator_ids` only — a
--     comma-separated list of operator identifiers, or `*` for the platform; unset or
--     malformed: nothing. The services keep seeing every row.
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

-- ---------------------------------------------------------------------------
-- Scope of the back-office transaction (D-105)
-- ---------------------------------------------------------------------------

-- The text of `shivala.scope_operator_ids`, or NULL when it is unset or malformed.
CREATE FUNCTION shivala_scope_setting() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT s FROM (SELECT current_setting('shivala.scope_operator_ids', true) AS s) AS setting
   WHERE s = '*' OR s ~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?(,[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?){0,63}$'
$$;

-- TRUE when the transaction acts for the platform (every operator).
CREATE FUNCTION shivala_scope_is_platform() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT coalesce(shivala_scope_setting() = '*', false) $$;

-- TRUE when the rows of `p_operator_id` are in the scope. A row of no operator (platform data)
-- is in the scope of the platform only.
CREATE FUNCTION shivala_scope_allows(p_operator_id text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN shivala_scope_setting() IS NULL THEN false
    WHEN shivala_scope_setting() = '*' THEN true
    WHEN p_operator_id IS NULL THEN false
    ELSE p_operator_id = ANY (string_to_array(shivala_scope_setting(), ','))
  END
$$;

-- The currency of a row is the currency of its operator: filled when absent, refused when it differs.
CREATE FUNCTION shivala_fill_operator_currency() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  operator_currency text;
BEGIN
  SELECT currency INTO operator_currency FROM operators WHERE id = NEW.operator_id;
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key refuses the row
  END IF;
  IF NEW.currency IS NULL THEN
    NEW.currency := operator_currency;
  ELSIF NEW.currency <> operator_currency THEN
    RAISE EXCEPTION '%: a row is in the currency of its operator (%), not % (D-114)', TG_TABLE_NAME, operator_currency, NEW.currency
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_currency_of_operator';
  END IF;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- Operators: allowed ranges, platform fee, wallet, keys
-- ---------------------------------------------------------------------------

-- Allowed range of each operator key, set by the platform (BACKOFFICE.md §5.2). Latest row wins.
CREATE TABLE operator_allowed_ranges (
  id                 bigint      GENERATED ALWAYS AS IDENTITY,
  operator_id        text        NOT NULL,
  -- operatorAllowedRangesSchema of @shivala/protocol: {key: {min, max}} for the six ranged keys.
  ranges             jsonb       NOT NULL,
  change_request_id  text,
  recorded_by        text        NOT NULL,
  recorded_at        timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT operator_allowed_ranges_pkey PRIMARY KEY (id),
  CONSTRAINT operator_allowed_ranges_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT operator_allowed_ranges_is_object CHECK (jsonb_typeof(ranges) = 'object'),
  CONSTRAINT operator_allowed_ranges_keys CHECK (
    ranges ?& ARRAY['creditAlertAfterMs', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'requestsPerSecondLimit']
    AND ranges - ARRAY['creditAlertAfterMs', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'requestsPerSecondLimit'] = '{}'::jsonb
  ),
  CONSTRAINT operator_allowed_ranges_recorded_by_format CHECK (length(recorded_by) BETWEEN 1 AND 128)
);
CREATE INDEX operator_allowed_ranges_operator_idx ON operator_allowed_ranges (operator_id, id DESC);

-- Platform fee of an operator (D-117), from a month on. Latest row for a month wins.
CREATE TABLE operator_fee_rates (
  id                 bigint      GENERATED ALWAYS AS IDENTITY,
  operator_id        text        NOT NULL,
  -- First month the rate applies to, YYYY-MM.
  from_month         text        NOT NULL,
  fee_rate_bps       integer     NOT NULL,
  change_request_id  text,
  recorded_by        text        NOT NULL,
  recorded_at        timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT operator_fee_rates_pkey PRIMARY KEY (id),
  CONSTRAINT operator_fee_rates_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT operator_fee_rates_from_month_format CHECK (from_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  CONSTRAINT operator_fee_rates_range CHECK (fee_rate_bps BETWEEN 0 AND 10000),
  CONSTRAINT operator_fee_rates_recorded_by_format CHECK (length(recorded_by) BETWEEN 1 AND 128)
);
CREATE INDEX operator_fee_rates_operator_idx ON operator_fee_rates (operator_id, from_month, id DESC);

-- The wallet of an operator, per environment (BACKOFFICE.md §5.5 E2). Never a secret.
CREATE TABLE operator_wallets (
  operator_id         text        NOT NULL,
  environment         text        NOT NULL,
  base_url            text        NOT NULL,
  last_test_at        timestamptz,
  last_test_ok        boolean,
  updated_at          timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT operator_wallets_pkey PRIMARY KEY (operator_id, environment),
  CONSTRAINT operator_wallets_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT operator_wallets_environment_valid CHECK (environment IN ('TEST', 'PRODUCTION')),
  CONSTRAINT operator_wallets_base_url_format CHECK (length(base_url) <= 2048 AND base_url ~ '^https://[\x21-\x7E]+$'),
  CONSTRAINT operator_wallets_last_test_together CHECK ((last_test_at IS NULL) = (last_test_ok IS NULL))
);

-- Key REFERENCES of an operator (D-093, WALLET-API.md §7.6): WALLET signs our calls to its
-- wallet, LAUNCHER checks its calls to our launcher. The secret lives in the vault; here are
-- its identifier, the reference in the vault and a short fingerprint (16 hex), never the secret.
CREATE TABLE operator_keys (
  key_id       text        NOT NULL,
  operator_id  text        NOT NULL,
  environment  text        NOT NULL,
  purpose      text        NOT NULL,
  secret_ref   text        NOT NULL,
  fingerprint  text        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at   timestamptz,

  CONSTRAINT operator_keys_pkey PRIMARY KEY (key_id),
  CONSTRAINT operator_keys_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT operator_keys_key_id_format CHECK (key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT operator_keys_environment_valid CHECK (environment IN ('TEST', 'PRODUCTION')),
  CONSTRAINT operator_keys_purpose_valid CHECK (purpose IN ('WALLET', 'LAUNCHER')),
  -- A reference (scheme:path), not a value: a secret has no business here.
  CONSTRAINT operator_keys_secret_ref_format CHECK (length(secret_ref) <= 288 AND secret_ref ~ '^[a-z][a-z0-9+.-]{0,31}:[\x21-\x7E]+$'),
  CONSTRAINT operator_keys_fingerprint_format CHECK (fingerprint ~ '^[0-9a-f]{16}$'),
  -- No two keys share a secret, in no operator (refuse to start: J6-M2).
  CONSTRAINT operator_keys_fingerprint_key UNIQUE (fingerprint),
  CONSTRAINT operator_keys_revoked_after_creation CHECK (revoked_at >= created_at)
);

CREATE FUNCTION operator_keys_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.key_id IS DISTINCT FROM OLD.key_id OR NEW.operator_id IS DISTINCT FROM OLD.operator_id
      OR NEW.environment IS DISTINCT FROM OLD.environment OR NEW.purpose IS DISTINCT FROM OLD.purpose
      OR NEW.secret_ref IS DISTINCT FROM OLD.secret_ref OR NEW.fingerprint IS DISTINCT FROM OLD.fingerprint
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at)
    THEN
      RAISE EXCEPTION 'operator_keys: a key is immutable; it is only revoked, once' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  NEW.created_at := clock_timestamp();
  NEW.revoked_at := NULL;
  PERFORM pg_advisory_xact_lock(hashtextextended('shivala.operator_keys:' || NEW.operator_id || ':' || NEW.environment || ':' || NEW.purpose, 0));
  IF (SELECT count(*) FROM operator_keys
       WHERE operator_id = NEW.operator_id AND environment = NEW.environment AND purpose = NEW.purpose AND revoked_at IS NULL) >= 2 THEN
    RAISE EXCEPTION 'operator_keys: two valid keys at most per operator, environment and use (rotation, WALLET-API.md §7.6)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'operator_keys_two_valid_at_most';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER operator_keys_guard BEFORE INSERT OR UPDATE ON operator_keys FOR EACH ROW EXECUTE FUNCTION operator_keys_guard();

-- ---------------------------------------------------------------------------
-- Game state, player blocks, case notes (D-107; BACKOFFICE.md §5.1 A4, §5.4 D3 D6)
-- ---------------------------------------------------------------------------

-- Pause and resumption of a room, suspension and resumption of an operator: append-only, the
-- current state is the latest event. The engine receives the pause by its durable command (J6-K1).
CREATE TABLE game_state_events (
  id          bigint      GENERATED ALWAYS AS IDENTITY,
  room_id     text,
  operator_id text,
  event       text        NOT NULL,
  reason      text        NOT NULL,
  user_id     text        NOT NULL,
  request_id  text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT game_state_events_pkey PRIMARY KEY (id),
  CONSTRAINT game_state_events_request_id_key UNIQUE (request_id),
  CONSTRAINT game_state_events_room_fkey FOREIGN KEY (room_id) REFERENCES rooms (id),
  CONSTRAINT game_state_events_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT game_state_events_event_valid CHECK (event IN ('ROOM_PAUSED', 'ROOM_RESUMED', 'OPERATOR_SUSPENDED', 'OPERATOR_RESUMED')),
  CONSTRAINT game_state_events_scope CHECK (
    (event IN ('ROOM_PAUSED', 'ROOM_RESUMED') AND room_id IS NOT NULL AND operator_id IS NULL)
    OR (event IN ('OPERATOR_SUSPENDED', 'OPERATOR_RESUMED') AND operator_id IS NOT NULL AND room_id IS NULL)
  ),
  CONSTRAINT game_state_events_reason_format CHECK (length(reason) BETWEEN 1 AND 500 AND reason = btrim(reason)),
  CONSTRAINT game_state_events_user_id_format CHECK (user_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT game_state_events_request_id_format CHECK (request_id ~ '^[A-Za-z0-9_-]{1,64}$')
);
CREATE INDEX game_state_events_operator_idx ON game_state_events (operator_id, id DESC) WHERE operator_id IS NOT NULL;
CREATE INDEX game_state_events_room_idx ON game_state_events (room_id, id DESC) WHERE room_id IS NOT NULL;

-- A state alternates: no suspension of a suspended operator, no resumption of an active one.
CREATE FUNCTION game_state_events_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  previous text;
BEGIN
  NEW.created_at := clock_timestamp();
  PERFORM pg_advisory_xact_lock(hashtextextended('shivala.game_state:' || coalesce('room/' || NEW.room_id, 'operator/' || NEW.operator_id), 0));
  SELECT event INTO previous FROM game_state_events
   WHERE room_id IS NOT DISTINCT FROM NEW.room_id AND operator_id IS NOT DISTINCT FROM NEW.operator_id
   ORDER BY id DESC LIMIT 1;
  IF (NEW.event IN ('ROOM_PAUSED', 'OPERATOR_SUSPENDED') AND previous IN ('ROOM_PAUSED', 'OPERATOR_SUSPENDED'))
    OR (NEW.event IN ('ROOM_RESUMED', 'OPERATOR_RESUMED') AND (previous IS NULL OR previous IN ('ROOM_RESUMED', 'OPERATOR_RESUMED')))
  THEN
    RAISE EXCEPTION 'game_state_events: % does not follow % (D-107)', NEW.event, coalesce(previous, 'the initial state')
      USING ERRCODE = 'check_violation', CONSTRAINT = 'game_state_events_alternate';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER game_state_events_guard_insert BEFORE INSERT ON game_state_events FOR EACH ROW EXECUTE FUNCTION game_state_events_guard_insert();

-- Current play state of each operator (OPERATOR_PLAY_STATES): ACTIVE unless its latest event suspends it.
CREATE VIEW operator_play_states WITH (security_barrier = true, security_invoker = true) AS
  SELECT o.id AS operator_id,
         CASE WHEN e.event = 'OPERATOR_SUSPENDED' THEN 'SUSPENDED' ELSE 'ACTIVE' END AS state,
         coalesce(e.created_at, o.created_at) AS since,
         e.user_id AS changed_by,
         e.reason
    FROM operators o
    LEFT JOIN LATERAL (
      SELECT g.event, g.created_at, g.user_id, g.reason FROM game_state_events g WHERE g.operator_id = o.id ORDER BY g.id DESC LIMIT 1
    ) e ON true;

-- Blocks of a player in this game (D-107; PLAYER_EXCLUDED): append-only, alternating. An
-- unblock names the approved change request (two people, D-108).
CREATE TABLE player_blocks (
  id                 bigint      GENERATED ALWAYS AS IDENTITY,
  operator_id        text        NOT NULL,
  player_id          text        NOT NULL,
  blocked            boolean     NOT NULL,
  reason             text        NOT NULL,
  user_id            text        NOT NULL,
  change_request_id  text,
  request_id         text        NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT player_blocks_pkey PRIMARY KEY (id),
  CONSTRAINT player_blocks_request_id_key UNIQUE (request_id),
  CONSTRAINT player_blocks_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT player_blocks_player_id_format CHECK (player_id ~ '^[\x21-\x7E]{1,128}$'),
  CONSTRAINT player_blocks_reason_format CHECK (length(reason) BETWEEN 1 AND 500 AND reason = btrim(reason)),
  CONSTRAINT player_blocks_user_id_format CHECK (user_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT player_blocks_request_id_format CHECK (request_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT player_blocks_unblock_by_request CHECK (blocked OR change_request_id IS NOT NULL)
);
CREATE INDEX player_blocks_player_idx ON player_blocks (operator_id, player_id, id DESC);

CREATE FUNCTION player_blocks_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  currently boolean;
BEGIN
  NEW.created_at := clock_timestamp();
  PERFORM pg_advisory_xact_lock(hashtextextended('shivala.player_blocks:' || NEW.operator_id || '/' || NEW.player_id, 0));
  SELECT blocked INTO currently FROM player_blocks WHERE operator_id = NEW.operator_id AND player_id = NEW.player_id ORDER BY id DESC LIMIT 1;
  IF NEW.blocked = coalesce(currently, false) THEN
    RAISE EXCEPTION 'player_blocks: the player is already %', CASE WHEN NEW.blocked THEN 'blocked' ELSE 'unblocked' END
      USING ERRCODE = 'check_violation', CONSTRAINT = 'player_blocks_alternate';
  END IF;
  IF NOT NEW.blocked AND NOT EXISTS (
    SELECT 1 FROM change_request_decisions d JOIN change_requests r ON r.id = d.change_request_id
     WHERE d.change_request_id = NEW.change_request_id AND d.decision = 'APPROVED' AND r.kind = 'PLAYER_UNBLOCK'
       AND r.operator_id = NEW.operator_id AND r.payload -> 'player' ->> 'playerId' = NEW.player_id)
  THEN
    RAISE EXCEPTION 'player_blocks: an unblock needs the approved request PLAYER_UNBLOCK of this player (D-108)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'player_blocks_unblock_approved';
  END IF;
  RETURN NEW;
END
$$;

CREATE VIEW player_block_states WITH (security_barrier = true, security_invoker = true) AS
  SELECT DISTINCT ON (operator_id, player_id) operator_id, player_id, blocked, created_at AS since, user_id AS changed_by, reason
    FROM player_blocks
   ORDER BY operator_id, player_id, id DESC;

-- Case notes (D6): short, signed, dated, append-only. No personal data (the screen says so).
CREATE TABLE player_notes (
  id          bigint      GENERATED ALWAYS AS IDENTITY,
  operator_id text        NOT NULL,
  player_id   text        NOT NULL,
  text        text        NOT NULL,
  user_id     text        NOT NULL,
  request_id  text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT player_notes_pkey PRIMARY KEY (id),
  CONSTRAINT player_notes_request_id_key UNIQUE (request_id),
  CONSTRAINT player_notes_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT player_notes_player_id_format CHECK (player_id ~ '^[\x21-\x7E]{1,128}$'),
  CONSTRAINT player_notes_text_format CHECK (length(text) BETWEEN 1 AND 500),
  CONSTRAINT player_notes_user_id_format CHECK (user_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT player_notes_request_id_format CHECK (request_id ~ '^[A-Za-z0-9_-]{1,64}$')
);
CREATE INDEX player_notes_player_idx ON player_notes (operator_id, player_id, id DESC);

-- Instants of the database, whatever the caller sends.
CREATE FUNCTION shivala_stamp_created_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE FUNCTION shivala_stamp_recorded_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE FUNCTION shivala_stamp_closed_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.closed_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE FUNCTION shivala_stamp_issued_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.issued_at := clock_timestamp();
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- Change requests at two people (D-108, BACKOFFICE.md §4.3)
-- ---------------------------------------------------------------------------

CREATE TABLE change_requests (
  -- changeRequestId of @shivala/protocol/backoffice: the requestId of the proposal.
  id           text        NOT NULL,
  -- Operator concerned; NULL for a request of the platform (room setting, rate, operator creation).
  operator_id  text,
  -- `kind` of changeRequestPayloadSchema.
  kind         text        NOT NULL,
  payload      jsonb       NOT NULL,
  reason       text        NOT NULL,
  proposed_by  text        NOT NULL,
  proposed_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- CHANGE_REQUEST_TTL_MS: 72 hours after the proposal.
  expires_at   timestamptz NOT NULL,

  CONSTRAINT change_requests_pkey PRIMARY KEY (id),
  CONSTRAINT change_requests_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT change_requests_id_format CHECK (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT change_requests_kind_valid CHECK (kind IN (
    'SETTING', 'ALLOWED_RANGES', 'PLAYER_UNBLOCK', 'FX_RATE', 'PLATFORM_FEE', 'OPERATOR_CREATION', 'OPERATOR_STATUS',
    'OPERATOR_WALLET', 'KEY_ROTATION', 'ROLE_ASSIGNMENT', 'ROLE_REMOVAL', 'SECOND_FACTOR_RESET')),
  CONSTRAINT change_requests_payload_kind CHECK (jsonb_typeof(payload) = 'object' AND payload ->> 'kind' = kind),
  CONSTRAINT change_requests_reason_format CHECK (length(reason) BETWEEN 1 AND 500 AND reason = btrim(reason)),
  CONSTRAINT change_requests_proposed_by_format CHECK (proposed_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT change_requests_ttl CHECK (expires_at = proposed_at + interval '72 hours')
);
CREATE INDEX change_requests_operator_idx ON change_requests (operator_id, proposed_at DESC);

CREATE FUNCTION change_requests_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.proposed_at := date_trunc('milliseconds', clock_timestamp());
  NEW.expires_at := NEW.proposed_at + interval '72 hours';
  RETURN NEW;
END
$$;

-- One decision per request, append-only. The database refuses what it can check alone.
CREATE TABLE change_request_decisions (
  change_request_id  text        NOT NULL,
  decision           text        NOT NULL,
  -- NULL for an expiry (decided by nobody).
  decided_by         text,
  refusal_reason     text,
  request_id         text,
  decided_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- For an approved setting: the instants the database recorded in game_config.
  announced_at       timestamptz,
  effective_at       timestamptz,

  CONSTRAINT change_request_decisions_pkey PRIMARY KEY (change_request_id),
  CONSTRAINT change_request_decisions_request_fkey FOREIGN KEY (change_request_id) REFERENCES change_requests (id),
  CONSTRAINT change_request_decisions_request_id_key UNIQUE (request_id),
  CONSTRAINT change_request_decisions_decision_valid CHECK (decision IN ('APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED')),
  CONSTRAINT change_request_decisions_decided_by CHECK ((decision = 'EXPIRED') = (decided_by IS NULL)),
  CONSTRAINT change_request_decisions_decided_by_format CHECK (decided_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT change_request_decisions_refusal_reason CHECK (
    (decision = 'REJECTED') = (refusal_reason IS NOT NULL) AND length(refusal_reason) BETWEEN 1 AND 500),
  CONSTRAINT change_request_decisions_request_id_format CHECK (request_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT change_request_decisions_instants CHECK ((announced_at IS NULL) = (effective_at IS NULL) AND (decision = 'APPROVED' OR announced_at IS NULL))
);

CREATE FUNCTION change_request_decisions_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  request change_requests%ROWTYPE;
BEGIN
  NEW.decided_at := date_trunc('milliseconds', clock_timestamp());
  SELECT * INTO request FROM change_requests WHERE id = NEW.change_request_id;
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key refuses the row
  END IF;
  IF NEW.decision IN ('APPROVED', 'REJECTED') AND NEW.decided_by = request.proposed_by THEN
    RAISE EXCEPTION 'change_request_decisions: nobody approves or refuses their own request (D-108)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'change_request_decisions_four_eyes';
  END IF;
  IF NEW.decision = 'WITHDRAWN' AND NEW.decided_by <> request.proposed_by THEN
    RAISE EXCEPTION 'change_request_decisions: a request is withdrawn by its author only (D-108)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'change_request_decisions_withdrawn_by_author';
  END IF;
  IF (NEW.decision = 'EXPIRED') <> (NEW.decided_at >= request.expires_at) THEN
    RAISE EXCEPTION 'change_request_decisions: a request is decided within 72 hours, and expires after (D-108)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'change_request_decisions_within_ttl';
  END IF;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- Back-office users, roles, backup codes, sessions (D-108, D-110)
-- ---------------------------------------------------------------------------

CREATE TABLE backoffice_users (
  id                          text        NOT NULL,
  email                       text        NOT NULL,
  display_name                text        NOT NULL,
  -- The operator the user belongs to; NULL: the platform (D-117, Q-34).
  operator_id                 text,
  -- scrypt of node:crypto, encoded by the API ($scrypt$...). Never the password.
  password_hash               text        NOT NULL,
  -- TOTP secret ENCRYPTED by the API (nonce, ciphertext, tag) and the reference of its key in
  -- the vault. Never the secret in clear.
  totp_secret_ciphertext      bytea,
  totp_secret_key_ref         text,
  second_factor_enrolled_at   timestamptz,
  disabled_at                 timestamptz,
  failed_login_count          integer     NOT NULL DEFAULT 0,
  locked_until                timestamptz,
  last_login_at               timestamptz,
  created_by                  text        NOT NULL,
  created_at                  timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT backoffice_users_pkey PRIMARY KEY (id),
  CONSTRAINT backoffice_users_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT backoffice_users_id_format CHECK (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT backoffice_users_email_format CHECK (length(email) <= 254 AND email ~ '^[^@\s]+@[^@\s]+$' AND email = lower(email)),
  CONSTRAINT backoffice_users_display_name_format CHECK (length(display_name) BETWEEN 1 AND 80),
  CONSTRAINT backoffice_users_password_hash_format CHECK (length(password_hash) BETWEEN 24 AND 520 AND password_hash ~ '^\$scrypt\$[\x21-\x7E]+$'),
  CONSTRAINT backoffice_users_totp_ciphertext CHECK (
    (totp_secret_ciphertext IS NULL) = (totp_secret_key_ref IS NULL) AND octet_length(totp_secret_ciphertext) BETWEEN 32 AND 512),
  CONSTRAINT backoffice_users_totp_key_ref_format CHECK (length(totp_secret_key_ref) <= 288 AND totp_secret_key_ref ~ '^[a-z][a-z0-9+.-]{0,31}:[\x21-\x7E]+$'),
  CONSTRAINT backoffice_users_enrolled_with_secret CHECK (second_factor_enrolled_at IS NULL OR totp_secret_ciphertext IS NOT NULL),
  CONSTRAINT backoffice_users_failed_login_count_range CHECK (failed_login_count >= 0),
  CONSTRAINT backoffice_users_created_by_format CHECK (length(created_by) BETWEEN 1 AND 128)
);
CREATE UNIQUE INDEX backoffice_users_email_key ON backoffice_users (email);

CREATE FUNCTION backoffice_users_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := clock_timestamp();
    NEW.disabled_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.operator_id IS DISTINCT FROM OLD.operator_id OR NEW.email IS DISTINCT FROM OLD.email
    OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR (OLD.disabled_at IS NOT NULL AND NEW.disabled_at IS DISTINCT FROM OLD.disabled_at)
  THEN
    RAISE EXCEPTION 'backoffice_users: identity, address and owner of an account never change; a disabled account stays disabled (D-108)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TABLE backoffice_role_assignments (
  id                 bigint      GENERATED ALWAYS AS IDENTITY,
  user_id            text        NOT NULL,
  -- BACKOFFICE_ROLES of @shivala/protocol/backoffice.
  role               text        NOT NULL,
  -- Scope: NULL for the platform, else the operator (always the one the user belongs to).
  operator_id        text,
  exports_allowed    boolean     NOT NULL DEFAULT false,
  granted_by         text        NOT NULL,
  change_request_id  text,
  granted_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at         timestamptz,
  revoked_by         text,

  CONSTRAINT backoffice_role_assignments_pkey PRIMARY KEY (id),
  CONSTRAINT backoffice_role_assignments_user_fkey FOREIGN KEY (user_id) REFERENCES backoffice_users (id),
  CONSTRAINT backoffice_role_assignments_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT backoffice_role_assignments_role_valid CHECK (role IN ('PLATFORM_SUPER_ADMIN', 'OPERATOR_ADMIN', 'RISK', 'FINANCE', 'CUSTOMER_SERVICE', 'READ_ONLY')),
  -- ROLE_SCOPE_KINDS.
  CONSTRAINT backoffice_role_assignments_scope CHECK (
    (role = 'PLATFORM_SUPER_ADMIN' AND operator_id IS NULL) OR (role = 'OPERATOR_ADMIN' AND operator_id IS NOT NULL)
    OR role IN ('RISK', 'FINANCE', 'CUSTOMER_SERVICE', 'READ_ONLY')),
  CONSTRAINT backoffice_role_assignments_exports CHECK (role = 'READ_ONLY' OR NOT exports_allowed),
  CONSTRAINT backoffice_role_assignments_revoked_together CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
-- A role once per user at a time.
CREATE UNIQUE INDEX backoffice_role_assignments_active_key ON backoffice_role_assignments (user_id, role) WHERE revoked_at IS NULL;

CREATE FUNCTION backoffice_role_assignments_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  user_operator text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT operator_id INTO user_operator FROM backoffice_users WHERE id = NEW.user_id;
    IF FOUND AND NEW.operator_id IS DISTINCT FROM user_operator THEN
      RAISE EXCEPTION 'backoffice_role_assignments: every role of a user has the scope the user belongs to (D-108)'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'backoffice_role_assignments_scope_of_user';
    END IF;
    NEW.granted_at := clock_timestamp();
    NEW.revoked_at := NULL;
    NEW.revoked_by := NULL;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.role IS DISTINCT FROM OLD.role
    OR NEW.operator_id IS DISTINCT FROM OLD.operator_id OR NEW.exports_allowed IS DISTINCT FROM OLD.exports_allowed
    OR NEW.granted_by IS DISTINCT FROM OLD.granted_by OR NEW.change_request_id IS DISTINCT FROM OLD.change_request_id
    OR NEW.granted_at IS DISTINCT FROM OLD.granted_at
    OR (OLD.revoked_at IS NOT NULL AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by))
  THEN
    RAISE EXCEPTION 'backoffice_role_assignments: an assignment is only revoked, once' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    NEW.revoked_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;

-- MIN_PLATFORM_SUPER_ADMINS (D-117): removing a super-administrator (revoking the role,
-- disabling the account) never leaves fewer than two active ones. Checked at commit.
CREATE FUNCTION backoffice_check_super_admins() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT count(*) FROM backoffice_role_assignments a JOIN backoffice_users u ON u.id = a.user_id
       WHERE a.role = 'PLATFORM_SUPER_ADMIN' AND a.revoked_at IS NULL AND u.disabled_at IS NULL) < 2 THEN
    RAISE EXCEPTION 'backoffice: at least two active platform super-administrators remain (D-117)'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'backoffice_platform_super_admins_minimum';
  END IF;
  RETURN NULL;
END
$$;

CREATE TABLE backoffice_backup_codes (
  user_id    text        NOT NULL,
  -- SHA-256 (hex) of a backup code: never the code.
  code_hash  text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  used_at    timestamptz,

  CONSTRAINT backoffice_backup_codes_pkey PRIMARY KEY (user_id, code_hash),
  CONSTRAINT backoffice_backup_codes_user_fkey FOREIGN KEY (user_id) REFERENCES backoffice_users (id),
  CONSTRAINT backoffice_backup_codes_code_hash_format CHECK (code_hash ~ '^[0-9a-f]{64}$')
);

CREATE FUNCTION backoffice_backup_codes_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := clock_timestamp();
    NEW.used_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.code_hash IS DISTINCT FROM OLD.code_hash OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR OLD.used_at IS NOT NULL
  THEN
    RAISE EXCEPTION 'backoffice_backup_codes: a backup code is used once' USING ERRCODE = 'restrict_violation';
  END IF;
  NEW.used_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TABLE backoffice_sessions (
  -- SHA-256 (hex) of the 256-bit session value of the cookie: never the value.
  session_hash        text        NOT NULL,
  user_id             text        NOT NULL,
  -- SHA-256 (hex) of the anti-forgery token.
  csrf_hash           text        NOT NULL,
  client_address      text,
  created_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- 10 hours at most (BACKOFFICE.md §7.2).
  expires_at          timestamptz NOT NULL,
  second_factor_at    timestamptz,
  reauthenticated_at  timestamptz,
  ended_at            timestamptz,

  CONSTRAINT backoffice_sessions_pkey PRIMARY KEY (session_hash),
  CONSTRAINT backoffice_sessions_user_fkey FOREIGN KEY (user_id) REFERENCES backoffice_users (id),
  CONSTRAINT backoffice_sessions_hash_format CHECK (session_hash ~ '^[0-9a-f]{64}$' AND csrf_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT backoffice_sessions_client_address_format CHECK (length(client_address) <= 45),
  CONSTRAINT backoffice_sessions_lifetime CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 hours')
);
CREATE INDEX backoffice_sessions_user_idx ON backoffice_sessions (user_id);

CREATE FUNCTION backoffice_sessions_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := clock_timestamp();
    NEW.last_seen_at := NEW.created_at;
    NEW.ended_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.session_hash IS DISTINCT FROM OLD.session_hash OR NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.csrf_hash IS DISTINCT FROM OLD.csrf_hash OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.expires_at > OLD.expires_at OR OLD.ended_at IS NOT NULL
  THEN
    RAISE EXCEPTION 'backoffice_sessions: a session is never extended beyond its end, nor reopened' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

-- What the API reads to authenticate (BACKOFFICE.md §7.2), before any scope is known. The
-- password hash and the encrypted second factor are readable through these functions only.
CREATE FUNCTION backoffice_user_credentials(p_email text)
RETURNS TABLE (user_id text, operator_id text, password_hash text, totp_secret_ciphertext bytea, totp_secret_key_ref text,
               second_factor_enrolled boolean, disabled boolean, failed_login_count integer, locked_until timestamptz)
LANGUAGE sql STABLE AS $$
  SELECT id, operator_id, password_hash, totp_secret_ciphertext, totp_secret_key_ref,
         second_factor_enrolled_at IS NOT NULL, disabled_at IS NOT NULL, failed_login_count, locked_until
    FROM backoffice_users WHERE email = lower(p_email)
$$;

CREATE FUNCTION backoffice_user_credentials_by_id(p_user_id text)
RETURNS TABLE (user_id text, operator_id text, password_hash text, totp_secret_ciphertext bytea, totp_secret_key_ref text,
               second_factor_enrolled boolean, disabled boolean, failed_login_count integer, locked_until timestamptz)
LANGUAGE sql STABLE AS $$
  SELECT id, operator_id, password_hash, totp_secret_ciphertext, totp_secret_key_ref,
         second_factor_enrolled_at IS NOT NULL, disabled_at IS NOT NULL, failed_login_count, locked_until
    FROM backoffice_users WHERE id = p_user_id
$$;

-- ---------------------------------------------------------------------------
-- audit_log: enriched and chained (D-108, BACKOFFICE.md §4.4)
-- ---------------------------------------------------------------------------

ALTER TABLE audit_log ADD COLUMN sequence bigint;
ALTER TABLE audit_log ADD COLUMN previous_hash text;
ALTER TABLE audit_log ADD COLUMN hash text;
ALTER TABLE audit_log ADD COLUMN user_id text;
ALTER TABLE audit_log ADD COLUMN user_scope text;
ALTER TABLE audit_log ADD COLUMN user_scope_operator_id text;
ALTER TABLE audit_log ADD COLUMN object_type text;
ALTER TABLE audit_log ADD COLUMN object_id text;
ALTER TABLE audit_log ADD COLUMN before_value text;
ALTER TABLE audit_log ADD COLUMN after_value text;
ALTER TABLE audit_log ADD COLUMN reason text;
ALTER TABLE audit_log ADD COLUMN request_id text;
ALTER TABLE audit_log ADD COLUMN client_address text;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_user_id_format CHECK (user_id ~ '^[A-Za-z0-9_-]{1,64}$');
ALTER TABLE audit_log ADD CONSTRAINT audit_log_user_scope CHECK (
  (user_scope IS NULL AND user_scope_operator_id IS NULL AND user_id IS NULL)
  OR (user_scope = 'PLATFORM' AND user_scope_operator_id IS NULL)
  OR (user_scope = 'OPERATOR' AND user_scope_operator_id IS NOT NULL));
ALTER TABLE audit_log ADD CONSTRAINT audit_log_object_type_format CHECK (object_type ~ '^[a-z][a-z_]{0,40}$');
ALTER TABLE audit_log ADD CONSTRAINT audit_log_object_id_format CHECK (length(object_id) BETWEEN 1 AND 160);
ALTER TABLE audit_log ADD CONSTRAINT audit_log_before_after_format CHECK (length(before_value) <= 4096 AND length(after_value) <= 4096);
ALTER TABLE audit_log ADD CONSTRAINT audit_log_reason_format CHECK (length(reason) BETWEEN 1 AND 500);
ALTER TABLE audit_log ADD CONSTRAINT audit_log_request_id_format CHECK (request_id ~ '^[A-Za-z0-9_-]{1,64}$');
ALTER TABLE audit_log ADD CONSTRAINT audit_log_client_address_format CHECK (length(client_address) <= 45);
COMMENT ON COLUMN audit_log.hash IS
  'SHA-256 (hex) of the line, chained to previous_hash (D-108): audit_log_line_hash(). Computed by the database.';

-- The head of the chain: one row, moved by the insertion trigger of audit_log only. Its row lock
-- serialises the writers of the installation, whatever their isolation level (a writer that
-- cannot see the latest head fails with a serialisation error instead of forking the chain).
CREATE TABLE audit_log_head (
  singleton      boolean NOT NULL DEFAULT true,
  last_sequence  bigint  NOT NULL,
  last_hash      text    NOT NULL,

  CONSTRAINT audit_log_head_pkey PRIMARY KEY (singleton),
  CONSTRAINT audit_log_head_singleton CHECK (singleton),
  CONSTRAINT audit_log_head_hash_format CHECK (last_hash ~ '^[0-9a-f]{64}$')
);

CREATE FUNCTION audit_log_head_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'audit_log_head is moved by the trigger of audit_log only (D-108)' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

-- The hash of one line: SHA-256 (hex) of the previous hash and of every field, each written as
-- `<length in characters>:<text>` or `-` when NULL, separated by `|`. `created_at` is written
-- in integer microseconds since the epoch, `payload` as PostgreSQL writes a jsonb.
CREATE FUNCTION audit_log_line_hash(
  p_previous_hash text, p_sequence bigint, p_created_at timestamptz, p_actor text, p_action text, p_payload jsonb,
  p_operator_id text, p_user_id text, p_user_scope text, p_user_scope_operator_id text, p_object_type text, p_object_id text,
  p_before_value text, p_after_value text, p_reason text, p_request_id text, p_client_address text
) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(array_to_string(ARRAY(
    SELECT CASE WHEN f IS NULL THEN '-' ELSE length(f)::text || ':' || f END
      FROM unnest(ARRAY[
        p_previous_hash, p_sequence::text, (extract(epoch FROM p_created_at) * 1000000)::bigint::text, p_actor, p_action, p_payload::text,
        p_operator_id, p_user_id, p_user_scope, p_user_scope_operator_id, p_object_type, p_object_id,
        p_before_value, p_after_value, p_reason, p_request_id, p_client_address
      ]) WITH ORDINALITY AS fields (f, n)
     ORDER BY n), '|'), 'UTF8')), 'hex')
$$;

-- Existing lines: chained in the order they were written. The genesis is AUDIT_CHAIN_GENESIS.
ALTER TABLE audit_log DISABLE TRIGGER audit_log_append_only;
DO $$
DECLARE
  line record;
  previous text := repeat('0', 64);
  position bigint := 0;
  line_hash text;
BEGIN
  FOR line IN SELECT * FROM audit_log ORDER BY id LOOP
    position := position + 1;
    line_hash := audit_log_line_hash(previous, position, line.created_at, line.actor, line.action, line.payload,
      NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
    UPDATE audit_log SET sequence = position, previous_hash = previous, hash = line_hash WHERE id = line.id;
    previous := line_hash;
  END LOOP;
  INSERT INTO audit_log_head (singleton, last_sequence, last_hash) VALUES (true, position, previous);
END
$$;
ALTER TABLE audit_log ENABLE TRIGGER audit_log_append_only;

ALTER TABLE audit_log ALTER COLUMN sequence SET NOT NULL;
ALTER TABLE audit_log ALTER COLUMN previous_hash SET NOT NULL;
ALTER TABLE audit_log ALTER COLUMN hash SET NOT NULL;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_sequence_key UNIQUE (sequence);
-- No fork: a hash is the previous of one line at most.
ALTER TABLE audit_log ADD CONSTRAINT audit_log_previous_hash_key UNIQUE (previous_hash);
ALTER TABLE audit_log ADD CONSTRAINT audit_log_sequence_range CHECK (sequence >= 1);
ALTER TABLE audit_log ADD CONSTRAINT audit_log_hash_format CHECK (previous_hash ~ '^[0-9a-f]{64}$' AND hash ~ '^[0-9a-f]{64}$');
CREATE INDEX audit_log_operator_idx ON audit_log (operator_id, sequence) WHERE operator_id IS NOT NULL;

CREATE TRIGGER audit_log_head_guard BEFORE INSERT OR UPDATE ON audit_log_head FOR EACH ROW EXECUTE FUNCTION audit_log_head_guard();
CREATE TRIGGER audit_log_head_no_delete BEFORE DELETE ON audit_log_head FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER audit_log_head_no_truncate BEFORE TRUNCATE ON audit_log_head FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();

-- The instant, the place in the chain and the hash are the database's, whatever the caller sends.
CREATE OR REPLACE FUNCTION audit_log_guard_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  head_sequence bigint;
  head_hash text;
BEGIN
  UPDATE audit_log_head SET last_sequence = last_sequence + 1 WHERE singleton
    RETURNING last_sequence, last_hash INTO head_sequence, head_hash;
  NEW.created_at := clock_timestamp();
  NEW.sequence := head_sequence;
  NEW.previous_hash := head_hash;
  NEW.hash := audit_log_line_hash(NEW.previous_hash, NEW.sequence, NEW.created_at, NEW.actor, NEW.action, NEW.payload,
    NEW.operator_id, NEW.user_id, NEW.user_scope, NEW.user_scope_operator_id, NEW.object_type, NEW.object_id,
    NEW.before_value, NEW.after_value, NEW.reason, NEW.request_id, NEW.client_address);
  UPDATE audit_log_head SET last_hash = NEW.hash WHERE singleton;
  RETURN NEW;
END
$$;

-- auditChainCheckSchema of @shivala/protocol/backoffice: recomputes every line of the range
-- and its link to the previous one; reports the first sequence where the chain breaks (a line
-- modified, removed or inserted out of turn). Sees every line whatever the scope of the
-- caller, and returns nothing of their content.
CREATE FUNCTION audit_log_verify_chain(p_from bigint, p_to bigint)
RETURNS TABLE (from_sequence bigint, to_sequence bigint, intact boolean, first_broken_sequence bigint)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  line audit_log%ROWTYPE;
  last_written bigint;
  expected_sequence bigint;
  expected_previous text;
  upper_bound bigint;
BEGIN
  SELECT last_sequence INTO last_written FROM audit_log_head;
  from_sequence := greatest(p_from, 1);
  upper_bound := least(p_to, last_written);
  to_sequence := upper_bound;
  intact := true;
  first_broken_sequence := NULL;
  IF from_sequence > upper_bound THEN
    RETURN NEXT;
    RETURN;
  END IF;
  IF from_sequence = 1 THEN
    expected_previous := repeat('0', 64);
  ELSE
    SELECT hash INTO expected_previous FROM audit_log WHERE sequence = from_sequence - 1;
  END IF;
  expected_sequence := from_sequence;
  FOR line IN SELECT * FROM audit_log WHERE sequence BETWEEN from_sequence AND upper_bound ORDER BY sequence LOOP
    IF line.sequence <> expected_sequence
      OR line.previous_hash IS DISTINCT FROM expected_previous
      OR line.hash IS DISTINCT FROM audit_log_line_hash(line.previous_hash, line.sequence, line.created_at, line.actor, line.action, line.payload,
           line.operator_id, line.user_id, line.user_scope, line.user_scope_operator_id, line.object_type, line.object_id,
           line.before_value, line.after_value, line.reason, line.request_id, line.client_address)
    THEN
      intact := false;
      first_broken_sequence := least(line.sequence, expected_sequence);
      RETURN NEXT;
      RETURN;
    END IF;
    expected_previous := line.hash;
    expected_sequence := expected_sequence + 1;
  END LOOP;
  IF expected_sequence <= upper_bound THEN
    intact := false;
    first_broken_sequence := expected_sequence;
  END IF;
  RETURN NEXT;
END
$$;

-- ---------------------------------------------------------------------------
-- Finance (D-109, D-115, D-117): rates, closed days, adjustments, statements, exports
-- ---------------------------------------------------------------------------

-- Indicative consolidation rates (D-115): decimal TEXT, dated, append-only; a later row for the
-- same pair and date corrects an earlier one. NEVER read by a money rule.
CREATE TABLE fx_rates (
  id                 bigint      GENERATED ALWAYS AS IDENTITY,
  from_currency      text        NOT NULL,
  to_currency        text        NOT NULL,
  -- FX_RATE_PATTERN of @shivala/protocol/backoffice: at most 9 decimals, positive.
  rate               text        NOT NULL,
  effective_date     date        NOT NULL,
  change_request_id  text,
  recorded_by        text        NOT NULL,
  recorded_at        timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT fx_rates_pkey PRIMARY KEY (id),
  CONSTRAINT fx_rates_currencies CHECK (from_currency IN ('XOF', 'EUR', 'USD') AND to_currency IN ('XOF', 'EUR', 'USD') AND from_currency <> to_currency),
  CONSTRAINT fx_rates_rate_format CHECK (rate ~ '^(0|[1-9][0-9]{0,11})(\.[0-9]{1,9})?$' AND rate !~ '^0(\.0+)?$'),
  CONSTRAINT fx_rates_recorded_by_format CHECK (length(recorded_by) BETWEEN 1 AND 128)
);
CREATE INDEX fx_rates_pair_idx ON fx_rates (from_currency, to_currency, effective_date DESC, id DESC);

-- A closed accounting day of an operator (BACKOFFICE.md §6.6): figures written once, never
-- rewritten; minor units of the operator's currency.
CREATE TABLE accounting_days (
  operator_id       text        NOT NULL,
  day               date        NOT NULL,
  time_zone         text        NOT NULL,
  currency          text        NOT NULL,
  turnover          bigint      NOT NULL,
  payouts           bigint      NOT NULL,
  ggr               bigint      NOT NULL,
  refunds           bigint      NOT NULL,
  bet_count         bigint      NOT NULL,
  round_count       bigint      NOT NULL,
  active_players    bigint      NOT NULL,
  close_fingerprint text        NOT NULL,
  audit_chain_head  text        NOT NULL,
  closed_at         timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT accounting_days_pkey PRIMARY KEY (operator_id, day),
  CONSTRAINT accounting_days_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT accounting_days_currency_valid CHECK (currency IN ('XOF', 'EUR', 'USD')),
  CONSTRAINT accounting_days_amounts CHECK (turnover >= 0 AND payouts >= 0 AND refunds >= 0 AND bet_count >= 0 AND round_count >= 0 AND active_players >= 0),
  CONSTRAINT accounting_days_ggr CHECK (ggr = turnover - payouts),
  CONSTRAINT accounting_days_fingerprints CHECK (close_fingerprint ~ '^[0-9a-f]{64}$' AND audit_chain_head ~ '^[0-9a-f]{64}$')
);

-- A correction of a closed day: dated, attached to the day, never a rewrite (§6.6).
CREATE TABLE accounting_day_adjustments (
  id                 bigint      GENERATED ALWAYS AS IDENTITY,
  operator_id        text        NOT NULL,
  day                date        NOT NULL,
  currency           text        NOT NULL,
  ggr_delta          bigint      NOT NULL,
  reason             text        NOT NULL,
  change_request_id  text,
  recorded_by        text        NOT NULL,
  recorded_at        timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT accounting_day_adjustments_pkey PRIMARY KEY (id),
  CONSTRAINT accounting_day_adjustments_day_fkey FOREIGN KEY (operator_id, day) REFERENCES accounting_days (operator_id, day),
  CONSTRAINT accounting_day_adjustments_currency_valid CHECK (currency IN ('XOF', 'EUR', 'USD')),
  CONSTRAINT accounting_day_adjustments_delta CHECK (ggr_delta <> 0),
  CONSTRAINT accounting_day_adjustments_reason_format CHECK (length(reason) BETWEEN 1 AND 500),
  CONSTRAINT accounting_day_adjustments_recorded_by_format CHECK (length(recorded_by) BETWEEN 1 AND 128)
);

-- Monthly statement of an operator (D-117, §6.7), in its currency. The database refuses any
-- other arithmetic than the contract's (monthlyStatementSchema).
CREATE TABLE monthly_statements (
  operator_id       text        NOT NULL,
  month             text        NOT NULL,
  currency          text        NOT NULL,
  ggr               bigint      NOT NULL,
  carried_loss_in   bigint      NOT NULL,
  net               bigint      NOT NULL,
  base              bigint      NOT NULL,
  carried_loss_out  bigint      NOT NULL,
  fee_rate_bps      integer     NOT NULL,
  platform_share    bigint      NOT NULL,
  fingerprint       text        NOT NULL,
  issued_at         timestamptz NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT monthly_statements_pkey PRIMARY KEY (operator_id, month),
  CONSTRAINT monthly_statements_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT monthly_statements_month_format CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  CONSTRAINT monthly_statements_currency_valid CHECK (currency IN ('XOF', 'EUR', 'USD')),
  CONSTRAINT monthly_statements_carried_loss_in CHECK (carried_loss_in >= 0),
  CONSTRAINT monthly_statements_net CHECK (net = ggr - carried_loss_in),
  CONSTRAINT monthly_statements_base CHECK (base = greatest(net, 0)),
  CONSTRAINT monthly_statements_carried_loss_out CHECK (carried_loss_out = greatest(-net, 0)),
  CONSTRAINT monthly_statements_fee_rate_bps CHECK (fee_rate_bps BETWEEN 0 AND 10000),
  -- Exact: the product is formed in numeric, never in a float, and floored.
  CONSTRAINT monthly_statements_platform_share CHECK (platform_share = floor(base::numeric * fee_rate_bps / 10000)),
  CONSTRAINT monthly_statements_fingerprint_format CHECK (fingerprint ~ '^[0-9a-f]{64}$')
);

-- Generic CSV exports (D-116): metadata and fingerprint; the file lives elsewhere.
CREATE TABLE exports (
  id               text        NOT NULL,
  -- NULL: an export of the platform (consolidated, several operators).
  operator_id      text,
  kind             text        NOT NULL,
  parameters       jsonb       NOT NULL,
  state            text        NOT NULL DEFAULT 'PENDING',
  requested_by     text        NOT NULL,
  requested_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  sha256           text,
  storage_ref      text,
  ready_at         timestamptz,
  link_expires_at  timestamptz,
  failure_code     text,

  CONSTRAINT exports_pkey PRIMARY KEY (id),
  CONSTRAINT exports_operator_fkey FOREIGN KEY (operator_id) REFERENCES operators (id),
  CONSTRAINT exports_id_format CHECK (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT exports_kind_valid CHECK (kind IN ('DAYS', 'BET_DETAILS', 'MONTHLY_STATEMENTS', 'CONSOLIDATED')),
  CONSTRAINT exports_consolidated_is_platform CHECK (kind <> 'CONSOLIDATED' OR operator_id IS NULL),
  CONSTRAINT exports_parameters_is_object CHECK (jsonb_typeof(parameters) = 'object'),
  CONSTRAINT exports_state_valid CHECK (state IN ('PENDING', 'READY', 'FAILED', 'EXPIRED')),
  CONSTRAINT exports_requested_by_format CHECK (requested_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT exports_ready_fields CHECK (
    (state IN ('READY', 'EXPIRED')) = (sha256 IS NOT NULL) AND (sha256 IS NULL) = (storage_ref IS NULL)
    AND (sha256 IS NULL) = (ready_at IS NULL) AND (sha256 IS NULL) = (link_expires_at IS NULL)),
  CONSTRAINT exports_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT exports_link_ttl CHECK (link_expires_at = ready_at + interval '24 hours'),
  CONSTRAINT exports_failure CHECK ((state = 'FAILED') = (failure_code IS NOT NULL))
);

CREATE FUNCTION exports_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'PENDING' THEN
      RAISE EXCEPTION 'exports: an export is created PENDING' USING ERRCODE = 'restrict_violation';
    END IF;
    NEW.requested_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.operator_id IS DISTINCT FROM OLD.operator_id OR NEW.kind IS DISTINCT FROM OLD.kind
    OR NEW.parameters IS DISTINCT FROM OLD.parameters OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
    OR NEW.requested_at IS DISTINCT FROM OLD.requested_at
    OR (OLD.sha256 IS NOT NULL AND (NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.storage_ref IS DISTINCT FROM OLD.storage_ref
        OR NEW.ready_at IS DISTINCT FROM OLD.ready_at OR NEW.link_expires_at IS DISTINCT FROM OLD.link_expires_at))
  THEN
    RAISE EXCEPTION 'exports: an export and its fingerprint never change' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.state IS DISTINCT FROM OLD.state AND NOT (
    (OLD.state = 'PENDING' AND NEW.state IN ('READY', 'FAILED')) OR (OLD.state = 'READY' AND NEW.state = 'EXPIRED')
  ) THEN
    RAISE EXCEPTION 'exports: state % -> % is not allowed', OLD.state, NEW.state USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- Triggers of the new tables
-- ---------------------------------------------------------------------------

-- Append-only: neither UPDATE nor DELETE nor TRUNCATE.
CREATE TRIGGER operator_allowed_ranges_append_only BEFORE UPDATE OR DELETE ON operator_allowed_ranges FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER operator_allowed_ranges_no_truncate BEFORE TRUNCATE ON operator_allowed_ranges FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER operator_fee_rates_append_only BEFORE UPDATE OR DELETE ON operator_fee_rates FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER operator_fee_rates_no_truncate BEFORE TRUNCATE ON operator_fee_rates FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER game_state_events_append_only BEFORE UPDATE OR DELETE ON game_state_events FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER game_state_events_no_truncate BEFORE TRUNCATE ON game_state_events FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER player_blocks_append_only BEFORE UPDATE OR DELETE ON player_blocks FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER player_blocks_no_truncate BEFORE TRUNCATE ON player_blocks FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER player_notes_append_only BEFORE UPDATE OR DELETE ON player_notes FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER player_notes_no_truncate BEFORE TRUNCATE ON player_notes FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER change_requests_append_only BEFORE UPDATE OR DELETE ON change_requests FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER change_requests_no_truncate BEFORE TRUNCATE ON change_requests FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER change_request_decisions_append_only BEFORE UPDATE OR DELETE ON change_request_decisions FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER change_request_decisions_no_truncate BEFORE TRUNCATE ON change_request_decisions FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER fx_rates_append_only BEFORE UPDATE OR DELETE ON fx_rates FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER fx_rates_no_truncate BEFORE TRUNCATE ON fx_rates FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER accounting_days_append_only BEFORE UPDATE OR DELETE ON accounting_days FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER accounting_days_no_truncate BEFORE TRUNCATE ON accounting_days FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER accounting_day_adjustments_append_only BEFORE UPDATE OR DELETE ON accounting_day_adjustments FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER accounting_day_adjustments_no_truncate BEFORE TRUNCATE ON accounting_day_adjustments FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER monthly_statements_append_only BEFORE UPDATE OR DELETE ON monthly_statements FOR EACH ROW EXECUTE FUNCTION shivala_refuse_change();
CREATE TRIGGER monthly_statements_no_truncate BEFORE TRUNCATE ON monthly_statements FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_change();
-- Never deleted.
CREATE TRIGGER operator_wallets_no_delete BEFORE DELETE ON operator_wallets FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER operator_wallets_no_truncate BEFORE TRUNCATE ON operator_wallets FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER operator_keys_no_delete BEFORE DELETE ON operator_keys FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER operator_keys_no_truncate BEFORE TRUNCATE ON operator_keys FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER backoffice_users_no_delete BEFORE DELETE ON backoffice_users FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER backoffice_users_no_truncate BEFORE TRUNCATE ON backoffice_users FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER backoffice_role_assignments_no_delete BEFORE DELETE ON backoffice_role_assignments FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER backoffice_role_assignments_no_truncate BEFORE TRUNCATE ON backoffice_role_assignments FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER backoffice_backup_codes_no_delete BEFORE DELETE ON backoffice_backup_codes FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER backoffice_backup_codes_no_truncate BEFORE TRUNCATE ON backoffice_backup_codes FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER backoffice_sessions_no_delete BEFORE DELETE ON backoffice_sessions FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER backoffice_sessions_no_truncate BEFORE TRUNCATE ON backoffice_sessions FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER exports_no_delete BEFORE DELETE ON exports FOR EACH ROW EXECUTE FUNCTION shivala_refuse_delete();
CREATE TRIGGER exports_no_truncate BEFORE TRUNCATE ON exports FOR EACH STATEMENT EXECUTE FUNCTION shivala_refuse_delete();
-- The currency of the operator; the instants of the database.
CREATE TRIGGER accounting_days_currency_of_operator BEFORE INSERT ON accounting_days FOR EACH ROW EXECUTE FUNCTION shivala_fill_operator_currency();
CREATE TRIGGER accounting_day_adjustments_currency_of_operator BEFORE INSERT ON accounting_day_adjustments FOR EACH ROW EXECUTE FUNCTION shivala_fill_operator_currency();
CREATE TRIGGER monthly_statements_currency_of_operator BEFORE INSERT ON monthly_statements FOR EACH ROW EXECUTE FUNCTION shivala_fill_operator_currency();
CREATE TRIGGER operator_fee_rates_stamp BEFORE INSERT ON operator_fee_rates FOR EACH ROW EXECUTE FUNCTION shivala_stamp_recorded_at();
CREATE TRIGGER fx_rates_stamp BEFORE INSERT ON fx_rates FOR EACH ROW EXECUTE FUNCTION shivala_stamp_recorded_at();
CREATE TRIGGER accounting_day_adjustments_stamp BEFORE INSERT ON accounting_day_adjustments FOR EACH ROW EXECUTE FUNCTION shivala_stamp_recorded_at();
CREATE TRIGGER accounting_days_stamp BEFORE INSERT ON accounting_days FOR EACH ROW EXECUTE FUNCTION shivala_stamp_closed_at();
CREATE TRIGGER monthly_statements_stamp BEFORE INSERT ON monthly_statements FOR EACH ROW EXECUTE FUNCTION shivala_stamp_issued_at();

CREATE TRIGGER player_blocks_guard_insert BEFORE INSERT ON player_blocks FOR EACH ROW EXECUTE FUNCTION player_blocks_guard_insert();
CREATE TRIGGER player_notes_stamp BEFORE INSERT ON player_notes FOR EACH ROW EXECUTE FUNCTION shivala_stamp_created_at();
CREATE TRIGGER change_requests_guard_insert BEFORE INSERT ON change_requests FOR EACH ROW EXECUTE FUNCTION change_requests_guard_insert();
CREATE TRIGGER change_request_decisions_guard_insert BEFORE INSERT ON change_request_decisions FOR EACH ROW EXECUTE FUNCTION change_request_decisions_guard_insert();
CREATE TRIGGER backoffice_users_guard BEFORE INSERT OR UPDATE ON backoffice_users FOR EACH ROW EXECUTE FUNCTION backoffice_users_guard();
CREATE TRIGGER backoffice_role_assignments_guard BEFORE INSERT OR UPDATE ON backoffice_role_assignments FOR EACH ROW EXECUTE FUNCTION backoffice_role_assignments_guard();
CREATE CONSTRAINT TRIGGER backoffice_role_assignments_super_admins AFTER UPDATE ON backoffice_role_assignments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.role = 'PLATFORM_SUPER_ADMIN' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
  EXECUTE FUNCTION backoffice_check_super_admins();
CREATE CONSTRAINT TRIGGER backoffice_users_super_admins AFTER UPDATE ON backoffice_users
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.disabled_at IS NULL AND NEW.disabled_at IS NOT NULL)
  EXECUTE FUNCTION backoffice_check_super_admins();
CREATE TRIGGER backoffice_backup_codes_guard BEFORE INSERT OR UPDATE ON backoffice_backup_codes FOR EACH ROW EXECUTE FUNCTION backoffice_backup_codes_guard();
CREATE TRIGGER backoffice_sessions_guard BEFORE INSERT OR UPDATE ON backoffice_sessions FOR EACH ROW EXECUTE FUNCTION backoffice_sessions_guard();
CREATE TRIGGER exports_guard BEFORE INSERT OR UPDATE ON exports FOR EACH ROW EXECUTE FUNCTION exports_guard();

-- ---------------------------------------------------------------------------
-- The role of the back-office (D-105, D-110)
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shivala_backoffice') THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', 'shivala_backoffice');
    END IF;
  EXCEPTION WHEN duplicate_object OR unique_violation THEN
    NULL; -- created meanwhile by the migration of another database of this server
  END;
  IF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'shivala_backoffice'
       AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication OR rolcanlogin)
  ) THEN
    RAISE EXCEPTION 'role shivala_backoffice exists with attributes D-075 forbids (superuser, createrole, createdb, bypassrls, replication or login)';
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO shivala_backoffice', current_schema());
END
$$;

-- Functions of the owner (D-075): they write a table the caller may not, or must see every row.
DO $$
DECLARE
  function_signature text;
BEGIN
  FOREACH function_signature IN ARRAY ARRAY[
    'audit_log_guard_insert()',
    'audit_log_verify_chain(bigint, bigint)',
    'backoffice_user_credentials(text)',
    'backoffice_user_credentials_by_id(text)',
    'backoffice_check_super_admins()',
    'player_blocks_guard_insert()',
    'game_state_events_guard_insert()',
    'operator_keys_guard()',
    'change_request_decisions_guard_insert()',
    'backoffice_role_assignments_guard()',
    'shivala_fill_operator_currency()'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s SECURITY DEFINER SET search_path = %I, pg_temp', function_signature, current_schema());
  END LOOP;
END
$$;

-- The two reading functions of the credentials: the back-office only.
REVOKE ALL ON FUNCTION backoffice_user_credentials(text), backoffice_user_credentials_by_id(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION backoffice_user_credentials(text), backoffice_user_credentials_by_id(text) TO shivala_backoffice;

SELECT shivala_adopt_schema_objects();

-- shivala_backoffice READS (D-105): the room tables, and every operator table under the row
-- policies below. Never the engine ledger, the configuration of a round in `rounds.config`
-- (it carried the limits of the legacy operator), nor a password hash or an encrypted secret.
GRANT SELECT ON rooms, operators, game_config, game_config_notice_verdicts, round_exposure, bets, bet_status_history,
  wallet_tx, wallet_tx_history, refused_credits, refused_credit_payouts, players, audit_log,
  operator_allowed_ranges, operator_fee_rates, operator_wallets, operator_keys, game_state_events, operator_play_states,
  player_blocks, player_block_states, player_notes, change_requests, change_request_decisions,
  backoffice_role_assignments, backoffice_backup_codes, backoffice_sessions,
  fx_rates, accounting_days, accounting_day_adjustments, monthly_statements, exports TO shivala_backoffice;
GRANT SELECT (id, room_id, chain_index, seed_hash, seed, crash_point, state, house_edge_bps, max_multiplier_cents, config_version,
  opened_at, closes_at, started_at, crashed_at, voided, void_reason, voided_in_state, voided_at, settled_at, created_at)
  ON rounds TO shivala_backoffice;
GRANT SELECT (id, email, display_name, operator_id, second_factor_enrolled_at, disabled_at, failed_login_count, locked_until,
  last_login_at, created_by, created_at) ON backoffice_users TO shivala_backoffice;

-- shivala_backoffice WRITES its own tables only (BACKOFFICE.md §7.1): never `bets`, `wallet_tx`,
-- `rounds`, nor the configuration (applied by the bets service under shivala_config).
GRANT INSERT ON operators, operator_allowed_ranges, operator_fee_rates, operator_wallets, operator_keys, game_state_events,
  player_blocks, player_notes, change_requests, change_request_decisions, backoffice_users, backoffice_role_assignments,
  backoffice_backup_codes, backoffice_sessions, audit_log, fx_rates, exports TO shivala_backoffice;
GRANT UPDATE (name, legal_entity, regulator, status) ON operators TO shivala_backoffice;
GRANT UPDATE (base_url, last_test_at, last_test_ok, updated_at) ON operator_wallets TO shivala_backoffice;
GRANT UPDATE (revoked_at) ON operator_keys TO shivala_backoffice;
GRANT UPDATE (display_name, password_hash, totp_secret_ciphertext, totp_secret_key_ref, second_factor_enrolled_at, disabled_at,
  failed_login_count, locked_until, last_login_at) ON backoffice_users TO shivala_backoffice;
GRANT UPDATE (revoked_at, revoked_by) ON backoffice_role_assignments TO shivala_backoffice;
GRANT UPDATE (used_at) ON backoffice_backup_codes TO shivala_backoffice;
GRANT UPDATE (last_seen_at, expires_at, second_factor_at, reauthenticated_at, ended_at) ON backoffice_sessions TO shivala_backoffice;
GRANT UPDATE (state, sha256, storage_ref, ready_at, link_expires_at, failure_code) ON exports TO shivala_backoffice;

-- shivala_bets reads what decides a bet (suspension, block, scope) and writes the closed days,
-- the statements and the exports (J6-M4: calculations of money stay with the bets service).
GRANT SELECT ON operator_allowed_ranges, operator_fee_rates, operator_wallets, game_state_events, operator_play_states,
  player_blocks, player_block_states, change_requests, change_request_decisions, fx_rates, accounting_days,
  accounting_day_adjustments, monthly_statements, exports TO shivala_bets;
GRANT INSERT ON accounting_days, accounting_day_adjustments, monthly_statements, exports TO shivala_bets;
GRANT UPDATE (state, sha256, storage_ref, ready_at, link_expires_at, failure_code) ON exports TO shivala_bets;

-- ---------------------------------------------------------------------------
-- Row-level security (D-105): the wall between operators, for the back-office
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  table_name text;
  predicate text;
  item record;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      -- table, predicate of the rows the back-office sees, may it write (insert/update)
      ('operators',                     'shivala_scope_allows(id)'),
      ('operator_allowed_ranges',       'shivala_scope_allows(operator_id)'),
      ('operator_fee_rates',            'shivala_scope_allows(operator_id)'),
      ('operator_wallets',              'shivala_scope_allows(operator_id)'),
      ('operator_keys',                 'shivala_scope_allows(operator_id)'),
      ('bets',                          'shivala_scope_allows(operator_id)'),
      ('bet_status_history',            'EXISTS (SELECT 1 FROM bets b WHERE b.id = bet_status_history.bet_id)'),
      ('wallet_tx',                     'shivala_scope_allows(operator_id)'),
      ('wallet_tx_history',             'EXISTS (SELECT 1 FROM wallet_tx w WHERE w.tx_id = wallet_tx_history.tx_id)'),
      ('round_exposure',                'shivala_scope_allows(operator_id)'),
      ('refused_credits',               'shivala_scope_allows(operator_id)'),
      ('refused_credit_payouts',        'shivala_scope_allows(operator_id)'),
      ('players',                       'shivala_scope_allows(operator_id)'),
      ('game_config',                   '(room_id IS NOT NULL OR shivala_scope_allows(operator_id))'),
      ('game_config_notice_verdicts',   'EXISTS (SELECT 1 FROM game_config g WHERE g.id = game_config_notice_verdicts.config_id)'),
      ('game_state_events',             '(room_id IS NOT NULL OR shivala_scope_allows(operator_id))'),
      ('player_blocks',                 'shivala_scope_allows(operator_id)'),
      ('player_notes',                  'shivala_scope_allows(operator_id)'),
      ('change_requests',               'shivala_scope_allows(operator_id)'),
      ('change_request_decisions',      'EXISTS (SELECT 1 FROM change_requests r WHERE r.id = change_request_decisions.change_request_id)'),
      ('backoffice_users',              'shivala_scope_allows(operator_id)'),
      ('backoffice_role_assignments',   'shivala_scope_allows(operator_id)'),
      ('backoffice_backup_codes',       'EXISTS (SELECT 1 FROM backoffice_users u WHERE u.id = backoffice_backup_codes.user_id)'),
      ('backoffice_sessions',           'EXISTS (SELECT 1 FROM backoffice_users u WHERE u.id = backoffice_sessions.user_id)'),
      ('audit_log',                     'shivala_scope_allows(operator_id)'),
      ('fx_rates',                      'shivala_scope_is_platform()'),
      ('accounting_days',               'shivala_scope_allows(operator_id)'),
      ('accounting_day_adjustments',    'shivala_scope_allows(operator_id)'),
      ('monthly_statements',            'shivala_scope_allows(operator_id)'),
      ('exports',                       'shivala_scope_allows(operator_id)')
    ) AS policies (table_name, predicate)
  LOOP
    table_name := item.table_name;
    predicate := item.predicate;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    -- The services and the reader of the states see and write every row, as before.
    EXECUTE format('CREATE POLICY %I ON %I TO shivala_bets, shivala_config, shivala_readonly USING (true) WITH CHECK (true)',
      table_name || '_services', table_name);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO shivala_backoffice USING (%s)', table_name || '_backoffice_read', table_name, predicate);
    -- Writes: the rights above decide which tables; the policy decides which rows.
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT TO shivala_backoffice WITH CHECK (%s)', table_name || '_backoffice_insert', table_name, predicate);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE TO shivala_backoffice USING (%s) WITH CHECK (%s)', table_name || '_backoffice_update', table_name, predicate, predicate);
  END LOOP;
END
$$;

-- Creating an operator, a rate, a platform fee: the platform only.
CREATE POLICY operators_backoffice_platform_insert ON operators AS RESTRICTIVE FOR INSERT TO shivala_backoffice WITH CHECK (shivala_scope_is_platform());
CREATE POLICY operator_fee_rates_backoffice_platform_insert ON operator_fee_rates AS RESTRICTIVE FOR INSERT TO shivala_backoffice WITH CHECK (shivala_scope_is_platform());
CREATE POLICY operator_allowed_ranges_backoffice_platform_insert ON operator_allowed_ranges AS RESTRICTIVE FOR INSERT TO shivala_backoffice WITH CHECK (shivala_scope_is_platform());
