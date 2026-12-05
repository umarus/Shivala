import type { ChainCursor, EngineEvent } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { EngineStartupError } from '../seed-source.js';
import { leaveRoundIn, tailOf, writtenBy } from '../testing/takeover.js';
import type { Written } from '../testing/takeover.js';
import { cutOf } from './engine-writer.js';
import { resolveInterruptedRound } from './recovery.js';
import type { WriteOp } from './scripts.js';

/**
 * PLAN J3-K1 (D-086 point 3): what the engine that starts reads of the last round — the rule,
 * without Redis. The state left is read from the durable events and must agree with the public
 * state and the chain cursor, written in the same batches; otherwise the engine does not start.
 */

function codeOf(written: Written, change: { tail?: string[]; snapshot?: string | null; chainCursor?: ChainCursor | null } = {}): string {
  try {
    const found = resolveInterruptedRound(
      change.tail ?? tailOf(written.events),
      change.snapshot === undefined ? written.snapshot : change.snapshot,
      change.chainCursor === undefined ? written.chainCursor : change.chainCursor,
    );
    return found === null ? 'NONE' : found.left;
  } catch (error) {
    if (error instanceof EngineStartupError) {
      // A start-up fault never quotes what was read: no seed in a message.
      expect(error.message).not.toMatch(/[0-9a-f]{64}/);
      return error.code;
    }
    throw error;
  }
}

const without = (events: readonly EngineEvent[], type: EngineEvent['type']): string[] => tailOf(events.filter((event) => event.type !== type));

describe('state of the round the previous engine left (PLAN J3-K1, D-086 point 3)', () => {
  it('nothing written yet: no round to take over', () => {
    expect(resolveInterruptedRound([], null, null)).toBeNull();
  });

  it.each(['BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const)('left in %s: found as such, with the public facts of the round and nothing else', (left) => {
    const { first, roundId, chain } = leaveRoundIn(left);
    const written = writtenBy([first]);
    const found = resolveInterruptedRound(tailOf(written.events), written.snapshot, written.chainCursor);
    expect(found).toMatchObject({ left, opened: { type: 'engine.round_opened', roundId, chainIndex: 1 } });
    // The seed of a round left sealed is not in what was read: it was never written.
    if (left === 'BETTING' || left === 'RUNNING') {
      expect(JSON.stringify(found)).not.toContain(chain.seedAt(1));
      expect(JSON.stringify(written)).not.toContain(chain.seedAt(1));
    }
    if (found?.left === 'RUNNING' || found?.left === 'CRASHED') expect(found.startedAtMs).toBeGreaterThan(0);
    if (found?.left === 'CRASHED') expect(found.crashed).toMatchObject({ roundId, seed: chain.seedAt(1) });
    if (found?.left === 'VOIDED') expect(found.voided).toMatchObject({ roundId, seed: chain.seedAt(1), voidedInState: 'RUNNING' });
  });

  it('events about bets after the last transition do not hide it', () => {
    const { first } = leaveRoundIn('RUNNING');
    const events = writtenBy([first]).events;
    // The stopped engine's last event is the cashout decision, not a transition.
    expect(events.at(-1)?.type).toBe('engine.cashout_decided');
    expect(codeOf(writtenBy([first]))).toBe('RUNNING');
  });

  it.each(['BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const)('left in %s: a public state or a chain cursor that says something else stops the start-up', (left) => {
    const { first } = leaveRoundIn(left);
    const written = writtenBy([first]);
    const snapshot = JSON.parse(written.snapshot ?? '{}') as Record<string, unknown>;
    expect(codeOf(written)).toBe(left);
    expect(codeOf(written, { snapshot: null })).toBe('ROUND_STATE_MISMATCH');
    expect(codeOf(written, { snapshot: '{"state":"BETTING"}' })).toBe('ROUND_SNAPSHOT_INVALID');
    expect(codeOf(written, { snapshot: 'not json' })).toBe('ROUND_SNAPSHOT_INVALID');
    expect(codeOf(written, { snapshot: JSON.stringify({ ...snapshot, roundId: 'r-other' }) })).toBe('ROUND_STATE_MISMATCH');
    expect(codeOf(written, { chainCursor: null })).toBe('ROUND_STATE_MISMATCH');
    expect(codeOf(written, { chainCursor: { chainIndex: 2, roundId: written.chainCursor?.roundId ?? '', updatedAtMs: 1 } })).toBe('ROUND_STATE_MISMATCH');
    expect(codeOf(written, { chainCursor: { chainIndex: 1, roundId: 'r-other', updatedAtMs: 1 } })).toBe('ROUND_STATE_MISMATCH');
    // The public state of ANOTHER state of the same round: the events and it were not written together.
    for (const other of ['BETTING', 'RUNNING', 'CRASHED', 'VOIDED'] as const) {
      if (other === left) continue;
      expect(codeOf(written, { snapshot: writtenBy([leaveRoundIn(other).first]).snapshot }), `${left} with the public state of ${other}`).toBe('ROUND_STATE_MISMATCH');
    }
  });

  it('events that cannot be read, are not numbered one by one, or do not make a round: no start', () => {
    const { first } = leaveRoundIn('CRASHED');
    const written = writtenBy([first]);
    const tail = tailOf(written.events);
    expect(codeOf(written, { tail: ['', ...tail] })).toBe('EVENT_STREAM_UNREADABLE');
    expect(codeOf(written, { tail: ['{"type":"engine.round_crashed"}', ...tail.slice(1)] })).toBe('EVENT_STREAM_UNREADABLE');
    expect(codeOf(written, { tail: [...tail.slice(0, 2), ...tail.slice(3)] })).toBe('EVENT_STREAM_NOT_CONTIGUOUS');
    // The opening is missing (stream cut): the round cannot be rebuilt.
    expect(codeOf(written, { tail: tail.slice(0, -1) })).toBe('LAST_ROUND_UNREADABLE');
    // Only events about bets: nothing says where the last round stands.
    expect(codeOf(written, { tail: tail.filter((payload) => payload.includes('"engine.cashout_decided"')) })).toBe('LAST_ROUND_UNREADABLE');
    // A crash without a start; an invalidation "in BETTING" of a round that had started.
    const renumber = (payloads: string[]): string[] => payloads.map((payload, index) => JSON.stringify({ ...(JSON.parse(payload) as object), seq: 1_000 - index }));
    expect(codeOf(written, { tail: renumber(without(written.events, 'engine.round_started')) })).toBe('EVENT_STREAM_INCONSISTENT');
    const voided = writtenBy([leaveRoundIn('VOIDED').first]);
    expect(codeOf(voided, { tail: renumber(without(voided.events, 'engine.round_started')) })).toBe('EVENT_STREAM_INCONSISTENT');
  });

  it('last round archived: nothing to take over, provided the public state shows that round archived', () => {
    const { first } = leaveRoundIn('BETTING');
    const settledAt = first.output.outputs.findIndex((output) => output.kind === 'EVENT' && output.event.type === 'engine.round_settled');
    first.output.outputs.splice(settledAt + 2);
    const written = writtenBy([first]);
    expect(codeOf(written)).toBe('NONE');
    expect(codeOf(written, { snapshot: null })).toBe('ROUND_STATE_MISMATCH');
    expect(codeOf(written, { snapshot: writtenBy([leaveRoundIn('RUNNING').first]).snapshot })).toBe('ROUND_STATE_MISMATCH');
  });

  it('no event left to read: accepted only if the public state shows no round in progress', () => {
    const { first } = leaveRoundIn('RUNNING');
    const written = writtenBy([first]);
    expect(codeOf(written, { tail: [] })).toBe('ROUND_STATE_MISMATCH');
    expect(codeOf(written, { tail: [], snapshot: null })).toBe('NONE');
  });
});

describe('a transition of a round is never cut in two batches (engine writer)', () => {
  const event = (seq: number): WriteOp => ({ kind: 'EVENT', seq, json: '{}' });
  const SNAPSHOT: WriteOp = { kind: 'SNAPSHOT', json: '{}' };
  const BROADCAST: WriteOp = { kind: 'BROADCAST', json: '{}' };
  const CURSOR: WriteOp = { kind: 'CHAIN_CURSOR', chainIndex: 1, json: '{}' };
  const ACK: WriteOp = { kind: 'ACK', stream: 'BETS', id: '1-1' };

  it('a queue within the limit leaves whole; a longer one is cut at the limit when no transition straddles it', () => {
    expect(cutOf([event(1), event(2)], 5)).toBe(2);
    expect(cutOf([event(1), event(2), event(3), ACK, event(4)], 3)).toBe(3);
    expect(cutOf([event(1)], 0)).toBe(1);
  });

  it('the public state and its announcement leave with their event; the chain cursor with its opening', () => {
    // ... decisions, then the crash: EVENT SNAPSHOT BROADCAST.
    const crash = [event(1), event(2), event(3), SNAPSHOT, BROADCAST, ACK];
    expect(cutOf(crash, 3)).toBe(5);
    expect(cutOf(crash, 4)).toBe(5);
    expect(cutOf(crash, 5)).toBe(5);
    // Settlement then opening: EVENT SNAPSHOT | CURSOR EVENT SNAPSHOT BROADCAST.
    const settleAndOpen = [event(1), SNAPSHOT, CURSOR, event(2), SNAPSHOT, BROADCAST, event(3)];
    expect(cutOf(settleAndOpen, 1)).toBe(2);
    expect(cutOf(settleAndOpen, 2)).toBe(2);
    expect(cutOf(settleAndOpen, 3)).toBe(6);
    expect(cutOf(settleAndOpen, 4)).toBe(6);
    expect(cutOf(settleAndOpen, 6)).toBe(6);
    // A broadcast that follows no public state (a refusal, a heartbeat) may open a batch.
    expect(cutOf([event(1), BROADCAST, event(2)], 1)).toBe(1);
  });

  it('the state of a room leaves with its game.state (D-121)', () => {
    const PLAY_STATE: WriteOp = { kind: 'PLAY_STATE', json: '{}' };
    // Settlement then pause: EVENT SNAPSHOT PLAY_STATE BROADCAST.
    const settleAndPause = [event(1), SNAPSHOT, PLAY_STATE, BROADCAST, ACK];
    expect(cutOf(settleAndPause, 3)).toBe(4);
    expect(cutOf(settleAndPause, 2)).toBe(2);
  });
});
