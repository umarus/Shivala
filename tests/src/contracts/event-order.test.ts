import {
  BET_AFFECTING_ENGINE_EVENT_TYPES,
  BET_ORDERING_STATES,
  BET_STATUS_TRANSITIONS,
  ENGINE_EVENT_BET_EFFECTS,
  ENGINE_EVENT_DISPOSITIONS,
  INITIAL_ENGINE_EVENT_CURSOR,
  betStatusOfOrderingState,
  classifyEngineEvent,
  deriveEventId,
} from '@shivala/protocol';
import type { BetAffectingEngineEventType, BetOrderingState, EngineEventCursor } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { createTestPrng } from '../fairness/prng.js';

/**
 * J1-CS1 — independent check of the rule that replaced the "tolerance to disorder" (gap EC-22):
 * D-058 and D-059, docs/ARCHITECTURE.md §8.9, invariants O-1 to O-9.
 *
 * What is taken from the contract: `classifyEngineEvent`, `ENGINE_EVENT_BET_EFFECTS` and the
 * transition table. Everything else is mine: the reading of the classification table, the
 * reviewed effect table, the model of an engine that writes a history, the model of a bets
 * service that receives it in any order, and the ground truth each bet is compared with.
 *
 * The question asked of the model: is there an ARRIVAL order (with duplicates and redeliveries)
 * that loses a win or refunds a bet the engine plays? Answer: none found, exhaustively on a
 * small history and at random on generated ones. What the model also shows, and what an
 * arrival order has nothing to do with, is at the end: gaps EC-43 and EC-44.
 *
 * No service exists: this is a check of the RULE, not of the code of J2-M4.
 */

// ---------------------------------------------------------------------------
// 1. Classification: my reading of the table of ARCHITECTURE §8.9
// ---------------------------------------------------------------------------

type Disposition = (typeof ENGINE_EVENT_DISPOSITIONS)[number];

/** Written from the five rows of the document, in the order of the document. */
function dispositionFromTheDocument(cursor: EngineEventCursor, event: { engineEpoch: number; seq: number }): Disposition {
  const next = cursor.lastSeq + 1;
  if (event.seq === next && event.engineEpoch >= cursor.engineEpoch) {
    return 'APPLY';
  }
  if (event.seq > cursor.lastSeq && event.engineEpoch < cursor.engineEpoch) {
    return 'STALE';
  }
  if (event.seq > next) {
    return 'EARLY';
  }
  // `seq` <= cursor: a newer epoch claiming an applied position is a conflict; otherwise a
  // redelivery, to be confirmed by the consumer with the `eventId` kept for that position.
  return event.engineEpoch > cursor.engineEpoch ? 'CONFLICT' : 'DUPLICATE';
}

describe('D-058, D-059 — classification of an engine event against the cursor', () => {
  const cursors: EngineEventCursor[] = [];
  for (let engineEpoch = 0; engineEpoch <= 4; engineEpoch += 1) {
    for (let lastSeq = 0; lastSeq <= 6; lastSeq += 1) {
      cursors.push({ engineEpoch, lastSeq });
    }
  }
  const events: { engineEpoch: number; seq: number }[] = [];
  for (let engineEpoch = 1; engineEpoch <= 5; engineEpoch += 1) {
    for (let seq = 1; seq <= 9; seq += 1) {
      events.push({ engineEpoch, seq });
    }
  }

  it('the exported function agrees with the table of the document on every cursor and event of a grid', () => {
    let compared = 0;
    const differences: string[] = [];
    for (const cursor of cursors) {
      for (const event of events) {
        compared += 1;
        const mine = dispositionFromTheDocument(cursor, event);
        const theirs = classifyEngineEvent(cursor, event);
        if (mine !== theirs) {
          differences.push(`${JSON.stringify(cursor)} ${JSON.stringify(event)}: document ${mine}, code ${theirs}`);
        }
      }
    }
    expect(differences).toEqual([]);
    expect(compared).toBe(35 * 45);
  });

  it('O-1, O-3: one position only can be applied; an event ahead is never applied and never acknowledged', () => {
    for (const cursor of cursors) {
      const applicable = events.filter((event) => classifyEngineEvent(cursor, event) === 'APPLY');
      expect(new Set(applicable.map((event) => event.seq))).toEqual(
        applicable.length === 0 ? new Set() : new Set([cursor.lastSeq + 1]),
      );
      for (const event of events) {
        if (event.seq > cursor.lastSeq + 1 && event.engineEpoch >= cursor.engineEpoch) {
          expect(classifyEngineEvent(cursor, event)).toBe('EARLY');
        }
      }
    }
  });

  it('O-4: the answer depends on `engineEpoch` and `seq` only — the function is not given a type nor a bet', () => {
    expect(classifyEngineEvent.length).toBe(2);
    const withNoise = { engineEpoch: 1, seq: 1, type: 'engine.round_crashed', betId: 'b', status: 'LOST' };
    expect(classifyEngineEvent(INITIAL_ENGINE_EVENT_CURSOR, withNoise)).toBe('APPLY');
  });

  it('there are five dispositions, and two of them only acknowledge without applying', () => {
    expect([...ENGINE_EVENT_DISPOSITIONS].sort()).toEqual(['APPLY', 'CONFLICT', 'DUPLICATE', 'EARLY', 'STALE']);
  });

  it('the first event ever written is applied by a service that applied nothing', () => {
    expect(INITIAL_ENGINE_EVENT_CURSOR).toEqual({ engineEpoch: 0, lastSeq: 0 });
    expect(classifyEngineEvent(INITIAL_ENGINE_EVENT_CURSOR, { engineEpoch: 1, seq: 1 })).toBe('APPLY');
    expect(classifyEngineEvent(INITIAL_ENGINE_EVENT_CURSOR, { engineEpoch: 1, seq: 2 })).toBe('EARLY');
  });

  it('D-059: an event of a deposed engine at a position not applied yet is STALE; a newer epoch on an applied position is a CONFLICT', () => {
    const cursor = { engineEpoch: 3, lastSeq: 10 };
    expect(classifyEngineEvent(cursor, { engineEpoch: 2, seq: 11 })).toBe('STALE');
    expect(classifyEngineEvent(cursor, { engineEpoch: 2, seq: 40 })).toBe('STALE');
    expect(classifyEngineEvent(cursor, { engineEpoch: 4, seq: 10 })).toBe('CONFLICT');
    expect(classifyEngineEvent(cursor, { engineEpoch: 4, seq: 11 })).toBe('APPLY');
  });
});

// ---------------------------------------------------------------------------
// 2. Effect table: reviewed cell by cell
// ---------------------------------------------------------------------------

/**
 * MY table, written from the rules of the game before comparing: for each event and each
 * state of a bet, the trigger that must fire, `-` (expected, nothing to do) or `!` (cannot
 * happen if both sides follow their contracts). Columns in the order of `BET_ORDERING_STATES`:
 * pending not submitted, pending submitted, ACTIVE, CASHED, LOST, CANCELLED, REFUNDED.
 */
const REVIEWED_EFFECTS: Readonly<Record<BetAffectingEngineEventType, readonly string[]>> = {
  'engine.bet_registered': ['!', 'ENGINE_REGISTERED', '!', '!', '!', '!', '!'],
  'engine.bet_refused': ['!', 'ENGINE_REFUSED', '!', '!', '!', '!', '-'],
  'engine.bet_unregistered': ['!', '!', 'PLAYER_CANCELLED', '!', '!', '!', '!'],
  'engine.cancel_refused': ['!', '!', '-', '-', '-', '-', '-'],
  'engine.cashout_decided': ['!', '!', 'CASHOUT_DECIDED', '!', '!', '!', '!'],
  'engine.round_started': ['DEBIT_UNRESOLVED_AT_CLOSE', '-', '-', '!', '!', '-', '!'],
  'engine.round_crashed': ['!', '-', 'ROUND_CRASHED', '-', '!', '-', '!'],
  'engine.round_voided': ['ROUND_VOIDED', 'ROUND_VOIDED', 'ROUND_VOIDED', '-', '!', '-', '!'],
};

const cellOf = (type: BetAffectingEngineEventType, state: BetOrderingState): string => {
  const effect = ENGINE_EVENT_BET_EFFECTS[type][state];
  return effect.effect === 'TRANSITION' ? effect.trigger : effect.effect === 'NO_EFFECT' ? '-' : '!';
};

describe('D-058 — table of the effects (O-5, O-6, O-8), reviewed cell by cell', () => {
  it('the table has the eight events and the seven states I reviewed, and nothing else', () => {
    expect([...BET_AFFECTING_ENGINE_EVENT_TYPES].sort()).toEqual(Object.keys(REVIEWED_EFFECTS).sort());
    expect(Object.keys(ENGINE_EVENT_BET_EFFECTS).sort()).toEqual(Object.keys(REVIEWED_EFFECTS).sort());
    expect(BET_ORDERING_STATES).toEqual([
      'PENDING_UNSUBMITTED',
      'PENDING_SUBMITTED',
      'ACTIVE',
      'CASHED',
      'LOST',
      'CANCELLED',
      'REFUNDED',
    ]);
  });

  it('each of the 56 cells is the one I expect', () => {
    for (const type of BET_AFFECTING_ENGINE_EVENT_TYPES) {
      expect(BET_ORDERING_STATES.map((state) => cellOf(type, state)), type).toEqual(REVIEWED_EFFECTS[type]);
    }
  });

  it('every transition of the table exists in BET_STATUS_TRANSITIONS, from the status the bet is in', () => {
    for (const type of BET_AFFECTING_ENGINE_EVENT_TYPES) {
      for (const state of BET_ORDERING_STATES) {
        const effect = ENGINE_EVENT_BET_EFFECTS[type][state];
        if (effect.effect === 'TRANSITION') {
          const found = BET_STATUS_TRANSITIONS.filter(
            (candidate) => candidate.from === betStatusOfOrderingState(state) && candidate.trigger === effect.trigger,
          );
          expect(found, `${type} on ${state}`).toHaveLength(1);
        }
      }
    }
  });

  it('O-5, O-8: no event moves a bet out of a final status, and a cashout decision is never "nothing to do"', () => {
    for (const type of BET_AFFECTING_ENGINE_EVENT_TYPES) {
      for (const state of ['CASHED', 'LOST', 'CANCELLED', 'REFUNDED'] as const) {
        expect(ENGINE_EVENT_BET_EFFECTS[type][state].effect, `${type} on ${state}`).not.toBe('TRANSITION');
      }
    }
    for (const state of BET_ORDERING_STATES) {
      expect(ENGINE_EVENT_BET_EFFECTS['engine.cashout_decided'][state].effect, state).not.toBe('NO_EFFECT');
    }
    // A confirmed cashout stands when the round crashes or is voided afterwards.
    expect(cellOf('engine.round_crashed', 'CASHED')).toBe('-');
    expect(cellOf('engine.round_voided', 'CASHED')).toBe('-');
  });

  it('O-6: the start of the run touches only a bet that was never handed to the engine', () => {
    const touched = BET_ORDERING_STATES.filter(
      (state) => ENGINE_EVENT_BET_EFFECTS['engine.round_started'][state].effect === 'TRANSITION',
    );
    expect(touched).toEqual(['PENDING_UNSUBMITTED']);
  });

  it('a bet is lost in one case only: ACTIVE when the crash is applied', () => {
    const losing: string[] = [];
    for (const type of BET_AFFECTING_ENGINE_EVENT_TYPES) {
      for (const state of BET_ORDERING_STATES) {
        const effect = ENGINE_EVENT_BET_EFFECTS[type][state];
        if (effect.effect === 'TRANSITION' && effect.trigger === 'ROUND_CRASHED') {
          losing.push(`${type} on ${state}`);
        }
      }
    }
    expect(losing).toEqual(['engine.round_crashed on ACTIVE']);
  });
});

// ---------------------------------------------------------------------------
// 3. Model: an engine writes a history, a bets service receives it in any order
// ---------------------------------------------------------------------------

type EventType = BetAffectingEngineEventType | 'engine.round_opened' | 'engine.round_settled';

interface ModelEvent {
  readonly type: EventType;
  readonly roundId: string;
  readonly betId: string | null;
  readonly eventId: string;
  engineEpoch: number;
  seq: number;
}

/** What the bets service does on its own, serialised with the application of events (O-2, O-7). */
interface OwnAction {
  readonly kind: 'INSERT' | 'SUBMIT' | 'DEBIT_REFUSED';
  readonly betId: string;
  readonly roundId: string;
}

/** What the ENGINE did with a bet: the truth the bets service must end up with. */
interface Truth {
  readonly status: 'CASHED' | 'LOST' | 'CANCELLED' | 'REFUNDED';
  readonly movements: readonly string[];
  /** The engine registered the bet and neither unregistered it nor saw its round voided. */
  readonly played: boolean;
  readonly cashed: boolean;
}

interface History {
  readonly events: readonly ModelEvent[];
  /** Own actions, keyed by the `seq` of the event they are done just BEFORE applying. */
  readonly ownActions: ReadonlyMap<number, readonly OwnAction[]>;
  readonly truth: ReadonlyMap<string, Truth>;
}

interface BetRow {
  state: BetOrderingState;
  readonly roundId: string;
  readonly movements: string[];
}

interface Outcome {
  readonly bets: Readonly<Record<string, { status: string; movements: readonly string[] }>>;
  readonly anomalies: readonly string[];
  readonly stale: number;
  readonly conflicts: readonly string[];
  readonly cursor: EngineEventCursor;
  readonly appliedOnce: boolean;
}

const BET_SCOPED: readonly EventType[] = [
  'engine.bet_registered',
  'engine.bet_refused',
  'engine.bet_unregistered',
  'engine.cancel_refused',
  'engine.cashout_decided',
];
const ROUND_SCOPED: readonly EventType[] = ['engine.round_started', 'engine.round_crashed', 'engine.round_voided'];

const isBetAffecting = (type: EventType): type is BetAffectingEngineEventType =>
  (BET_AFFECTING_ENGINE_EVENT_TYPES as readonly string[]).includes(type);

/**
 * A bets service that follows the rule to the letter: it classifies each delivery with
 * `classifyEngineEvent`, applies with `ENGINE_EVENT_BET_EFFECTS`, and looks at nothing else.
 * `arrivals` is the order in which events reach it; an event that is not acknowledged comes
 * back later, after everything that is already waiting.
 */
function consume(history: Pick<History, 'ownActions'>, arrivals: readonly ModelEvent[]): Outcome {
  let cursor: EngineEventCursor = { ...INITIAL_ENGINE_EVENT_CURSOR };
  const appliedIds = new Map<number, string>();
  const applications = new Map<string, number>();
  const bets = new Map<string, BetRow>();
  const anomalies: string[] = [];
  const conflicts: string[] = [];
  let stale = 0;

  const move = (betId: string, row: BetRow, trigger: string): void => {
    const transition = BET_STATUS_TRANSITIONS.find(
      (candidate) => candidate.from === betStatusOfOrderingState(row.state) && candidate.trigger === trigger,
    );
    if (transition === undefined) {
      throw new Error(`model: no transition ${trigger} from ${row.state} (bet ${betId})`);
    }
    row.state = transition.to;
    if (transition.walletMovement !== null) {
      row.movements.push(transition.walletMovement);
    }
  };

  const own = (action: OwnAction): void => {
    if (action.kind === 'INSERT') {
      bets.set(action.betId, { state: 'PENDING_UNSUBMITTED', roundId: action.roundId, movements: [] });
      return;
    }
    const row = bets.get(action.betId);
    if (row === undefined || row.state !== 'PENDING_UNSUBMITTED') {
      throw new Error(`model: own action ${action.kind} on a bet that is not pending (${action.betId})`);
    }
    if (action.kind === 'SUBMIT') {
      row.state = 'PENDING_SUBMITTED';
    } else {
      move(action.betId, row, 'DEBIT_REFUSED');
    }
  };

  const effectOn = (event: ModelEvent, betId: string, row: BetRow): void => {
    if (!isBetAffecting(event.type)) {
      return;
    }
    const effect = ENGINE_EVENT_BET_EFFECTS[event.type][row.state];
    if (effect.effect === 'ANOMALY') {
      anomalies.push(`${event.type} (seq ${String(event.seq)}) on ${row.state} bet ${betId}`);
    } else if (effect.effect === 'TRANSITION') {
      move(betId, row, effect.trigger);
    }
  };

  const apply = (event: ModelEvent): void => {
    for (const action of history.ownActions.get(event.seq) ?? []) {
      own(action);
    }
    if (BET_SCOPED.includes(event.type)) {
      const row = event.betId === null ? undefined : bets.get(event.betId);
      if (event.betId === null || row === undefined) {
        anomalies.push(`${event.type} (seq ${String(event.seq)}) names an unknown bet`);
      } else {
        effectOn(event, event.betId, row);
      }
    } else if (ROUND_SCOPED.includes(event.type)) {
      for (const [betId, row] of bets) {
        if (row.roundId === event.roundId) {
          effectOn(event, betId, row);
        }
      }
    }
    cursor = { engineEpoch: event.engineEpoch, lastSeq: event.seq };
    appliedIds.set(event.seq, event.eventId);
    applications.set(event.eventId, (applications.get(event.eventId) ?? 0) + 1);
  };

  const waiting = [...arrivals];
  let steps = 0;
  const limit = (arrivals.length + 2) * (arrivals.length + 2) + 16;
  let idle = 0;
  while (waiting.length > 0 && idle <= waiting.length) {
    steps += 1;
    if (steps > limit) {
      throw new Error('model: the consumer does not terminate');
    }
    const event = waiting.shift();
    if (event === undefined) {
      break;
    }
    const disposition = classifyEngineEvent(cursor, event);
    if (disposition === 'APPLY') {
      apply(event);
      idle = 0;
    } else if (disposition === 'EARLY') {
      waiting.push(event); // not acknowledged: read again later (O-3)
      idle += 1;
    } else if (disposition === 'DUPLICATE') {
      // Acknowledged only if it is the event kept for that position.
      if (appliedIds.get(event.seq) !== event.eventId) {
        conflicts.push(`another event at applied position ${String(event.seq)}`);
      }
      idle = 0;
    } else if (disposition === 'STALE') {
      stale += 1;
      idle = 0;
    } else {
      conflicts.push(`newer epoch at applied position ${String(event.seq)}`);
      idle = 0;
    }
  }

  const view: Record<string, { status: string; movements: readonly string[] }> = {};
  for (const [betId, row] of bets) {
    view[betId] = { status: betStatusOfOrderingState(row.state), movements: [...row.movements] };
  }
  return {
    bets: view,
    anomalies,
    stale,
    conflicts,
    cursor,
    appliedOnce: [...applications.values()].every((count) => count === 1),
  };
}

/** Numbers the events 1, 2, 3… in the order the engine wrote them. */
const numbered = (events: ModelEvent[]): ModelEvent[] => {
  events.forEach((event, index) => {
    event.seq = index + 1;
  });
  return events;
};

const event = (type: EventType, roundId: string, engineEpoch: number, betId: string | null = null): ModelEvent => ({
  type,
  roundId,
  betId,
  eventId: betId === null ? deriveEventId(type, roundId) : deriveEventId(type, roundId, betId),
  engineEpoch,
  seq: 0,
});

/** Every permutation of `items` (Heap's algorithm), handed to `visit` one at a time. */
function forEachPermutation<T>(items: readonly T[], visit: (permutation: readonly T[]) => void): number {
  const work = [...items];
  const counters = work.map(() => 0);
  let count = 1;
  visit(work);
  let index = 0;
  while (index < work.length) {
    const counter = counters[index] ?? 0;
    if (counter < index) {
      const other = index % 2 === 0 ? 0 : counter;
      const a = work[other] as T;
      work[other] = work[index] as T;
      work[index] = a;
      count += 1;
      visit(work);
      counters[index] = counter + 1;
      index = 0;
    } else {
      counters[index] = 0;
      index += 1;
    }
  }
  return count;
}

describe('D-058 — the two scenarios of gap EC-22, one by one', () => {
  // One round, one bet that the engine registers, cashes out, then the round crashes.
  const R = 'r-1';
  const B = 'b-1';
  const events = numbered([
    event('engine.round_opened', R, 1),
    event('engine.bet_registered', R, 1, B),
    event('engine.round_started', R, 1),
    event('engine.cashout_decided', R, 1, B),
    event('engine.round_crashed', R, 1),
    event('engine.round_settled', R, 1),
  ]);
  const [opened, registered, started, decided, crashed, settled] = events as [
    ModelEvent,
    ModelEvent,
    ModelEvent,
    ModelEvent,
    ModelEvent,
    ModelEvent,
  ];
  const history = {
    ownActions: new Map([[registered.seq, [{ kind: 'INSERT', betId: B, roundId: R }, { kind: 'SUBMIT', betId: B, roundId: R }] as const]]),
  };
  const won = { [B]: { status: 'CASHED', movements: ['CREDIT'] } };

  it('in the order the engine wrote them: the bet is CASHED and credited once', () => {
    const outcome = consume(history, events);
    expect(outcome.bets).toEqual(won);
    expect(outcome.anomalies).toEqual([]);
    expect(outcome.cursor).toEqual({ engineEpoch: 1, lastSeq: 6 });
  });

  it('EC-22, scenario 1 — the crash arrives before the cashout decision: the win is NOT lost any more', () => {
    const outcome = consume(history, [opened, registered, started, crashed, decided, settled]);
    expect(outcome.bets).toEqual(won);
    expect(outcome.anomalies).toEqual([]);
  });

  it('EC-22, scenario 2 — the start arrives before the registration: a bet the engine plays is NOT refunded any more', () => {
    const outcome = consume(history, [opened, started, registered, decided, crashed, settled]);
    expect(outcome.bets).toEqual(won);
    expect(outcome.anomalies).toEqual([]);
  });

  it('EC-22 — the rule gives the same result whatever the arrival order: all 720 orders of this round', () => {
    const results = new Set<string>();
    const count = forEachPermutation(events, (arrivals) => {
      const outcome = consume(history, arrivals);
      results.add(JSON.stringify([outcome.bets, outcome.anomalies, outcome.conflicts, outcome.cursor, outcome.appliedOnce]));
    });
    expect(count).toBe(720);
    expect([...results]).toEqual([JSON.stringify([won, [], [], { engineEpoch: 1, lastSeq: 6 }, true])]);
  });
});

describe('D-058 — search for an arrival order that loses a win or refunds a played bet', () => {
  /**
   * One round with every kind of bet at once:
   * - b-win: registered, cashed out;                    - b-lose: registered, lost at the crash;
   * - b-late: submitted, read too late, refused AFTER the crash;
   * - b-none: never submitted (debit without answer), refused at the start.
   */
  const R = 'r-7';
  const events = numbered([
    event('engine.round_opened', R, 1),
    event('engine.bet_registered', R, 1, 'b-win'),
    event('engine.bet_registered', R, 1, 'b-lose'),
    event('engine.round_started', R, 1),
    event('engine.cashout_decided', R, 1, 'b-win'),
    event('engine.round_crashed', R, 1),
    event('engine.bet_refused', R, 1, 'b-late'),
    event('engine.round_settled', R, 1),
  ]);
  const history = {
    ownActions: new Map<number, readonly OwnAction[]>([
      [
        2,
        [
          { kind: 'INSERT', betId: 'b-win', roundId: R },
          { kind: 'SUBMIT', betId: 'b-win', roundId: R },
          { kind: 'INSERT', betId: 'b-lose', roundId: R },
          { kind: 'SUBMIT', betId: 'b-lose', roundId: R },
        ],
      ],
      [
        4,
        [
          { kind: 'INSERT', betId: 'b-late', roundId: R },
          { kind: 'SUBMIT', betId: 'b-late', roundId: R },
          { kind: 'INSERT', betId: 'b-none', roundId: R },
        ],
      ],
    ]),
  };
  const expected = {
    'b-win': { status: 'CASHED', movements: ['CREDIT'] },
    'b-lose': { status: 'LOST', movements: [] },
    'b-late': { status: 'CANCELLED', movements: ['ROLLBACK'] },
    'b-none': { status: 'CANCELLED', movements: ['ROLLBACK'] },
  };

  it('exhaustive: the 40 320 arrival orders of this round all give the engine\'s result, with no anomaly', () => {
    let wrong = 0;
    let firstWrong = '';
    const count = forEachPermutation(events, (arrivals) => {
      const outcome = consume(history, arrivals);
      const fine =
        JSON.stringify(outcome.bets) === JSON.stringify(expected) &&
        outcome.anomalies.length === 0 &&
        outcome.conflicts.length === 0 &&
        outcome.appliedOnce &&
        outcome.cursor.lastSeq === events.length;
      if (!fine) {
        wrong += 1;
        firstWrong ||= `${arrivals.map((arrival) => arrival.seq).join(',')} -> ${JSON.stringify(outcome)}`;
      }
    });
    expect(count).toBe(40_320);
    expect(firstWrong).toBe('');
    expect(wrong).toBe(0);
  });

  it('O-1: every event redelivered three times, in a scrambled order, is applied exactly once', () => {
    const prng = createTestPrng(20_261_128);
    for (let run = 0; run < 200; run += 1) {
      const arrivals = [...events, ...events, ...events];
      for (let index = arrivals.length - 1; index > 0; index -= 1) {
        const other = prng.nextUint32() % (index + 1);
        const kept = arrivals[index] as ModelEvent;
        arrivals[index] = arrivals[other] as ModelEvent;
        arrivals[other] = kept;
      }
      const outcome = consume(history, arrivals);
      expect(outcome.bets).toEqual(expected);
      expect(outcome.appliedOnce).toBe(true);
      expect(outcome.anomalies).toEqual([]);
      expect(outcome.conflicts).toEqual([]);
    }
  });

  it('O-3, O-9: while an event is missing, nothing after it is applied — the crash does not turn a bet LOST', () => {
    // The cashout decision (seq 5) never arrives.
    const outcome = consume(
      history,
      events.filter((candidate) => candidate.seq !== 5),
    );
    expect(outcome.cursor).toEqual({ engineEpoch: 1, lastSeq: 4 });
    expect(outcome.bets['b-win']).toEqual({ status: 'ACTIVE', movements: [] });
    expect(outcome.bets['b-lose']).toEqual({ status: 'ACTIVE', movements: [] });
  });
});

// ---------------------------------------------------------------------------
// 4. Generated histories
// ---------------------------------------------------------------------------

/**
 * Writes the history of a few rounds as an engine that follows its contract would (D-035,
 * D-036, D-037, D-059): one answer per submitted bet, a registration or an unregistration
 * only before the start, a cashout only between the start and the end, a takeover that bumps
 * the epoch and voids the interrupted round. The bets service's own actions are placed where
 * its contract allows them: a bet is recorded after the opening is applied and submitted
 * before the start or the voiding is applied (O-7), and before the engine's answer exists.
 */
function generateHistory(seed: number): History {
  const prng = createTestPrng(seed);
  const chance = (percent: number): boolean => prng.nextUint32() % 100 < percent;
  const pick = (low: number, high: number): number => low + (prng.nextUint32() % (high - low + 1));
  const shuffle = <T>(items: T[]): T[] => {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const other = prng.nextUint32() % (index + 1);
      const kept = items[index] as T;
      items[index] = items[other] as T;
      items[other] = kept;
    }
    return items;
  };

  const log: ModelEvent[] = [];
  const truth = new Map<string, Truth>();
  /** For each bet: own actions to place between two events of the log (indexes in `log`). */
  const placements: { betId: string; roundId: string; after: ModelEvent; notAfter: ModelEvent; submit: boolean; debitRefused: boolean }[] = [];
  let epoch = 1;
  const rounds = pick(2, 4);

  for (let roundNumber = 1; roundNumber <= rounds; roundNumber += 1) {
    const roundId = `r-${String(seed)}-${String(roundNumber)}`;
    const opened = event('engine.round_opened', roundId, epoch);
    log.push(opened);

    const betIds = Array.from({ length: pick(0, 5) }, (_, index) => `b-${String(seed)}-${String(roundNumber)}-${String(index)}`);
    const registered: string[] = [];
    const late: string[] = [];
    const never: string[] = [];
    for (const betId of betIds) {
      const kind = prng.nextUint32() % 10;
      if (kind < 6) {
        registered.push(betId);
      } else if (kind < 8) {
        late.push(betId);
      } else {
        never.push(betId);
      }
    }

    // BETTING: registrations, and cancellations confirmed by the engine.
    const stillRegistered: string[] = [];
    const bettingEvents: ModelEvent[] = [];
    for (const betId of registered) {
      const registration = event('engine.bet_registered', roundId, epoch, betId);
      bettingEvents.push(registration);
      placements.push({ betId, roundId, after: opened, notAfter: registration, submit: true, debitRefused: false });
      if (chance(20)) {
        bettingEvents.push(event('engine.bet_unregistered', roundId, epoch, betId));
        truth.set(betId, { status: 'CANCELLED', movements: ['ROLLBACK'], played: false, cashed: false });
      } else {
        stillRegistered.push(betId);
      }
    }
    // Keep each registration before its own unregistration, mix the bets together.
    const perBet = new Map<string, ModelEvent[]>();
    for (const item of bettingEvents) {
      const list = perBet.get(item.betId ?? '') ?? [];
      list.push(item);
      perBet.set(item.betId ?? '', list);
    }
    const queues = shuffle([...perBet.values()]);
    while (queues.some((queue) => queue.length > 0)) {
      const queue = queues[prng.nextUint32() % queues.length];
      const next = queue?.shift();
      if (next !== undefined) {
        log.push(next);
      }
    }

    const voidedInBetting = chance(15);
    const refusals = late.map((betId) => event('engine.bet_refused', roundId, epoch, betId));

    if (voidedInBetting) {
      epoch += chance(70) ? 1 : 0; // a takeover, or the active engine that gives up
      const voided = event('engine.round_voided', roundId, epoch);
      log.push(voided);
      for (const betId of stillRegistered) {
        truth.set(betId, { status: 'REFUNDED', movements: ['ROLLBACK'], played: false, cashed: false });
      }
      for (const betId of [...late, ...never]) {
        const submit = late.includes(betId);
        placements.push({ betId, roundId, after: opened, notAfter: voided, submit, debitRefused: false });
        truth.set(betId, { status: 'REFUNDED', movements: ['ROLLBACK'], played: false, cashed: false });
      }
      for (const refusal of refusals) {
        refusal.engineEpoch = epoch;
        log.push(refusal);
      }
      log.push(event('engine.round_settled', roundId, epoch));
      continue;
    }

    const started = event('engine.round_started', roundId, epoch);
    log.push(started);
    for (const betId of late) {
      placements.push({ betId, roundId, after: opened, notAfter: started, submit: true, debitRefused: false });
      truth.set(betId, { status: 'CANCELLED', movements: ['ROLLBACK'], played: false, cashed: false });
    }
    for (const betId of never) {
      const debitRefused = chance(40);
      placements.push({ betId, roundId, after: opened, notAfter: started, submit: false, debitRefused });
      truth.set(betId, { status: 'CANCELLED', movements: debitRefused ? [] : ['ROLLBACK'], played: false, cashed: false });
    }

    // RUNNING: cashouts, refused cancellations, late refusals, in any order.
    const running: ModelEvent[] = [];
    const cashed = new Set<string>();
    for (const betId of stillRegistered) {
      if (chance(25)) {
        running.push(event('engine.cancel_refused', roundId, epoch, betId));
      }
      if (chance(55)) {
        running.push(event('engine.cashout_decided', roundId, epoch, betId));
        cashed.add(betId);
      }
    }
    const afterEnd: ModelEvent[] = [];
    for (const refusal of refusals) {
      (chance(50) ? running : afterEnd).push(refusal);
    }
    log.push(...shuffle(running));

    const voidedInRunning = chance(15);
    if (voidedInRunning) {
      epoch += chance(70) ? 1 : 0;
      log.push(event('engine.round_voided', roundId, epoch));
    } else {
      log.push(event('engine.round_crashed', roundId, epoch));
    }
    for (const betId of stillRegistered) {
      if (cashed.has(betId)) {
        truth.set(betId, { status: 'CASHED', movements: ['CREDIT'], played: true, cashed: true });
      } else if (voidedInRunning) {
        truth.set(betId, { status: 'REFUNDED', movements: ['ROLLBACK'], played: false, cashed: false });
      } else {
        truth.set(betId, { status: 'LOST', movements: [], played: true, cashed: false });
      }
    }
    if (voidedInRunning) {
      // A late bet whose refusal was not written before the voiding is refunded by the voiding;
      // the refusal that follows finds it REFUNDED.
      for (const refusal of afterEnd) {
        if (refusal.betId !== null) {
          truth.set(refusal.betId, { status: 'REFUNDED', movements: ['ROLLBACK'], played: false, cashed: false });
        }
      }
    }
    for (const refusal of afterEnd) {
      refusal.engineEpoch = epoch;
      log.push(refusal);
    }
    log.push(event('engine.round_settled', roundId, epoch));
  }

  numbered(log);
  const ownActions = new Map<number, OwnAction[]>();
  for (const placement of placements) {
    // Done just before applying an event written after the opening and not after the limit.
    const at = pick(placement.after.seq + 1, placement.notAfter.seq);
    const actions = ownActions.get(at) ?? [];
    actions.push({ kind: 'INSERT', betId: placement.betId, roundId: placement.roundId });
    if (placement.submit) {
      actions.push({ kind: 'SUBMIT', betId: placement.betId, roundId: placement.roundId });
    } else if (placement.debitRefused) {
      actions.push({ kind: 'DEBIT_REFUSED', betId: placement.betId, roundId: placement.roundId });
    }
    ownActions.set(at, actions);
  }
  return { events: log, ownActions, truth };
}

describe('D-058 — generated histories: 400 histories, each delivered in order and in 5 scrambled orders with duplicates', () => {
  const HISTORIES = 400;
  const ORDERS = 5;

  it('every delivery gives what the engine decided: no win lost, no played bet refunded, one movement at most, no anomaly', () => {
    const prng = createTestPrng(58);
    let deliveries = 0;
    let bets = 0;
    let wins = 0;
    let played = 0;
    let voidedRefunds = 0;
    let epochChanges = 0;
    const failures: string[] = [];

    for (let number = 1; number <= HISTORIES; number += 1) {
      const history = generateHistory(number);
      const last = history.events[history.events.length - 1];
      epochChanges += (last?.engineEpoch ?? 1) - 1;
      const inOrder = consume(history, history.events);

      const orders: ModelEvent[][] = [[...history.events]];
      for (let order = 0; order < ORDERS; order += 1) {
        const arrivals = [...history.events];
        // Duplicates: one event in four is delivered twice.
        for (const candidate of history.events) {
          if (prng.nextUint32() % 4 === 0) {
            arrivals.push(candidate);
          }
        }
        for (let index = arrivals.length - 1; index > 0; index -= 1) {
          const other = prng.nextUint32() % (index + 1);
          const kept = arrivals[index] as ModelEvent;
          arrivals[index] = arrivals[other] as ModelEvent;
          arrivals[other] = kept;
        }
        orders.push(arrivals);
      }

      for (const arrivals of orders) {
        deliveries += 1;
        const outcome = consume(history, arrivals);
        const problems: string[] = [];
        if (JSON.stringify(outcome.bets) !== JSON.stringify(inOrder.bets)) {
          problems.push('differs from the in-order result');
        }
        if (outcome.anomalies.length > 0 || outcome.conflicts.length > 0 || outcome.stale > 0) {
          problems.push(`anomalies ${JSON.stringify(outcome.anomalies)} conflicts ${JSON.stringify(outcome.conflicts)}`);
        }
        if (!outcome.appliedOnce || outcome.cursor.lastSeq !== history.events.length) {
          problems.push('an event was skipped or applied twice');
        }
        for (const [betId, truth] of history.truth) {
          const row = outcome.bets[betId];
          if (row === undefined || row.status !== truth.status || JSON.stringify(row.movements) !== JSON.stringify(truth.movements)) {
            problems.push(`bet ${betId}: engine ${JSON.stringify(truth)}, bets service ${JSON.stringify(row)}`);
          }
          if (truth.cashed && JSON.stringify(row?.movements) !== '["CREDIT"]') {
            problems.push(`WIN LOST: ${betId}`);
          }
          if (truth.played && row?.movements.includes('ROLLBACK') === true) {
            problems.push(`PLAYED BET REFUNDED: ${betId}`);
          }
          if ((row?.movements.length ?? 0) > 1) {
            problems.push(`TWO MOVEMENTS: ${betId}`);
          }
        }
        if (Object.keys(outcome.bets).length !== history.truth.size) {
          problems.push('a bet has no ground truth');
        }
        if (problems.length > 0) {
          failures.push(`history ${String(number)}: ${problems.slice(0, 3).join(' ; ')}`);
        }
      }
      for (const truth of history.truth.values()) {
        bets += 1;
        wins += truth.cashed ? 1 : 0;
        played += truth.played ? 1 : 0;
        voidedRefunds += truth.status === 'REFUNDED' ? 1 : 0;
      }
    }

    expect(failures.slice(0, 5)).toEqual([]);
    expect(deliveries).toBe(HISTORIES * (ORDERS + 1));
    // The generator does produce the cases that matter (the test is not vacuous).
    expect(bets).toBeGreaterThan(600);
    expect(wins).toBeGreaterThan(100);
    expect(played).toBeGreaterThan(wins);
    expect(voidedRefunds).toBeGreaterThan(50);
    expect(epochChanges).toBeGreaterThan(50);
  });
});

// ---------------------------------------------------------------------------
// 5. What the rule does NOT cover by itself
// ---------------------------------------------------------------------------

describe('D-059 — the epoch at reading is a second rampart only: it depends on the engine never writing a position twice', () => {
  // Epoch 1 registered a bet and started the round (seq 1 to 3), then lost the lock. Epoch 2
  // voids the round at seq 4. The deposed engine, IF its conditional write is bypassed
  // (D-059, E-3), also writes at seq 4: a cashout decision.
  const R = 'r-9';
  const B = 'b-9';
  const before = numbered([
    event('engine.round_opened', R, 1),
    event('engine.bet_registered', R, 1, B),
    event('engine.round_started', R, 1),
  ]);
  const voided = { ...event('engine.round_voided', R, 2), seq: 4 };
  const staleDecision = { ...event('engine.cashout_decided', R, 1, B), seq: 4 };
  const lateStaleDecision = { ...event('engine.cashout_decided', R, 1, B), seq: 5 };
  const history = {
    ownActions: new Map([[2, [{ kind: 'INSERT', betId: B, roundId: R }, { kind: 'SUBMIT', betId: B, roundId: R }] as const]]),
  };

  it('a stale event at a LATER position is ignored whatever the order: the bet is refunded, nothing is credited', () => {
    for (const arrivals of [
      [...before, voided, lateStaleDecision],
      [...before, lateStaleDecision, voided],
    ]) {
      const outcome = consume(history, arrivals);
      expect(outcome.bets[B]).toEqual({ status: 'REFUNDED', movements: ['ROLLBACK'] });
      expect(outcome.stale).toBe(1);
    }
  });

  it('FACT — two engines on the SAME position: the first to arrive is applied; the reader cannot tell which one is right', () => {
    const newFirst = consume(history, [...before, voided, staleDecision]);
    expect(newFirst.bets[B]).toEqual({ status: 'REFUNDED', movements: ['ROLLBACK'] });
    expect(newFirst.conflicts).toHaveLength(1);

    const staleFirst = consume(history, [...before, staleDecision, voided]);
    // The decision of the deposed engine is credited, then the voiding is a CONFLICT.
    expect(staleFirst.bets[B]).toEqual({ status: 'CASHED', movements: ['CREDIT'] });
    expect(staleFirst.conflicts).toHaveLength(1);
  });

  // DONE by execution (J2-S1): tests/src/integration/service-crashes.exclusive.integration.test.ts (two engines); the interrupted round is EC-52.
  // Was the todo: "EC-32 — J2-S1 / J3-S2: on a real Redis, an engine whose epoch was replaced cannot append to engine-events nor advance the cursor (E-3); two engines fo…"
});

describe('EC-43 — a redelivery and another event at an applied position get the same answer from the reference function', () => {
  const cursor = { engineEpoch: 2, lastSeq: 10 };

  it('FACT — `classifyEngineEvent` answers DUPLICATE ("acknowledge, no effect") without knowing which event was applied there', () => {
    // Same epoch, a position already applied: a redelivery of the applied event, or a wholly
    // different event (Redis restored from an older state, `seq` and epoch counters gone back).
    expect(classifyEngineEvent(cursor, { engineEpoch: 2, seq: 9 })).toBe('DUPLICATE');
    expect(classifyEngineEvent(cursor, { engineEpoch: 1, seq: 3 })).toBe('DUPLICATE');
  });

  it('a consumer that keeps the `eventId` of every applied position does see the difference (what the comment of the function asks for)', () => {
    const R = 'r-2';
    const events = numbered([event('engine.round_opened', R, 1), event('engine.round_started', R, 1)]);
    const other = { ...event('engine.round_crashed', R, 1), seq: 2 };
    const outcome = consume({ ownActions: new Map() }, [...events, other]);
    expect(outcome.conflicts).toEqual(['another event at applied position 2']);
  });

  it.fails('EC-43 — the reference function should not call "duplicate" an event it cannot identify', () => {
    // Today the safe behaviour lives in a comment: a consumer that follows the function alone
    // (the instruction of the J1-A3 journal entry to J2-M4) drops the event silently.
    expect(classifyEngineEvent(cursor, { engineEpoch: 2, seq: 9 })).not.toBe('DUPLICATE');
  });
});

describe('EC-44 — submitting a bet is two writes (database, stream): a stop between them is not covered by the rule', () => {
  // O-7 says that submitting a bet and applying the start are done under the same lock. It does
  // not say in which order "marked as submitted" (database) and `bets.bet_placed` (Redis) are
  // written, nor what a restarted service does with a bet caught between the two.
  const R = 'r-4';
  const B = 'b-4';

  it('FACT — stream first, stop before the mark: the engine plays a bet that the table refunds; its win ends "in dispute"', () => {
    // The engine received the bet, registered it and cashed it out. The database still says
    // "not submitted".
    const events = numbered([
      event('engine.round_opened', R, 1),
      event('engine.bet_registered', R, 1, B),
      event('engine.round_started', R, 1),
      event('engine.cashout_decided', R, 1, B),
      event('engine.round_crashed', R, 1),
    ]);
    const outcome = consume({ ownActions: new Map([[2, [{ kind: 'INSERT', betId: B, roundId: R }] as const]]) }, events);
    expect(outcome.bets[B]).toEqual({ status: 'CANCELLED', movements: ['ROLLBACK'] });
    expect(outcome.anomalies).toEqual([
      'engine.bet_registered (seq 2) on PENDING_UNSUBMITTED bet b-4',
      'engine.cashout_decided (seq 4) on CANCELLED bet b-4',
    ]);
  });

  it('FACT — mark first, stop before the stream: no money moves wrongly, but the bet stays PENDING until someone writes the event again', () => {
    const events = numbered([
      event('engine.round_opened', R, 1),
      event('engine.round_started', R, 1),
      event('engine.round_crashed', R, 1),
    ]);
    const submitted = [{ kind: 'INSERT', betId: B, roundId: R }, { kind: 'SUBMIT', betId: B, roundId: R }] as const;
    const stuck = consume({ ownActions: new Map([[2, submitted]]) }, events);
    // `bets.round_closed` is only written when no bet is PENDING: the round cannot settle.
    expect(stuck.bets[B]).toEqual({ status: 'PENDING', movements: [] });
    expect(stuck.anomalies).toEqual([]);

    // The restarted service writes `bets.bet_placed` again (same eventId); the engine, which
    // reads it after the start, refuses it: the bet is cancelled and its debit rolled back.
    const resent = numbered([...events, event('engine.bet_refused', R, 1, B)]);
    const healed = consume({ ownActions: new Map([[2, submitted]]) }, resent);
    expect(healed.bets[B]).toEqual({ status: 'CANCELLED', movements: ['ROLLBACK'] });
    expect(healed.anomalies).toEqual([]);
  });

  it.todo('EC-44 — J2-S1: the bets service is killed between the two writes of a submission, at each of the two possible points; after restart no bet the engine plays is refunded and no round stays unsettled');
});
