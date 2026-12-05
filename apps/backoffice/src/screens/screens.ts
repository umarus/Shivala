import type { ApiClient, ApiFailure } from '../api/client.js';
import { formatBps } from '../format/money.js';
import type { Screen } from '../nav/modules.js';
import { failureMessage } from '../state/failure.js';
import { FIRST_PAGE, canGoBack, canGoNext, currentCursor, goBack, goNext, pageNumber, withAnswer } from '../state/pager.js';
import type { PagerState } from '../state/pager.js';
import { h, replaceChildren } from '../ui/dom.js';
import { quote } from '../ui/text.js';
import { loadingBlock, pageHead, stateBlock } from './common.js';
import { dashboardModel } from './dashboard-model.js';
import type { DashboardModel, OperatorCard } from './dashboard-model.js';
import { OPERATOR_COLUMNS, operatorRow } from './operators-model.js';

/** What every screen receives from the frame. */
export interface ScreenContext {
  readonly client: ApiClient;
  readonly screen: Screen;
  readonly moduleTitle: string;
  /** Operator chosen; `null` = every operator of the user's scope. */
  readonly operatorId: string | null;
  readonly scopeLabel: string;
  readonly operatorNames: ReadonlyMap<string, string>;
  /** `false` once the user has left the screen: late answers are dropped. */
  readonly isCurrent: () => boolean;
  /** Called on any failure, so that a 401 ends the session. */
  readonly onFailure: (failure: ApiFailure) => void;
}

function eyebrowOf(context: ScreenContext): string {
  return context.screen.ref === '' ? context.moduleTitle : `${context.moduleTitle} · ${context.screen.ref}`;
}

function failureBlock(context: ScreenContext, failure: ApiFailure, retry: () => void): HTMLElement {
  context.onFailure(failure);
  return stateBlock('error', 'Impossible d’afficher cet écran', failureMessage(failure), { label: 'Réessayer', run: retry });
}

// --- A1. Dashboard (frame of J6-I1; live stream and detail in J6-I2) ---

/** Width set through the CSS object model, not a `style` attribute: allowed by a strict content security policy. */
function meterFill(percent: number, high: boolean): HTMLElement {
  const fill = h('div', { class: high ? 'meter-fill tone-danger' : 'meter-fill' });
  fill.style.width = `${percent}%`;
  return fill;
}

function cardView(card: OperatorCard): HTMLElement {
  const share = card.exposureShareBps;
  const width = share === null ? 0 : Math.min(share, 10_000) / 100;
  return h(
    'article',
    { class: 'card', 'aria-labelledby': `card-${card.operatorId}` },
    h(
      'div',
      { class: 'card-head' },
      h('h2', { id: `card-${card.operatorId}` }, card.title, ' ', h('span', { class: 'currency' }, card.currency)),
      h('span', { class: `pill tone-${card.playState.tone}` }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), card.playState.label, card.playState.detail === null ? null : ` — ${card.playState.detail}`),
    ),
    h(
      'div',
      { class: 'exposure' },
      h('div', { class: 'exposure-label' }, h('span', {}, 'Exposition de la manche', share === null ? '' : ` : ${formatBps(share)}`), h('span', {}, card.exposureText)),
      h(
        'div',
        { class: 'meter', role: 'meter', 'aria-label': 'Exposition sur plafond', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.floor(width), 'aria-valuetext': card.exposureText },
        meterFill(width, share !== null && share >= 8_000),
      ),
    ),
    h(
      'dl',
      { class: 'figures' },
      card.figures.map((figure) => h('div', { class: 'figure' }, h('dt', {}, figure.label), h('dd', { class: `tone-${figure.tone}` }, figure.value, figure.note === undefined ? null : h('span', { class: 'note' }, figure.note)))),
    ),
  );
}

function dashboardView(model: DashboardModel, context: ScreenContext): HTMLElement[] {
  const strip = h(
    'div',
    { class: 'status-strip', 'aria-label': 'État du jeu' },
    h('span', { class: `pill tone-${model.room.tone}` }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), model.room.label),
    h('span', { class: 'pill' }, model.round === null ? 'Aucune manche en cours' : `Manche ${model.round.id} · ${model.round.state} · ${model.round.multiplier}`),
    model.connectedTotal === null ? null : h('span', { class: 'pill' }, `${model.connectedTotal} joueurs connectés (plateforme)`),
  );
  if (model.noOperator) {
    return [strip, stateBlock('empty', 'Aucun opérateur à suivre', `Aucun opérateur de la portée ${quote(context.scopeLabel)} n’est rattaché à la salle.`)];
  }
  const allIdle = model.cards.every((card) => card.idle);
  return [
    strip,
    allIdle && model.round === null ? stateBlock('empty', 'Rien ne se joue en ce moment', 'Aucune manche en cours et aucun joueur connecté. Les chiffres apparaîtront ici dès la prochaine manche.') : null,
    h('div', { class: 'cards' }, model.cards.map(cardView)),
  ].filter((node): node is HTMLElement => node !== null);
}

export function renderDashboard(container: HTMLElement, context: ScreenContext): void {
  const body = h('div', {});
  const load = (): void => {
    replaceChildren(body, loadingBlock());
    void context.client.call('live', { query: { operatorId: context.operatorId } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(body, failureBlock(context, result.error, load));
      replaceChildren(body, ...dashboardView(dashboardModel(result.value, context.operatorNames), context));
    });
  };
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Chaque montant est dans la devise de son opérateur ; aucun total entre devises.`, h('button', { class: 'button', type: 'button', onclick: load }, 'Actualiser')),
    body,
  );
  load();
}

// --- E1. Operators: the first paginated table ---

export const OPERATORS_PAGE_SIZE = 20;

export function renderOperators(container: HTMLElement, context: ScreenContext): void {
  const body = h('div', {});
  let pager: PagerState = FIRST_PAGE;
  const load = (): void => {
    replaceChildren(body, loadingBlock());
    void context.client.call('operators', { query: { cursor: currentCursor(pager), limit: OPERATORS_PAGE_SIZE } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(body, failureBlock(context, result.error, load));
      pager = withAnswer(pager, result.value.nextCursor);
      const sheets = result.value.items.filter((sheet) => context.operatorId === null || sheet.operatorId === context.operatorId);
      if (sheets.length === 0) return replaceChildren(body, stateBlock('empty', 'Aucun opérateur', 'Aucun opérateur dans votre portée pour l’instant.'));
      const table = h(
        'table',
        {},
        h('caption', {}, `Opérateurs de la portée ${quote(context.scopeLabel)} — page ${pageNumber(pager)}`),
        h('thead', {}, h('tr', {}, OPERATOR_COLUMNS.map((column) => h('th', { scope: 'col', class: column.numeric ? 'numeric' : null }, column.label)))),
        h(
          'tbody',
          {},
          sheets.map((sheet) => {
            const row = operatorRow(sheet);
            return h(
              'tr',
              {},
              OPERATOR_COLUMNS.map((column, index) => {
                const cell = row[column.key];
                const className = [column.numeric ? 'numeric' : '', cell?.tone === undefined ? '' : `tone-${cell.tone}`].filter((name) => name !== '').join(' ') || null;
                // `data-label`: the column name, written before the value when a narrow screen stacks the rows.
                return index === 0 ? h('th', { scope: 'row', class: className }, cell?.text ?? '') : h('td', { class: className, 'data-label': column.label }, cell?.text ?? '');
              }),
            );
          }),
        ),
      );
      replaceChildren(
        body,
        h('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': 'Tableau des opérateurs, défilant' }, table),
        h(
          'nav',
          { class: 'pager', 'aria-label': 'Pages' },
          h('button', { class: 'button', type: 'button', disabled: !canGoBack(pager), onclick: () => ((pager = goBack(pager)), load()) }, 'Page précédente'),
          h('span', {}, `Page ${pageNumber(pager)}`),
          h('button', { class: 'button', type: 'button', disabled: !canGoNext(pager), onclick: () => ((pager = goNext(pager)), load()) }, 'Page suivante'),
        ),
      );
    });
  };
  replaceChildren(container, pageHead(eyebrowOf(context), context.screen.title, context.screen.summary), body);
  load();
}

// --- Screens built by later tasks: a plain statement, no invented content ---

export function renderPlanned(container: HTMLElement, context: ScreenContext): void {
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, context.screen.summary),
    h(
      'section',
      { class: 'state planned', role: 'status' },
      h('h2', {}, `Écran prévu en ${context.screen.task}`),
      h('p', {}, 'Le socle (connexion, droits, portée, navigation) est en place ; le contenu de cet écran sera branché sur l’API du back-office.'),
      h('dl', {}, h('dt', {}, 'Référence'), h('dd', {}, context.screen.ref === '' ? 'BACKOFFICE.md §5.3' : `BACKOFFICE.md §5, écran ${context.screen.ref}`), h('dt', {}, 'Portée'), h('dd', {}, context.scopeLabel)),
    ),
  );
}

export function renderUnavailable(container: HTMLElement, title: string, reason: string, text: string, goHome: () => void): void {
  replaceChildren(container, h('header', { class: 'page-head' }, h('div', {}, h('h1', { tabindex: -1, 'data-role': 'page-title' }, title))), stateBlock('empty', reason, text, { label: 'Retour au tableau de bord', run: goHome }));
}
