import { currencyLabel, DEFAULT_CURRENCY, defaultAmount, moneyInputText, parseMoneyInput, quickAmounts, sanitizeMoneyText } from '../format/money.js';
import { multiplierInputText, parseMultiplierInput } from '../format/units.js';
import { errorLabel } from '../i18n/errors.js';
import type { Currency, ErrorCode } from '../net/protocol.js';
import { slotOf } from '../state/store.js';
import type { GameState } from '../state/store.js';
import { checkDraft, panelView } from './panel-view.js';
import type { PanelAction, PanelDraft } from './panel-view.js';

/** DOM of one bet panel (J4-I4). All decisions are in `panel-view.ts`; this file only draws. */

export interface PanelIntents {
  place(slot: 1 | 2, amount: number, autoCashout: number | null): void;
  cancel(slot: 1 | 2): void;
  cashOut(slot: 1 | 2): void;
  clearError(slot: 1 | 2): void;
}

const TEMPLATE = `
  <div class="panel-head">
    <h2></h2>
    <p class="panel-status" data-role="status"></p>
  </div>
  <div class="panel-fields">
    <label class="field amount">
      <span class="field-label" data-role="amount-label">Mise (F CFA)</span>
      <input type="text" inputmode="numeric" autocomplete="off" data-role="amount" aria-label="Montant de la mise en francs CFA" />
    </label>
    <div class="quick" data-role="quick"></div>
    <label class="auto">
      <input type="checkbox" data-role="auto-on" />
      <span class="switch" aria-hidden="true"></span>
      <span class="auto-label">Encaissement auto à</span>
      <input type="text" inputmode="decimal" autocomplete="off" data-role="auto" aria-label="Multiplicateur d’encaissement automatique" />
      <span class="auto-x">x</span>
    </label>
  </div>
  <button class="action" type="button" data-role="action"><span data-role="label"></span><small data-role="sub"></small></button>
  <p class="panel-message" data-role="message" role="status"></p>
`;

export class BetPanel {
  readonly element: HTMLElement;
  readonly #slot: 1 | 2;
  readonly #intents: PanelIntents;
  readonly #amount: HTMLInputElement;
  readonly #autoOn: HTMLInputElement;
  readonly #auto: HTMLInputElement;
  readonly #button: HTMLButtonElement;
  readonly #label: HTMLElement;
  readonly #sub: HTMLElement;
  readonly #status: HTMLElement;
  readonly #message: HTMLElement;
  readonly #quick: HTMLElement;
  readonly #amountLabel: HTMLElement;
  /** Currency of the amount field: the session's once known, the default operator's before. */
  #currency: Currency = DEFAULT_CURRENCY;
  #action: PanelAction = 'NONE';
  #state: GameState | null = null;
  #signature = '';

  constructor(slot: 1 | 2, intents: PanelIntents) {
    this.#slot = slot;
    this.#intents = intents;
    this.element = document.createElement('article');
    this.element.className = 'panel';
    this.element.dataset['slot'] = String(slot);
    this.element.innerHTML = TEMPLATE;
    const find = <T extends HTMLElement>(role: string): T => {
      const found = this.element.querySelector<T>(`[data-role="${role}"]`);
      if (found === null) throw new Error(`panel: missing ${role}`);
      return found;
    };
    const title = this.element.querySelector('h2');
    if (title !== null) title.textContent = `Mise ${slot}`;
    this.#amount = find<HTMLInputElement>('amount');
    this.#autoOn = find<HTMLInputElement>('auto-on');
    this.#auto = find<HTMLInputElement>('auto');
    this.#button = find<HTMLButtonElement>('action');
    this.#label = find('label');
    this.#sub = find('sub');
    this.#status = find('status');
    this.#message = find('message');
    this.#quick = find('quick');
    this.#amountLabel = find('amount-label');
    this.#auto.value = multiplierInputText(200);
    this.#showCurrency();

    this.#amount.addEventListener('input', () => {
      // XOF: anything but digits is dropped (no centime). EUR, USD: digits and one separator.
      this.#amount.value = sanitizeMoneyText(this.#amount.value, this.#currency);
      this.#changed();
    });
    this.#amount.addEventListener('blur', () => {
      const typed = parseMoneyInput(this.#amount.value, this.#currency);
      if (typed.ok) this.#amount.value = moneyInputText(typed.minor, this.#currency);
    });
    this.#amount.addEventListener('focus', () => this.#amount.select());
    this.#auto.addEventListener('input', () => {
      this.#auto.value = this.#auto.value.replace(/[^\d.,]/g, '').slice(0, 8);
      this.#changed();
    });
    this.#auto.addEventListener('blur', () => {
      const cents = parseMultiplierInput(this.#auto.value);
      if (cents !== null) this.#auto.value = multiplierInputText(cents);
    });
    this.#auto.addEventListener('focus', () => {
      this.#autoOn.checked = true;
      this.#auto.select();
      this.#changed();
    });
    this.#autoOn.addEventListener('change', () => this.#changed());
    this.#button.addEventListener('click', () => this.#act());
  }

  /**
   * Field label, starting amount and quick-bet chips in the currency of the session (100 F is
   * not worth 100 €). Called once at start (default operator's currency) and again only if the
   * first `state.sync` names another currency: a player of the default operator sees no change.
   */
  #showCurrency(): void {
    const currency = this.#currency;
    const label = currencyLabel(currency);
    this.#amountLabel.textContent = `Mise (${label})`;
    this.#amount.setAttribute('aria-label', currency === 'XOF' ? 'Montant de la mise en francs CFA' : `Montant de la mise en ${label}`);
    this.#amount.inputMode = currency === 'XOF' ? 'numeric' : 'decimal';
    this.#amount.value = moneyInputText(defaultAmount(this.#slot, currency), currency);
    this.#quick.replaceChildren();
    for (const quick of quickAmounts(currency)) this.#addQuick(quick.label, () => quick.minor);
    this.#addQuick('½', (current) => Math.max(1, Math.floor(current / 2)));
    this.#addQuick('×2', (current) => current * 2);
  }

  #addQuick(label: string, next: (current: number) => number): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quick-chip';
    button.textContent = label;
    button.addEventListener('click', () => {
      const typed = parseMoneyInput(this.#amount.value, this.#currency);
      const current = typed.ok ? typed.minor : 0;
      const limits = this.#state?.money?.limits;
      const max = limits?.maxBet ?? Number.MAX_SAFE_INTEGER;
      const min = limits?.minBet ?? 1;
      this.#amount.value = moneyInputText(Math.min(max, Math.max(min, next(current))), this.#currency);
      this.#changed();
    });
    this.#quick.append(button);
  }

  #draft(): PanelDraft {
    return { amountText: this.#amount.value, autoEnabled: this.#autoOn.checked, autoText: this.#auto.value };
  }

  #changed(): void {
    this.#intents.clearError(this.#slot);
    this.#signature = '';
    if (this.#state !== null) this.update(this.#state, null);
  }

  #act(): void {
    const check = checkDraft(this.#draft(), this.#state?.round ?? null, this.#state?.money ?? null);
    switch (this.#action) {
      case 'PLACE':
      case 'QUEUE':
        if (check.hint === null && check.amount !== null) this.#intents.place(this.#slot, check.amount, check.autoCashout);
        return;
      case 'UNQUEUE':
      case 'CANCEL':
        this.#intents.cancel(this.#slot);
        return;
      case 'CASHOUT':
        this.#intents.cashOut(this.#slot);
        return;
      case 'NONE':
        return;
    }
  }

  /** Redraws the panel if what it shows changed. Cheap enough to be called at every frame. */
  update(state: GameState, liveMultiplierCents: number | null): void {
    this.#state = state;
    const currency = state.money?.currency ?? this.#currency;
    if (currency !== this.#currency) {
      this.#currency = currency;
      this.#showCurrency();
      this.#signature = '';
    }
    const view = panelView(state, this.#slot, this.#draft(), liveMultiplierCents);
    const error: ErrorCode | null = slotOf(state, this.#slot).error;
    const message = error !== null ? errorLabel(error) : (view.hint ?? '');
    const signature = [view.action, view.label, view.sub, view.tone, view.disabled, view.inputsLocked, view.status, view.statusTone, message].join('|');
    if (signature === this.#signature) return;
    this.#signature = signature;
    this.#action = view.action;
    this.#label.textContent = view.label;
    this.#sub.textContent = view.sub;
    this.#sub.hidden = view.sub === '';
    this.#button.disabled = view.disabled;
    this.#button.dataset['tone'] = view.tone;
    this.#status.textContent = view.status;
    this.#status.dataset['tone'] = view.statusTone;
    this.#message.textContent = message;
    this.#message.dataset['tone'] = error !== null ? 'error' : 'hint';
    this.element.dataset['locked'] = String(view.inputsLocked);
    this.#amount.disabled = view.inputsLocked;
    this.#autoOn.disabled = view.inputsLocked;
    this.#auto.disabled = view.inputsLocked;
    for (const chip of this.#quick.querySelectorAll('button')) chip.disabled = view.inputsLocked;
  }
}
