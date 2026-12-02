import { seedHash } from '@shivala/fairness';
import { openRoundIdOf, STATE_SYNC_EXAMPLES } from '@shivala/protocol';
import type { ServerMessage } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { initialState, reduce } from '../state/store.js';
import type { GameEvent, GameState } from '../state/store.js';
import { checkDraft, panelView } from './panel-view.js';
import type { PanelDraft } from './panel-view.js';

const DEPS = { hashOfSeed: (seed: string) => seedHash(seed), openRoundIdOf };
const DRAFT: PanelDraft = { amountText: '1 000', autoEnabled: false, autoText: '2,00' };
const BETTING = Object.values(STATE_SYNC_EXAMPLES).find((sync) => sync.round?.state === 'BETTING' && sync.bets.length === 0);
if (BETTING === undefined) throw new Error('no BETTING example in the protocol');
const ROUND_ID = BETTING.round?.roundId ?? '';

function play(...events: GameEvent[]): GameState {
  let state = reduce(initialState(), { type: 'local.connection', status: 'ONLINE' }, DEPS);
  for (const event of [BETTING as ServerMessage, ...events]) state = reduce(state, event, DEPS);
  return state;
}

const accepted: ServerMessage = { type: 'bet.accepted', requestId: 'q1', betId: 'b1', roundId: ROUND_ID, slot: 1, amount: 1_000, autoCashout: 250, balance: 24_000 };
const placeSent: GameEvent = { type: 'local.place_sent', slot: 1, pending: { requestId: 'q1', roundId: ROUND_ID, amount: 1_000, autoCashout: 250 } };
const started: ServerMessage = { type: 'round.started', roundId: ROUND_ID, startedAt: 1_795_000_006_000 };
const crashed: ServerMessage = { type: 'round.crashed', roundId: ROUND_ID, crashPoint: 180, seed: 'cd'.repeat(32) };

describe('bet panel: what the button does in each state (J4-I4)', () => {
  it('offers to bet while betting is open', () => {
    const view = panelView(play(), 1, DRAFT, null);
    expect(view).toMatchObject({ action: 'PLACE', label: 'Miser 1\u00a0000\u00a0F', disabled: false, inputsLocked: false });
  });

  it('waits for the answer of the server after « Miser »', () => {
    expect(panelView(play(placeSent), 1, DRAFT, null)).toMatchObject({ action: 'NONE', disabled: true, label: 'Mise en cours…' });
  });

  it('offers to cancel an accepted bet during betting, and shows the target the server returned (D-045)', () => {
    const view = panelView(play(placeSent, accepted), 1, { ...DRAFT, autoEnabled: true, autoText: '9,99' }, null);
    expect(view).toMatchObject({ action: 'CANCEL', label: 'Annuler la mise', inputsLocked: true });
    expect(view.status).toContain('auto 2,50x');
    expect(view.status).not.toContain('9,99');
  });

  it('keeps the slot taken while a cancellation is pending (D-054)', () => {
    const view = panelView(play(placeSent, accepted, { type: 'local.cancel_sent', slot: 1 }), 1, DRAFT, null);
    expect(view).toMatchObject({ action: 'NONE', disabled: true, label: 'Annulation…', inputsLocked: true });
  });

  it('frees the slot after bet.cancelled and after bet.rejected (D-054)', () => {
    const cancelled = play(placeSent, accepted, { type: 'bet.cancelled', betId: 'b1', roundId: ROUND_ID, balance: 25_000 });
    expect(panelView(cancelled, 1, DRAFT, null)).toMatchObject({ action: 'PLACE', disabled: false });
    const rejected = play(placeSent, { type: 'bet.rejected', requestId: 'q1', roundId: ROUND_ID, slot: 1, code: 'INSUFFICIENT_FUNDS', betId: null, balance: 400 });
    expect(panelView(rejected, 1, DRAFT, null)).toMatchObject({ action: 'PLACE', disabled: false });
    expect(rejected.slots[0].error).toBe('INSUFFICIENT_FUNDS');
  });

  it('offers to cash out during the race, with the possible payout as an estimate', () => {
    const view = panelView(play(placeSent, accepted, started), 1, DRAFT, 237);
    expect(view).toMatchObject({ action: 'CASHOUT', label: 'Encaisser', sub: '≈ 2\u00a0370\u00a0F', tone: 'cashout', disabled: false });
  });

  it('cannot cash out twice: the button waits for the answer', () => {
    const view = panelView(play(placeSent, accepted, started, { type: 'local.cashout_sent', slot: 1, requestId: 'c1' }), 1, DRAFT, 237);
    expect(view).toMatchObject({ action: 'NONE', disabled: true, label: 'Encaissement…' });
  });

  it('shows the payout of bet.cashed, not the estimate (J4-I4)', () => {
    const cashed: ServerMessage = { type: 'bet.cashed', betId: 'b1', roundId: ROUND_ID, requestId: 'c1', kind: 'MANUAL', multiplier: 231, payout: 2_310, balance: 24_000 };
    const view = panelView(play(placeSent, accepted, started, { type: 'local.cashout_sent', slot: 1, requestId: 'c1' }, cashed), 1, DRAFT, 250);
    expect(view.status).toBe('Encaissé à 2,31x : 2\u00a0310\u00a0F');
    expect(view.statusTone).toBe('win');
    expect(view).toMatchObject({ action: 'QUEUE', sub: 'à la prochaine manche' });
  });

  it('offers no cash out and no cancel once the round has crashed; the bet is lost', () => {
    const view = panelView(play(placeSent, { ...accepted, autoCashout: null }, started, crashed), 1, DRAFT, 180);
    expect(view.action).toBe('QUEUE');
    expect(view.status).toBe('Perdu : 1\u00a0000\u00a0F');
    expect(view.statusTone).toBe('loss');
  });

  it('says « to confirm » instead of « lost » when an automatic cashout may have been won (EC-27)', () => {
    const view = panelView(play(placeSent, { ...accepted, autoCashout: 150 }, started, crashed), 1, DRAFT, 180);
    expect(view.status).toContain('à confirmer');
  });

  it('announces the refund of a voided round', () => {
    const voided: ServerMessage = { type: 'round.voided', roundId: ROUND_ID, reason: 'ENGINE_ABORT', voidedInState: 'RUNNING', crashPoint: 900, seed: 'cd'.repeat(32) };
    const view = panelView(play(placeSent, accepted, started, voided), 1, DRAFT, null);
    expect(view.status).toBe('Manche annulée : remboursement de 1\u00a0000\u00a0F en cours');
  });

  it('queues a bet for the next round during the race, and lets the player take it back', () => {
    const running = play(started);
    expect(panelView(running, 2, DRAFT, 150)).toMatchObject({ action: 'QUEUE', label: 'Miser 1\u00a0000\u00a0F', sub: 'à la prochaine manche' });
    const queued = reduce(running, { type: 'local.queue', slot: 2, queued: { amount: 1_000, autoCashout: null } }, DEPS);
    expect(panelView(queued, 2, DRAFT, 150)).toMatchObject({ action: 'UNQUEUE', label: 'Annuler', inputsLocked: true });
  });

  it('disables everything while the connection is down', () => {
    const offline = reduce(play(placeSent, accepted, started), { type: 'local.connection', status: 'RECONNECTING' }, DEPS);
    expect(panelView(offline, 1, DRAFT, 200)).toMatchObject({ action: 'NONE', disabled: true, label: 'Reconnexion…' });
    const replaced = reduce(play(), { type: 'session.replaced', code: 'SESSION_REPLACED' }, DEPS);
    expect(panelView(replaced, 1, DRAFT, null)).toMatchObject({ disabled: true, label: 'Session ouverte ailleurs' });
  });
});

describe('bet panel: what can be typed (bounds of publicConfig, D-046)', () => {
  const round = play().round;

  it('accepts a whole amount within the limits of the round', () => {
    expect(checkDraft(DRAFT, round)).toEqual({ amount: 1_000, autoCashout: null, hint: null });
    expect(checkDraft({ ...DRAFT, autoEnabled: true, autoText: '2,5' }, round)).toEqual({ amount: 1_000, autoCashout: 250, hint: null });
  });

  it('refuses a non-integer amount and an amount outside the limits', () => {
    expect(checkDraft({ ...DRAFT, amountText: '12,5' }, round).hint).not.toBeNull();
    expect(checkDraft({ ...DRAFT, amountText: '50' }, round).hint).toBe('Mise minimale : 100\u00a0F.');
    expect(checkDraft({ ...DRAFT, amountText: '200000' }, round).hint).toBe('Mise maximale : 100\u00a0000\u00a0F.');
    expect(panelView(play(), 1, { ...DRAFT, amountText: '50' }, null)).toMatchObject({ disabled: true });
  });

  it('refuses an automatic target below 1,01x or above the maximum of the round', () => {
    for (const autoText of ['1', '1,00', 'abc', '1000,01']) {
      expect(checkDraft({ ...DRAFT, autoEnabled: true, autoText }, round).hint).toContain('Encaissement automatique');
    }
    expect(checkDraft({ ...DRAFT, autoEnabled: true, autoText: '1,01' }, round).autoCashout).toBe(101);
  });
});
