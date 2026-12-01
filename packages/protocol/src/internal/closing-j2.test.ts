import { describe, expect, it } from 'vitest';

import {
  BETS_CONSUMER_GROUP,
  ENGINE_CONSUMER_GROUP,
  ENGINE_CONSUMER_NAME,
  REDIS_KEYS,
  REDIS_PUBSUB_CHANNELS,
  REDIS_STREAMS,
  STREAM_CONSUMER_GROUPS,
  STREAM_PAYLOAD_FIELD,
} from './channels.js';
import { betsEventSchema } from './bets-events.js';
import { engineCommandSchema } from './engine-commands.js';
import { engineEventSchema } from './engine-events.js';
import { BETS_EVENT_EXAMPLES, ENGINE_COMMAND_EXAMPLES, ENGINE_EVENT_EXAMPLES } from './examples.js';
import { validate } from '../shared/validation.js';

// Closing review of milestone 2 (J2-A2): D-078, shape of a stream entry and consumer groups.

describe('D-078 — one field per stream entry', () => {
  it('names the field `payload`, the value both services already write', () => {
    expect(STREAM_PAYLOAD_FIELD).toBe('payload');
  });

  it('carries a message as JSON that reads back valid for the schema of its stream', () => {
    const cases = [
      { schema: engineEventSchema, examples: Object.values(ENGINE_EVENT_EXAMPLES) },
      { schema: betsEventSchema, examples: Object.values(BETS_EVENT_EXAMPLES) },
      { schema: engineCommandSchema, examples: Object.values(ENGINE_COMMAND_EXAMPLES) },
    ];
    for (const { schema, examples } of cases) {
      expect(examples.length).toBeGreaterThan(0);
      for (const example of examples) {
        const entry: readonly string[] = [STREAM_PAYLOAD_FIELD, JSON.stringify(example)];
        expect(entry).toHaveLength(2);
        const read: unknown = JSON.parse(entry[1] ?? '');
        expect(validate(schema, read).ok).toBe(true);
      }
    }
  });
});

describe('D-078 — consumer groups', () => {
  it('gives every stream exactly one consumer group', () => {
    expect(Object.keys(STREAM_CONSUMER_GROUPS).sort()).toEqual(Object.keys(REDIS_STREAMS).sort());
    expect(STREAM_CONSUMER_GROUPS).toEqual({ engineEvents: 'bets', betsEvents: 'engine', engineCommands: 'engine' });
    expect(STREAM_CONSUMER_GROUPS.engineEvents).toBe(BETS_CONSUMER_GROUP);
    expect(STREAM_CONSUMER_GROUPS.betsEvents).toBe(ENGINE_CONSUMER_GROUP);
    expect(STREAM_CONSUMER_GROUPS.engineCommands).toBe(ENGINE_CONSUMER_GROUP);
  });

  it('keeps the two groups apart: a service never reads its own stream', () => {
    expect(ENGINE_CONSUMER_GROUP).not.toBe(BETS_CONSUMER_GROUP);
  });

  it('names one consumer for every engine, so that a successor reads what its predecessor left unacknowledged', () => {
    expect(ENGINE_CONSUMER_NAME).toBe('active-engine');
  });

  it('does not collide with a name of a key, a stream or a channel', () => {
    const names: readonly string[] = [...Object.values(REDIS_KEYS), ...Object.values(REDIS_STREAMS), ...Object.values(REDIS_PUBSUB_CHANNELS)];
    for (const constant of [STREAM_PAYLOAD_FIELD, BETS_CONSUMER_GROUP, ENGINE_CONSUMER_GROUP, ENGINE_CONSUMER_NAME]) {
      expect(names).not.toContain(constant);
    }
  });
});
