import { mayPerform } from '@shivala/protocol/backoffice';

import { formatMoney } from '../format/money.js';
import { formatDateTime } from '../format/time.js';
import { hashOf } from '../nav/router.js';
import { h, replaceChildren } from '../ui/dom.js';
import { loadingBlock, pageHead, stateBlock } from './common.js';
import { REASON_FIELD, eyebrowOf, facts, failureBlock, failureOrSoon, openAction, pagedList } from './kit.js';
import type { ScreenContext } from './kit.js';
import { shortHex } from './live-model.js';
import { PLAYER_BET_COLUMNS, SEARCH_CRITERIA, VERDICT_VIEWS, blockView, playerBetCells, refusedCreditState, searchQuery, sheetFacts, verificationFacts } from './players-model.js';
import type { PlayerSheet } from './players-model.js';

/**
 * Module D (J6-I5): search (D1), sheet of a player (D2) with block, unblock at two people, bets
 * and their wallet movements, notes; refused credits to pay (D4); verification of a round (D5).
 * The balance is read at the operator's wallet, never kept by the game: that route is not
 * served yet (« bientôt disponible »), like the record of a manual payout.
 */

export const PLAYERS_PAGE_SIZE = 20;

function playerLink(operatorId: string, playerId: string, text: string): HTMLElement {
  return h('a', { href: hashOf('joueur', { operateur: operatorId, joueur: playerId }) }, text);
}

// --- D1 ---

export function renderPlayerSearch(container: HTMLElement, context: ScreenContext): void {
  const criterion = context.args.get('critere') ?? 'joueur';
  const value = context.args.get('valeur') ?? '';
  const select = h('select', { class: 'select', id: 'search-criterion' }, SEARCH_CRITERIA.map((option) => h('option', { value: option.value, selected: option.value === criterion }, option.label)));
  const input = h('input', { id: 'search-value', type: 'search', value, required: true, maxlength: 64, autocomplete: 'off', 'aria-describedby': 'search-error' });
  const error = h('p', { class: 'form-error', id: 'search-error', role: 'alert', hidden: true });
  const results = h('div', {});
  const form = h(
    'form',
    { class: 'search-form', role: 'search', novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'search-criterion' }, 'Rechercher par'), select),
    h('div', { class: 'field' }, h('label', { for: 'search-value' }, 'Valeur'), input),
    h('button', { class: 'button button-primary', type: 'submit' }, 'Rechercher'),
    error,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const checked = searchQuery(select.value, input.value, context.operatorId);
    if (!checked.ok) {
      replaceChildren(error, checked.error);
      error.hidden = false;
      return;
    }
    window.location.hash = hashOf('joueurs', { critere: select.value, valeur: input.value.trim() });
  });
  replaceChildren(container, pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Chaque recherche est inscrite au journal d’audit.`), form, results);
  if (value === '') return;
  const checked = searchQuery(criterion, value, context.operatorId);
  if (!checked.ok) return replaceChildren(results, stateBlock('empty', 'Recherche refusée avant envoi', checked.error));
  pagedList(context, results, {
    caption: (page) => `Joueurs trouvés — page ${page}`,
    label: 'Joueurs trouvés, défilant',
    columns: [{ label: 'Joueur' }, { label: 'Opérateur' }, { label: 'Dernier passage' }, { label: 'État au jeu' }],
    load: (cursor) => context.client.call('searchPlayers', { query: { ...checked.query, cursor, limit: PLAYERS_PAGE_SIZE } }),
    row: (player) => [
      playerLink(player.operatorId, player.playerId, `${player.displayName} (${player.playerId})`),
      context.operatorNames.get(player.operatorId) ?? player.operatorId,
      formatDateTime(player.lastSeenAtMs, context.timeZone),
      player.blocked ? { content: 'Bloqué au jeu', tone: 'danger' } : { content: 'Actif', tone: 'ok' },
    ],
    empty: { title: 'Aucun joueur trouvé', text: 'Aucun joueur de votre portée ne répond à ce critère.' },
  });
}

// --- D2 ---

export function renderPlayerSheet(container: HTMLElement, context: ScreenContext): void {
  const operatorId = context.args.get('operateur') ?? '';
  const playerId = context.args.get('joueur') ?? '';
  const roles = context.me().user.roles;
  const target = { kind: 'OPERATOR', operatorId } as const;
  const head = h('div', {});
  const balance = h('div', { class: 'balance', role: 'status' });
  const bets = h('div', {});
  const notes = h('div', {});
  const tz = context.operators.find((option) => option.operatorId === operatorId)?.timeZone ?? context.timeZone;

  const load = (): void => {
    replaceChildren(head, loadingBlock());
    void context.client.call('playerSheet', { params: { operatorId, playerId } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(head, failureBlock(context, result.error, load));
      replaceChildren(head, sheetView(result.value));
    });
  };

  const sheetView = (sheet: PlayerSheet): HTMLElement => {
    const block = blockView(sheet, tz);
    return h(
      'section',
      { class: 'panel', 'aria-labelledby': 'player-title' },
      h('h2', { id: 'player-title' }, `${sheet.displayName} — ${sheet.playerId}`),
      h('p', {}, h('span', { class: `pill tone-${block.tone}`, 'data-role': 'block-state' }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), block.label), ' ', h('span', { class: 'muted' }, block.detail)),
      facts(sheetFacts(sheet, tz)),
      h('p', { class: 'muted' }, 'Le jeu ne détient pas le solde du joueur : il se lit au portefeuille de l’opérateur.'),
      h(
        'div',
        { class: 'actions-row' },
        !sheet.block.blocked && mayPerform(roles, 'BLOCK_PLAYER', target) ? h('button', { class: 'button button-danger', type: 'button', onclick: () => blockPlayer(sheet) }, 'Bloquer au jeu') : null,
        sheet.block.blocked && mayPerform(roles, 'UNBLOCK_PLAYER', target) ? h('button', { class: 'button', type: 'button', onclick: () => unblockPlayer(sheet) }, 'Demander le déblocage') : null,
        mayPerform(roles, 'READ_PLAYER_BALANCE', target) ? h('button', { class: 'button', type: 'button', onclick: readBalance }, 'Lire le solde au portefeuille') : null,
      ),
      balance,
    );
  };

  const blockPlayer = (sheet: PlayerSheet): void =>
    openAction(context, {
      title: `Bloquer ${sheet.displayName} au jeu`,
      lines: ['Le joueur ne pourra plus ouvrir de session ni miser dans ce jeu ; une connexion ouverte reçoit le message. Ses mises déjà acceptées vont au bout de leur manche et ses gains lui sont crédités.', 'Le déblocage demandera deux personnes.'],
      fields: [REASON_FIELD],
      confirmLabel: 'Bloquer',
      danger: true,
      reauthentication: false,
      send: (values, requestId) => context.client.call('blockPlayer', { params: { operatorId, playerId }, body: { requestId, reason: values['reason'] ?? '' } }),
      done: load,
    });

  const unblockPlayer = (sheet: PlayerSheet): void =>
    openAction(context, {
      title: `Demander le déblocage de ${sheet.displayName}`,
      lines: ['Le déblocage se fait à deux personnes : votre demande ira dans « Changements à valider », une autre personne la validera.'],
      fields: [REASON_FIELD],
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      send: (values, requestId) => context.client.call('proposeChangeRequest', { body: { requestId, reason: values['reason'] ?? '', payload: { kind: 'PLAYER_UNBLOCK', player: { operatorId, playerId } } } }),
      done: () => replaceChildren(balance, h('p', {}, 'Demande de déblocage envoyée : une seconde personne doit la valider (« Changements à valider »).')),
    });

  const readBalance = (): void => {
    replaceChildren(balance, loadingBlock('Lecture du solde au portefeuille…'));
    void context.client.call('playerBalance', { params: { operatorId, playerId } }).then((result) => {
      if (!context.isCurrent()) return;
      if (result.ok) return replaceChildren(balance, h('p', {}, `Solde au portefeuille : ${formatMoney(result.value.balance, result.value.currency)}, lu le ${formatDateTime(result.value.readAtMs, tz)} (lecture inscrite au journal).`));
      replaceChildren(balance, failureOrSoon(context, result.error, readBalance, { title: 'Lecture du solde', text: 'Le solde se lit au portefeuille de l’opérateur avec sa clé ; la plateforme ne sert pas encore cette lecture au back-office.' }));
    });
  };

  const loadNotes = (): void => {
    replaceChildren(notes, loadingBlock());
    void context.client.call('playerNotes', { params: { operatorId, playerId }, query: { cursor: null, limit: 50 } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(notes, failureBlock(context, result.error, loadNotes));
      replaceChildren(
        notes,
        result.value.items.length === 0
          ? h('p', { class: 'muted' }, 'Aucune note de dossier.')
          : h('ul', { class: 'notes' }, result.value.items.map((note) => h('li', {}, h('p', {}, note.text), h('p', { class: 'muted' }, `${note.authorId}, ${formatDateTime(note.atMs, tz)}`)))),
        mayPerform(roles, 'ADD_PLAYER_NOTE', target)
          ? h(
              'button',
              { class: 'button', type: 'button', onclick: () =>
                  openAction(context, {
                    title: 'Ajouter une note de dossier',
                    lines: ['N’y écrivez aucune donnée personnelle (téléphone, pièce d’identité, adresse). Une note ne se modifie ni ne s’efface.'],
                    fields: [{ name: 'text', label: 'Note (500 caractères au plus)', kind: 'reason', maxLength: 500 }],
                    confirmLabel: 'Ajouter',
                    reauthentication: false,
                    send: (values, requestId) => context.client.call('addPlayerNote', { params: { operatorId, playerId }, body: { requestId, text: values['text'] ?? '' } }),
                    done: loadNotes,
                  }) },
              'Ajouter une note',
            )
          : null,
      );
    });
  };

  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Opérateur ${context.operatorNames.get(operatorId) ?? operatorId}. L’ouverture de cette fiche est inscrite au journal d’audit.`, h('a', { class: 'button', href: hashOf('joueurs') }, 'Nouvelle recherche')),
    head,
    h('section', { class: 'panel', 'aria-labelledby': 'bets-title' }, h('h2', { id: 'bets-title' }, 'Historique des mises'), bets),
    h('section', { class: 'panel', 'aria-labelledby': 'notes-title' }, h('h2', { id: 'notes-title' }, 'Notes de dossier'), notes),
  );
  load();
  pagedList(context, bets, {
    caption: (page) => `Mises du joueur, de la plus récente à la plus ancienne — page ${page}`,
    label: 'Mises du joueur, défilant',
    columns: PLAYER_BET_COLUMNS,
    load: (cursor) => context.client.call('playerBets', { params: { operatorId, playerId }, query: { cursor, limit: PLAYERS_PAGE_SIZE } }),
    row: (bet) => playerBetCells(bet, tz, h('a', { href: hashOf('verification', { manche: bet.roundId }), title: bet.roundId, 'aria-label': `Vérifier la manche ${bet.roundId}` }, shortHex(bet.roundId))),
    empty: { title: 'Aucune mise', text: 'Ce joueur n’a encore misé dans aucune manche.' },
  });
  loadNotes();
}

// --- D4 ---

export function renderRefusedCredits(container: HTMLElement, context: ScreenContext): void {
  const list = h('div', {});
  const roles = context.me().user.roles;
  replaceChildren(container, pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Gains dont le portefeuille a refusé le crédit : le service client de l’opérateur les verse à la main sous 24 heures ; le jeu n’émet jamais de second crédit.`), list);
  let reload = (): void => undefined;
  reload = pagedList(context, list, {
    caption: (page) => `Gains à verser — page ${page}`,
    label: 'Gains à verser, défilant',
    columns: [{ label: 'Mise' }, { label: 'Joueur' }, { label: 'Gain dû', numeric: true }, { label: 'Refusé le' }, { label: 'Échéance' }, { label: 'État' }, { label: 'Action' }],
    load: (cursor) => context.client.call('refusedCredits', { query: { operatorId: context.operatorId, cursor, limit: PLAYERS_PAGE_SIZE } }),
    row: (credit) => {
      const state = refusedCreditState(credit, Date.now());
      const may = credit.status === 'DUE' && mayPerform(roles, 'RECORD_REFUSED_CREDIT_PAYOUT', { kind: 'OPERATOR', operatorId: credit.operatorId });
      return [
        credit.betId,
        playerLink(credit.operatorId, credit.playerId, credit.playerId),
        formatMoney(credit.amount, credit.currency),
        `${formatDateTime(credit.refusedAtMs, context.timeZone)} (${credit.walletRefusalCode})`,
        formatDateTime(credit.payoutDueAtMs, context.timeZone),
        { content: credit.status === 'PAID' ? `${state.label} — réf. ${credit.paymentReference ?? ''}` : state.label, tone: state.tone },
        may
          ? h(
              'button',
              {
                class: 'button',
                type: 'button',
                onclick: () =>
                  openAction(context, {
                    title: 'Inscrire le versement',
                    lines: [`Gain de ${formatMoney(credit.amount, credit.currency)} au joueur ${credit.playerId} (mise ${credit.betId}), versé à la main chez l’opérateur.`],
                    fields: [{ name: 'reference', label: 'Référence du versement chez l’opérateur', kind: 'text', maxLength: 128 }],
                    confirmLabel: 'Inscrire',
                    reauthentication: false,
                    send: (values, requestId) => context.client.call('recordRefusedCreditPayout', { params: { operatorId: credit.operatorId, betId: credit.betId }, body: { requestId, paymentReference: values['reference'] ?? '' } }),
                    done: () => reload(),
                    unavailable: 'l’inscription passe par le service de mises, qui ne la sert pas encore au back-office. Rien n’a été écrit.',
                  }),
              },
              'Inscrire le versement',
            )
          : '—',
      ];
    },
    empty: { title: 'Aucun gain à verser', text: 'Aucun crédit refusé dans votre portée.' },
  });
}

// --- D5 ---

export function renderVerification(container: HTMLElement, context: ScreenContext): void {
  const roundId = context.args.get('manche') ?? '';
  const input = h('input', { id: 'round-id', type: 'search', value: roundId, required: true, maxlength: 64, autocomplete: 'off' });
  const result = h('div', {});
  const players = h('div', {});
  const form = h('form', { class: 'search-form', novalidate: true }, h('div', { class: 'field' }, h('label', { for: 'round-id' }, 'Identifiant de la manche'), input), h('button', { class: 'button button-primary', type: 'submit' }, 'Vérifier'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    window.location.hash = hashOf('verification', { manche: input.value.trim() });
  });
  replaceChildren(container, pageHead(eyebrowOf(context), context.screen.title, 'Recalcule le point d’arrêt depuis la graine révélée et vérifie le chaînage : le même calcul que la page publique de vérification, à transmettre au joueur.'), form, result, players);
  if (roundId === '') return;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(roundId)) return replaceChildren(result, stateBlock('empty', 'Identifiant illisible', 'Un identifiant de manche compte de 1 à 64 lettres, chiffres, tirets ou soulignés.'));
  const load = (): void => {
    replaceChildren(result, loadingBlock());
    void context.client.call('verifyRound', { params: { roundId } }).then((answer) => {
      if (!context.isCurrent()) return;
      if (!answer.ok) {
        return replaceChildren(result, answer.error.kind === 'API' && answer.error.code === 'NOT_FOUND' ? stateBlock('empty', 'Manche introuvable', 'Aucune manche terminée ne porte cet identifiant (une manche en cours ne se vérifie qu’après son arrêt).') : failureBlock(context, answer.error, load));
      }
      const view = VERDICT_VIEWS[answer.value.verdict];
      replaceChildren(
        result,
        h(
          'section',
          { class: 'panel', 'aria-labelledby': 'verdict-title' },
          h('h2', { id: 'verdict-title' }, h('span', { class: `pill tone-${view.tone}`, 'data-role': 'verdict' }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), `${view.label} (${answer.value.verdict})`)),
          h('p', {}, view.text),
          facts(verificationFacts(answer.value)),
          h('p', {}, h('a', { href: answer.value.publicVerificationUrl, rel: 'noopener noreferrer', target: '_blank' }, 'Page publique de vérification (à transmettre au joueur)')),
        ),
      );
    });
  };
  load();
  pagedList(context, players, {
    caption: (page) => `Joueurs de votre portée dans la manche ${roundId} — page ${page}`,
    label: 'Joueurs de la manche, défilant',
    columns: [{ label: 'Joueur' }, { label: 'Opérateur' }, { label: 'État au jeu' }],
    load: (cursor) => context.client.call('searchPlayers', { query: { operatorId: context.operatorId, playerId: null, betId: null, roundId, displayNamePrefix: null, cursor, limit: PLAYERS_PAGE_SIZE } }),
    row: (player) => [playerLink(player.operatorId, player.playerId, `${player.displayName} (${player.playerId})`), context.operatorNames.get(player.operatorId) ?? player.operatorId, player.blocked ? { content: 'Bloqué', tone: 'danger' } : { content: 'Actif', tone: 'ok' }],
    empty: { title: 'Aucun joueur de votre portée', text: 'Aucune mise de votre portée dans cette manche.' },
  });
}

