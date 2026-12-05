import { DEFAULT_ROOM_ID } from '@shivala/protocol';
import { mayPerform } from '@shivala/protocol/backoffice';

import type { ApiFailure } from '../api/client.js';
import { formatBps } from '../format/money.js';
import { formatDateTime } from '../format/time.js';
import { hashOf } from '../nav/router.js';
import { failureMessage } from '../state/failure.js';
import { h, replaceChildren } from '../ui/dom.js';
import { quote } from '../ui/text.js';
import { loadingBlock, pageHead, stateBlock } from './common.js';
import { dashboardModel } from './dashboard-model.js';
import type { DashboardModel, LiveDashboard, OperatorCard } from './dashboard-model.js';
import { REASON_FIELD, eyebrowOf, failureBlock, facts, openAction, pagedList } from './kit.js';
import type { ScreenContext } from './kit.js';
import {
  FINISHED_ROUND_COLUMNS,
  ROUND_BET_COLUMNS,
  drawParameters,
  finishedRoundTime,
  operatorActionSentence,
  perOperatorLines,
  roomActionSentence,
  roomStateView,
  roundBetCells,
  roundOutcome,
  shortHex,
  sortBets,
} from './live-model.js';
import type { BetSort, RoundBetRow } from './live-model.js';

/**
 * Module A (J6-I2): the live dashboard (A1, server-sent events of `GET /bo/v1/live/stream`, one a
 * second), the bets of the round in progress (A2), the finished rounds (A3), the pause of the
 * room and the suspension of an operator (A4). Nothing secret reaches the page: the API sends the
 * public multiplier only, never a crash point before the crash (contract `liveRoundSchema`).
 */

// --- A1 ---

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
    h('span', { class: `pill tone-${model.room.tone}`, 'data-role': 'room-state' }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), model.room.label),
    h('span', { class: 'pill', 'data-role': 'round' }, model.round === null ? 'Aucune manche en cours' : `Manche ${model.round.id} · ${model.round.state} · ${model.round.multiplier}`),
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

/** « En direct » or « Mis à jour à … », written in the live region of the page head. */
function freshness(asOfMs: number, streaming: boolean, timeZone: string): string {
  return `${streaming ? 'En direct' : 'Instantané'} · ${formatDateTime(asOfMs, timeZone)}:${String(new Date(asOfMs).getUTCSeconds()).padStart(2, '0')}`;
}

export function renderDashboard(container: HTMLElement, context: ScreenContext): void {
  const body = h('div', {});
  const status = h('p', { class: 'live-status', role: 'status', 'aria-live': 'off' }, 'Connexion au direct…');
  let closeStream: (() => void) | null = null;
  let shown = false;
  const show = (live: LiveDashboard, streaming: boolean): void => {
    if (!context.isCurrent()) return;
    shown = true;
    replaceChildren(status, freshness(live.asOfMs, streaming, context.timeZone));
    status.classList.toggle('is-live', streaming);
    replaceChildren(body, ...dashboardView(dashboardModel(live, context.operatorNames), context));
  };
  const once = (): void => {
    if (!shown) replaceChildren(body, loadingBlock());
    void context.client.call('live', { query: { operatorId: context.operatorId } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(body, failureBlock(context, result.error, start));
      show(result.value, false);
    });
  };
  const lost = (failure: ApiFailure): void => {
    if (!context.isCurrent()) return;
    closeStream?.();
    closeStream = null;
    replaceChildren(status, `Direct interrompu : ${failureMessage(failure)}`);
    status.classList.remove('is-live');
    // One plain call tells whether the session ended (401 ends it) or the server is gone.
    once();
  };
  function start(): void {
    closeStream?.();
    if (!shown) replaceChildren(body, loadingBlock('Connexion au direct…'));
    closeStream = context.client.stream('liveStream', { query: { operatorId: context.operatorId } }, (live) => show(live, true), lost);
    if (closeStream === null) once();
  }
  context.onLeave(() => closeStream?.());
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Une mise à jour par seconde ; chaque montant est dans la devise de son opérateur, jamais de total entre devises.`, h('button', { class: 'button', type: 'button', onclick: start }, 'Reconnecter')),
    status,
    body,
  );
  start();
}

// --- A2 ---

export const ROUND_BETS_PAGE_SIZE = 50;

function playerLink(row: { readonly operatorId: string; readonly playerId: string; readonly displayName: string }): HTMLElement {
  return h('a', { href: hashOf('joueur', { operateur: row.operatorId, joueur: row.playerId }) }, `${row.displayName} (${row.playerId})`);
}

export function renderCurrentRound(container: HTMLElement, context: ScreenContext): void {
  let sort: BetSort = 'EXPOSURE';
  const list = h('div', {});
  const sortSelect = h('select', { class: 'select', id: 'bet-sort' }, h('option', { value: 'EXPOSURE', selected: true }, 'Exposition'), h('option', { value: 'AMOUNT' }, 'Montant'));
  let reload = (): void => undefined;
  sortSelect.addEventListener('change', () => {
    sort = sortSelect.value === 'AMOUNT' ? 'AMOUNT' : 'EXPOSURE';
    reload();
  });
  replaceChildren(
    container,
    pageHead(
      eyebrowOf(context),
      context.screen.title,
      `Portée : ${context.scopeLabel}. Les mises de la manche en cours, les plus grosses d’abord, mises à jour toutes les 2 secondes ; chaque montant dans la devise de son opérateur.`,
      h('div', { class: 'inline-field' }, h('label', { for: 'bet-sort' }, 'Trier par'), sortSelect),
      h('button', { class: 'button', type: 'button', onclick: () => reload() }, 'Actualiser'),
    ),
    list,
  );
  reload = pagedList<RoundBetRow>(context, list, {
    caption: (page) => `Mises de la manche en cours — ${context.scopeLabel}, page ${page}, triées par ${sort === 'AMOUNT' ? 'montant' : 'exposition'}`,
    label: 'Mises de la manche en cours, défilant',
    columns: ROUND_BET_COLUMNS,
    load: async (cursor) => {
      const result = await context.client.call('currentRoundBets', { query: { operatorId: context.operatorId, cursor, limit: ROUND_BETS_PAGE_SIZE } });
      return result.ok ? { ok: true, value: { ...result.value, items: sortBets(result.value.items, sort) } } : result;
    },
    row: (row) => roundBetCells(row, playerLink(row)),
    empty: { title: 'Aucune mise dans cette manche', text: 'Aucune mise de votre portée dans la manche en cours (ou aucune manche en cours). La liste se met à jour toutes les 2 secondes.' },
    refreshEveryMs: 2_000,
  });
}

// --- A3 ---

export const ROUNDS_PAGE_SIZE = 20;

export function renderRounds(container: HTMLElement, context: ScreenContext): void {
  const list = h('div', {});
  const voided = h('input', { type: 'checkbox', id: 'voided-only' });
  let reload = (): void => undefined;
  voided.addEventListener('change', () => reload());
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Une manche terminée est publique : point d’arrêt, graine révélée et paramètres du tirage ; les chiffres sont ceux de votre portée.`, h('div', { class: 'inline-field' }, voided, h('label', { for: 'voided-only' }, 'Invalidées seulement'))),
    list,
  );
  reload = pagedList(context, list, {
    caption: (page) => `Manches terminées — page ${page}${voided.checked ? ', invalidées seulement' : ''}`,
    label: 'Manches terminées, défilant',
    columns: FINISHED_ROUND_COLUMNS,
    load: (cursor) => context.client.call('rounds', { query: { operatorId: context.operatorId, voidedOnly: voided.checked, cursor, limit: ROUNDS_PAGE_SIZE } }),
    row: (round) => {
      const outcome = roundOutcome(round);
      return [
        h('span', { title: round.roundId }, shortHex(round.roundId), h('br', {}), h('a', { href: hashOf('verification', { manche: round.roundId }), 'aria-label': `Vérifier la manche ${round.roundId}` }, 'Vérifier')),
        finishedRoundTime(round, context.timeZone),
        { content: outcome.text, tone: outcome.tone },
        drawParameters(round),
        h('ul', { class: 'cell-lines' }, perOperatorLines(round).map((line) => h('li', {}, line))),
        h('code', { title: round.seed }, shortHex(round.seed)),
      ];
    },
    empty: { title: voided.checked ? 'Aucune manche invalidée' : 'Aucune manche terminée', text: 'Les manches apparaîtront ici dès leur fin.' },
  });
}

// --- A4 ---

export function renderGameState(container: HTMLElement, context: ScreenContext): void {
  const roles = context.me().user.roles;
  const roomId = DEFAULT_ROOM_ID;
  const mayPause = mayPerform(roles, 'PAUSE_ROOM', { kind: 'ROOM', roomId });
  const roomBlock = h('section', { class: 'panel', 'aria-labelledby': 'room-title' });
  const operatorsBlock = h('section', { class: 'panel', 'aria-labelledby': 'operators-title' });
  let timer: ReturnType<typeof setTimeout> | null = null;
  context.onLeave(() => {
    if (timer !== null) clearTimeout(timer);
  });

  const load = (): void => {
    if (timer !== null) clearTimeout(timer);
    void context.client.call('live', { query: { operatorId: context.operatorId } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) {
        replaceChildren(roomBlock, failureBlock(context, result.error, load));
        replaceChildren(operatorsBlock);
        return;
      }
      const live = result.value;
      const view = roomStateView(live.roomPlayState);
      replaceChildren(
        roomBlock,
        h('h2', { id: 'room-title' }, `Salle ${live.roomId}`),
        h('p', {}, h('span', { class: `pill tone-${view.tone}`, 'data-role': 'room-state' }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), view.label)),
        h('p', { class: 'muted' }, view.explanation),
        live.round === null ? h('p', {}, 'Aucune manche en cours.') : h('p', {}, `Manche en cours : ${live.round.roundId}.`),
        mayPause
          ? h(
              'button',
              { class: view.action === 'PAUSE' ? 'button button-danger' : 'button button-primary', type: 'button', 'data-role': 'room-action', onclick: () => roomAction(view.action, live.roomId) },
              view.actionLabel,
            )
          : h('p', { class: 'muted' }, 'La pause de la salle est réservée au personnel de la plateforme (super-administrateur, risques).'),
      );
      replaceChildren(
        operatorsBlock,
        h('h2', { id: 'operators-title' }, 'Opérateurs'),
        live.operators.length === 0
          ? stateBlock('empty', 'Aucun opérateur', `Aucun opérateur dans la portée ${quote(context.scopeLabel)}.`)
          : h(
              'ul',
              { class: 'operator-states' },
              live.operators.map((entry) => {
                const name = context.operatorNames.get(entry.operatorId) ?? entry.operatorId;
                const suspended = entry.playState.state === 'SUSPENDED';
                const may = mayPerform(roles, suspended ? 'RESUME_OPERATOR' : 'SUSPEND_OPERATOR', { kind: 'OPERATOR', operatorId: entry.operatorId });
                return h(
                  'li',
                  { class: 'operator-state' },
                  h('div', {}, h('strong', {}, name), ' ', h('span', { class: 'currency' }, entry.currency)),
                  h('span', { class: `pill tone-${suspended ? 'danger' : 'ok'}` }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), suspended ? 'Jeu suspendu' : 'Jeu actif'),
                  facts([
                    ['Depuis', formatDateTime(entry.playState.sinceMs, context.timeZone)],
                    ['Motif', entry.playState.reason ?? '—'],
                    ['Par', entry.playState.changedBy ?? '—'],
                  ]),
                  may ? h('button', { class: suspended ? 'button button-primary' : 'button button-danger', type: 'button', onclick: () => operatorAction(entry.operatorId, name, suspended) }, suspended ? 'Lever la suspension' : 'Suspendre le jeu') : null,
                );
              }),
            ),
      );
      // While a pause is asked, follow the room until the engine reaches PAUSED.
      if (live.roomPlayState === 'PAUSE_REQUESTED') timer = setTimeout(load, 2_000);
    });
  };

  const roomAction = (action: 'PAUSE' | 'RESUME', id: string): void => {
    openAction(context, {
      title: action === 'PAUSE' ? 'Mettre la salle en pause' : 'Reprendre le jeu',
      lines: [roomActionSentence(action, id), 'Action inscrite au journal d’audit, avec son motif.'],
      fields: [REASON_FIELD],
      confirmLabel: action === 'PAUSE' ? 'Demander la pause' : 'Reprendre',
      danger: action === 'PAUSE',
      reauthentication: false,
      send: (values, requestId) => context.client.call(action === 'PAUSE' ? 'pauseRoom' : 'resumeRoom', { params: { roomId: id }, body: { requestId, reason: values['reason'] ?? '' } }),
      done: () => load(),
    });
  };

  const operatorAction = (operatorId: string, name: string, suspended: boolean): void => {
    openAction(context, {
      title: suspended ? `Lever la suspension de ${name}` : `Suspendre le jeu de ${name}`,
      lines: [operatorActionSentence(suspended, name)],
      fields: [REASON_FIELD],
      confirmLabel: suspended ? 'Lever la suspension' : 'Suspendre',
      danger: !suspended,
      reauthentication: false,
      send: (values, requestId) => context.client.call(suspended ? 'resumeOperator' : 'suspendOperator', { params: { operatorId }, body: { requestId, reason: values['reason'] ?? '' } }),
      done: () => load(),
    });
  };

  replaceChildren(
    container,
    pageHead(
      eyebrowOf(context),
      context.screen.title,
      'Suspendre un opérateur arrête les nouvelles mises de ses joueurs dès la manche suivante ; mettre la salle en pause arrête le jeu pour tous après la manche en cours. En moins de 24 heures, c’est le seul levier sur le risque.',
      h('button', { class: 'button', type: 'button', onclick: load }, 'Actualiser'),
    ),
    h('div', { class: 'panels' }, roomBlock, operatorsBlock),
  );
  replaceChildren(roomBlock, loadingBlock());
  load();
}
