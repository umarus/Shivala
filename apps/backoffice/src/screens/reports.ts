import { CURRENCIES } from '@shivala/protocol';
import type { OperatorCurrency } from '@shivala/protocol';
import { EXPORT_KINDS, mayPerform } from '@shivala/protocol/backoffice';

import { hashOf } from '../nav/router.js';
import { h, replaceChildren } from '../ui/dom.js';
import { dataTable } from '../ui/table.js';
import { loadingBlock, pageHead, stateBlock } from './common.js';
import { REASON_FIELD, eyebrowOf, facts, failureOrSoon, openAction, pagedList, soonBlock } from './kit.js';
import type { ScreenContext } from './kit.js';
import { drawParameters, perOperatorLines, roundOutcome } from './live-model.js';
import { DAY_COLUMNS, consolidatedCells, dayCells, defaultPeriod, fxRateCells, monthlyFacts, parseRateInput, summaryFacts } from './reports-model.js';

/**
 * Module C (J6-I4). The reports, closings, monthly statements, consolidated report and exports
 * are computed by the bets service (J6-M4): until they are served, each screen shows a clean
 * « bientôt disponible » state (the API answers `503`), and nothing invented. Served today: the
 * figures of one round (C3) and the consolidation rates (C6, entered at two people).
 */

const SOON_REPORTS = { title: 'Rapports', text: 'Les chiffres par journée comptable (mises, gains, GGR, marges) seront calculés par le service de mises à la clôture des journées. Cet écran les affichera dès qu’ils seront servis.' };

function scopeOperatorIds(context: ScreenContext): string[] {
  return context.operatorId === null ? context.operators.map((option) => option.operatorId) : [context.operatorId];
}

/** A period form (from, to), with the month in progress by default; calls `run` with valid dates. */
function periodForm(context: ScreenContext, id: string, run: (from: string, to: string) => void): HTMLElement {
  const period = defaultPeriod(Date.now(), context.timeZone);
  const from = h('input', { id: `${id}-from`, type: 'date', value: period.from, required: true });
  const to = h('input', { id: `${id}-to`, type: 'date', value: period.to, required: true });
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const form = h(
    'form',
    { class: 'search-form', novalidate: true },
    h('div', { class: 'field' }, h('label', { for: `${id}-from` }, 'Du'), from),
    h('div', { class: 'field' }, h('label', { for: `${id}-to` }, 'Au'), to),
    h('button', { class: 'button button-primary', type: 'submit' }, 'Afficher'),
    error,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (from.value === '' || to.value === '' || from.value > to.value) {
      replaceChildren(error, 'Choisissez une période dont le début précède la fin.');
      error.hidden = false;
      return;
    }
    error.hidden = true;
    run(from.value, to.value);
  });
  queueMicrotask(() => run(from.value, to.value));
  return form;
}

// --- C1 (+ monthly statement) ---

export function renderSummary(container: HTMLElement, context: ScreenContext): void {
  const body = h('div', {});
  const monthly = h('div', {});
  const ids = scopeOperatorIds(context);
  const load = (from: string, to: string): void => {
    if (ids.length === 0) return replaceChildren(body, stateBlock('empty', 'Aucun opérateur', 'Aucun opérateur dans votre portée.'));
    replaceChildren(body, loadingBlock());
    void context.client.call('reportSummary', { query: { operatorIds: ids, from, to } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(body, failureOrSoon(context, result.error, () => load(from, to), SOON_REPORTS));
      if (result.value.groups.length === 0) return replaceChildren(body, stateBlock('empty', 'Aucun chiffre', 'Aucune mise comptée sur cette période.'));
      replaceChildren(body, h('div', { class: 'cards' }, result.value.groups.map((group) => h('article', { class: 'card' }, h('h2', {}, `En ${group.currency}`), facts(summaryFacts(group))))));
    });
  };
  const month = h('input', { id: 'month', type: 'month', value: defaultPeriod(Date.now(), context.timeZone).to.slice(0, 7), required: true });
  const loadMonthly = (): void => {
    if (ids.length === 0 || month.value === '') return;
    replaceChildren(monthly, loadingBlock());
    void context.client.call('reportMonthly', { query: { operatorIds: ids, month: month.value } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(monthly, failureOrSoon(context, result.error, loadMonthly, { title: 'Relevé mensuel', text: 'GGR du mois, perte reportée, base et part de la plateforme, par opérateur et dans sa devise : calculés à partir des journées closes (J6-M4).' }));
      replaceChildren(monthly, h('div', { class: 'cards' }, result.value.statements.map((statement) => h('article', { class: 'card' }, h('h2', {}, `${context.operatorNames.get(statement.operatorId) ?? statement.operatorId} (${statement.currency})`), facts(monthlyFacts(statement))))));
    });
  };
  month.addEventListener('change', loadMonthly);
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Un groupe par devise ; aucun total entre devises.`),
    periodForm(context, 'summary', load),
    body,
    h('section', { class: 'panel', 'aria-labelledby': 'monthly-title' }, h('h2', { id: 'monthly-title' }, 'Relevé mensuel'), h('div', { class: 'inline-field' }, h('label', { for: 'month' }, 'Mois'), month), monthly),
  );
  loadMonthly();
}

// --- C2 ---

export function renderDays(container: HTMLElement, context: ScreenContext): void {
  const list = h('div', {});
  const ids = scopeOperatorIds(context);
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Une journée close ne change plus ; un fait connu après sa clôture s’inscrit comme ajustement daté.`),
    periodForm(context, 'days', (from, to) => {
      if (ids.length === 0) return replaceChildren(list, stateBlock('empty', 'Aucun opérateur', 'Aucun opérateur dans votre portée.'));
      pagedList(context, list, {
        caption: (page) => `Journées comptables du ${from} au ${to} — page ${page}`,
        label: 'Journées comptables, défilant',
        columns: DAY_COLUMNS,
        load: (cursor) => context.client.call('reportDays', { query: { operatorIds: ids, from, to, cursor, limit: 50 } }),
        row: dayCells,
        empty: { title: 'Aucune journée', text: 'Aucune journée sur cette période.' },
        soon: SOON_REPORTS,
      });
    }),
    list,
  );
}

// --- C3 ---

export function renderRoundReport(container: HTMLElement, context: ScreenContext): void {
  const roundId = context.args.get('manche') ?? '';
  const input = h('input', { id: 'report-round', type: 'search', value: roundId, required: true, maxlength: 64, autocomplete: 'off' });
  const body = h('div', {});
  const form = h('form', { class: 'search-form', novalidate: true }, h('div', { class: 'field' }, h('label', { for: 'report-round' }, 'Identifiant de la manche'), input), h('button', { class: 'button button-primary', type: 'submit' }, 'Afficher'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    window.location.hash = hashOf('rapport-manche', { manche: input.value.trim() });
  });
  replaceChildren(container, pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Pour le rapprochement et les contestations : mises, gains et GGR d’une manche terminée, par opérateur et dans sa devise.`), form, body);
  if (roundId === '') return;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(roundId)) return replaceChildren(body, stateBlock('empty', 'Identifiant illisible', 'Un identifiant de manche compte de 1 à 64 lettres, chiffres, tirets ou soulignés.'));
  const load = (): void => {
    replaceChildren(body, loadingBlock());
    void context.client.call('reportRound', { params: { roundId } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) {
        if (result.error.kind === 'API' && result.error.code === 'NOT_FOUND') return replaceChildren(body, stateBlock('empty', 'Manche introuvable', 'Aucune manche terminée ne porte cet identifiant.'));
        return replaceChildren(body, failureOrSoon(context, result.error, load, SOON_REPORTS));
      }
      const round = result.value;
      const outcome = roundOutcome(round);
      replaceChildren(
        body,
        h(
          'section',
          { class: 'panel' },
          h('h2', {}, `Manche ${round.roundId}`),
          facts([
            ['Point d’arrêt', outcome.text],
            ['Paramètres du tirage', drawParameters(round)],
            ['Graine révélée', round.seed],
          ]),
          h('ul', { class: 'cell-lines' }, perOperatorLines(round).map((line) => h('li', {}, line))),
          h('p', {}, h('a', { href: hashOf('verification', { manche: round.roundId }) }, 'Vérifier cette manche')),
        ),
      );
    });
  };
  load();
}

// --- C4 ---

export function renderPayments(container: HTMLElement, context: ScreenContext): void {
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}.`),
    soonBlock('Paiements et rapprochement', 'Crédits aboutis, en attente et refusés par journée, et résultat du rapprochement avec le portefeuille de l’opérateur : la route n’est pas encore au contrat de l’API. Les gains dont le crédit a été refusé se suivent déjà dans « Gains à verser ».'),
    h('p', {}, h('a', { href: hashOf('gains-a-verser') }, 'Ouvrir « Gains à verser »')),
  );
}

// --- C5 ---

const EXPORT_LABELS = {
  DAYS: 'Journées (une ligne par opérateur et journée close)',
  BET_DETAILS: 'Détail des mises',
  MONTHLY_STATEMENTS: 'Relevés mensuels',
  CONSOLIDATED: 'Consolidé plateforme (indicatif)',
} as const satisfies Record<(typeof EXPORT_KINDS)[number], string>;

export function renderExports(container: HTMLElement, context: ScreenContext): void {
  const ids = scopeOperatorIds(context);
  const roles = context.me().user.roles;
  const kinds = EXPORT_KINDS.filter((kind) => kind !== 'CONSOLIDATED' || mayPerform(roles, 'VIEW_CONSOLIDATED', { kind: 'PLATFORM' }));
  const status = h('div', { role: 'status' });
  const period = defaultPeriod(Date.now(), context.timeZone);
  const start = (): void =>
    openAction(context, {
      title: 'Générer un export CSV',
      lines: [`Opérateurs : ${ids.join(', ')}. Fichier CSV (UTF-8, séparateur « ; »), montants en unités mineures avec leur devise ; empreinte SHA-256 inscrite au journal ; lien valable 24 heures.`, 'Un export redemande votre code à usage unique.'],
      fields: [
        { name: 'kind', label: 'Export', kind: 'select', options: kinds.map((kind) => ({ value: kind, label: EXPORT_LABELS[kind] })) },
        { name: 'from', label: 'Du (AAAA-MM-JJ)', kind: 'text', value: period.from },
        { name: 'to', label: 'Au (AAAA-MM-JJ)', kind: 'text', value: period.to },
      ],
      confirmLabel: 'Générer',
      reauthentication: true,
      check: (values) => (/^\d{4}-\d{2}-\d{2}$/.test(values['from'] ?? '') && /^\d{4}-\d{2}-\d{2}$/.test(values['to'] ?? '') && (values['from'] ?? '') <= (values['to'] ?? '') ? null : 'Dates de la forme AAAA-MM-JJ, le début avant la fin.'),
      send: (values, requestId) =>
        context.client.call('createExport', {
          body: { requestId, kind: values['kind'] as (typeof EXPORT_KINDS)[number], operatorIds: ids, from: values['from'] ?? '', to: values['to'] ?? '', referenceCurrency: values['kind'] === 'CONSOLIDATED' ? 'XOF' : null },
        }),
      done: (exported) => replaceChildren(status, facts([['Export', exported.exportId], ['État', exported.state], ['Empreinte SHA-256', exported.sha256 ?? '—']])),
      unavailable: 'les exports seront générés par le service de mises à partir des journées closes (J6-M4).',
    });
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Exports génériques (aucun format réglementaire en V1).`, ids.length === 0 ? null : h('button', { class: 'button button-primary', type: 'button', onclick: start }, 'Générer un export')),
    soonBlock('Exports CSV', 'La génération des fichiers arrive avec les rapports (J6-M4). Le formulaire est prêt : il vous dira « bientôt disponible » sans rien écrire tant que le service ne les sert pas.'),
    status,
  );
}

// --- Consolidated (indicative) ---

export function renderConsolidated(container: HTMLElement, context: ScreenContext): void {
  const body = h('div', {});
  const reference = h('select', { class: 'select', id: 'reference-currency' }, CURRENCIES.map((currency) => h('option', { value: currency, selected: currency === 'XOF' }, currency)));
  let period: { from: string; to: string } | null = null;
  const ids = context.operators.map((option) => option.operatorId);
  const load = (from: string, to: string): void => {
    period = { from, to };
    if (ids.length === 0) return replaceChildren(body, stateBlock('empty', 'Aucun opérateur', 'Aucun opérateur sur la plateforme.'));
    replaceChildren(body, loadingBlock());
    void context.client.call('reportConsolidated', { query: { operatorIds: ids, from, to, referenceCurrency: reference.value as OperatorCurrency } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(body, failureOrSoon(context, result.error, () => load(from, to), { title: 'Consolidé', text: 'Le GGR de chaque devise converti dans une devise de référence, au taux saisi et daté, marqué « indicatif » : il arrive avec les rapports (J6-M4).' }));
      replaceChildren(
        body,
        h('p', { class: 'notice' }, `INDICATIF — en ${result.value.referenceCurrency}, au taux saisi pour chaque date ; jamais pour un mouvement d’argent.`),
        dataTable('GGR consolidé (indicatif)', 'GGR consolidé, défilant', [{ label: 'GGR (devise d’origine)', numeric: true }, { label: 'Converti', numeric: true }, { label: 'Taux employé' }, { label: 'Date du taux' }, { label: 'Mention' }], result.value.ggr.map(consolidatedCells)),
      );
    });
  };
  reference.addEventListener('change', () => {
    if (period !== null) load(period.from, period.to);
  });
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, 'Tous les opérateurs, par devise, puis convertis au taux saisi et daté : indicatif seulement (D-115).', h('div', { class: 'inline-field' }, h('label', { for: 'reference-currency' }, 'Devise de référence'), reference)),
    periodForm(context, 'consolidated', load),
    body,
  );
}

// --- C6 ---

export function renderFxRates(container: HTMLElement, context: ScreenContext): void {
  const list = h('div', {});
  const may = mayPerform(context.me().user.roles, 'ENTER_FX_RATE', { kind: 'PLATFORM' });
  const propose = (): void =>
    openAction(context, {
      title: 'Saisir un taux de consolidation',
      lines: ['Un taux par couple de devises et par date, en ajout seul ; il s’applique aux journées à partir de sa date. Une seconde personne de la finance de la plateforme le valide.', 'Un taux ne sert jamais à un mouvement d’argent, ni à une limite.'],
      fields: [
        { name: 'from', label: 'De', kind: 'select', options: CURRENCIES.map((currency) => ({ value: currency, label: currency })), value: 'EUR' },
        { name: 'to', label: 'Vers', kind: 'select', options: CURRENCIES.map((currency) => ({ value: currency, label: currency })), value: 'XOF' },
        { name: 'rate', label: 'Taux (unités de « vers » pour 1 unité de « de »)', kind: 'text', hint: 'Texte décimal, 9 décimales au plus (parité fixe EUR → XOF : 655,957).' },
        { name: 'date', label: 'À partir du (AAAA-MM-JJ)', kind: 'text', value: defaultPeriod(Date.now(), context.timeZone).to },
        REASON_FIELD,
      ],
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      check: (values) => {
        if (values['from'] === values['to']) return 'Un taux convertit entre deux devises différentes.';
        if (parseRateInput(values['rate'] ?? '') === null) return 'Taux illisible : un nombre décimal strictement positif, 9 décimales au plus.';
        return /^\d{4}-\d{2}-\d{2}$/.test(values['date'] ?? '') ? null : 'Date de la forme AAAA-MM-JJ.';
      },
      send: (values, requestId) =>
        context.client.call('proposeChangeRequest', {
          body: { requestId, reason: values['reason'] ?? '', payload: { kind: 'FX_RATE', from: values['from'] as OperatorCurrency, to: values['to'] as OperatorCurrency, rate: parseRateInput(values['rate'] ?? '') ?? '', effectiveDate: values['date'] ?? '' } },
        }),
      done: () => {
        window.location.hash = '#/validations';
      },
    });
  replaceChildren(container, pageHead(eyebrowOf(context), context.screen.title, 'Taux saisis et validés à deux personnes, du plus récent au plus ancien.', may ? h('button', { class: 'button button-primary', type: 'button', onclick: propose }, 'Saisir un taux') : null), list);
  pagedList(context, list, {
    caption: (page) => `Taux de consolidation — page ${page}`,
    label: 'Taux de consolidation, défilant',
    columns: [{ label: 'Couple' }, { label: 'Taux', numeric: true }, { label: 'À partir du' }, { label: 'Saisi par' }, { label: 'Validé par' }, { label: 'Saisi le' }],
    load: (cursor) => context.client.call('fxRates', { query: { cursor, limit: 50 } }),
    row: (rate) => fxRateCells(rate, context.timeZone),
    empty: { title: 'Aucun taux saisi', text: 'Sans taux pour une date, pas de montant consolidé pour cette date.' },
  });
}
