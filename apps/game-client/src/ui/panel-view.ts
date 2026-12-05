import { DEFAULT_CURRENCY, formatMoney, moneyInputHint, parseMoneyInput } from '../format/money.js';
import { formatMultiplier, parseMultiplierInput, payoutAt } from '../format/units.js';
import type { CashoutKind, Currency, PlayState } from '../net/protocol.js';
import { mayBet, slotOf } from '../state/store.js';
import type { ConnectionStatus, GameState, RoundView, SessionMoney, SlotBet } from '../state/store.js';

/**
 * What a bet panel shows, as a pure function of the local state and of what the player typed
 * (J4-I4). Disabled states are a comfort of display only: the server remains the judge.
 */

export interface PanelDraft {
  readonly amountText: string;
  readonly autoEnabled: boolean;
  readonly autoText: string;
}

export interface DraftCheck {
  readonly amount: number | null;
  readonly autoCashout: number | null;
  /** Why the draft cannot be sent, in French, or `null` when it can. */
  readonly hint: string | null;
}

export type PanelAction = 'PLACE' | 'QUEUE' | 'UNQUEUE' | 'CANCEL' | 'CASHOUT' | 'NONE';
export type PanelTone = 'bet' | 'cancel' | 'cashout' | 'wait';
export type StatusTone = 'neutral' | 'win' | 'loss' | 'info';

export interface PanelView {
  readonly action: PanelAction;
  readonly label: string;
  /** Second line of the button (possible payout, "next round"…), or an empty text. */
  readonly sub: string;
  readonly tone: PanelTone;
  readonly disabled: boolean;
  /** Amount and automatic target cannot be edited (a bet is placed, pending or queued). */
  readonly inputsLocked: boolean;
  readonly status: string;
  readonly statusTone: StatusTone;
  readonly hint: string | null;
}

/** The lowest automatic target of the protocol: 1,01x (R-4). */
const MIN_AUTO_CASHOUT_CENTS = 101;

/**
 * Bounds come from the operator's configuration of `state.sync` (protocol version 8, D-046):
 * nothing is hard-coded. The amount typed, in major units, becomes minor units here and only
 * here (`parseDecimalAmount`): the amount of a `DraftCheck` is what `bet.place` carries.
 */
export function checkDraft(draft: PanelDraft, round: RoundView | null, money: SessionMoney | null): DraftCheck {
  const currency = money?.currency ?? DEFAULT_CURRENCY;
  const typed = parseMoneyInput(draft.amountText, currency);
  let autoCashout: number | null = null;
  if (!typed.ok) return { amount: null, autoCashout, hint: moneyInputHint(typed.error, currency) };
  const amount = typed.minor;
  if (money !== null) {
    const { minBet, maxBet } = money.limits;
    if (amount < minBet) return { amount: null, autoCashout, hint: `Mise minimale : ${formatMoney(minBet, currency)}.` };
    if (amount > maxBet) return { amount: null, autoCashout, hint: `Mise maximale : ${formatMoney(maxBet, currency)}.` };
  }
  if (draft.autoEnabled) {
    autoCashout = parseMultiplierInput(draft.autoText);
    const max = round?.maxMultiplierCents ?? Number.MAX_SAFE_INTEGER;
    if (autoCashout === null || autoCashout < MIN_AUTO_CASHOUT_CENTS || autoCashout > max) {
      const upper = round === null ? '' : ` et ${formatMultiplier(round.maxMultiplierCents)}`;
      return { amount, autoCashout: null, hint: `Encaissement automatique : entre ${formatMultiplier(MIN_AUTO_CASHOUT_CENTS)}${upper}.` };
    }
  }
  return { amount, autoCashout, hint: null };
}

const OFFLINE_LABELS: Readonly<Record<Exclude<ConnectionStatus, 'ONLINE'>, string>> = {
  CONNECTING: 'Connexion…',
  RECONNECTING: 'Reconnexion…',
  REPLACED: 'Session ouverte ailleurs',
  OUTDATED: 'Rechargez la page',
  RELAUNCH: 'Relancez le jeu',
};

const CASH_KIND_LABELS: Readonly<Record<CashoutKind, string>> = {
  MANUAL: 'Encaissé',
  AUTO: 'Encaissement automatique',
  MAX_PAYOUT: 'Gain maximal atteint',
  MAX_MULTIPLIER: 'Multiplicateur maximal atteint',
};

/** What the action button says when the state of the game allows no new bet (D-107). */
export function closedLabel(play: PlayState): string {
  if (play.player === 'EXCLUDED') return 'Mises impossibles';
  if (play.operator === 'SUSPENDED') return 'Mises suspendues';
  if (play.room === 'PAUSED') return 'Jeu en pause';
  return 'Pause après cette manche';
}

/**
 * The message that stays on screen while the game is not fully open for this player, or `null`
 * when it is (D-107). Never a reason: the staff's reason is not sent to players.
 */
export function playNotice(play: PlayState | null): string | null {
  if (play === null) return null;
  if (play.player === 'EXCLUDED') return 'Vous ne pouvez plus miser à ce jeu. Vos mises en cours vont à leur terme.';
  if (play.operator === 'SUSPENDED') return 'Les mises sont suspendues par votre opérateur. Vos mises en cours vont à leur terme.';
  if (play.room === 'PAUSED') return 'Le jeu est en pause. Il reprendra dans un moment.';
  if (play.room === 'PAUSE_REQUESTED') return 'Le jeu se met en pause à la fin de cette manche.';
  return null;
}

function autoText(bet: SlotBet): string {
  // The target shown is the one `bet.accepted` returned (D-045).
  return bet.autoCashout === null ? '' : ` · auto ${formatMultiplier(bet.autoCashout)}`;
}

/** One line that says what became of a bet. The payout is the server's, never computed here. */
export function betOutcomeText(bet: SlotBet, currency: Currency): { text: string; tone: StatusTone } {
  const amountText = (minor: number): string => formatMoney(minor, currency);
  switch (bet.status) {
    case 'PENDING':
      return { text: `Mise de ${amountText(bet.amount)} en cours d’enregistrement…`, tone: 'info' };
    case 'ACTIVE':
      return { text: `Mise : ${amountText(bet.amount)}${autoText(bet)}`, tone: 'info' };
    case 'CASHED': {
      const label = CASH_KIND_LABELS[bet.kind ?? 'MANUAL'];
      const at = bet.multiplier === null ? '' : ` à ${formatMultiplier(bet.multiplier)}`;
      const payout = bet.payout === null ? '' : ` : ${amountText(bet.payout)}`;
      return { text: `${label}${at}${payout}`, tone: 'win' };
    }
    case 'LOST':
      return { text: `Perdu : ${amountText(bet.amount)}`, tone: 'loss' };
    case 'REFUNDED':
      return { text: `Manche annulée : ${amountText(bet.amount)} remboursés`, tone: 'info' };
    case 'REFUNDING':
      return { text: `Manche annulée : remboursement de ${amountText(bet.amount)} en cours`, tone: 'info' };
    case 'TO_CONFIRM':
      return { text: `Résultat de la mise de ${amountText(bet.amount)} à confirmer…`, tone: 'info' };
  }
}

export function panelView(state: GameState, slot: 1 | 2, draft: PanelDraft, liveMultiplierCents: number | null): PanelView {
  const current = slotOf(state, slot);
  const round = state.round;
  const money = state.money;
  const currency = money?.currency ?? DEFAULT_CURRENCY;
  const amountText = (minor: number): string => formatMoney(minor, currency);
  const check = checkDraft(draft, round, money);
  const bet = current.bet;
  const shown = bet ?? current.previous;
  const outcome = shown === null ? null : betOutcomeText(shown, currency);
  const prefix = bet === null && shown !== null ? 'Manche précédente — ' : '';
  const base = {
    status: outcome === null ? '' : `${prefix}${outcome.text}`,
    statusTone: outcome?.tone ?? ('neutral' as StatusTone),
    hint: null as string | null,
    sub: '',
  };
  const live = bet !== null && (bet.status === 'ACTIVE' || bet.status === 'PENDING');

  if (state.connection !== 'ONLINE') {
    return { ...base, action: 'NONE', label: OFFLINE_LABELS[state.connection], tone: 'wait', disabled: true, inputsLocked: live };
  }
  if (current.pendingPlace !== null) {
    return {
      ...base,
      action: 'NONE',
      label: 'Mise en cours…',
      sub: amountText(current.pendingPlace.amount),
      tone: 'wait',
      disabled: true,
      inputsLocked: true,
      status: '',
      statusTone: 'neutral',
    };
  }
  if (current.queued !== null) {
    return {
      ...base,
      action: 'UNQUEUE',
      label: 'Annuler',
      sub: `Mise de ${amountText(current.queued.amount)} prévue à la prochaine manche`,
      tone: 'cancel',
      disabled: false,
      inputsLocked: true,
    };
  }
  if (bet !== null && live) {
    if (round?.phase === 'BETTING') {
      return current.pendingCancel
        ? { ...base, action: 'NONE', label: 'Annulation…', tone: 'wait', disabled: true, inputsLocked: true }
        : { ...base, action: 'CANCEL', label: 'Annuler la mise', sub: amountText(bet.amount), tone: 'cancel', disabled: false, inputsLocked: true };
    }
    if (round?.phase === 'RUNNING' && bet.status === 'ACTIVE') {
      if (current.pendingCashout !== null) {
        return { ...base, action: 'NONE', label: 'Encaissement…', tone: 'wait', disabled: true, inputsLocked: true };
      }
      // "Gain possible": an estimate for the player. The confirmed payout is the one of `bet.cashed`.
      const cap = money?.limits.maxPayoutPerBet ?? Number.MAX_SAFE_INTEGER;
      const possible = liveMultiplierCents === null ? null : payoutAt(bet.amount, liveMultiplierCents, cap);
      return {
        ...base,
        action: 'CASHOUT',
        label: 'Encaisser',
        sub: possible === null ? '' : `≈ ${amountText(possible)}`,
        tone: 'cashout',
        disabled: false,
        inputsLocked: true,
      };
    }
    return { ...base, action: 'NONE', label: 'Patientez…', tone: 'wait', disabled: true, inputsLocked: true };
  }
  // The slot is free for a new bet: now if betting is open, otherwise for the next round.
  const open = round?.phase === 'BETTING' && bet === null;
  const play = state.play;
  if (play !== null && !mayBet(play, open ? 'BETTING' : null)) {
    // Paused, suspended or excluded: no new bet is offered; the bets in play go to their end.
    return { ...base, action: 'NONE', label: closedLabel(play), tone: 'wait', disabled: true, inputsLocked: false };
  }
  return {
    ...base,
    action: open ? 'PLACE' : 'QUEUE',
    label: check.amount === null ? 'Miser' : `Miser ${amountText(check.amount)}`,
    sub: open ? '' : 'à la prochaine manche',
    tone: 'bet',
    disabled: check.hint !== null,
    inputsLocked: false,
    hint: check.hint,
  };
}
