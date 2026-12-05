import { REDIS_KEYS, REDIS_PUBSUB_CHANNELS, SESSION_HOLDER_DEFAULTS, judgeHolderReread, validate } from '@shivala/protocol';
import type { HolderRereadVerdict, PlayerRef } from '@shivala/protocol';
import { sessionHolderSchema, sessionOwnerKey } from '@shivala/protocol/multi-operator';
import type { SessionHolder } from '@shivala/protocol/multi-operator';
import type { Redis } from 'ioredis';

/**
 * "One account, one session" across several gateways: the Redis side of the contract
 * `gateway-sessions.ts` (D-092, amended by D-095 and completed by D-096), MULTI-OPERATOR since
 * J6-Y1 (D-101): an account is (`operatorId`, `playerId`). The holder lives under
 * `sessionOwnerKey(player)` of `@shivala/protocol/multi-operator`
 * (`shivala:session:player:<operatorId>:<playerId>`) and names its operator; the signal too. Two
 * players `12345` of two operators have two keys and never evict each other.
 *
 * NOTHING DERIVED FROM A SESSION TOKEN IS WRITTEN HERE: a holder names a player, a gateway and a
 * connection by opaque identifiers. The only fact of the token this module receives is the
 * instant it was issued, which is compared inside the script and never stored.
 */

/**
 * THE ATOMIC STEP THAT ACCEPTS A CONNECTION (rules 1 and 3b, and `sessionMayReplaceHolder`):
 * read the holder of the account; when the token was issued before that session was opened,
 * WRITE NOTHING and refuse; otherwise take the next generation (`nextSessionGeneration`), write
 * the counter back when the holder was above it, write the holder, publish the signal.
 *
 * The two rules are written twice — in the contract (TypeScript) and here (Lua): the test
 * `session-registry.integration.test.ts` runs both on the same cases and compares.
 *
 * KEYS: counter, holder. ARGV: playerId as a JSON string, gatewayId, connectionId, openedAtMs,
 * issuedAtMs of the token, life of the holder in ms, channel of the signal, operatorId as a JSON
 * string.
 * Returns `{0}` (refused) or `{1, generation as text, holder as JSON}`.
 */
export const ACCEPT_SESSION_SCRIPT = `
local raw = redis.call('GET', KEYS[2])
local holderGeneration = nil
if raw then
  local ok, holder = pcall(cjson.decode, raw)
  if ok and type(holder) == 'table' and type(holder.generation) == 'number' and type(holder.openedAtMs) == 'number' then
    -- sessionMayReplaceHolder: a token issued before the current session was opened does not replace it.
    if not (tonumber(ARGV[5]) > holder.openedAtMs) then
      return {0}
    end
    holderGeneration = holder.generation
  end
end
-- nextSessionGeneration: the incremented counter, or the generation of the holder plus one.
local generation = redis.call('INCR', KEYS[1])
if holderGeneration and not (generation > holderGeneration) then
  generation = holderGeneration + 1
  redis.call('SET', KEYS[1], string.format('%.0f', generation))
end
local text = string.format('%.0f', generation)
local body = '"operatorId":' .. ARGV[8] .. ',"playerId":' .. ARGV[1] .. ',"generation":' .. text .. ',"gatewayId":"' .. ARGV[2] .. '","connectionId":"' .. ARGV[3] .. '","openedAtMs":' .. ARGV[4]
local holderJson = '{' .. body .. '}'
redis.call('SET', KEYS[2], holderJson, 'PX', ARGV[6])
redis.call('PUBLISH', ARGV[7], '{"type":"gateway.session_opened",' .. body .. '}')
return {1, text, holderJson}
`;

/** Rule 3, `RENEW`: extends the life of the holder only if it is still the very text this gateway wrote. */
export const RENEW_HOLDER_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;

/** Rule 4: closing a connection deletes the holder only if it still names that connection. */
export const RELEASE_HOLDER_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

/** A connection this gateway accepted, as the registry knows it. */
export interface AcceptedSession {
  readonly holder: SessionHolder;
  /** The exact JSON text written under the holder key: what "still mine" is compared with. */
  readonly holderJson: string;
}

export type AcceptOutcome = { readonly accepted: true; readonly session: AcceptedSession } | { readonly accepted: false };

/** What a re-read concluded for one connection. `KEEP`: it is still the session. */
export type RereadOutcome = 'KEEP' | Extract<HolderRereadVerdict, 'EVICT' | 'EVICT_COUNTER_REGRESSED'>;

/** What the gateway gives to accept a connection: the player (operator and identifier), the connection, two instants. */
export interface AcceptInput extends PlayerRef {
  readonly connectionId: string;
  /** Instant the credential was issued (token, or launch ticket): a credential older than the current session does not replace it (D-096). */
  readonly issuedAtMs: number;
  readonly openedAtMs: number;
}

/** "One account, one session", as the gateway uses it. `SessionRegistry` is the Redis implementation. */
export interface SessionStore {
  /** Opaque identifier of the gateway process this store writes holders for. */
  readonly gatewayId: string;
  /** Life of a holder nobody renews, in milliseconds. */
  readonly holderLifeMs: number;
  accept(input: AcceptInput): Promise<AcceptOutcome>;
  reread(session: AcceptedSession): Promise<RereadOutcome>;
  release(session: AcceptedSession): Promise<void>;
}

export interface SessionRegistryOptions {
  /** Connection for the commands (never the subscriber connection). */
  readonly redis: Redis;
  readonly gatewayId: string;
  /** Life of a holder nobody renews. */
  readonly holderLifeMs?: number;
  /** Channel of the signal. Default: the one of the contract; tests use a private one. */
  readonly channel?: string;
  /** Prefix of the two names, for tests that share a Redis logical database. Default: none. */
  readonly keys?: { readonly generation: string; readonly owner: (player: PlayerRef) => string };
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export class SessionRegistry implements SessionStore {
  readonly #redis: Redis;
  readonly #gatewayId: string;
  readonly #lifeMs: number;
  readonly #channel: string;
  readonly #generationKey: string;
  readonly #ownerKey: (player: PlayerRef) => string;

  constructor(options: SessionRegistryOptions) {
    if (!ID_PATTERN.test(options.gatewayId)) throw new RangeError('session registry: malformed gateway identifier');
    this.#redis = options.redis;
    this.#gatewayId = options.gatewayId;
    this.#lifeMs = options.holderLifeMs ?? SESSION_HOLDER_DEFAULTS.lifeMs;
    this.#channel = options.channel ?? REDIS_PUBSUB_CHANNELS.sessions;
    this.#generationKey = options.keys?.generation ?? REDIS_KEYS.sessionGeneration;
    this.#ownerKey = options.keys?.owner ?? sessionOwnerKey;
  }

  get channel(): string {
    return this.#channel;
  }

  get gatewayId(): string {
    return this.#gatewayId;
  }

  get holderLifeMs(): number {
    return this.#lifeMs;
  }

  /**
   * Check 6 and rule 1, in one script. `issuedAtMs` is the instant the verified token was
   * issued. Rejects when Redis does not answer: the caller refuses the connection.
   */
  async accept(input: AcceptInput): Promise<AcceptOutcome> {
    if (!ID_PATTERN.test(input.connectionId)) throw new RangeError('session registry: malformed connection identifier');
    const reply = (await this.#redis.eval(
      ACCEPT_SESSION_SCRIPT,
      2,
      this.#generationKey,
      this.#ownerKey({ operatorId: input.operatorId, playerId: input.playerId }),
      JSON.stringify(input.playerId),
      this.#gatewayId,
      input.connectionId,
      String(input.openedAtMs),
      String(input.issuedAtMs),
      String(this.#lifeMs),
      this.#channel,
      JSON.stringify(input.operatorId),
    )) as [number] | [number, string, string];
    if (reply[0] !== 1 || reply[2] === undefined) return { accepted: false };
    const holder = validate(sessionHolderSchema, JSON.parse(reply[2]) as unknown);
    if (!holder.ok) throw new Error('session registry: the accepting script wrote a holder the contract refuses');
    return { accepted: true, session: { holder: holder.value, holderJson: reply[2] } };
  }

  /** The holder of a player as Redis has it now; `null` when absent, unreadable, or of another player. */
  async readHolder(player: PlayerRef): Promise<SessionHolder | null> {
    const raw = await this.#redis.get(this.#ownerKey(player));
    if (raw === null) return null;
    try {
      const holder = validate(sessionHolderSchema, JSON.parse(raw) as unknown);
      return holder.ok && holder.value.operatorId === player.operatorId && holder.value.playerId === player.playerId ? holder.value : null;
    } catch {
      return null;
    }
  }

  /**
   * Rule 3 (D-095) for one connection: read the holder again and apply `judgeHolderReread`.
   * `RENEW` extends its life; `REWRITE` writes it again with the same generation only if still
   * absent, and when somebody else wrote first, reads and judges AGAIN AT ONCE.
   */
  async reread(session: AcceptedSession): Promise<RereadOutcome> {
    const key = this.#ownerKey(session.holder);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const verdict = judgeHolderReread(session.holder, await this.readHolder(session.holder));
      if (verdict === 'EVICT' || verdict === 'EVICT_COUNTER_REGRESSED') return verdict;
      if (verdict === 'RENEW') {
        await this.#redis.eval(RENEW_HOLDER_SCRIPT, 1, key, session.holderJson, String(this.#lifeMs));
        return 'KEEP';
      }
      if ((await this.#redis.set(key, session.holderJson, 'PX', this.#lifeMs, 'NX')) === 'OK') return 'KEEP';
      // Somebody wrote a holder between the read and the write: judge it now, not in 5 s.
    }
    return 'KEEP';
  }

  /** Rule 4. Never throws: a holder left behind expires by itself. */
  async release(session: AcceptedSession): Promise<void> {
    try {
      await this.#redis.eval(RELEASE_HOLDER_SCRIPT, 1, this.#ownerKey(session.holder), session.holderJson);
    } catch {
      // The holder expires after `lifeMs`.
    }
  }
}
