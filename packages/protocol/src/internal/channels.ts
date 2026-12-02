/**
 * Names of the Redis channels, streams and keys shared between services (D-014, D-030, D-036).
 * A service never hard-codes one of these names.
 */

/**
 * Durable streams (Redis Streams): at-least-once delivery, explicit acknowledgement,
 * idempotent consumption by `eventId`. Everything money depends on goes through them.
 *
 * No stream is ever written with a length limit (`MAXLEN`, `MINID` on `XADD`): an entry is
 * removed only by the trimming procedure of D-079, never as a side effect of a write.
 */
export const REDIS_STREAMS = {
  /** Engine -> bets service. Producer: the active engine. Consumer group: `bets`. */
  engineEvents: 'shivala:stream:engine-events',
  /** Bets service -> engine. Producers: bets replicas. Single reader: the active engine (group `engine`). */
  betsEvents: 'shivala:stream:bets-events',
  /** Gateways -> engine: cashout requests. Single reader: the active engine (group `engine`). */
  engineCommands: 'shivala:stream:engine-commands',
} as const;

/**
 * Field of a stream entry that holds the message (D-078). An entry of any of the three durable
 * streams carries ONE field, named `payload`, whose value is the message serialised as JSON
 * (`JSON.stringify` of a value valid for the schema of its stream). Same rule in both
 * directions. A reader takes this field and no other; an entry without it, whose value is not
 * JSON, or whose JSON does not match the schema of its stream is not a message: it is logged
 * (stream, entry id, names of the fields, never their values), acknowledged and set aside,
 * and it is reported to the operator (D-080).
 */
export const STREAM_PAYLOAD_FIELD = 'payload';

/**
 * Consumer group of the bets service on `REDIS_STREAMS.engineEvents` (D-078). Every replica
 * of the bets service reads through this one group, each under its own consumer name; the
 * acknowledgement decides nothing, the cursor in the database alone does (D-058).
 *
 * The group is created FROM THE FIRST ENTRY (`XGROUP CREATE ... 0 MKSTREAM`), never at `$`,
 * by whoever comes first: the engine when it takes its epoch, or the bets service before it
 * reads or recovers. Creating it is idempotent (`BUSYGROUP` is not an error).
 */
export const BETS_CONSUMER_GROUP = 'bets';

/**
 * Consumer group of the engine on `REDIS_STREAMS.betsEvents` and `REDIS_STREAMS.engineCommands`
 * (D-078), created from the first entry by the engine when it takes its epoch.
 */
export const ENGINE_CONSUMER_GROUP = 'engine';

/**
 * Consumer name of the engine in `ENGINE_CONSUMER_GROUP` (D-078). ONE name for every engine,
 * whatever its epoch: an engine that takes over reads first the entries delivered to its
 * predecessor and never acknowledged, without having to claim them.
 */
export const ENGINE_CONSUMER_NAME = 'active-engine';

/** The streams, with the consumer group each is read through and who reads it (D-078). */
export const STREAM_CONSUMER_GROUPS = {
  engineEvents: BETS_CONSUMER_GROUP,
  betsEvents: ENGINE_CONSUMER_GROUP,
  engineCommands: ENGINE_CONSUMER_GROUP,
} as const satisfies Record<keyof typeof REDIS_STREAMS, string>;

/**
 * Pub/Sub channels: best-effort broadcast to the gateways. A lost message is recovered by
 * `state.sync`; nothing that is worth money relies on them (D-014).
 */
export const REDIS_PUBSUB_CHANNELS = {
  /** Engine and bets service -> gateways. Payload: `BroadcastEnvelope`. */
  broadcast: 'shivala:pubsub:broadcast',
  /**
   * Gateways -> gateways: "this player connected here" (D-092, EC-36). Payload:
   * `GatewaySessionSignal` (`gateway-sessions.ts`). Published and read by the gateways only.
   */
  sessions: 'shivala:pubsub:sessions',
} as const;

export const REDIS_KEYS = {
  /** Public state of the current round (`PublicRoundSnapshot`). Written by the active engine. */
  roundSnapshot: 'shivala:round:current',
  /** Current game configuration (`GameConfigSnapshot`). Written by the bets service. */
  gameConfig: 'shivala:config:current',
  /** Position of the engine in the seed chain (`ChainCursor`). Written by the active engine. */
  chainCursor: 'shivala:engine:chain-cursor',
  /**
   * Epoch of the active engine (D-059): an integer counter, incremented by the engine that
   * takes the active lock (`engineActiveLock`), in the same atomic step. Every durable write of
   * an engine is conditional on this key still holding its own epoch. Written by the account
   * of the engine alone (D-091).
   */
  engineEpoch: 'shivala:engine:epoch',
  /**
   * Epoch and `seq` of the last event appended to `REDIS_STREAMS.engineEvents`
   * (`EngineEventCursor`, D-058). Advanced atomically with the append.
   */
  engineEventCursor: 'shivala:engine:event-cursor',
  /**
   * Lock of the active engine (D-059 E-1, D-091; J3-K1). Value: an opaque identifier of the
   * engine process that holds it, nothing else. It is the ONLY key of the engine that expires:
   * its holder renews it while it works, and a standby takes it when its life has ended.
   * Taking the lock and incrementing `engineEpoch` are ONE atomic step; the lock decides who
   * may try, the epoch decides who can write.
   *
   * Redis rights (D-060, D-091): this key and `engineEpoch` are written by the account of the
   * engine and by NO other account — not the bets service, not the gateway. Whoever can delete
   * the lock or write the epoch deposes the active engine, and the round in progress is voided.
   */
  engineActiveLock: 'shivala:engine:active-lock',
  /**
   * Counter of the connections accepted by the gateways, every player together (D-092): the
   * value a connection takes is its generation. Written by the gateways only. The session of
   * one player is under `sessionOwnerKey(playerId)` (`gateway-sessions.ts`).
   */
  sessionGeneration: 'shivala:session:generation',
} as const;
