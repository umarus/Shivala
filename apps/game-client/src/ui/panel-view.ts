import type { CashoutKind } from '@shivala/protocol';

import { formatFrancs, formatMultiplier, parseAmountInput, parseMultiplierInput, payoutAt } from '../format/units.js';
import { slotOf } from '../state/store.js';
import type { ConnectionStatus, GameState, RoundView, SlotBet } from '../state/store.js';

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

/** Bounds come from `publicConfig` of the round (D-046): nothing is hard-coded. */
export function checkDraft(draft: PanelDraft, round: RoundView | null): DraftCheck {
  const amount = parseAmountInput(draft.amountText);
  let autoCashout: number | null = null;
  if (amount === null) return { amount, autoCashout, hint: 'Saisissez un montant entier en F CFA.' };
  if (round !== null) {
    const { minBet, maxBet } = round.publicConfig;
    if (amount < minBet) return { amount: null, autoCashout, hint: `Mise minimale : ${formatFrancs(minBet)}.` };
    if (amount > maxBet) return { amount: null, autoCashout, hint: `Mise maximale : ${formatFrancs(maxBet)}.` };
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
};

const CASH_KIND_LABELS: Readonly<Record<CashoutKind, string>> = {
  MANUAL: 'Encaissé',
  AUTO: 'Encaissement automatique',
  MAX_PAYOUT: 'Gain maximal atteint',
  MAX_MULTIPLIER: 'Multiplicateur maximal atteint',
};

function autoText(bet: SlotBet): string {
  // The target shown is the one `bet.accepted` returned (D-045).
  return bet.autoCashout === null ? '' : ` · auto ${formatMultiplier(bet.autoCashout)}`;
}

/** One line that says what became of a bet. The payout is the server's, never computed here. */
export function betOutcomeText(bet: SlotBet): { text: string; tone: StatusTone } {
  switch (bet.status) {
    case 'PENDING':
      return { text: `Mise de ${formatFrancs(bet.amount)} en cours d’enregistrement…`, tone: 'info' };
    case 'ACTIVE':
      return { text: `Mise : ${formatFrancs(bet.amount)}${autoText(bet)}`, tone: 'info' };
    case 'CASHED': {
      const label = CASH_KIND_LABELS[bet.kind ?? 'MANUAL'];
      const at = bet.multiplier === null ? '' : ` à ${formatMultiplier(bet.multiplier)}`;
      const payout = bet.payout === null ? '' : ` : ${formatFrancs(bet.payout)}`;
      return { text: `${label}${at}${payout}`, tone: 'win' };
    }
    case 'LOST':
      return { text: `Perdu : ${formatFrancs(bet.amount)}`, tone: 'loss' };
    case 'REFUNDED':
      return { text: `Manche annulée : ${formatFrancs(bet.amount)} remboursés`, tone: 'info' };
    case 'REFUNDING':
      return { text: `Manche annulée : remboursement de ${formatFrancs(bet.amount)} en cours`, tone: 'info' };
    case 'TO_CONFIRM':
      return { text: `Résultat de la mise de ${formatFrancs(bet.amount)} à confirmer…`, tone: 'info' };
  }
}

export function panelView(state: GameState, slot: 1 | 2, draft: PanelDraft, liveMultiplierCents: number | null): PanelView {
  const current = slotOf(state, slot);
  const round = state.round;
  const check = checkDraft(draft, round);
  const bet = current.bet;
  const shown = bet ?? current.previous;
  const outcome = shown === null ? null : betOutcomeText(shown);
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
      sub: formatFrancs(current.pendingPlace.amount),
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
      sub: `Mise de ${formatFrancs(current.queued.amount)} prévue à la prochaine manche`,
      tone: 'cancel',
      disabled: false,
      inputsLocked: true,
    };
  }
  if (bet !== null && live) {
    if (round?.phase === 'BETTING') {
      return current.pendingCancel
        ? { ...base, action: 'NONE', label: 'Annulation…', tone: 'wait', disabled: true, inputsLocked: true }
        : { ...base, action: 'CANCEL', label: 'Annuler la mise', sub: formatFrancs(bet.amount), tone: 'cancel', disabled: false, inputsLocked: true };
    }
    if (round?.phase === 'RUNNING' && bet.status === 'ACTIVE') {
      if (current.pendingCashout !== null) {
        return { ...base, action: 'NONE', label: 'Encaissement…', tone: 'wait', disabled: true, inputsLocked: true };
      }
      // "Gain possible": an estimate for the player. The confirmed payout is the one of `bet.cashed`.
      const possible = liveMultiplierCents === null ? null : payoutAt(bet.amount, liveMultiplierCents, round.publicConfig.maxPayoutPerBet);
      return {
        ...base,
        action: 'CASHOUT',
        label: 'Encaisser',
        sub: possible === null ? '' : `≈ ${formatFrancs(possible)}`,
        tone: 'cashout',
        disabled: false,
        inputsLocked: true,
      };
    }
    return { ...base, action: 'NONE', label: 'Patientez…', tone: 'wait', disabled: true, inputsLocked: true };
  }
  // The slot is free for a new bet: now if betting is open, otherwise for the next round.
  const open = round?.phase === 'BETTING' && bet === null;
  return {
    ...base,
    action: open ? 'PLACE' : 'QUEUE',
    label: check.amount === null ? 'Miser' : `Miser ${formatFrancs(check.amount)}`,
    sub: open ? '' : 'à la prochaine manche',
    tone: 'bet',
    disabled: check.hint !== null,
    inputsLocked: false,
    hint: check.hint,
  };
}
