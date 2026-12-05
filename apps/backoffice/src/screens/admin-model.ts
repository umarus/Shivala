import type { OperatorCurrency } from '@shivala/protocol';
import type { OperatorAllowedRanges, OperatorGameConfig } from '@shivala/protocol';

import type { ResponseOf } from '../api/client.js';
import { formatBps, formatCount } from '../format/money.js';
import { formatDateTime } from '../format/time.js';
import { CURRENCY_NAMES, ROLE_LABELS } from '../i18n/labels.js';
import type { CellTone, TableCell } from '../ui/table.js';
import { OPERATOR_STATUS_LABELS } from './operators-model.js';
import { parseSettingInput } from './settings-model.js';

/**
 * Administration (J6-I6): sheet and wallet of an operator, users and roles, audit log. Pure
 * functions of the answers of the API. No secret ever reaches the page: a wallet shows key
 * identifiers and a short fingerprint only.
 */
export type OperatorSheet = ResponseOf<'operator'>;
export type OperatorWallet = ResponseOf<'operatorWallet'>['environments'][number];
export type BackofficeUserRow = ResponseOf<'users'>['items'][number];
export type AuditEntry = ResponseOf<'auditLog'>['items'][number];
export type AuditChainCheck = ResponseOf<'auditChainCheck'>;

export function operatorFacts(sheet: OperatorSheet, timeZone: string): (readonly [string, string])[] {
  return [
    ['Identifiant', sheet.operatorId],
    ['Entité juridique', sheet.legalEntity],
    ['Pays', sheet.country],
    ['Devise (fixée à la création)', CURRENCY_NAMES[sheet.currency]],
    ['Journée comptable', sheet.timeZone],
    ['Salle', sheet.roomId],
    ['Statut', OPERATOR_STATUS_LABELS[sheet.status]],
    ['État du jeu', sheet.playState.state === 'SUSPENDED' ? `Suspendu — « ${sheet.playState.reason ?? ''} »` : 'Actif'],
    ['Part de la plateforme', sheet.feeRateBps === null ? '—' : formatBps(sheet.feeRateBps)],
    ['Créé le', formatDateTime(sheet.createdAtMs, timeZone)],
  ];
}

export function walletFacts(wallet: OperatorWallet, timeZone: string): (readonly [string, string])[] {
  return [
    ['URL de base', wallet.baseUrl],
    ['Clés (jamais le secret)', wallet.keys.length === 0 ? 'aucune' : wallet.keys.map((key) => `${key.keyId} — empreinte ${key.fingerprint}, créée le ${formatDateTime(key.createdAtMs, timeZone)}`).join(' ; ')],
    ['Dernier essai de connexion', wallet.lastConnectionTest === null ? 'jamais' : `${formatDateTime(wallet.lastConnectionTest.atMs, timeZone)} : ${wallet.lastConnectionTest.ok ? 'réussi' : 'échoué'}`],
  ];
}

/** Next statuses a platform may ask for (DRAFT → TEST → LIVE ; any → CLOSED). */
export function nextStatuses(status: OperatorSheet['status']): readonly ('TEST' | 'LIVE' | 'CLOSED')[] {
  switch (status) {
    case 'DRAFT':
      return ['TEST', 'CLOSED'];
    case 'TEST':
      return ['LIVE', 'CLOSED'];
    case 'LIVE':
      return ['CLOSED'];
    case 'CLOSED':
      return [];
  }
}

export function userCells(user: BackofficeUserRow, timeZone: string): TableCell[] {
  return [
    `${user.displayName} (${user.email})`,
    user.belongsTo.kind === 'PLATFORM' ? 'Plateforme' : user.belongsTo.operatorId,
    user.roles.length === 0 ? '—' : user.roles.map((role) => `${ROLE_LABELS[role.role]}${role.role === 'READ_ONLY' && role.exportsAllowed ? ' (exports)' : ''}`).join(', '),
    user.secondFactorEnrolled ? { content: 'Enrôlé', tone: 'ok' } : { content: 'Non enrôlé', tone: 'warn' },
    user.disabled ? { content: 'Désactivé', tone: 'danger' } : { content: 'Actif', tone: 'ok' },
    user.lastLoginAtMs === null ? 'jamais' : formatDateTime(user.lastLoginAtMs, timeZone),
  ];
}

const AUDIT_LABELS: Readonly<Record<string, string>> = {
  LOGIN_SUCCEEDED: 'Connexion',
  LOGIN_FAILED: 'Connexion refusée',
  LOGOUT: 'Déconnexion',
  REAUTHENTICATED: 'Code redemandé et donné',
  SECOND_FACTOR_ENROLLED: 'Second facteur enrôlé',
  ACCOUNT_LOCKED: 'Compte verrouillé',
  CHANGE_REQUEST_PROPOSED: 'Demande proposée',
  CHANGE_REQUEST_APPROVED: 'Demande validée',
  CHANGE_REQUEST_REJECTED: 'Demande refusée',
  CHANGE_REQUEST_WITHDRAWN: 'Demande retirée',
  CHANGE_REQUEST_EXPIRED: 'Demande expirée',
  EXPORT_DOWNLOADED: 'Export téléchargé',
  SUSPEND_OPERATOR: 'Opérateur suspendu',
  RESUME_OPERATOR: 'Suspension levée',
  PAUSE_ROOM: 'Pause de la salle',
  RESUME_ROOM: 'Reprise de la salle',
  BLOCK_PLAYER: 'Joueur bloqué',
  UNBLOCK_PLAYER: 'Joueur débloqué',
  VIEW_PLAYER: 'Consultation d’un joueur',
  READ_PLAYER_BALANCE: 'Lecture du solde',
  READ_AUDIT_LOG: 'Lecture du journal',
  ADD_PLAYER_NOTE: 'Note de dossier',
  MANAGE_USER: 'Gestion d’un utilisateur',
  RECORD_REFUSED_CREDIT_PAYOUT: 'Versement inscrit',
};

export function auditEventLabel(event: string): string {
  return AUDIT_LABELS[event] ?? event;
}

export function auditCells(entry: AuditEntry, timeZone: string): TableCell[] {
  const change = [entry.before === null ? null : `avant : ${entry.before}`, entry.after === null ? null : `après : ${entry.after}`].filter((part) => part !== null).join(' ; ');
  return [
    formatCount(entry.sequence),
    formatDateTime(entry.atMs, timeZone),
    entry.userId ?? 'système',
    entry.operatorId ?? 'plateforme',
    auditEventLabel(entry.event),
    `${entry.objectType}${entry.objectId === null ? '' : ` ${entry.objectId}`}`,
    [entry.reason === null ? '' : `« ${entry.reason} »`, change].filter((part) => part !== '').join(' — ') || '—',
    entry.clientAddress ?? '—',
  ];
}

export function chainView(check: AuditChainCheck): { readonly label: string; readonly tone: CellTone; readonly text: string } {
  if (check.toSequence < check.fromSequence) return { label: 'Aucune ligne', tone: 'neutral', text: 'Aucune ligne du journal sur cette période.' };
  if (check.intact) return { label: 'Chaîne intacte', tone: 'ok', text: `Lignes ${formatCount(check.fromSequence)} à ${formatCount(check.toSequence)} : chaque empreinte suit la précédente, aucune ligne supprimée ni modifiée.` };
  return { label: 'Chaîne rompue', tone: 'danger', text: `La chaîne est rompue à la ligne ${check.firstBrokenSequence === null ? '?' : formatCount(check.firstBrokenSequence)} : à signaler immédiatement.` };
}

const RANGED = ['creditAlertAfterMs', 'minBet', 'maxBet', 'maxPayoutPerBet', 'maxRoundExposure', 'requestsPerSecondLimit'] as const;

/**
 * The initial configuration and the allowed ranges of a new operator, from the limits typed in
 * its currency: each range goes from a tenth of the value to ten times it (what the platform
 * proposes by default; the contract of the operator may set others later, at two people).
 */
export function creationConfig(values: Readonly<Record<string, string>>, currency: OperatorCurrency): { ok: true; config: OperatorGameConfig; ranges: OperatorAllowedRanges } | { ok: false; error: string } {
  const config: Record<string, number | string> = { currency };
  for (const key of RANGED) {
    const parsed = parseSettingInput(key, values[key] ?? '', currency);
    if (!parsed.ok) return { ok: false, error: `${key} : ${parsed.error}` };
    config[key] = parsed.value;
  }
  const typed = config as unknown as OperatorGameConfig;
  if (typed.minBet > typed.maxBet || typed.maxBet > typed.maxPayoutPerBet) return { ok: false, error: 'Limites incohérentes : il faut mise minimale ≤ mise maximale ≤ gain maximal par mise.' };
  const ranges = Object.fromEntries(RANGED.map((key) => [key, { min: Math.max(1, Math.floor(typed[key] / 10)), max: typed[key] * 10 }])) as unknown as OperatorAllowedRanges;
  return { ok: true, config: typed, ranges };
}
