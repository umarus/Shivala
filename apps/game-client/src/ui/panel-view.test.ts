import { seedHash } from '@shivala/fairness';
import { STATE_SYNC_EXAMPLES } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { openRoundIdOf } from '../net/protocol.js';
import type { ServerMessage } from '../net/protocol.js';
import { initialState, reduce } from '../state/store.js';
import type { GameEvent, GameState } from '../state/store.js';
import { syncV8 } from '../test-support/v8.js';
import { checkDraft, panelView, playNotice } from './panel-view.js';
import type { PanelDraft } from './panel-view.js';

const DEPS = { hashOfSeed: (seed: string) => seedHash(seed), openRoundIdOf };
const DRAFT: PanelDraft = { amountText: '1 000', autoEnabled: false, autoText: '2,00' };
const BETTING_V7 = Object.values(STATE_SYNC_EXAMPLES).find((sync) => sync.round?.state === 'BETTING' && sync.bets.length === 0);
if (BETTING_V7 === undefined) throw new Error('no BETTING example in the protocol');
const BETTING = syncV8(BETTING_V7);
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

describe('bet panel: what can be typed (bounds of the operator, D-046, D-114)', () => {
  const { round, money } = play();

  it('accepts a whole amount within the limits of the round', () => {
    expect(checkDraft(DRAFT, round, money)).toEqual({ amount: 1_000, autoCashout: null, hint: null });
    expect(checkDraft({ ...DRAFT, autoEnabled: true, autoText: '2,5' }, round, money)).toEqual({ amount: 1_000, autoCashout: 250, hint: null });
  });

  it('refuses a non-integer amount and an amount outside the limits', () => {
    expect(checkDraft({ ...DRAFT, amountText: '12,5' }, round, money).hint).not.toBeNull();
    expect(checkDraft({ ...DRAFT, amountText: '50' }, round, money).hint).toBe('Mise minimale : 100\u00a0F.');
    expect(checkDraft({ ...DRAFT, amountText: '200000' }, round, money).hint).toBe('Mise maximale : 100\u00a0000\u00a0F.');
    expect(panelView(play(), 1, { ...DRAFT, amountText: '50' }, null)).toMatchObject({ disabled: true });
  });

  it('refuses an automatic target below 1,01x or above the maximum of the round', () => {
    for (const autoText of ['1', '1,00', 'abc', '1000,01']) {
      expect(checkDraft({ ...DRAFT, autoEnabled: true, autoText }, round, money).hint).toContain('Encaissement automatique');
    }
    expect(checkDraft({ ...DRAFT, autoEnabled: true, autoText: '1,01' }, round, money).autoCashout).toBe(101);
  });
});

describe('bet panel in euros (protocol version 8, D-114)', () => {
  const EUR = syncV8(BETTING_V7, 'demo-eur');
  const eur = (...events: GameEvent[]): GameState => {
    let state = reduce(initialState(), { type: 'local.connection', status: 'ONLINE' }, DEPS);
    for (const event of [EUR as ServerMessage, ...events]) state = reduce(state, event, DEPS);
    return state;
  };
  const { round, money } = eur();

  it('converts what is typed in euros into cents: « 12,34 » leaves as 1234, « 12,345 » is refused', () => {
    expect(checkDraft({ ...DRAFT, amountText: '12,34' }, round, money)).toEqual({ amount: 1_234, autoCashout: null, hint: null });
    expect(checkDraft({ ...DRAFT, amountText: '12.3' }, round, money).amount).toBe(1_230);
    expect(checkDraft({ ...DRAFT, amountText: '12' }, round, money).amount).toBe(1_200);
    const refused = checkDraft({ ...DRAFT, amountText: '12,345' }, round, money);
    expect(refused.amount).toBeNull();
    expect(refused.hint).toContain('Deux décimales');
  });

  it('checks the limits of the EUR operator, written in euros', () => {
    expect(checkDraft({ ...DRAFT, amountText: '0,05' }, round, money).hint).toBe('Mise minimale : 0,10\u00a0€.');
    expect(checkDraft({ ...DRAFT, amountText: '150,01' }, round, money).hint).toBe('Mise maximale : 150,00\u00a0€.');
    expect(checkDraft({ ...DRAFT, amountText: '150' }, round, money).amount).toBe(15_000);
  });

  it('writes stakes, estimates and payouts in euros and cents', () => {
    const placed = eur(
      { type: 'local.place_sent', slot: 1, pending: { requestId: 'q1', roundId: ROUND_ID, amount: 1_234, autoCashout: null } },
      { type: 'bet.accepted', requestId: 'q1', betId: 'b1', roundId: ROUND_ID, slot: 1, amount: 1_234, autoCashout: null, balance: 498_766 },
    );
    expect(panelView(placed, 1, { ...DRAFT, amountText: '12,34' }, null)).toMatchObject({ status: 'Mise : 12,34\u00a0€', sub: '12,34\u00a0€' });
    const racing = reduce(placed, started, DEPS);
    expect(panelView(racing, 1, DRAFT, 137).sub).toBe('≈ 16,90\u00a0€');
    expect(panelView(eur(), 1, { ...DRAFT, amountText: '2,5' }, null).label).toBe('Miser 2,50\u00a0€');
  });

  it('a player of demo-xof cannot bet centimes: « 100,50 » is refused', () => {
    const xof = play().money;
    expect(checkDraft({ ...DRAFT, amountText: '100,50' }, round, xof)).toMatchObject({ amount: null, hint: 'Saisissez un montant entier en F CFA.' });
  });
});

describe('bet panel: pause, suspension, exclusion (D-107)', () => {
  const at = (scope: 'ROOM' | 'OPERATOR' | 'PLAYER', state: string): ServerMessage => ({ type: 'game.state', scope, state, sinceMs: 1_795_000_001_000 }) as ServerMessage;

  it('a suspension arrives without reloading: no new bet, the bet in play may still be cashed out', () => {
    const suspended = play(placeSent, accepted, at('OPERATOR', 'SUSPENDED'));
    expect(playNotice(suspended.play)).toContain('suspendues');
    expect(panelView(suspended, 2, DRAFT, null)).toMatchObject({ action: 'NONE', disabled: true, label: 'Mises suspendues' });
    expect(panelView(suspended, 1, DRAFT, null)).toMatchObject({ action: 'CANCEL', disabled: false });
    expect(panelView(reduce(suspended, started, DEPS), 1, DRAFT, 150)).toMatchObject({ action: 'CASHOUT', disabled: false });
    const back = reduce(suspended, at('OPERATOR', 'ACTIVE'), DEPS);
    expect(playNotice(back.play)).toBeNull();
    expect(panelView(back, 2, DRAFT, null)).toMatchObject({ action: 'PLACE', disabled: false });
  });

  it('an excluded player is told so and offered no bet; a bet kept for the next round is dropped', () => {
    const running = play(started, { type: 'local.queue', slot: 2, queued: { amount: 1_000, autoCashout: null } });
    const excluded = reduce(running, at('PLAYER', 'EXCLUDED'), DEPS);
    expect(excluded.slots[1].queued).toBeNull();
    expect(excluded.slots[1].error).toBe('PLAYER_EXCLUDED');
    expect(panelView(excluded, 2, DRAFT, 150)).toMatchObject({ action: 'NONE', label: 'Mises impossibles', disabled: true });
    expect(playNotice(excluded.play)).toContain('ne pouvez plus miser');
  });

  it('a pause is announced, lets the round in progress end, then offers nothing until the room opens again', () => {
    const requested = play(at('ROOM', 'PAUSE_REQUESTED'));
    expect(playNotice(requested.play)).toBe('Le jeu se met en pause à la fin de cette manche.');
    // Betting of the round still open is allowed; nothing is kept for a round that will not open.
    expect(panelView(requested, 1, DRAFT, null)).toMatchObject({ action: 'PLACE', disabled: false });
    expect(panelView(reduce(requested, started, DEPS), 1, DRAFT, 150)).toMatchObject({ action: 'NONE', label: 'Pause après cette manche' });
    const paused = reduce(reduce(requested, started, DEPS), at('ROOM', 'PAUSED'), DEPS);
    expect(playNotice(paused.play)).toContain('en pause');
    expect(panelView(paused, 1, DRAFT, null)).toMatchObject({ action: 'NONE', label: 'Jeu en pause', disabled: true });
    expect(playNotice(reduce(paused, at('ROOM', 'OPEN'), DEPS).play)).toBeNull();
  });

  it('state.sync carries the three levels: a player who connects during a suspension sees it at once', () => {
    const state = reduce(initialState(), syncV8(BETTING_V7, 'demo-xof', { room: 'OPEN', operator: 'SUSPENDED', player: 'ACTIVE' }), DEPS);
    expect(playNotice(state.play)).toContain('suspendues');
    // A game.state before any state.sync is ignored: state.sync will say all three levels.
    expect(reduce(initialState(), at('ROOM', 'PAUSED'), DEPS).play).toBeNull();
  });
});
