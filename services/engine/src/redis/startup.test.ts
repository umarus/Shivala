import { ENGINE_EVENT_EXAMPLES } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { EngineStartupError } from '../seed-source.js';
import { configSnapshot } from '../testing/fixtures.js';
import { resolveStartupPosition } from './startup.js';
import type { RawStartupState } from './startup.js';

const config = (chainWatermark: number | null = null): string => JSON.stringify({ ...configSnapshot(), chainWatermark });
const eventCursor = (engineEpoch: number, lastSeq: number): string => JSON.stringify({ engineEpoch, lastSeq });
const chainCursor = (chainIndex: number): string => JSON.stringify({ chainIndex, roundId: 'r-1', updatedAtMs: 1 });
const lastEvent = (seq: number): string => JSON.stringify({ ...ENGINE_EVENT_EXAMPLES['engine.round_settled'], seq });

const EMPTY: RawStartupState = { gameConfig: config(), eventCursor: null, chainCursor: null, eventStreamLength: 0, lastEventPayload: null, roundSnapshot: null, lastRoundTail: [] };

function codeOf(engineEpoch: number, raw: RawStartupState): string {
  try {
    resolveStartupPosition(engineEpoch, raw);
  } catch (error) {
    if (error instanceof EngineStartupError) return error.code;
    throw error;
  }
  return 'STARTED';
}

describe('start-up position of the engine (PLAN J2-K3; D-030, D-058, D-059)', () => {
  it('nothing in Redis but a configuration: a new chain and a new stream', () => {
    expect(resolveStartupPosition(1, EMPTY)).toEqual({ engineEpoch: 1, lastEventSeq: 0, nextChainIndex: 0, initialConfig: configSnapshot(), interruptedRound: null, lastRoundSeedHash: null });
  });

  it('a restarted engine continues at lastSeq + 1 and at the seed after the chain cursor', () => {
    const raw = { ...EMPTY, gameConfig: config(7), eventCursor: eventCursor(2, 41), chainCursor: chainCursor(8), eventStreamLength: 41, lastEventPayload: lastEvent(41) };
    expect(resolveStartupPosition(3, raw)).toMatchObject({ engineEpoch: 3, lastEventSeq: 41, nextChainIndex: 9 });
    // The cursor may equal the watermark: the round of that index is the last one recorded.
    expect(resolveStartupPosition(3, { ...raw, gameConfig: config(8) })).toMatchObject({ nextChainIndex: 9 });
    // A stream emptied of its consumed entries is not an inconsistency.
    expect(resolveStartupPosition(3, { ...raw, eventStreamLength: 0, lastEventPayload: null })).toMatchObject({ lastEventSeq: 41 });
  });

  it('without a valid configuration the engine does not start (D-030)', () => {
    expect(codeOf(1, { ...EMPTY, gameConfig: null })).toBe('GAME_CONFIG_MISSING');
    expect(codeOf(1, { ...EMPTY, gameConfig: '{broken' })).toBe('GAME_CONFIG_INVALID');
    expect(codeOf(1, { ...EMPTY, gameConfig: JSON.stringify({ ...configSnapshot(), configVersion: 0 }) })).toBe('GAME_CONFIG_INVALID');
    for (const epoch of [0, -1, 1.5, Number.NaN]) expect(codeOf(epoch, EMPTY)).toBe('INVALID_ENGINE_EPOCH');
  });

  it('cursor of the events absent while rounds exist: the engine does not start (D-058)', () => {
    expect(codeOf(2, { ...EMPTY, gameConfig: config(0) })).toBe('EVENT_CURSOR_MISSING');
    expect(codeOf(2, { ...EMPTY, chainCursor: chainCursor(0) })).toBe('EVENT_CURSOR_MISSING');
    expect(codeOf(2, { ...EMPTY, eventStreamLength: 3, lastEventPayload: lastEvent(3) })).toBe('EVENT_CURSOR_MISSING');
  });

  it('a cursor that is unreadable, from an epoch that is not below this one, or that the stream contradicts: no start', () => {
    const raw = { ...EMPTY, eventCursor: eventCursor(2, 41), chainCursor: chainCursor(8), eventStreamLength: 41, lastEventPayload: lastEvent(41) };
    expect(codeOf(3, raw)).toBe('STARTED');
    expect(codeOf(3, { ...raw, eventCursor: '{"lastSeq":41}' })).toBe('EVENT_CURSOR_INVALID');
    expect(codeOf(3, { ...raw, eventCursor: 'x' })).toBe('EVENT_CURSOR_INVALID');
    expect(codeOf(2, raw)).toBe('EVENT_CURSOR_FROM_NEWER_EPOCH');
    expect(codeOf(1, raw)).toBe('EVENT_CURSOR_FROM_NEWER_EPOCH');
    expect(codeOf(3, { ...raw, lastEventPayload: lastEvent(40) })).toBe('EVENT_CURSOR_STREAM_MISMATCH');
    expect(codeOf(3, { ...raw, lastEventPayload: lastEvent(42) })).toBe('EVENT_CURSOR_STREAM_MISMATCH');
    expect(codeOf(3, { ...raw, lastEventPayload: '' })).toBe('EVENT_CURSOR_STREAM_MISMATCH');
  });

  it('chain cursor absent while rounds exist, unreadable, or behind the watermark: no start (D-030)', () => {
    const raw = { ...EMPTY, eventCursor: eventCursor(2, 41), chainCursor: chainCursor(8) };
    expect(codeOf(3, { ...raw, chainCursor: null })).toBe('CHAIN_CURSOR_MISSING');
    expect(codeOf(3, { ...raw, chainCursor: '{"chainIndex":-1}' })).toBe('CHAIN_CURSOR_INVALID');
    expect(codeOf(3, { ...raw, gameConfig: config(9) })).toBe('CHAIN_CURSOR_BEHIND_WATERMARK');
    expect(codeOf(3, { ...EMPTY, eventCursor: eventCursor(1, 0), gameConfig: config(4) })).toBe('CHAIN_CURSOR_MISSING');
  });
});
