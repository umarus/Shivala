import { CURRENCIES, DEFAULT_ROOM_ID } from '@shivala/protocol';
import type { OperatorCurrency } from '@shivala/protocol';
import { BACKOFFICE_ROLES, mayPerform } from '@shivala/protocol/backoffice';
import type { BackofficeRole, ChangeRequestPayload } from '@shivala/protocol/backoffice';

import type { ApiResult, ResponseOf } from '../api/client.js';
import { ROLE_LABELS } from '../i18n/labels.js';
import { hashOf } from '../nav/router.js';
import { h, replaceChildren } from '../ui/dom.js';
import { loadingBlock, pageHead, stateBlock } from './common.js';
import { REASON_FIELD, eyebrowOf, facts, failureBlock, failureOrSoon, openAction, pagedList } from './kit.js';
import type { ScreenContext } from './kit.js';
import { OPERATOR_STATUS_LABELS } from './operators-model.js';
import { auditCells, chainView, creationConfig, nextStatuses, operatorFacts, userCells, walletFacts } from './admin-model.js';
import type { BackofficeUserRow, OperatorSheet } from './admin-model.js';
import { parseFixed } from './settings-model.js';
import { INVITATION_CONFLICT_TEXT, invitationView, mayBeInvited } from '../enrol/enrolment-model.js';
import type { InvitationView } from '../enrol/enrolment-model.js';
import { formatDateTime } from '../format/time.js';
import { copyText } from '../ui/clipboard.js';

/**
 * Administration (J6-I6): the sheet of an operator and its wallet (E1, E2), the users and their
 * roles (E3), the audit log and the check of its chain (E4). Every change of an operator, of a
 * wallet or of a sensitive role is a REQUEST at two people (« Changements à valider »).
 */

function propose(context: ScreenContext, payload: ChangeRequestPayload, reason: string, requestId: string): Promise<ApiResult<ResponseOf<'proposeChangeRequest'>>> {
  return context.client.call('proposeChangeRequest', { body: { requestId, reason, payload } });
}

const goToQueue = (): void => {
  window.location.hash = '#/validations';
};

// --- E1: creation of an operator (from the list of operators) ---

export function proposeOperatorCreation(context: ScreenContext): void {
  let parsed: ChangeRequestPayload | null = null;
  openAction(context, {
    title: 'Proposer la création d’un opérateur',
    lines: [
      'La devise choisie est fixée pour toujours (XOF sans centimes, EUR et USD avec centimes) ; les limites se saisissent dans cette devise.',
      'Plages autorisées proposées : d’un dixième à dix fois chaque limite. Une seconde personne de la plateforme valide ; l’opérateur commence au statut « Brouillon ».',
    ],
    fields: [
      { name: 'operatorId', label: 'Identifiant (court et stable, ex. bet360-bf)', kind: 'text', maxLength: 64 },
      { name: 'name', label: 'Nom', kind: 'text', maxLength: 80 },
      { name: 'legalEntity', label: 'Entité juridique', kind: 'text', maxLength: 160 },
      { name: 'country', label: 'Pays (code ISO à deux lettres)', kind: 'text', maxLength: 2 },
      { name: 'currency', label: 'Devise', kind: 'select', options: CURRENCIES.map((currency) => ({ value: currency, label: currency })) },
      { name: 'timeZone', label: 'Fuseau de la journée comptable', kind: 'text', value: 'Africa/Abidjan', maxLength: 64 },
      { name: 'fee', label: 'Part de la plateforme (%)', kind: 'text', value: '0' },
      { name: 'minBet', label: 'Mise minimale', kind: 'text' },
      { name: 'maxBet', label: 'Mise maximale', kind: 'text' },
      { name: 'maxPayoutPerBet', label: 'Gain maximal par mise', kind: 'text' },
      { name: 'maxRoundExposure', label: 'Exposition maximale d’une manche', kind: 'text' },
      { name: 'creditAlertAfterMs', label: 'Alerte de crédit en attente après (ms)', kind: 'text', value: '180000' },
      { name: 'requestsPerSecondLimit', label: 'Demandes par seconde et par joueur', kind: 'text', value: '10' },
      REASON_FIELD,
    ],
    confirmLabel: 'Envoyer la demande',
    reauthentication: false,
    check: (values) => {
      const currency = values['currency'] as OperatorCurrency;
      if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(values['operatorId'] ?? '')) return 'Identifiant : lettres minuscules, chiffres et tirets.';
      if (!/^[A-Z]{2}$/.test(values['country'] ?? '')) return 'Pays : deux lettres majuscules (CI, BF, CM…).';
      const fee = parseFixed(values['fee'] ?? '', 2);
      if (fee === null || fee > 10_000) return 'Part de la plateforme : un pourcentage entre 0 et 100.';
      const config = creationConfig(values, currency);
      if (!config.ok) return config.error;
      parsed = {
        kind: 'OPERATOR_CREATION',
        operatorId: values['operatorId'] ?? '',
        name: values['name'] ?? '',
        legalEntity: values['legalEntity'] ?? '',
        country: values['country'] ?? '',
        currency,
        timeZone: values['timeZone'] ?? '',
        roomId: DEFAULT_ROOM_ID,
        ranges: config.ranges,
        initialConfig: config.config,
        feeRateBps: fee,
      };
      return null;
    },
    send: (values, requestId) => propose(context, parsed as ChangeRequestPayload, values['reason'] ?? '', requestId),
    done: goToQueue,
  });
}

// --- E1 + E2: sheet of an operator ---

export function renderOperatorSheet(container: HTMLElement, context: ScreenContext): void {
  const operatorId = context.args.get('operateur') ?? context.operatorId ?? '';
  const roles = context.me().user.roles;
  const target = { kind: 'OPERATOR', operatorId } as const;
  const sheetBlock = h('div', {});
  const walletBlock = h('div', {});
  const tz = context.operators.find((option) => option.operatorId === operatorId)?.timeZone ?? context.timeZone;

  const load = (): void => {
    replaceChildren(sheetBlock, loadingBlock());
    void context.client.call('operator', { params: { operatorId } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(sheetBlock, failureBlock(context, result.error, load));
      replaceChildren(sheetBlock, sheetView(result.value));
    });
    replaceChildren(walletBlock, loadingBlock());
    void context.client.call('operatorWallet', { params: { operatorId } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(walletBlock, failureBlock(context, result.error, load));
      const mayWallet = mayPerform(roles, 'CONFIGURE_OPERATOR_WALLET', target);
      replaceChildren(
        walletBlock,
        result.value.environments.length === 0
          ? stateBlock('empty', 'Aucun portefeuille déclaré', 'Ni recette ni production : l’URL du portefeuille se déclare par une demande à deux personnes.')
          : h('div', { class: 'cards' }, result.value.environments.map((wallet) => h('article', { class: 'card' }, h('h3', {}, wallet.environment === 'TEST' ? 'Recette' : 'Production'), facts(walletFacts(wallet, tz))))),
        h(
          'div',
          { class: 'actions-row' },
          mayWallet ? h('button', { class: 'button', type: 'button', onclick: proposeWallet }, 'Déclarer l’URL du portefeuille') : null,
          mayWallet ? h('button', { class: 'button', type: 'button', onclick: testWallet }, 'Tester la connexion') : null,
          mayPerform(roles, 'ROTATE_OPERATOR_KEYS', target) ? h('button', { class: 'button', type: 'button', onclick: rotateKeys }, 'Demander une nouvelle clé') : null,
        ),
        h('p', { class: 'muted' }, 'Les secrets ne sont jamais affichés : générés par la plateforme, montrés une seule fois à leur création, gardés dans le coffre de secrets.'),
      );
    });
  };

  const sheetView = (sheet: OperatorSheet): HTMLElement =>
    h(
      'section',
      { class: 'panel', 'aria-labelledby': 'operator-title' },
      h('h2', { id: 'operator-title' }, `${sheet.name} (${sheet.currency})`),
      facts(operatorFacts(sheet, tz)),
      h(
        'div',
        { class: 'actions-row' },
        mayPerform(roles, 'CHANGE_OPERATOR_STATUS', target) && nextStatuses(sheet.status).length > 0 ? h('button', { class: 'button', type: 'button', onclick: () => proposeStatus(sheet) }, 'Changer le statut') : null,
        mayPerform(roles, 'SET_PLATFORM_FEE', target) ? h('button', { class: 'button', type: 'button', onclick: () => proposeFee(sheet) }, 'Part de la plateforme') : null,
        h('a', { class: 'button', href: hashOf('reglages', { portee: sheet.operatorId }) }, 'Réglages et plages'),
      ),
    );

  const proposeStatus = (sheet: OperatorSheet): void =>
    openAction(context, {
      title: `Statut de ${sheet.name}`,
      lines: [`Statut actuel : ${OPERATOR_STATUS_LABELS[sheet.status]}. Le passage en production demande deux utilisateurs avec second facteur, la recette du portefeuille consignée et une seconde personne de la plateforme.`],
      fields: [{ name: 'status', label: 'Nouveau statut', kind: 'select', options: nextStatuses(sheet.status).map((status) => ({ value: status, label: OPERATOR_STATUS_LABELS[status] })) }, REASON_FIELD],
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      send: (values, requestId) => propose(context, { kind: 'OPERATOR_STATUS', operatorId, status: values['status'] as 'TEST' | 'LIVE' | 'CLOSED' }, values['reason'] ?? '', requestId),
      done: goToQueue,
    });

  const proposeFee = (sheet: OperatorSheet): void =>
    openAction(context, {
      title: `Part de la plateforme — ${sheet.name}`,
      lines: ['Pourcentage du GGR mensuel positif, après report des mois négatifs (relevé mensuel). Saisi et daté à deux personnes.'],
      fields: [
        { name: 'fee', label: 'Part (%)', kind: 'text', hint: 'Deux décimales au plus.' },
        { name: 'month', label: 'À partir du mois (AAAA-MM)', kind: 'text', value: new Date().toISOString().slice(0, 7) },
        REASON_FIELD,
      ],
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      check: (values) => {
        const fee = parseFixed(values['fee'] ?? '', 2);
        if (fee === null || fee > 10_000) return 'Un pourcentage entre 0 et 100, deux décimales au plus.';
        return /^\d{4}-(0[1-9]|1[0-2])$/.test(values['month'] ?? '') ? null : 'Mois de la forme AAAA-MM.';
      },
      send: (values, requestId) => propose(context, { kind: 'PLATFORM_FEE', operatorId, feeRateBps: parseFixed(values['fee'] ?? '', 2) ?? 0, fromMonth: values['month'] ?? '' }, values['reason'] ?? '', requestId),
      done: goToQueue,
    });

  const proposeWallet = (): void =>
    openAction(context, {
      title: 'Déclarer l’URL du portefeuille',
      lines: ['Adresse HTTPS du portefeuille de l’opérateur, qui met en œuvre le contrat du portefeuille. Validée par la plateforme.'],
      fields: [
        { name: 'environment', label: 'Environnement', kind: 'select', options: [{ value: 'TEST', label: 'Recette' }, { value: 'PRODUCTION', label: 'Production' }] },
        { name: 'url', label: 'URL de base (https://…)', kind: 'text', maxLength: 2_048 },
        REASON_FIELD,
      ],
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      check: (values) => (/^https:\/\/[\x21-\x7E]+$/.test(values['url'] ?? '') ? null : 'Une adresse https:// sans espace.'),
      send: (values, requestId) => propose(context, { kind: 'OPERATOR_WALLET', operatorId, environment: values['environment'] as 'TEST' | 'PRODUCTION', baseUrl: values['url'] ?? '' }, values['reason'] ?? '', requestId),
      done: goToQueue,
    });

  const testWallet = (): void =>
    openAction(context, {
      title: 'Tester la connexion au portefeuille',
      lines: ['Un appel signé avec la clé de l’opérateur, sans mouvement d’argent.'],
      fields: [{ name: 'environment', label: 'Environnement', kind: 'select', options: [{ value: 'TEST', label: 'Recette' }, { value: 'PRODUCTION', label: 'Production' }] }],
      confirmLabel: 'Tester',
      reauthentication: false,
      send: (values, requestId) => context.client.call('testOperatorWallet', { params: { operatorId }, body: { requestId, environment: values['environment'] as 'TEST' | 'PRODUCTION' } }),
      done: load,
      unavailable: 'l’essai se fait avec la clé du portefeuille, que l’API du back-office ne détient pas ; il sera servi par le service de mises.',
    });

  const rotateKeys = (): void =>
    openAction(context, {
      title: 'Demander une nouvelle clé',
      lines: ['Deux clés restent valides pendant la rotation. Le secret ne sera montré qu’une fois, à la validation, pour transmission par un canal sûr.'],
      fields: [{ name: 'environment', label: 'Environnement', kind: 'select', options: [{ value: 'TEST', label: 'Recette' }, { value: 'PRODUCTION', label: 'Production' }] }, REASON_FIELD],
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      send: (values, requestId) => propose(context, { kind: 'KEY_ROTATION', operatorId, environment: values['environment'] as 'TEST' | 'PRODUCTION' }, values['reason'] ?? '', requestId),
      done: goToQueue,
    });

  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Opérateur ${operatorId}.`, h('a', { class: 'button', href: hashOf('operateurs') }, 'Tous les opérateurs')),
    sheetBlock,
    h('section', { class: 'panel', 'aria-labelledby': 'wallet-title' }, h('h2', { id: 'wallet-title' }, 'Portefeuille'), walletBlock),
  );
  load();
}

// --- E3 ---

const DIRECT_ROLES = ['CUSTOMER_SERVICE', 'READ_ONLY'] as const;

export function renderUsers(container: HTMLElement, context: ScreenContext): void {
  const list = h('div', {});
  const notice = h('div', { role: 'status' });
  const me = context.me();
  const roles = me.user.roles;
  const ownScope = me.user.belongsTo;
  const targetFor = (user: BackofficeUserRow) => (user.belongsTo.kind === 'PLATFORM' ? ({ kind: 'PLATFORM' } as const) : ({ kind: 'OPERATOR', operatorId: user.belongsTo.operatorId } as const));
  let reload = (): void => undefined;

  // --- Invitation (D-120): the link is shown ONCE, here, and forgotten when the screen is left ---
  const invite = (user: { readonly userId: string; readonly displayName: string; readonly email: string }): void =>
    openAction(context, {
      title: `Inviter ${user.displayName}`,
      lines: [
        `Un lien d’activation pour ${user.email} : à usage unique, valable 24 heures, il remplace toute invitation précédente. La personne y choisit son mot de passe et enrôle son second facteur.`,
        'Le lien ne sera affiché qu’une fois : remettez-le par un canal sûr (aucun courriel n’est envoyé). Cette action redemande votre code à usage unique.',
      ],
      fields: [],
      confirmLabel: 'Émettre l’invitation',
      reauthentication: true,
      send: (_values, requestId) => context.client.call('issueInvitation', { params: { userId: user.userId }, body: { requestId } }),
      explain: (failure) => (failure.kind === 'API' && failure.code === 'STATE_CONFLICT' ? INVITATION_CONFLICT_TEXT : null),
      done: (answer) => replaceChildren(notice, invitationPanel(user, invitationView(window.location.origin, answer), () => invite(user), () => replaceChildren(notice))),
    });

  const create = (): void => {
    const values = { email: '', displayName: '' };
    const scopes = ownScope.kind === 'PLATFORM' ? [{ value: '', label: 'Plateforme' }, ...context.operators.map((option) => ({ value: option.operatorId, label: option.name }))] : [{ value: ownScope.operatorId, label: ownScope.operatorId }];
    openAction(context, {
      title: 'Créer un utilisateur',
      lines: ['L’invitation est valable 24 heures ; l’enrôlement du second facteur est obligatoire avant tout accès. Les rôles d’administration, de risques et de finance se donnent ensuite par une demande à deux personnes.', 'Créer un utilisateur redemande votre code à usage unique.'],
      fields: [
        { name: 'email', label: 'Adresse électronique', kind: 'text', maxLength: 254 },
        { name: 'displayName', label: 'Nom affiché', kind: 'text', maxLength: 80 },
        { name: 'scope', label: 'Rattaché à', kind: 'select', options: scopes },
        { name: 'role', label: 'Rôle donné tout de suite', kind: 'select', options: DIRECT_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] })) },
      ],
      confirmLabel: 'Créer',
      reauthentication: true,
      check: (typed) => {
        values.email = (typed['email'] ?? '').trim();
        values.displayName = typed['displayName'] ?? '';
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email) ? null : 'Adresse électronique invalide.';
      },
      send: (values, requestId) => {
        const belongsTo = values['scope'] === '' ? ({ kind: 'PLATFORM' } as const) : ({ kind: 'OPERATOR', operatorId: values['scope'] ?? '' } as const);
        return context.client.call('createUser', { body: { requestId, email: values['email'] ?? '', displayName: values['displayName'] ?? '', belongsTo, roles: [{ role: values['role'] as (typeof DIRECT_ROLES)[number], scope: belongsTo, exportsAllowed: false }] } });
      },
      done: (created) => {
        const email = values.email;
        const displayName = values.displayName;
        replaceChildren(
          notice,
          h(
            'div',
            { class: 'notice', role: 'status' },
            h('p', {}, `Utilisateur ${displayName} (${email}) créé. Il ne peut pas se connecter avant d’avoir choisi son mot de passe et enrôlé son second facteur : émettez maintenant son invitation.`),
            h('button', { class: 'button button-primary', type: 'button', 'data-role': 'invite-created', onclick: () => invite({ userId: created.userId, displayName, email }) }, 'Émettre l’invitation'),
          ),
        );
        reload();
      },
    });
  };

  const disable = (user: BackofficeUserRow): void =>
    openAction(context, {
      title: `Désactiver ${user.displayName}`,
      lines: ['La désactivation est immédiate : ses sessions sont closes. Elle redemande votre code à usage unique.'],
      fields: [REASON_FIELD],
      confirmLabel: 'Désactiver',
      danger: true,
      reauthentication: true,
      send: (values, requestId) => context.client.call('disableUser', { params: { userId: user.userId }, body: { requestId, reason: values['reason'] ?? '' } }),
      done: () => reload(),
    });

  const assign = (user: BackofficeUserRow): void => {
    const available = BACKOFFICE_ROLES.filter((role: BackofficeRole) => !user.roles.some((current) => current.role === role)).filter((role) => (user.belongsTo.kind === 'PLATFORM' ? role !== 'OPERATOR_ADMIN' : role !== 'PLATFORM_SUPER_ADMIN'));
    openAction(context, {
      title: `Donner un rôle à ${user.displayName}`,
      lines: ['Administrateur, risques et finance : une seconde personne valide (un rôle d’administrateur, la plateforme).'],
      fields: [{ name: 'role', label: 'Rôle', kind: 'select', options: available.map((role) => ({ value: role, label: ROLE_LABELS[role] })) }, REASON_FIELD],
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      send: (values, requestId) => propose(context, { kind: 'ROLE_ASSIGNMENT', userId: user.userId, assignment: { role: values['role'] as BackofficeRole, scope: user.belongsTo, exportsAllowed: false } }, values['reason'] ?? '', requestId),
      done: goToQueue,
    });
  };

  const reset = (user: BackofficeUserRow): void =>
    openAction(context, {
      title: `Réinitialiser le second facteur de ${user.displayName}`,
      lines: ['À deux personnes : l’utilisateur devra enrôler de nouveau son application d’authentification.'],
      fields: [REASON_FIELD],
      confirmLabel: 'Envoyer la demande',
      reauthentication: false,
      send: (values, requestId) => propose(context, { kind: 'SECOND_FACTOR_RESET', userId: user.userId }, values['reason'] ?? '', requestId),
      done: goToQueue,
    });

  const mayCreate = mayPerform(roles, 'MANAGE_USER', ownScope.kind === 'PLATFORM' ? { kind: 'PLATFORM' } : { kind: 'OPERATOR', operatorId: ownScope.operatorId });
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Un compte = une personne nommée ; aucun compte partagé.`, mayCreate ? h('button', { class: 'button button-primary', type: 'button', onclick: create }, 'Créer un utilisateur') : null),
    notice,
    list,
  );
  reload = pagedList(context, list, {
    caption: (page) => `Utilisateurs du back-office — page ${page}`,
    label: 'Utilisateurs, défilant',
    columns: [{ label: 'Utilisateur' }, { label: 'Rattaché à' }, { label: 'Rôles' }, { label: 'Second facteur' }, { label: 'Compte' }, { label: 'Dernière connexion' }, { label: 'Actions' }],
    load: (cursor) => context.client.call('users', { query: { operatorId: context.operatorId, cursor, limit: 50 } }),
    row: (user) => {
      const target = targetFor(user);
      const self = user.userId === me.user.userId;
      const actions = [
        !self && mayBeInvited(user) && mayPerform(roles, 'MANAGE_USER', target) ? h('button', { class: 'button button-quiet', type: 'button', 'data-role': 'invite', onclick: () => invite(user) }, 'Inviter') : null,
        !self && !user.disabled && mayPerform(roles, 'MANAGE_USER', target) ? h('button', { class: 'button button-quiet', type: 'button', onclick: () => disable(user) }, 'Désactiver') : null,
        !self && !user.disabled && (mayPerform(roles, 'ASSIGN_SENSITIVE_ROLE', target) || mayPerform(roles, 'ASSIGN_ADMIN_ROLE', { kind: 'PLATFORM' })) ? h('button', { class: 'button button-quiet', type: 'button', onclick: () => assign(user) }, 'Donner un rôle') : null,
        !self && mayPerform(roles, 'RESET_SECOND_FACTOR', target) ? h('button', { class: 'button button-quiet', type: 'button', onclick: () => reset(user) }, 'Second facteur') : null,
      ].filter((node): node is HTMLButtonElement => node !== null);
      return [...userCells(user, context.timeZone), actions.length === 0 ? (self ? 'vous' : '—') : h('div', { class: 'cell-actions' }, actions)];
    },
    empty: { title: 'Aucun utilisateur', text: 'Aucun utilisateur dans votre portée.' },
  });
}

/**
 * The answer of an invitation for the administrator: the link, once, with « Copier », or, when the
 * API answered a replay of the same request (the token is kept nowhere), the way to issue another.
 */
function invitationPanel(user: { readonly displayName: string; readonly email: string }, view: InvitationView, again: () => void, close: () => void): HTMLElement {
  const until = formatDateTime(view.expiresAtMs, Intl.DateTimeFormat().resolvedOptions().timeZone);
  if (view.kind === 'REPLAYED') {
    return h(
      'section',
      { class: 'panel invitation', 'aria-labelledby': 'invitation-title', 'data-role': 'invitation' },
      h('h2', { id: 'invitation-title' }, `Invitation de ${user.displayName}`),
      h('p', { class: 'form-info', role: 'status' }, 'Lien déjà remis : cette demande avait déjà reçu sa réponse, et le lien n’est gardé nulle part. Pour en remettre un, émettez une nouvelle invitation (elle remplace la précédente).'),
      h('div', { class: 'actions-row' }, h('button', { class: 'button button-primary', type: 'button', onclick: again }, 'Émettre une nouvelle invitation'), h('button', { class: 'button button-quiet', type: 'button', onclick: close }, 'Fermer')),
    );
  }
  const status = h('p', { class: 'muted copy-status', role: 'status' });
  const field = h('input', { id: 'invitation-link', class: 'link-field', type: 'text', readonly: true, value: view.link, 'data-role': 'invitation-link', 'aria-describedby': 'invitation-help' });
  field.addEventListener('focus', () => field.select());
  return h(
    'section',
    { class: 'panel invitation', 'aria-labelledby': 'invitation-title', 'data-role': 'invitation' },
    h('h2', { id: 'invitation-title' }, `Lien d’activation de ${user.displayName}`),
    h('p', { id: 'invitation-help' }, `Affiché une seule fois : copiez-le maintenant et remettez-le à ${user.email} par un canal sûr. À usage unique, valable jusqu’au ${until}.`),
    h('div', { class: 'field' }, h('label', { for: 'invitation-link' }, 'Lien'), field),
    h(
      'div',
      { class: 'actions-row' },
      h('button', { class: 'button button-primary', type: 'button', 'data-role': 'copy-invitation', onclick: () => void copyText(view.link).then((done) => replaceChildren(status, done ? 'Lien copié dans le presse-papiers.' : 'Copie impossible ici : sélectionnez le lien et copiez-le à la main.')) }, 'Copier le lien'),
      h('button', { class: 'button button-quiet', type: 'button', onclick: close }, 'J’ai remis le lien'),
    ),
    status,
  );
}

// --- E4 ---

const DAY_MS = 24 * 60 * 60 * 1_000;

export function renderAuditLog(container: HTMLElement, context: ScreenContext): void {
  const list = h('div', {});
  const chain = h('div', {});
  const days = h('select', { class: 'select', id: 'audit-days' }, [1, 7, 30].map((count) => h('option', { value: String(count), selected: count === 1 }, count === 1 ? 'Dernières 24 heures' : `${count} derniers jours`)));
  const mayCheck = mayPerform(context.me().user.roles, 'READ_AUDIT_LOG', { kind: 'PLATFORM' });
  const load = (): void => {
    const toMs = Date.now();
    const fromMs = toMs - Number(days.value) * DAY_MS;
    pagedList(context, list, {
      caption: (page) => `Journal d’audit, du plus récent au plus ancien — page ${page}`,
      label: 'Journal d’audit, défilant',
      columns: [{ label: 'N°', numeric: true }, { label: 'Instant' }, { label: 'Utilisateur' }, { label: 'Opérateur' }, { label: 'Action' }, { label: 'Objet', wrap: true }, { label: 'Motif, avant / après', wrap: true }, { label: 'Adresse' }],
      load: (cursor) => context.client.call('auditLog', { query: { operatorId: context.operatorId, userId: null, fromMs, toMs, cursor, limit: 50 } }),
      row: (entry) => auditCells(entry, context.timeZone),
      empty: { title: 'Aucune ligne', text: 'Aucune action inscrite sur cette période dans votre portée.' },
    });
    if (!mayCheck) return replaceChildren(chain, h('p', { class: 'muted' }, 'La vérification de la chaîne d’empreintes est faite par la plateforme sur le journal entier.'));
    replaceChildren(chain, loadingBlock('Vérification de la chaîne…'));
    void context.client.call('auditChainCheck', { query: { fromMs, toMs } }).then((result) => {
      if (!context.isCurrent()) return;
      if (!result.ok) return replaceChildren(chain, failureOrSoon(context, result.error, load, { title: 'Vérification de la chaîne', text: 'Le recalcul des empreintes du journal n’est pas encore servi.' }));
      const view = chainView(result.value);
      replaceChildren(chain, h('p', {}, h('span', { class: `pill tone-${view.tone}`, 'data-role': 'chain' }, h('span', { class: 'pill-dot', 'aria-hidden': 'true' }), view.label), ' ', view.text));
    });
  };
  days.addEventListener('change', load);
  replaceChildren(
    container,
    pageHead(eyebrowOf(context), context.screen.title, `Portée : ${context.scopeLabel}. Ajout seul ; chaque ligne porte l’empreinte de la précédente. La lecture du journal est elle-même inscrite.`, h('div', { class: 'inline-field' }, h('label', { for: 'audit-days' }, 'Période'), days)),
    h('section', { class: 'panel', 'aria-label': 'Chaîne d’empreintes' }, chain),
    list,
  );
  load();
}
