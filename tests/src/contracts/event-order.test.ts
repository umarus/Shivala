import { BET_STATUS_TRANSITIONS, TERMINAL_BET_STATUSES } from '@shivala/protocol';
import type { BetStatus } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

/**
 * Gap EC-22 (docs/TEST-REPORT.md). ARCHITECTURE §8.2, rule "Ordre", leaves a choice to J2-M4
 * for the replicated bets service: either one reader consumes the engine events in order, or
 * the replicas tolerate disorder with this rule, quoted from the document:
 *
 *   "un événement dont le statut de départ n'est pas encore atteint n'est pas acquitté et sera
 *    relu ; un événement visant une mise dans un statut définitif est acquitté et ignoré".
 *
 * This file executes that second rule, as written, on the published transition table. It shows
 * that the rule loses a win when a cashout decision is consumed after the crash of its round,
 * and that it can refund a bet the engine has registered. No service exists yet: this is a
 * model of the documented rule, not a test of code.
 */

type EngineFact = 'ENGINE_REGISTERED' | 'CASHOUT_DECIDED' | 'ROUND_CRASHED' | 'ROUND_STARTED';

interface Outcome {
  readonly status: BetStatus;
  readonly walletMovements: readonly string[];
}

const isTerminal = (status: BetStatus): boolean => (TERMINAL_BET_STATUSES as readonly BetStatus[]).includes(status);

/**
 * Applies the facts about ONE bet in the given consumption order, with the documented rule.
 * `ROUND_STARTED` stands for D-035 point 4: a bet still `PENDING` when the bets service reads
 * `engine.round_started` is refused and its debit rolled back (trigger `ENGINE_REFUSED` /
 * `DEBIT_UNRESOLVED_AT_CLOSE`: same target status and same movement).
 */
function consume(order: readonly EngineFact[]): Outcome {
  let status: BetStatus = 'PENDING';
  const walletMovements: string[] = [];
  let pending = [...order];
  for (let pass = 0; pass < order.length + 1 && pending.length > 0; pass += 1) {
    const unread: EngineFact[] = [];
    for (const fact of pending) {
      if (isTerminal(status)) {
        continue; // "acquitté et ignoré"
      }
      const trigger = fact === 'ROUND_STARTED' ? 'ENGINE_REFUSED' : fact;
      const transition = BET_STATUS_TRANSITIONS.find((candidate) => candidate.from === status && candidate.trigger === trigger);
      if (transition === undefined) {
        if (fact !== 'ROUND_STARTED') {
          unread.push(fact); // "n'est pas acquitté et sera relu"
        }
        continue; // `engine.round_started` changes nothing for a bet that is already ACTIVE
      }
      status = transition.to;
      if (transition.walletMovement !== null) {
        walletMovements.push(transition.walletMovement);
      }
    }
    pending = unread;
  }
  return { status, walletMovements };
}

describe('EC-22 — consuming the engine events out of order with the documented tolerance rule', () => {
  it('in the order the engine wrote them, a cashed bet is CASHED and credited', () => {
    expect(consume(['ENGINE_REGISTERED', 'ROUND_STARTED', 'CASHOUT_DECIDED', 'ROUND_CRASHED'])).toEqual({
      status: 'CASHED',
      walletMovements: ['CREDIT'],
    });
  });

  it('a decision read before the registration is read again: fine if nothing else was consumed meanwhile', () => {
    expect(consume(['CASHOUT_DECIDED', 'ENGINE_REGISTERED'])).toEqual({
      status: 'CASHED',
      walletMovements: ['CREDIT'],
    });
  });

  it('but if the crash is consumed before the decision is read again, the win is dropped as well', () => {
    expect(consume(['CASHOUT_DECIDED', 'ENGINE_REGISTERED', 'ROUND_CRASHED'])).toEqual({
      status: 'LOST',
      walletMovements: [],
    });
  });

  it('the crash read before the cashout decision: the bet is LOST and the win is dropped', () => {
    const outcome = consume(['ENGINE_REGISTERED', 'ROUND_CRASHED', 'CASHOUT_DECIDED']);
    expect(outcome).toEqual({ status: 'LOST', walletMovements: [] });
  });

  it('the start of the run read before the registration: a bet the engine plays is refunded', () => {
    const outcome = consume(['ROUND_STARTED', 'ENGINE_REGISTERED', 'CASHOUT_DECIDED']);
    expect(outcome).toEqual({ status: 'CANCELLED', walletMovements: ['ROLLBACK'] });
  });

  it.fails('EC-22 — the tolerance rule should give the same result whatever the consumption order', () => {
    const inOrder = consume(['ENGINE_REGISTERED', 'ROUND_STARTED', 'CASHOUT_DECIDED', 'ROUND_CRASHED']);
    const crashFirst = consume(['ENGINE_REGISTERED', 'ROUND_CRASHED', 'CASHOUT_DECIDED']);
    expect(crashFirst).toEqual(inOrder);
  });
});
