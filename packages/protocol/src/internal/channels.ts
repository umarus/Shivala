/**
 * Names of the Redis channels, streams and keys shared between services (D-014, D-030, D-036).
 * A service never hard-codes one of these names.
 */

/**
 * Durable streams (Redis Streams): at-least-once delivery, explicit acknowledgement,
 * idempotent consumption by `eventId`. Everything money depends on goes through them.
 */
export const REDIS_STREAMS = {
  /** Engine -> bets service. Producer: the active engine. Consumer group: `bets`. */
  engineEvents: 'shivala:stream:engine-events',
  /** Bets service -> engine. Producers: bets replicas. Single reader: the active engine. */
  betsEvents: 'shivala:stream:bets-events',
  /** Gateways -> engine: cashout requests. Single reader: the active engine. */
  engineCommands: 'shivala:stream:engine-commands',
} as const;

/** Consumer group of the bets service on `REDIS_STREAMS.engineEvents`. */
export const BETS_CONSUMER_GROUP = 'bets';

/**
 * Pub/Sub channels: best-effort broadcast to the gateways. A lost message is recovered by
 * `state.sync`; nothing that is worth money relies on them (D-014).
 */
export const REDIS_PUBSUB_CHANNELS = {
  /** Engine and bets service -> gateways. Payload: `BroadcastEnvelope`. */
  broadcast: 'shivala:pubsub:broadcast',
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
   * takes the active lock. Every durable write of an engine is conditional on this key still
   * holding its own epoch.
   */
  engineEpoch: 'shivala:engine:epoch',
  /**
   * Epoch and `seq` of the last event appended to `REDIS_STREAMS.engineEvents`
   * (`EngineEventCursor`, D-058). Advanced atomically with the append.
   */
  engineEventCursor: 'shivala:engine:event-cursor',
} as const;
