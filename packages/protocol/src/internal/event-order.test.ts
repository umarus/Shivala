import { describe, expect, it } from 'vitest';

import type { BetStatus } from '../shared/enums.js';
import { BET_STATUS_TRANSITIONS, TERMINAL_BET_STATUSES } from '../shared/transitions.js';
import { validate } from '../shared/validation.js';
import { INTERNAL_MESSAGE_CATALOG } from './catalog.js';
import { REDIS_KEYS } from './channels.js';
import { engineEventSchema } from './engine-events.js';
import type { EngineEvent } from './engine-events.js';
import {
  BET_AFFECTING_ENGINE_EVENT_TYPES,
  BET_ORDERING_STATES,
  ENGINE_EVENT_BET_EFFECTS,
  INITIAL_ENGINE_EVENT_CURSOR,
  betStatusOfOrderingState,
  classifyEngineEvent,
  engineEventCursorSchema,
} from './event-order.js';
import type { BetAffectingEngineEventType, BetOrderingState, EngineEventCursor, EngineEventDisposition } from './event-order.js';
import { ENGINE_EVENT_CURSOR_EXAMPLE, ENGINE_EVENT_EXAMPLES } from './examples.js';

/**
 * D-058 / EC-22: whatever the order in which the engine events reach the bets service, the
 * result is the one of the engine's own order. The model below is a consumer that follows
 * nothing but `classifyEngineEvent` and `ENGINE_EVENT_BET_EFFECTS`.
 */

interface ModelEvent {
  readonly type: EngineEvent['type'];
  readonly engineEpoch: number;
  readonly seq: number;
  readonly betId: string | null;
}

class ModelConsumer {
  cursor: EngineEventCursor = INITIAL_ENGINE_EVENT_CURSOR;
  readonly bets: Map<string, BetOrderingState>;
  readonly appliedSeqs: number[] = [];
  readonly anomalies: string[] = [];
  readonly dispositions: EngineEventDisposition[] = [];

  constructor(bets: Readonly<Record<string, BetOrderingState>>) {
    this.bets = new Map(Object.entries(bets));
  }

  deliver(event: ModelEvent): EngineEventDisposition {
    const disposition = classifyEngineEvent(this.cursor, event);
    this.dispositions.push(disposition);
    if (disposition === 'APPLY') {
      this.apply(event);
      this.cursor = { engineEpoch: event.engineEpoch, lastSeq: event.seq };
      this.appliedSeqs.push(event.seq);
    }
    return disposition;
  }

  /** Delivers until every event is applied or dropped; an `EARLY` event is read again later. */
  deliverAll(events: readonly ModelEvent[]): void {
    const queue = [...events];
    let guard = events.length * events.length + 10;
    while (queue.length > 0) {
      const event = queue.shift();
      if (event === undefined) break;
      if (this.deliver(event) === 'EARLY') queue.push(event);
      guard -= 1;
      if (guard < 0) throw new Error('the model consumer does not terminate');
    }
  }

  private apply(event: ModelEvent): void {
    if (!(BET_AFFECTING_ENGINE_EVENT_TYPES as readonly string[]).includes(event.type)) return;
    const effects = ENGINE_EVENT_BET_EFFECTS[event.type as BetAffectingEngineEventType];
    const targets = event.betId === null ? [...this.bets.keys()] : [event.betId];
    for (const betId of targets) {
      const state = this.bets.get(betId);
      if (state === undefined) {
        this.anomalies.push(`${event.type}:${betId}:unknown bet`);
        continue;
      }
      const cell = effects[state];
      if (cell.effect === 'ANOMALY') {
        this.anomalies.push(`${event.type}:${betId}:${state}`);
      } else if (cell.effect === 'TRANSITION') {
        const transition = BET_STATUS_TRANSITIONS.find(
          (candidate) => candidate.trigger === cell.trigger && candidate.from === betStatusOfOrderingState(state),
        );
        if (transition === undefined) throw new Error(`no transition ${cell.trigger} from ${state}`);
        this.bets.set(betId, transition.to as Exclude<BetStatus, 'PENDING'>);
      }
    }
  }
}

/** Deterministic pseudo-random generator (mulberry32): the test replays identically. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    const a = copy[index] as T;
    copy[index] = copy[other] as T;
    copy[other] = a;
  }
  return copy;
}

interface Scenario {
  readonly initial: Record<string, BetOrderingState>;
  readonly events: ModelEvent[];
  /** Final status of each bet, written by the generator from the game rules, not from the table. */
  readonly expected: Record<string, BetStatus>;
}

/** A round as an engine that follows its contract would write it (D-035, SPEC §8). */
function generateScenario(random: () => number, firstSeq: number, engineEpoch: number): Scenario {
  const initial: Record<string, BetOrderingState> = {};
  const expected: Record<string, BetStatus> = {};
  const events: ModelEvent[] = [];
  let seq = firstSeq;
  const emit = (type: EngineEvent['type'], betId: string | null = null): void => {
    events.push({ type, engineEpoch, seq, betId });
    seq += 1;
  };
  const end = (['CRASHED', 'VOIDED_RUNNING', 'VOIDED_BETTING'] as const)[Math.floor(random() * 3)] ?? 'CRASHED';
  const betCount = 2 + Math.floor(random() * 6);
  const fates = Array.from({ length: betCount }, (_unused, index) => ({
    betId: `b-${String(firstSeq)}-${String(index)}`,
    fate: (['UNSUBMITTED', 'LATE', 'PLAYS', 'PLAYS', 'CASHES', 'CASHES', 'CANCELS', 'CANCEL_REFUSED'] as const)[
      Math.floor(random() * 8)
    ] ?? 'PLAYS',
  }));

  emit('engine.round_opened');
  for (const { betId, fate } of fates) {
    initial[betId] = fate === 'UNSUBMITTED' ? 'PENDING_UNSUBMITTED' : 'PENDING_SUBMITTED';
    if (fate === 'UNSUBMITTED' || fate === 'LATE') continue;
    emit('engine.bet_registered', betId);
    if (fate === 'CANCELS') emit('engine.bet_unregistered', betId);
  }
  if (end !== 'VOIDED_BETTING') {
    emit('engine.round_started');
    for (const { betId, fate } of fates) {
      if (fate === 'CANCEL_REFUSED') emit('engine.cancel_refused', betId);
      if (fate === 'CASHES') emit('engine.cashout_decided', betId);
      // Half of the late bets are refused during the run, the other half after the end.
      if (fate === 'LATE' && random() < 0.5) {
        emit('engine.bet_refused', betId);
        expected[betId] = 'CANCELLED';
      }
    }
  }
  emit(end === 'CRASHED' ? 'engine.round_crashed' : 'engine.round_voided');
  for (const { betId, fate } of fates) {
    const voided = end !== 'CRASHED';
    if (fate === 'LATE' && expected[betId] === undefined) {
      emit('engine.bet_refused', betId);
      expected[betId] = voided ? 'REFUNDED' : 'CANCELLED';
    } else if (fate === 'UNSUBMITTED') {
      expected[betId] = end === 'VOIDED_BETTING' ? 'REFUNDED' : 'CANCELLED';
    } else if (fate === 'CANCELS') {
      expected[betId] = 'CANCELLED';
    } else if (fate === 'CASHES' && end !== 'VOIDED_BETTING') {
      expected[betId] = 'CASHED';
    } else if (fate !== 'LATE') {
      expected[betId] = voided ? 'REFUNDED' : 'LOST';
    }
  }
  emit('engine.round_settled');
  return { initial, events, expected };
}

const statuses = (consumer: ModelConsumer): Record<string, BetStatus> =>
  Object.fromEntries([...consumer.bets].map(([betId, state]) => [betId, betStatusOfOrderingState(state)]));

describe('engine events carry their epoch and their position (D-058, D-059)', () => {
  it('every engine event requires engineEpoch and seq, integers from 1', () => {
    for (const example of Object.values(ENGINE_EVENT_EXAMPLES)) {
      expect(validate(engineEventSchema, example).ok, example.type).toBe(true);
      for (const field of ['engineEpoch', 'seq'] as const) {
        const { [field]: _removed, ...rest } = example;
        expect(validate(engineEventSchema, rest).ok, `${example.type} without ${field}`).toBe(false);
        for (const bad of [0, -1, 1.5, '3', null]) {
          expect(validate(engineEventSchema, { ...example, [field]: bad }).ok, `${example.type} ${field}`).toBe(false);
        }
      }
    }
  });

  it('the examples occupy distinct, increasing positions', () => {
    const seqs = Object.values(ENGINE_EVENT_EXAMPLES).map((example) => example.seq);
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it('the events of the bets service and the gateway command carry neither', () => {
    for (const descriptor of INTERNAL_MESSAGE_CATALOG.filter((candidate) => candidate.from !== 'engine')) {
      const entries: unknown = Reflect.get(descriptor.schema, 'entries');
      expect(Object.keys(entries as object), descriptor.type).not.toContain('engineEpoch');
      expect(Object.keys(entries as object), descriptor.type).not.toContain('seq');
    }
  });

  it('the cursor and the epoch have their Redis keys and the cursor its schema', () => {
    expect(REDIS_KEYS.engineEpoch).toBe('shivala:engine:epoch');
    expect(REDIS_KEYS.engineEventCursor).toBe('shivala:engine:event-cursor');
    expect(validate(engineEventCursorSchema, ENGINE_EVENT_CURSOR_EXAMPLE).ok).toBe(true);
    expect(validate(engineEventCursorSchema, INITIAL_ENGINE_EVENT_CURSOR).ok).toBe(true);
    expect(validate(engineEventCursorSchema, { engineEpoch: 1, lastSeq: -1 }).ok).toBe(false);
    expect(validate(engineEventCursorSchema, { engineEpoch: 1, lastSeq: 1, roundId: 'r-1' }).ok).toBe(false);
  });
});

describe('ordering rule: classifyEngineEvent (D-058 O-1 to O-4, D-059)', () => {
  const cursor: EngineEventCursor = { engineEpoch: 3, lastSeq: 10 };

  it.each([
    ['the next event of the same epoch', { engineEpoch: 3, seq: 11 }, 'APPLY'],
    ['the next event, written by a newer engine', { engineEpoch: 4, seq: 11 }, 'APPLY'],
    ['an event already applied', { engineEpoch: 3, seq: 10 }, 'DUPLICATE'],
    ['an old event of an older epoch, already applied', { engineEpoch: 2, seq: 4 }, 'DUPLICATE'],
    ['an event that arrives before its predecessor', { engineEpoch: 3, seq: 12 }, 'EARLY'],
    ['an event far ahead, from a newer engine', { engineEpoch: 5, seq: 40 }, 'EARLY'],
    ['the next position claimed by a deposed engine', { engineEpoch: 2, seq: 11 }, 'STALE'],
    ['a later position claimed by a deposed engine', { engineEpoch: 1, seq: 30 }, 'STALE'],
    ['an applied position claimed by a newer engine', { engineEpoch: 4, seq: 10 }, 'CONFLICT'],
  ] as const)('%s -> %s', (_label, event, expected) => {
    expect(classifyEngineEvent(cursor, event)).toBe(expected);
  });

  it('starts at seq 1, whatever the epoch of the first engine', () => {
    expect(classifyEngineEvent(INITIAL_ENGINE_EVENT_CURSOR, { engineEpoch: 1, seq: 1 })).toBe('APPLY');
    expect(classifyEngineEvent(INITIAL_ENGINE_EVENT_CURSOR, { engineEpoch: 7, seq: 1 })).toBe('APPLY');
    expect(classifyEngineEvent(INITIAL_ENGINE_EVENT_CURSOR, { engineEpoch: 1, seq: 2 })).toBe('EARLY');
  });

  it('exactly one position is applicable at any time: cursor + 1', () => {
    for (let seq = 1; seq <= 30; seq += 1) {
      for (let engineEpoch = 1; engineEpoch <= 5; engineEpoch += 1) {
        const applies = classifyEngineEvent(cursor, { engineEpoch, seq }) === 'APPLY';
        expect(applies, `${String(engineEpoch)}/${String(seq)}`).toBe(seq === 11 && engineEpoch >= 3);
      }
    }
  });
});

describe('effect table of the engine events (D-058 O-5 to O-8)', () => {
  it('covers every bet-affecting event and every state', () => {
    expect(Object.keys(ENGINE_EVENT_BET_EFFECTS).sort()).toEqual([...BET_AFFECTING_ENGINE_EVENT_TYPES].sort());
    for (const type of BET_AFFECTING_ENGINE_EVENT_TYPES) {
      expect(Object.keys(ENGINE_EVENT_BET_EFFECTS[type]).sort()).toEqual([...BET_ORDERING_STATES].sort());
    }
    const engineTypes = INTERNAL_MESSAGE_CATALOG.filter((descriptor) => descriptor.from === 'engine').map(
      (descriptor) => descriptor.type,
    );
    expect(engineTypes.filter((type) => !(BET_AFFECTING_ENGINE_EVENT_TYPES as readonly string[]).includes(type)).sort()).toEqual([
      'engine.round_opened',
      'engine.round_settled',
    ]);
  });

  it('every transition of the table exists in BET_STATUS_TRANSITIONS, from the status of the state', () => {
    const used = new Set<string>();
    for (const type of BET_AFFECTING_ENGINE_EVENT_TYPES) {
      for (const state of BET_ORDERING_STATES) {
        const cell = ENGINE_EVENT_BET_EFFECTS[type][state];
        if (cell.effect !== 'TRANSITION') continue;
        const from = betStatusOfOrderingState(state);
        const found = BET_STATUS_TRANSITIONS.some((transition) => transition.from === from && transition.trigger === cell.trigger);
        expect(found, `${type} on ${state}: ${cell.trigger}`).toBe(true);
        used.add(cell.trigger);
      }
    }
    // Every trigger that an engine event causes is reachable; DEBIT_REFUSED is the bets service's own.
    const engineTriggers = BET_STATUS_TRANSITIONS.map((transition) => transition.trigger).filter((trigger) => trigger !== 'DEBIT_REFUSED');
    expect([...used].sort()).toEqual([...new Set(engineTriggers)].sort());
  });

  it('never moves a bet out of a final status', () => {
    for (const type of BET_AFFECTING_ENGINE_EVENT_TYPES) {
      for (const status of TERMINAL_BET_STATUSES) {
        expect(ENGINE_EVENT_BET_EFFECTS[type][status].effect, `${type} on ${status}`).not.toBe('TRANSITION');
      }
    }
  });

  it('a cashout decision is applied or reported, never silently ignored (no gain lost)', () => {
    const cells = ENGINE_EVENT_BET_EFFECTS['engine.cashout_decided'];
    expect(cells.ACTIVE).toEqual({ effect: 'TRANSITION', trigger: 'CASHOUT_DECIDED' });
    for (const state of BET_ORDERING_STATES) {
      expect(cells[state].effect, state).not.toBe('NO_EFFECT');
    }
  });

  it('round_started refunds nothing the engine may still make play', () => {
    const cells = ENGINE_EVENT_BET_EFFECTS['engine.round_started'];
    expect(cells.PENDING_SUBMITTED).toEqual({ effect: 'NO_EFFECT' });
    expect(cells.ACTIVE).toEqual({ effect: 'NO_EFFECT' });
    expect(cells.PENDING_UNSUBMITTED).toEqual({ effect: 'TRANSITION', trigger: 'DEBIT_UNRESOLVED_AT_CLOSE' });
  });

  it('a voided round keeps the confirmed cashouts and refunds the rest (SPEC §8)', () => {
    const cells = ENGINE_EVENT_BET_EFFECTS['engine.round_voided'];
    expect(cells.CASHED).toEqual({ effect: 'NO_EFFECT' });
    for (const state of ['PENDING_UNSUBMITTED', 'PENDING_SUBMITTED', 'ACTIVE'] as const) {
      expect(cells[state]).toEqual({ effect: 'TRANSITION', trigger: 'ROUND_VOIDED' });
    }
  });
});

describe('EC-22: no arrival order loses a gain or refunds a bet that plays', () => {
  const event = (type: EngineEvent['type'], seq: number, betId: string | null = null, engineEpoch = 1): ModelEvent => ({
    type,
    engineEpoch,
    seq,
    betId,
  });

  it('the crash read before the cashout decision: the bet is CASHED, not LOST', () => {
    const consumer = new ModelConsumer({ b1: 'ACTIVE' });
    consumer.cursor = { engineEpoch: 1, lastSeq: 4 };
    const decided = event('engine.cashout_decided', 5, 'b1');
    const crashed = event('engine.round_crashed', 6);
    expect(consumer.deliver(crashed)).toBe('EARLY');
    expect(consumer.bets.get('b1')).toBe('ACTIVE');
    expect(consumer.deliver(decided)).toBe('APPLY');
    expect(consumer.deliver(crashed)).toBe('APPLY');
    expect(consumer.bets.get('b1')).toBe('CASHED');
    expect(consumer.anomalies).toEqual([]);
  });

  it('the start read before the registration: the bet plays, its debit is not rolled back', () => {
    const consumer = new ModelConsumer({ b1: 'PENDING_SUBMITTED' });
    consumer.cursor = { engineEpoch: 1, lastSeq: 1 };
    const registered = event('engine.bet_registered', 2, 'b1');
    const started = event('engine.round_started', 3);
    expect(consumer.deliver(started)).toBe('EARLY');
    expect(consumer.bets.get('b1')).toBe('PENDING_SUBMITTED');
    consumer.deliverAll([registered, started]);
    expect(consumer.bets.get('b1')).toBe('ACTIVE');
    expect(consumer.anomalies).toEqual([]);
  });

  it('the voiding read before a cashout decided earlier: the cashout stands', () => {
    const consumer = new ModelConsumer({ b1: 'ACTIVE', b2: 'ACTIVE' });
    consumer.cursor = { engineEpoch: 1, lastSeq: 4 };
    consumer.deliverAll([event('engine.round_voided', 6, null, 2), event('engine.cashout_decided', 5, 'b1')]);
    expect(statuses(consumer)).toEqual({ b1: 'CASHED', b2: 'REFUNDED' });
  });

  it('a deposed engine cannot add a decision after the takeover (EC-32)', () => {
    const consumer = new ModelConsumer({ b1: 'ACTIVE' });
    consumer.cursor = { engineEpoch: 1, lastSeq: 4 };
    expect(consumer.deliver(event('engine.round_voided', 5, null, 2))).toBe('APPLY');
    expect(consumer.deliver(event('engine.cashout_decided', 6, 'b1', 1))).toBe('STALE');
    expect(consumer.deliver(event('engine.round_crashed', 7, null, 1))).toBe('STALE');
    expect(statuses(consumer)).toEqual({ b1: 'REFUNDED' });
    expect(consumer.anomalies).toEqual([]);
  });

  it('a redelivered event has no second effect', () => {
    const consumer = new ModelConsumer({ b1: 'ACTIVE' });
    consumer.cursor = { engineEpoch: 1, lastSeq: 4 };
    const decided = event('engine.cashout_decided', 5, 'b1');
    expect(consumer.deliver(decided)).toBe('APPLY');
    expect(consumer.deliver(decided)).toBe('DUPLICATE');
    expect(consumer.appliedSeqs).toEqual([5]);
  });

  it('500 generated rounds, each delivered in 4 random orders with duplicates: same result as the engine order', () => {
    const random = mulberry32(20_261_128);
    let rounds = 0;
    let deliveries = 0;
    let seq = 1;
    for (let index = 0; index < 500; index += 1) {
      const scenario = generateScenario(random, seq, 1 + Math.floor(index / 100));
      const before: EngineEventCursor = { engineEpoch: scenario.events[0]?.engineEpoch ?? 1, lastSeq: seq - 1 };
      seq += scenario.events.length;

      const inOrder = new ModelConsumer(scenario.initial);
      inOrder.cursor = before;
      inOrder.deliverAll(scenario.events);
      expect(inOrder.anomalies, `round ${String(index)}`).toEqual([]);
      expect(statuses(inOrder), `round ${String(index)}`).toEqual(scenario.expected);
      expect(inOrder.dispositions.every((disposition) => disposition === 'APPLY')).toBe(true);

      for (let order = 0; order < 4; order += 1) {
        const duplicates = scenario.events.filter(() => random() < 0.3);
        const consumer = new ModelConsumer(scenario.initial);
        consumer.cursor = before;
        const delivered = shuffled([...scenario.events, ...duplicates], random);
        consumer.deliverAll(delivered);
        deliveries += delivered.length;
        expect(statuses(consumer), `round ${String(index)}, order ${String(order)}`).toEqual(scenario.expected);
        expect(consumer.anomalies).toEqual([]);
        // O-1: each event applied exactly once, in the order of seq.
        expect(consumer.appliedSeqs).toEqual(scenario.events.map((candidate) => candidate.seq));
      }
      rounds += 1;
    }
    expect(rounds).toBe(500);
    expect(deliveries).toBeGreaterThan(500 * 4 * 5);
  });
});
