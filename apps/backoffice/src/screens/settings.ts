import { DEFAULT_ROOM_ID, OPERATOR_RANGED_GAME_CONFIG_KEYS } from '@shivala/protocol';
import type { GameConfigKey, OperatorAllowedRanges, OperatorCurrency } from '@shivala/protocol';
import { mayPerform } from '@shivala/protocol/backoffice';
import type { ChangeRequest } from '@shivala/protocol/backoffice';

import { formatDateTime } from '../format/time.js';
import type { DialogField } from '../ui/dialog.js';
import { h, replaceChildren } from '../ui/dom.js';
import { dataTable } from '../ui/table.js';
import { loadingBlock, pageHead, stateBlock } from './common.js';
import { REASON_FIELD, eyebrowOf, failureBlock, openAction, pagedList } from './kit.js';
import type { ScreenContext } from './kit.js';
import {
  CHANGE_STATE_LABELS,
  SETTING_LABELS,
  currentValues,
  describeChange,
  earliestEffectSentence,
  effectSentence,
  formatSettingValue,
  inputHint,
  inputText,
  parseRanges,
  parseSettingInput,
  proposableKeys,
  proposalError,
  requestButtons,
} from './settings-model.js';
import type { DescribeContext, SettingsView } from './settings-model.js';

/**
 * Module B (J6-I3). B1 + B2: the settings in force of an operator (or of the room), the changes
 * announced, the allowed ranges, and the proposal of a change. B3: the queue of the requests a
 * second person approves. B4: every request. The notice runs from the APPROVAL (it inserts the
 * configuration row and is the public announcement): the instants shown after an approval are
 * those the database recorded.
 */

type ScopeChoice = { readonly kind: 'OPERATOR'; readonly operatorId: string } | { readonly kind: 'ROOM'; readonly roomId: string };

function describeContext(context: ScreenContext, current?: DescribeContext['current']): DescribeContext {
  return {
    operatorName: (operatorId) => context.operatorNames.get(operatorId) ?? operatorId,
    currencyOf: (operatorId) => context.operators.find((option) => option.operatorId === operatorId)?.currency ?? null,
    ...(current === undefined ? {} : { current }),
  };
}

/** A typed date and time, read as the time of Abidjan (UTC+0, written next to the field). */
function parseUtcInput(text: string): number | null {
  if (text === '') return null;
  const ms = Date.parse(`${text}:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

// --- B1 + B2 ---

export function renderSettings(container: HTMLElement, context: ScreenContext): void {
  const roles = context.me().user.roles;
  const choices: ScopeChoice[] = [
    ...(context.operatorId === null ? context.operators : context.operators.filter((option) => option.operatorId === context.operatorId)).map((option) => ({ kind: 'OPERATOR', operatorId: option.operatorId }) as const),
    ...(mayPerform(roles, 'VIEW_SETTINGS', { kind: 'ROOM', roomId: DEFAULT_ROOM_ID }) || mayPerform(roles, 'CHANGE_ROOM_SETTING', { kind: 'ROOM', roomId: DEFAULT_ROOM_ID }) ? [{ kind: 'ROOM', roomId: DEFAULT_ROOM_ID } as const] : []),
  ];
  const wanted = context.args.get('portee');
  let choice: ScopeChoice | undefined = choices.find((candidate) => (candidate.kind === 'ROOM' ? `salle:${candidate.roomId}` : candidate.operatorId) === wanted) ?? choices[0];
  const body = h('div', {});
  const select = h(
    'select',
    { class: 'select', id: 'settings-scope' },
    choices.map((candidate) => {
      const value = candidate.kind === 'ROOM' ? `salle:${candidate.roomId}` : candidate.operatorId;
      const label = candidate.kind === 'ROOM' ? `Salle ${candidate.roomId} (commune à tous les opérateurs)` : (context.operatorNames.get(candidate.operatorId) ?? candidate.operatorId);
      return h('option', { value, selected: candidate === choice }, label);
    }),
  );
  select.addEventListener('change', () => {
    choice = choices.find((candidate) => (candidate.kind === 'ROOM' ? `salle:${candidate.roomId}` : candidate.operatorId) === select.value);
    load();
  });

  const currencyOf = (scope: ScopeChoice): OperatorCurrency | null => (scope.kind === 'OPERATOR' ? (context.operators.find((option) => option.operatorId === scope.operatorId)?.currency ?? null) : null);

  const load = (): void => {
    const scope = choice;
    if (scope === undefined) return replaceChildren(body, stateBlock('empty', 'Aucun réglage à afficher', 'Aucun opérateur dans votre portée.'));
    replaceChildren(body, loadingBlock());
    const request = scope.kind === 'ROOM' ? context.client.call('roomSettings', { params: { roomId: scope.roomId } }) : context.client.call('operatorSettings', { params: { operatorId: scope.operatorId } });
    void request.then((result) => {
      if (!context.isCurrent() || scope !== choice) return;
      const currency = currencyOf(scope);
      const mayChange = scope.kind === 'ROOM' ? mayPerform(roles, 'CHANGE_ROOM_SETTING', { kind: 'ROOM', roomId: scope.roomId }) : mayPerform(roles, 'CHANGE_OPERATOR_SETTING', { kind: 'OPERATOR', operatorId: scope.operatorId });
      const maySetRanges = scope.kind === 'OPERATOR' && mayPerform(roles, 'SET_ALLOWED_RANGES', { kind: 'OPERATOR', operatorId: scope.operatorId });
      if (!result.ok) {
        // The room's settings are not readable yet by any role (VIEW_SETTINGS targets an operator): a proposal stays possible.
        const forbiddenRoom = scope.kind === 'ROOM' && result.error.kind === 'API' && result.error.code === 'FORBIDDEN';
        return replaceChildren(
          body,
          forbiddenRoom ? stateBlock('empty', 'Valeurs de la salle non lisibles ici', 'L’API ne montre pas encore les réglages en vigueur de la salle. Vous pouvez proposer un changement ; la seconde personne le validera.') : failureBlock(context, result.error, load),
          mayChange ? actions(scope, null, currency, mayChange, false) : null,
        );
      }
      replaceChildren(body, ...settingsView(result.value, scope, currency, mayChange, maySetRanges));
    });
  };

  const actions = (scope: ScopeChoice, view: SettingsView | null, currency: OperatorCurrency | null, mayChange: boolean, maySetRanges: boolean): HTMLElement =>
    h(
      'div',
      { class: 'actions-row' },
      mayChange ? h('button', { class: 'button button-primary', type: 'button', onclick: () => propose(scope, view, currency) }, 'Proposer un changement') : null,
      maySetRanges && view !== null && view.allowedRanges !== null && scope.kind === 'OPERATOR' ? h('button', { class: 'button', type: 'button', onclick: () => proposeRanges(scope.operatorId, view.allowedRanges as OperatorAllowedRanges, currency) }, 'Proposer des plages autorisées') : null,
    );

  const settingsView = (view: SettingsView, scope: ScopeChoice, currency: OperatorCurrency | null, mayChange: boolean, maySetRanges: boolean): HTMLElement[] => {
    const tz = context.timeZone;
    const sorted = [...view.values].sort((a, b) => SETTING_LABELS[a.entry.key].localeCompare(SETTING_LABELS[b.entry.key], 'fr'));
    return [
      h('p', { class: 'notice' }, 'En moins de 24 heures, le seul levier sur le risque est la suspension (écran « Pause et suspension ») : un changement de limite liée ne prend effet qu’après son préavis.'),
      actions(scope, view, currency, mayChange, maySetRanges),
      dataTable(
        `Réglages en vigueur — ${scope.kind === 'ROOM' ? `salle ${scope.roomId}` : (context.operatorNames.get(scope.operatorId) ?? scope.operatorId)}, au ${formatDateTime(view.asOfMs, tz)}`,
        'Réglages en vigueur, défilant',
        [{ label: 'Réglage' }, { label: 'Valeur', numeric: true }, { label: 'En vigueur depuis' }, { label: 'Proposé par' }, { label: 'Validé par' }],
        sorted.map((row) => [SETTING_LABELS[row.entry.key], formatSettingValue(row.entry.key, row.entry.value, currency), formatDateTime(row.inForceSinceMs, tz), row.proposedBy ?? '—', row.approvedBy ?? '—']),
      ),
      view.announced.length === 0
        ? stateBlock('empty', 'Aucun changement annoncé', 'Aucun changement validé n’attend son entrée en vigueur pour cette portée.')
        : dataTable(
            'Changements annoncés (publics), avec leur entrée en vigueur',
            'Changements annoncés, défilant',
            [{ label: 'Réglage' }, { label: 'Nouvelle valeur', numeric: true }, { label: 'Annoncé le' }, { label: 'En vigueur le' }],
            view.announced.map((change) => [SETTING_LABELS[change.key], formatSettingValue(change.key, change.value, currency), formatDateTime(change.announcedAtMs, tz), formatDateTime(change.effectiveAtMs, tz)]),
          ),
      view.allowedRanges === null
        ? null
        : dataTable(
            'Plages autorisées par le contrat de l’opérateur (fixées par la plateforme)',
            'Plages autorisées, défilant',
            [{ label: 'Réglage' }, { label: 'Minimum', numeric: true }, { label: 'Maximum', numeric: true }],
            OPERATOR_RANGED_GAME_CONFIG_KEYS.map((key) => {
              const range = (view.allowedRanges as OperatorAllowedRanges)[key];
              return [SETTING_LABELS[key], formatSettingValue(key, range.min, currency), formatSettingValue(key, range.max, currency)];
            }),
          ),
    ].filter((node): node is HTMLElement => node !== null);
  };

  const propose = (scope: ScopeChoice, view: SettingsView | null, currency: OperatorCurrency | null): void => {
    const keys = proposableKeys(scope.kind);
    const current = view === null ? {} : currentValues(view);
    const where = scope.kind === 'ROOM' ? `la salle ${scope.roomId}` : (context.operatorNames.get(scope.operatorId) ?? scope.operatorId);
    const fields: DialogField[] = [
      { name: 'key', label: 'Réglage', kind: 'select', options: keys.map((key) => ({ value: key, label: SETTING_LABELS[key] })) },
      { name: 'value', label: 'Nouvelle valeur', kind: 'text', hint: scope.kind === 'ROOM' ? 'Durées en millisecondes ; marge en pour cent (3 = 3 %) ; multiplicateur avec deux décimales au plus (1000 = 1 000,00x).' : `Montants : ${inputHint('maxBet', currency)} Durées en millisecondes.` },
      { name: 'effectiveAt', label: 'Entrée en vigueur demandée (facultatif, heure d’Abidjan, UTC)', kind: 'datetime', optional: true, hint: 'Vide : au plus tôt.' },
      REASON_FIELD,
    ];
    let parsed: { key: GameConfigKey; value: number; effectiveAtMs: number | null } | null = null;
    openAction(context, {
      title: `Proposer un changement — ${where}`,
      lines: [
        'Une seconde personne devra valider la demande (code à usage unique redemandé) ; elle expire sous 72 heures.',
        scope.kind === 'ROOM' ? earliestEffectSentence('ROOM', 'houseEdgeBps') : earliestEffectSentence('OPERATOR', 'maxBet'),
        'Les autres réglages s’appliquent à la manche qui suit la validation.',
      ],
      fields,
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      check: (values) => {
        const key = values['key'] as GameConfigKey;
        const value = parseSettingInput(key, values['value'] ?? '', currency);
        if (!value.ok) return `${SETTING_LABELS[key]} : ${value.error}`;
        const effectiveAtMs = parseUtcInput(values['effectiveAt'] ?? '');
        if ((values['effectiveAt'] ?? '') !== '' && effectiveAtMs === null) return 'Date d’entrée en vigueur illisible.';
        const refused = scope.kind === 'OPERATOR' && view !== null ? proposalError(key, value.value, current, view.allowedRanges, currency) : null;
        if (refused !== null) return refused;
        parsed = { key, value: value.value, effectiveAtMs };
        return null;
      },
      send: (values, requestId) => {
        const change = parsed as NonNullable<typeof parsed>;
        const entryScope = scope.kind === 'ROOM' ? { kind: 'ROOM' as const, roomId: scope.roomId } : { kind: 'OPERATOR' as const, operatorId: scope.operatorId };
        return context.client.call('proposeChangeRequest', {
          body: { requestId, reason: values['reason'] ?? '', payload: { kind: 'SETTING', scope: entryScope, entries: [{ key: change.key, scope: entryScope, value: change.value }], requestedEffectiveAtMs: change.effectiveAtMs } },
        });
      },
      done: () => {
        window.location.hash = '#/validations';
      },
    });
  };

  const proposeRanges = (operatorId: string, ranges: OperatorAllowedRanges, currency: OperatorCurrency | null): void => {
    const fields: DialogField[] = OPERATOR_RANGED_GAME_CONFIG_KEYS.flatMap((key) =>
      (['min', 'max'] as const).map((side) => ({ name: `${key}.${side}`, label: `${SETTING_LABELS[key]} — ${side === 'min' ? 'minimum' : 'maximum'}`, kind: 'text' as const, value: inputText(key, ranges[key][side], currency), hint: side === 'min' ? inputHint(key, currency) : undefined }) as DialogField),
    );
    let parsed: OperatorAllowedRanges | null = null;
    openAction(context, {
      title: `Plages autorisées — ${context.operatorNames.get(operatorId) ?? operatorId}`,
      lines: ['Bornes que l’opérateur ne pourra pas dépasser, fixées par contrat. Une seconde personne de la plateforme valide ; une plage qui exclurait la valeur en vigueur est refusée.'],
      fields: [...fields, REASON_FIELD],
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      check: (values) => {
        const result = parseRanges(values, currency);
        if (!result.ok) return result.error;
        parsed = result.ranges;
        return null;
      },
      send: (values, requestId) => context.client.call('proposeChangeRequest', { body: { requestId, reason: values['reason'] ?? '', payload: { kind: 'ALLOWED_RANGES', operatorId, ranges: parsed as OperatorAllowedRanges } } }),
      done: () => {
        window.location.hash = '#/validations';
      },
    });
  };

  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, 'Chaque réglage, sa valeur et depuis quand ; les changements annoncés ; les plages du contrat. Les montants sont dans la devise de l’opérateur.', h('div', { class: 'inline-field' }, h('label', { for: 'settings-scope' }, 'Réglages de'), select)),
    body,
  );
  load();
}

// --- B3 ---

export const CHANGE_REQUESTS_PAGE_SIZE = 20;

function requestCard(context: ScreenContext, request: ChangeRequest, reload: () => void): HTMLElement {
  const me = context.me();
  const buttons = requestButtons(request, me);
  const state = CHANGE_STATE_LABELS[request.state];
  const tz = context.timeZone;
  const lines = describeChange(request.payload, describeContext(context));
  const approve = (): void =>
    openAction(context, {
      title: 'Valider la demande',
      lines: [...lines, request.payload.kind === 'SETTING' ? 'La validation insère le réglage : elle vaut annonce publique, et le préavis court à partir de maintenant.' : 'La validation applique le changement.', `Demande de ${request.proposedBy} : « ${request.reason} ».`],
      fields: [],
      confirmLabel: 'Valider',
      reauthentication: true,
      send: (_values, requestId) => context.client.call('approveChangeRequest', { params: { changeRequestId: request.changeRequestId }, body: { requestId } }),
      done: reload,
      unavailable: 'l’application d’un réglage passe par le service de mises, qui ne la sert pas encore. Rien n’a été écrit ; la demande reste à valider.',
    });
  const reject = (): void =>
    openAction(context, {
      title: 'Refuser la demande',
      lines: [...lines, 'Le refus est définitif ; son motif est montré à l’auteur et inscrit au journal.'],
      fields: [{ ...REASON_FIELD, label: 'Motif du refus' }],
      confirmLabel: 'Refuser',
      danger: true,
      reauthentication: false,
      send: (values, requestId) => context.client.call('rejectChangeRequest', { params: { changeRequestId: request.changeRequestId }, body: { requestId, reason: values['reason'] ?? '' } }),
      done: reload,
    });
  const withdraw = (): void =>
    openAction(context, {
      title: 'Retirer votre demande',
      lines: lines,
      fields: [],
      confirmLabel: 'Retirer',
      reauthentication: false,
      send: (_values, requestId) => context.client.call('withdrawChangeRequest', { params: { changeRequestId: request.changeRequestId }, body: { requestId } }),
      done: reload,
    });
  return h(
    'article',
    { class: 'request', 'data-request': request.changeRequestId },
    h('div', { class: 'request-head' }, h('span', { class: `pill tone-${state.tone}` }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), state.label), buttons.own ? h('span', { class: 'pill' }, 'Votre demande') : null),
    h('ul', { class: 'request-lines' }, lines.map((line) => h('li', {}, line))),
    h(
      'p',
      { class: 'muted' },
      `Proposée par ${request.proposedBy === me.user.userId ? 'vous' : request.proposedBy} le ${formatDateTime(request.proposedAtMs, tz)} — expire le ${formatDateTime(request.expiresAtMs, tz)}. Motif : « ${request.reason} ».`,
    ),
    buttons.own && request.state === 'PROPOSED' ? h('p', { class: 'muted' }, 'Une seconde personne doit la valider : vous ne pouvez pas valider votre propre demande.') : null,
    h(
      'div',
      { class: 'actions-row' },
      buttons.approve ? h('button', { class: 'button button-primary', type: 'button', onclick: approve }, 'Valider') : null,
      buttons.reject ? h('button', { class: 'button button-danger', type: 'button', onclick: reject }, 'Refuser') : null,
      buttons.withdraw ? h('button', { class: 'button', type: 'button', onclick: withdraw }, 'Retirer') : null,
    ),
  );
}

export function renderChangeQueue(container: HTMLElement, context: ScreenContext): void {
  const body = h('div', {});
  const load = (): void => {
    replaceChildren(body, loadingBlock());
    void context.client.call('changeRequests', { query: { operatorId: context.operatorId, pendingOnly: true, cursor: null, limit: CHANGE_REQUESTS_PAGE_SIZE } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(body, failureBlock(context, result.error, load));
      if (result.value.items.length === 0) return replaceChildren(body, stateBlock('empty', 'Aucune demande à valider', 'Aucune demande en attente dans votre portée.'));
      replaceChildren(
        body,
        h('p', { class: 'muted' }, `${result.value.items.length} demande${result.value.items.length > 1 ? 's' : ''} en attente${result.value.nextCursor === null ? '' : ' (les plus anciennes d’abord ; d’autres suivent)'}.`),
        h('div', { class: 'requests' }, result.value.items.map((request) => requestCard(context, request, load))),
      );
    });
  };
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Valider redemande votre code à usage unique et affiche ce qui sera fait ; vos propres demandes se retirent, une autre personne les valide.`, h('button', { class: 'button', type: 'button', onclick: load }, 'Actualiser')),
    body,
  );
  load();
}

// --- B4 ---

export function renderSettingsHistory(container: HTMLElement, context: ScreenContext): void {
  const list = h('div', {});
  replaceChildren(container, pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Toutes les demandes à deux personnes : proposées, validées, refusées, retirées, expirées.`), list);
  const tz = context.timeZone;
  const me = context.me();
  pagedList(context, list, {
    caption: (page) => `Demandes de changement — page ${page}`,
    label: 'Historique des demandes, défilant',
    columns: [{ label: 'Demande', wrap: true }, { label: 'État' }, { label: 'Proposée', wrap: true }, { label: 'Décision', wrap: true }, { label: 'Effet enregistré par la base', wrap: true }],
    load: (cursor) => context.client.call('changeRequests', { query: { operatorId: context.operatorId, pendingOnly: false, cursor, limit: CHANGE_REQUESTS_PAGE_SIZE } }),
    row: (request) => {
      const state = CHANGE_STATE_LABELS[request.state];
      const who = (userId: string): string => (userId === me.user.userId ? 'vous' : userId);
      return [
        h('ul', { class: 'cell-lines' }, describeChange(request.payload, describeContext(context)).map((line) => h('li', {}, line))),
        { content: state.label, tone: state.tone },
        `${who(request.proposedBy)}, ${formatDateTime(request.proposedAtMs, tz)} — « ${request.reason} »`,
        request.decidedBy === null || request.decidedAtMs === null ? '—' : `${who(request.decidedBy)}, ${formatDateTime(request.decidedAtMs, tz)}${request.refusalReason === null ? '' : ` — refus : « ${request.refusalReason} »`}`,
        effectSentence(request, tz) ?? '—',
      ];
    },
    empty: { title: 'Aucune demande', text: 'Aucune demande de changement dans votre portée pour l’instant.' },
  });
}
