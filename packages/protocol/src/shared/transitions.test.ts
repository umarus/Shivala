import { describe, expect, it } from 'vitest';

import { BET_STATUSES, ROUND_STATES } from './enums.js';
import {
  BET_STATUS_TRANSITIONS,
  INITIAL_BET_STATUS,
  INITIAL_ROUND_STATE,
  PLAYER_ACTIONS_BY_ROUND_STATE,
  ROUND_STATE_TRANSITIONS,
  SECRET_KEEPING_ROUND_STATES,
  TERMINAL_BET_STATUSES,
  VOIDABLE_ROUND_STATES,
} from './transitions.js';

describe('round state transitions (SPEC §3)', () => {
  const nominal = ROUND_STATE_TRANSITIONS.filter((transition) => transition.path === 'NOMINAL');
  const voids = ROUND_STATE_TRANSITIONS.filter((transition) => transition.path === 'VOID');

  it('chains the four states in the order of SPEC §3 and nothing else', () => {
    expect(nominal.map((transition) => [transition.from, transition.to])).toEqual([
      ['BETTING', 'RUNNING'],
      ['RUNNING', 'CRASHED'],
      ['CRASHED', 'SETTLED'],
    ]);
    expect(INITIAL_ROUND_STATE).toBe(ROUND_STATES[0]);
  });

  it('never goes backwards and never leaves SETTLED', () => {
    for (const transition of ROUND_STATE_TRANSITIONS) {
      expect(ROUND_STATES.indexOf(transition.to)).toBeGreaterThan(ROUND_STATES.indexOf(transition.from));
      expect(transition.from).not.toBe('SETTLED');
    }
  });

  it('voids a round from BETTING or RUNNING only, straight to SETTLED (SPEC §8)', () => {
    expect(voids.map((transition) => transition.from)).toEqual([...VOIDABLE_ROUND_STATES]);
    for (const transition of voids) {
      expect(transition.to).toBe('SETTLED');
      expect(transition.trigger).toBe('ROUND_VOIDED');
    }
  });

  it('keeps the secret exactly while the round can still be voided', () => {
    expect(SECRET_KEEPING_ROUND_STATES).toEqual(['BETTING', 'RUNNING']);
  });

  it('lists the player actions of SPEC §3 for each state', () => {
    expect(PLAYER_ACTIONS_BY_ROUND_STATE).toEqual({
      BETTING: ['bet.place', 'bet.cancel'],
      RUNNING: ['bet.cashout'],
      CRASHED: [],
      SETTLED: [],
    });
  });
});

describe('bet status transitions (SPEC §7)', () => {
  it('starts in PENDING', () => {
    expect(INITIAL_BET_STATUS).toBe('PENDING');
  });

  it('never leaves a terminal status', () => {
    const terminal: readonly string[] = TERMINAL_BET_STATUSES;
    for (const transition of BET_STATUS_TRANSITIONS) {
      expect(terminal).not.toContain(transition.from);
    }
  });

  it('can reach every status from PENDING, and every non-terminal status has a way out', () => {
    const reachable = new Set<string>([INITIAL_BET_STATUS]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const transition of BET_STATUS_TRANSITIONS) {
        if (reachable.has(transition.from) && !reachable.has(transition.to)) {
          reachable.add(transition.to);
          grew = true;
        }
      }
    }
    expect([...reachable].sort()).toEqual([...BET_STATUSES].sort());

    const terminal: readonly string[] = TERMINAL_BET_STATUSES;
    for (const status of BET_STATUSES) {
      const hasExit = BET_STATUS_TRANSITIONS.some((transition) => transition.from === status);
      expect(hasExit).toBe(!terminal.includes(status));
    }
  });

  it('has no duplicate (from, trigger) pair: a trigger leads to one status only', () => {
    const keys = BET_STATUS_TRANSITIONS.map((transition) => `${transition.from}/${transition.trigger}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('pays only on CASHED, and only from ACTIVE', () => {
    const credits = BET_STATUS_TRANSITIONS.filter((transition) => transition.walletMovement === 'CREDIT');
    expect(credits).toEqual([{ from: 'ACTIVE', to: 'CASHED', trigger: 'CASHOUT_DECIDED', walletMovement: 'CREDIT' }]);
  });

  it('gives the stake back whenever a debited bet ends CANCELLED or REFUNDED', () => {
    for (const transition of BET_STATUS_TRANSITIONS) {
      const givesBack = transition.to === 'CANCELLED' || transition.to === 'REFUNDED';
      if (!givesBack) {
        expect(transition.walletMovement).not.toBe('ROLLBACK');
      } else if (transition.trigger !== 'DEBIT_REFUSED') {
        expect(transition.walletMovement).toBe('ROLLBACK');
      } else {
        expect(transition.walletMovement).toBeNull();
      }
    }
  });

  it('moves no money when a bet is lost and never issues a debit on a transition', () => {
    const lost = BET_STATUS_TRANSITIONS.filter((transition) => transition.to === 'LOST');
    expect(lost).toEqual([{ from: 'ACTIVE', to: 'LOST', trigger: 'ROUND_CRASHED', walletMovement: null }]);
    const movements: readonly (string | null)[] = BET_STATUS_TRANSITIONS.map((transition) => transition.walletMovement);
    expect(movements).not.toContain('DEBIT');
  });
});
