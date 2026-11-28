import { describe, expect, it } from 'vitest';

import { CLIENT_MESSAGE_EXAMPLES, SERVER_MESSAGE_EXAMPLES } from './examples.js';
import { parseClientMessage, parseServerMessage } from './parse.js';

const place = CLIENT_MESSAGE_EXAMPLES['bet.place'];

describe('parseClientMessage', () => {
  it.each(Object.values(CLIENT_MESSAGE_EXAMPLES))('returns the typed $type message from a decoded value', (example) => {
    expect(parseClientMessage(example)).toEqual({ ok: true, value: example });
  });

  it.each(Object.values(CLIENT_MESSAGE_EXAMPLES))('returns the typed $type message from the text of a frame', (example) => {
    expect(parseClientMessage(JSON.stringify(example))).toEqual({ ok: true, value: example });
  });

  it('narrows on the discriminant', () => {
    const parsed = parseClientMessage(place);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.value.type === 'bet.place') {
      expect(parsed.value.amount).toBe(1_000);
    }
  });

  it.each(['', '{', 'not json', '{"type":"bet.cancel",}'])('reports INVALID_JSON for %j without throwing', (text) => {
    const parsed = parseClientMessage(text);
    expect(parsed).toMatchObject({
      ok: false,
      error: { code: 'INVALID_MESSAGE', reason: 'INVALID_JSON', type: null, requestId: null },
    });
  });

  it.each([null, undefined, 42, true, [], [place], {}, { type: 7 }, { type: null }, '"bet.place"', '[]', 'null', '12'])(
    'reports NOT_AN_OBJECT for %j',
    (input) => {
      expect(parseClientMessage(input)).toMatchObject({ ok: false, error: { reason: 'NOT_AN_OBJECT', type: null } });
    },
  );

  it('reports UNKNOWN_TYPE for a type of the other direction or an unknown type', () => {
    expect(parseClientMessage(SERVER_MESSAGE_EXAMPLES['round.crashed'])).toMatchObject({
      ok: false,
      error: { reason: 'UNKNOWN_TYPE', type: null },
    });
    expect(parseClientMessage({ type: 'bet.steal', requestId: place.requestId })).toMatchObject({
      ok: false,
      error: { reason: 'UNKNOWN_TYPE', type: null, requestId: place.requestId },
    });
    expect(parseClientMessage({ type: 'toString' })).toMatchObject({ ok: false, error: { reason: 'UNKNOWN_TYPE' } });
  });

  it('reports INVALID_FIELDS with the type, the requestId and the faulty paths', () => {
    const parsed = parseClientMessage({ ...place, amount: 0.5, slot: 3 });
    expect(parsed).toMatchObject({
      ok: false,
      error: { code: 'INVALID_MESSAGE', reason: 'INVALID_FIELDS', type: 'bet.place', requestId: place.requestId },
    });
    if (!parsed.ok) {
      expect([...new Set(parsed.error.issues.map((issue) => issue.path))].sort()).toEqual(['amount', 'slot']);
    }
  });

  it('does not echo a malformed requestId', () => {
    const parsed = parseClientMessage({ ...place, requestId: 'bad id with spaces' });
    expect(parsed).toMatchObject({ ok: false, error: { reason: 'INVALID_FIELDS', requestId: null } });
    expect(parseClientMessage({ ...place, requestId: 12 })).toMatchObject({ ok: false, error: { requestId: null } });
  });

  it('refuses a playerId chosen by the client and a __proto__ key', () => {
    expect(parseClientMessage({ ...place, playerId: 'player-1001' }).ok).toBe(false);
    const text = JSON.stringify(place).replace('{', '{"__proto__":{"amount":1},');
    expect(parseClientMessage(text).ok).toBe(false);
  });

  it('does not accept a message nested in a JSON string', () => {
    expect(parseClientMessage(JSON.stringify(JSON.stringify(place))).ok).toBe(false);
  });
});

describe('parseServerMessage', () => {
  it.each(Object.values(SERVER_MESSAGE_EXAMPLES))('returns the typed $type message from the text of a frame', (example) => {
    expect(parseServerMessage(JSON.stringify(example))).toEqual({ ok: true, value: example });
    expect(parseServerMessage(example)).toEqual({ ok: true, value: example });
  });

  it('reports UNKNOWN_TYPE for a client message', () => {
    expect(parseServerMessage(place)).toMatchObject({ ok: false, error: { reason: 'UNKNOWN_TYPE' } });
  });

  it('reports INVALID_FIELDS with the nested path of the faulty field', () => {
    const sync = SERVER_MESSAGE_EXAMPLES['state.sync'];
    const parsed = parseServerMessage({ ...sync, round: { ...sync.round, startedAt: -1 } });
    expect(parsed).toMatchObject({ ok: false, error: { reason: 'INVALID_FIELDS', type: 'state.sync', requestId: null } });
    if (!parsed.ok) {
      expect(parsed.error.issues.map((issue) => issue.path)).toEqual(['round.startedAt']);
    }
  });
});
