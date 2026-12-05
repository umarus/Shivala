import { explainRound, verdictLabel } from '../fairness/explain.js';
import type { RoundToVerify } from '../fairness/explain.js';
import { formatMoney } from '../format/money.js';
import { formatBasisPoints, formatMultiplier, multiplierInputText, parseMultiplierInput } from '../format/units.js';
import type { Currency, ParametersScheduleMessage, VoidedRoundsMessage } from '../net/protocol.js';
import type { HistoryEntry } from '../state/store.js';

/**
 * Fairness page (J4-I5), in a dialog: history of the latest rounds, step-by-step verification
 * of any of them in the browser, the public draw parameters and the log of voided rounds.
 * The computation needs no connection once the page is loaded.
 */

export interface FairnessDeps {
  readonly history: () => readonly HistoryEntry[];
  readonly defaultSalt: string;
  readonly requestParameters: () => void;
  readonly requestVoided: () => void;
  /** Currency of the session: the limits of `parameters.schedule` are in its minor units (protocol version 8). */
  readonly currency: () => Currency;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const short = (hex: string): string => (hex.length > 20 ? `${hex.slice(0, 10)}…${hex.slice(-8)}` : hex);
const dateTime = (ms: number): string => new Date(ms).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'medium' });

export class FairnessDialog {
  readonly #dialog: HTMLDialogElement;
  readonly #deps: FairnessDeps;
  readonly #list = el('div', 'fair-list');
  readonly #detail = el('div', 'fair-detail');
  readonly #salt = el('input');
  readonly #parameters = el('div', 'fair-block');
  readonly #voided = el('div', 'fair-block');
  #selected: string | null = null;

  constructor(dialog: HTMLDialogElement, deps: FairnessDeps) {
    this.#dialog = dialog;
    this.#deps = deps;
    const head = el('header', 'fair-head');
    head.append(el('h2', undefined, 'Équité vérifiable'));
    const close = el('button', 'chip-button', 'Fermer');
    close.type = 'button';
    close.addEventListener('click', () => dialog.close());
    head.append(close);

    const intro = el(
      'p',
      'fair-intro',
      'Avant chaque manche, le serveur publie l’empreinte de la graine qui fixe le point d’arrêt. Après la manche, il révèle la graine : votre navigateur refait le calcul ci-dessous, sans rien demander au serveur.',
    );

    const saltRow = el('label', 'fair-salt');
    saltRow.append(el('span', undefined, 'Sel public'));
    this.#salt.type = 'text';
    this.#salt.value = deps.defaultSalt;
    this.#salt.spellcheck = false;
    this.#salt.addEventListener('input', () => this.#renderDetail());
    saltRow.append(this.#salt, el('small', undefined, 'Sel de la chaîne de test (développement).'));

    const manual = this.#manualForm();
    const columns = el('div', 'fair-columns');
    const left = el('section');
    left.append(el('h3', undefined, 'Dernières manches'), this.#list);
    const right = el('section');
    right.append(el('h3', undefined, 'Vérification pas à pas'), this.#detail, manual);
    columns.append(left, right);

    const more = el('div', 'fair-more');
    const parametersTitle = el('h3', undefined, 'Paramètres du tirage et limites en vigueur');
    const voidedTitle = el('h3', undefined, 'Manches annulées (journal public)');
    more.append(parametersTitle, this.#parameters, voidedTitle, this.#voided);
    this.#parameters.textContent = 'Chargement…';
    this.#voided.textContent = 'Chargement…';

    dialog.append(head, intro, saltRow, columns, more);
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  open(roundId: string | null = null): void {
    this.#selected = roundId ?? this.#deps.history()[0]?.roundId ?? null;
    this.refresh();
    this.#deps.requestParameters();
    this.#deps.requestVoided();
    if (!this.#dialog.open) this.#dialog.showModal();
  }

  get isOpen(): boolean {
    return this.#dialog.open;
  }

  /** The history changed (a round just ended). */
  refresh(): void {
    if (!this.#dialog.open && this.#list.childElementCount > 0) return;
    this.#list.replaceChildren();
    const history = this.#deps.history();
    if (history.length === 0) this.#list.append(el('p', 'fair-empty', 'Aucune manche terminée pour le moment.'));
    for (const entry of history) {
      const row = el('button', 'fair-row');
      row.type = 'button';
      row.dataset['selected'] = String(entry.roundId === this.#selected);
      const verdict = explainRound(entry, this.#salt.value);
      const ok = verdict.ok && verdict.verdict === 'VERIFIED';
      row.append(
        el('span', 'fair-round', entry.roundId),
        el('span', 'fair-crash', entry.voided ? 'annulée' : formatMultiplier(entry.crashPoint)),
        el('span', ok ? 'fair-ok' : 'fair-ko', ok ? '✔ vérifiée' : '✘ échec'),
      );
      row.addEventListener('click', () => {
        this.#selected = entry.roundId;
        this.refresh();
      });
      this.#list.append(row);
    }
    this.#renderDetail();
  }

  #renderDetail(): void {
    const history = this.#deps.history();
    const index = history.findIndex((item) => item.roundId === this.#selected);
    const entry = history[index];
    if (entry === undefined) {
      this.#detail.replaceChildren(el('p', 'fair-empty', 'Choisissez une manche dans la liste, ou saisissez ses valeurs ci-dessous.'));
      return;
    }
    const older = history[index + 1];
    const neighbour =
      older !== undefined && entry.chainIndex !== null && older.chainIndex === entry.chainIndex - 1
        ? older.seed === entry.seedHash
          ? 'L’empreinte de cette manche est bien la graine révélée par la manche précédente.'
          : 'ATTENTION : l’empreinte de cette manche n’est pas la graine révélée par la manche précédente.'
        : null;
    this.#detail.replaceChildren(...this.#steps(entry, entry.voided, neighbour));
  }

  #steps(round: RoundToVerify, voided: boolean, neighbour: string | null): HTMLElement[] {
    const result = explainRound(round, this.#salt.value);
    if (!result.ok) return [el('p', 'fair-verdict ko', result.reason)];
    const step = (title: string, value: string, note?: { ok: boolean; text: string }): HTMLElement => {
      const node = el('div', 'fair-step');
      node.append(el('h4', undefined, title));
      const code = el('code', undefined, value);
      node.append(code);
      if (note !== undefined) node.append(el('p', note.ok ? 'fair-ok' : 'fair-ko', `${note.ok ? '✔' : '✘'} ${note.text}`));
      return node;
    };
    const nodes: HTMLElement[] = [];
    const verdict = el('p', `fair-verdict ${result.verdict === 'VERIFIED' ? 'ok' : result.verdict === 'FAILED' ? 'ko' : 'warn'}`, verdictLabel(result.verdict));
    nodes.push(verdict);
    if (voided) nodes.push(el('p', 'fair-note', 'Manche annulée : le point d’arrêt affiché est celui qu’elle aurait eu. Les mises ont été remboursées.'));
    nodes.push(
      step('1. Empreinte publiée avant la manche', round.seedHash),
      step('2. Graine révélée après la manche', round.seed),
      step('3. SHA-256 de la graine', result.computedHash, {
        ok: result.chainValid,
        text: result.chainValid ? 'égale à l’empreinte publiée : la graine n’a pas été changée' : 'différente de l’empreinte publiée',
      }),
      step('4. HMAC-SHA256 (clé : graine ; message : sel public)', result.hmac),
      step('5. Tirage : les 52 premiers bits', String(result.draw)),
      step(
        `6. Point d’arrêt recalculé (marge ${formatBasisPoints(round.houseEdgeBps)}, maximum ${formatMultiplier(round.maxMultiplierCents)})`,
        formatMultiplier(result.computedCrashPoint),
        result.crashPointMatches === null || round.crashPoint === null
          ? undefined
          : {
              ok: result.crashPointMatches,
              text: result.crashPointMatches
                ? `égal au point d’arrêt publié (${formatMultiplier(round.crashPoint)})`
                : `différent du point d’arrêt publié (${formatMultiplier(round.crashPoint)})`,
            },
      ),
    );
    if (neighbour !== null) nodes.push(el('p', neighbour.startsWith('ATTENTION') ? 'fair-ko' : 'fair-note', neighbour));
    nodes.push(el('p', 'fair-note', 'Méthode et code de calcul : docs/FAIRNESS.md et packages/fairness (outil en ligne de commande « verify-round »).'));
    return nodes;
  }

  #manualForm(): HTMLElement {
    const form = el('form', 'fair-manual');
    form.append(el('h3', undefined, 'Vérifier d’autres valeurs'));
    const field = (label: string, value: string): HTMLInputElement => {
      const wrap = el('label');
      const input = el('input');
      input.type = 'text';
      input.value = value;
      input.spellcheck = false;
      wrap.append(el('span', undefined, label), input);
      form.append(wrap);
      return input;
    };
    const seed = field('Graine révélée', '');
    const hash = field('Empreinte publiée', '');
    const crash = field('Point d’arrêt publié (ex. 2,37)', '');
    const edge = field('Marge (points de base)', '300');
    const max = field('Multiplicateur maximal (ex. 1000,00)', multiplierInputText(100_000));
    const submit = el('button', 'chip-button', 'Vérifier');
    submit.type = 'submit';
    const out = el('div', 'fair-detail');
    form.append(submit, out);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const maxCents = parseMultiplierInput(max.value);
      const bps = Number(edge.value);
      if (maxCents === null || !Number.isSafeInteger(bps)) {
        out.replaceChildren(el('p', 'fair-verdict ko', 'Marge ou multiplicateur maximal invalide.'));
        return;
      }
      out.replaceChildren(
        ...this.#steps(
          { seed: seed.value.trim(), seedHash: hash.value.trim(), crashPoint: crash.value.trim() === '' ? null : parseMultiplierInput(crash.value), houseEdgeBps: bps, maxMultiplierCents: maxCents },
          false,
          null,
        ),
      );
    });
    return form;
  }

  showParameters(message: ParametersScheduleMessage): void {
    const currency = this.#deps.currency();
    const amountText = (minor: number): string => formatMoney(minor, currency);
    const rows: [string, string][] = [
      ['Marge', formatBasisPoints(message.current.houseEdgeBps)],
      ['Multiplicateur maximal', formatMultiplier(message.current.maxMultiplierCents)],
      ['Mise maximale', amountText(message.currentLimits.maxBet)],
      ['Gain maximal par mise', amountText(message.currentLimits.maxPayoutPerBet)],
      ['Plafond par manche', amountText(message.currentLimits.maxRoundExposure)],
    ];
    const table = el('dl', 'fair-params');
    for (const [name, value] of rows) table.append(el('dt', undefined, name), el('dd', undefined, value));
    const pending = el('p', 'fair-note');
    pending.textContent =
      message.pending.length === 0
        ? 'Aucun changement annoncé. Tout changement est publié au moins 24 heures avant de s’appliquer.'
        : `Changements annoncés : ${message.pending
            .map((change) => `${change.key} → ${String(change.value)} (annoncé le ${dateTime(change.announcedAtMs)}, applicable le ${dateTime(change.effectiveAtMs)})`)
            .join(' ; ')}`;
    this.#parameters.replaceChildren(table, pending);
  }

  showVoided(message: VoidedRoundsMessage): void {
    const summary = el(
      'p',
      'fair-note',
      `${message.totals.roundsVoided} manche(s) annulée(s) sur ${message.totals.roundsRecorded} enregistrée(s).`,
    );
    const list = el('div', 'fair-list');
    for (const round of message.rounds) {
      const row = el('div', 'fair-row static');
      row.append(
        el('span', 'fair-round', round.roundId),
        el('span', 'fair-crash', `aurait fini à ${formatMultiplier(round.crashPoint)}`),
        el('span', 'fair-note', `${round.reason === 'ENGINE_FAILOVER' ? 'bascule du moteur' : 'arrêt du moteur'} · pendant ${round.voidedInState === 'RUNNING' ? 'la course' : 'les mises'} · graine ${short(round.seed)}`),
      );
      list.append(row);
    }
    this.#voided.replaceChildren(summary, list);
  }
}
