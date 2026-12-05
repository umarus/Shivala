import type { ResponseOf } from '../api/client.js';
import { formatBps, formatCount, formatMoney } from '../format/money.js';
import { formatDateTime } from '../format/time.js';
import { BET_STATUS_LABELS, WALLET_TX_STATUS_LABELS, WALLET_TX_TYPE_LABELS } from '../i18n/labels.js';
import type { CellTone, TableCell, TableColumn } from '../ui/table.js';
import { formatMultiplier } from './dashboard-model.js';
import { betStatusTone } from './live-model.js';

/**
 * Module D (J6-I5): search, sheet of a player, refused credits to pay, verification of a round.
 * Pure functions of the answers of the API.
 */
export type PlayerSheet = ResponseOf<'playerSheet'>;
export type PlayerBet = ResponseOf<'playerBets'>['items'][number];
export type RefusedCredit = ResponseOf<'refusedCredits'>['items'][number];
export type RoundVerification = ResponseOf<'verifyRound'>;

// --- D1 ---

export const SEARCH_CRITERIA = [
  { value: 'joueur', label: 'Identifiant du joueur (exact)' },
  { value: 'pseudo', label: 'Début du pseudo (2 caractères au moins)' },
  { value: 'mise', label: 'Identifiant d’une mise' },
  { value: 'manche', label: 'Identifiant d’une manche' },
] as const;
export type SearchCriterion = (typeof SEARCH_CRITERIA)[number]['value'];

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export interface SearchQuery {
  readonly operatorId: string | null;
  readonly playerId: string | null;
  readonly betId: string | null;
  readonly roundId: string | null;
  readonly displayNamePrefix: string | null;
}

/** The query of `GET /bo/v1/players/search` for one criterion, or the reason it is refused before sending. */
export function searchQuery(criterion: string, text: string, operatorId: string | null): { ok: true; query: SearchQuery } | { ok: false; error: string } {
  const value = text.trim();
  const base: SearchQuery = { operatorId, playerId: null, betId: null, roundId: null, displayNamePrefix: null };
  switch (criterion) {
    case 'pseudo':
      return value.length >= 2 && value.length <= 32 ? { ok: true, query: { ...base, displayNamePrefix: value } } : { ok: false, error: 'Le début du pseudo compte de 2 à 32 caractères.' };
    case 'joueur':
    case 'mise':
    case 'manche':
      if (!ID_PATTERN.test(value)) return { ok: false, error: 'Un identifiant : de 1 à 64 lettres, chiffres, tirets ou soulignés.' };
      return { ok: true, query: { ...base, ...(criterion === 'joueur' ? { playerId: value } : criterion === 'mise' ? { betId: value } : { roundId: value }) } };
    default:
      return { ok: false, error: 'Choisissez un critère.' };
  }
}

// --- D2 ---

export function blockView(sheet: PlayerSheet, timeZone: string): { readonly label: string; readonly tone: CellTone; readonly detail: string } {
  const { block } = sheet;
  if (block.blocked) return { label: 'Bloqué au jeu', tone: 'danger', detail: `par ${block.changedBy ?? '—'}, le ${formatDateTime(block.sinceMs, timeZone)} — « ${block.reason ?? ''} »` };
  if (block.changedBy !== null) return { label: 'Actif', tone: 'ok', detail: `débloqué le ${formatDateTime(block.sinceMs, timeZone)} — « ${block.reason ?? ''} »` };
  return { label: 'Actif', tone: 'ok', detail: 'jamais bloqué au jeu' };
}

export function sheetFacts(sheet: PlayerSheet, timeZone: string): (readonly [string, string])[] {
  const money = (amount: number): string => formatMoney(amount, sheet.currency);
  return [
    ['Opérateur', sheet.operatorId],
    ['Identifiant chez l’opérateur', sheet.playerId],
    ['Pseudo', sheet.displayName],
    ['Connecté', sheet.connected ? 'oui' : 'non'],
    ['Premier passage', formatDateTime(sheet.firstSeenAtMs, timeZone)],
    ['Dernier passage', formatDateTime(sheet.lastSeenAtMs, timeZone)],
    [`Mises du ${sheet.totals.from} au ${sheet.totals.to}`, `${money(sheet.totals.turnover)} (${formatCount(sheet.totals.betCount)} ${sheet.totals.betCount > 1 ? 'mises' : 'mise'})`],
    ['Gains', money(sheet.totals.payouts)],
    ['GGR du joueur', money(sheet.totals.ggr)],
    ['Encaissements signalés', formatCount(sheet.suspicionReports)],
    ['Notes de dossier', formatCount(sheet.noteCount)],
  ];
}

export const PLAYER_BET_COLUMNS: readonly TableColumn[] = [
  { label: 'Manche' },
  { label: 'Placée le' },
  { label: 'Emplacement', numeric: true },
  { label: 'Mise', numeric: true },
  { label: 'Cible', numeric: true },
  { label: 'État' },
  { label: 'Encaissement', numeric: true },
  { label: 'Gain', numeric: true },
  { label: 'Mouvements du portefeuille', wrap: true },
];

export function movementText(movement: PlayerBet['movements'][number]): string {
  const attempts = movement.attempts > 1 ? `, ${formatCount(movement.attempts)} essais` : '';
  return `${WALLET_TX_TYPE_LABELS[movement.type]} ${WALLET_TX_STATUS_LABELS[movement.status]}${attempts}${movement.walletCode === null ? '' : ` (${movement.walletCode})`}`;
}

export function playerBetCells(bet: PlayerBet, timeZone: string, round: string | Node): TableCell[] {
  const money = (amount: number): string => formatMoney(amount, bet.currency);
  return [
    round,
    formatDateTime(bet.placedAtMs, timeZone),
    String(bet.slot),
    money(bet.amount),
    bet.autoCashoutCents === null ? '—' : formatMultiplier(bet.autoCashoutCents),
    { content: BET_STATUS_LABELS[bet.status], tone: betStatusTone(bet.status) },
    bet.cashoutMultiplierCents === null ? '—' : formatMultiplier(bet.cashoutMultiplierCents),
    bet.payout === null ? '—' : money(bet.payout),
    bet.movements.length === 0 ? '—' : bet.movements.map(movementText).join(' · '),
  ];
}

// --- D4 ---

export function refusedCreditState(credit: RefusedCredit, nowMs: number): { readonly label: string; readonly tone: CellTone; readonly overdue: boolean } {
  if (credit.status === 'PAID') return { label: 'Versé', tone: 'ok', overdue: false };
  const overdue = nowMs > credit.payoutDueAtMs;
  return overdue ? { label: 'À verser — en retard', tone: 'danger', overdue } : { label: 'À verser', tone: 'warn', overdue };
}

// --- D5 ---

export const VERDICT_VIEWS = {
  VERIFIED: { label: 'Vérifiée', tone: 'ok', text: 'La graine révélée redonne l’empreinte publiée, le chaînage avec la manche voisine tient, et le point d’arrêt recalculé est celui archivé.' },
  CHAIN_ONLY: { label: 'Chaînage seul', tone: 'warn', text: 'Le chaînage des graines tient, mais le point d’arrêt n’a pas pu être recalculé (manche invalidée, ou paramètres du tirage absents).' },
  FAILED: { label: 'Échec de la vérification', tone: 'danger', text: 'La graine, le chaînage ou le point d’arrêt ne correspondent pas : à signaler immédiatement à l’exploitation.' },
} as const satisfies Record<RoundVerification['verdict'], { label: string; tone: CellTone; text: string }>;

export function verificationFacts(result: RoundVerification): (readonly [string, string])[] {
  return [
    ['Manche', result.roundId],
    ['Salle, indice de chaîne', `${result.roomId}, ${formatCount(result.chainIndex)}`],
    ['Empreinte publiée (SHA-256)', result.seedHash],
    ['Graine révélée', result.seed],
    ['Marge, multiplicateur maximal', `${formatBps(result.houseEdgeBps)} · ${formatMultiplier(result.maxMultiplierCents)}`],
    ['Point d’arrêt archivé', formatMultiplier(result.archivedCrashPointCents)],
    ['Point d’arrêt recalculé', result.recomputedCrashPointCents === null ? '—' : formatMultiplier(result.recomputedCrashPointCents)],
    ['Invalidée', result.voided ? 'oui' : 'non'],
  ];
}
