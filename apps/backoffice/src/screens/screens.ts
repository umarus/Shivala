import { mayPerform } from '@shivala/protocol/backoffice';

import { hashOf } from '../nav/router.js';
import { FIRST_PAGE, canGoBack, canGoNext, currentCursor, goBack, goNext, pageNumber, withAnswer } from '../state/pager.js';
import type { PagerState } from '../state/pager.js';
import { h, replaceChildren } from '../ui/dom.js';
import { quote } from '../ui/text.js';
import { loadingBlock, pageHead, stateBlock } from './common.js';
import { proposeOperatorCreation } from './admin.js';
import { eyebrowOf, failureBlock } from './kit.js';
import type { ScreenContext } from './kit.js';
import { OPERATOR_COLUMNS, operatorRow } from './operators-model.js';

export type { ScreenContext } from './kit.js';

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
                return index === 0 ? h('th', { scope: 'row', class: className }, h('a', { href: hashOf('operateur', { operateur: sheet.operatorId }) }, cell?.text ?? '')) : h('td', { class: className, 'data-label': column.label }, cell?.text ?? '');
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
  const mayCreate = mayPerform(context.me().user.roles, 'CREATE_OPERATOR', { kind: 'PLATFORM' });
  replaceChildren(container, pageHead(eyebrowOf(context), context.screen.title, context.screen.summary, mayCreate ? h('button', { class: 'button', type: 'button', onclick: () => proposeOperatorCreation(context) }, 'Proposer un opérateur') : null), body);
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
