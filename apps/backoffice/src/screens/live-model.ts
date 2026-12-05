import type { ResponseOf } from '../api/client.js';
import { formatCount, formatMoney } from '../format/money.js';
import { formatDateTime } from '../format/time.js';
import { BET_STATUS_LABELS, ROOM_STATE_LABELS, VOID_REASON_LABELS } from '../i18n/labels.js';
import type { CellTone, TableCell, TableColumn } from '../ui/table.js';
import { formatMultiplier } from './dashboard-model.js';

/**
 * Module A beyond the dashboard (J6-I2): the bets of the round in progress (A2), the finished
 * rounds (A3), the pause of the room and the suspension of an operator (A4). Pure functions of
 * the answers of the API: tested without a browser.
 */
export type RoundBetRow = ResponseOf<'currentRoundBets'>['items'][number];
export type FinishedRound = ResponseOf<'rounds'>['items'][number];
export type RoomPlayState = ResponseOf<'pauseRoom'>;
export type RoomState = RoomPlayState['state'];

// --- A2 ---

export type BetSort = 'AMOUNT' | 'EXPOSURE';

/**
 * Bets sorted by amount or by exposure, largest first. Amounts of two currencies are never
 * compared: rows are grouped by currency first (a page of the platform can hold both).
 */
export function sortBets(rows: readonly RoundBetRow[], by: BetSort): RoundBetRow[] {
  const value = (row: RoundBetRow): number => (by === 'AMOUNT' ? row.amount : row.exposure);
  return [...rows].sort((a, b) => a.currency.localeCompare(b.currency) || value(b) - value(a) || a.betId.localeCompare(b.betId));
}

export const ROUND_BET_COLUMNS: readonly TableColumn[] = [
  { label: 'Joueur' },
  { label: 'Opérateur' },
  { label: 'Emplacement', numeric: true },
  { label: 'Mise', numeric: true },
  { label: 'Cible', numeric: true },
  { label: 'État' },
  { label: 'Encaissement', numeric: true },
  { label: 'Gain', numeric: true },
  { label: 'Exposition', numeric: true },
];

export function betStatusTone(status: RoundBetRow['status']): CellTone {
  if (status === 'CASHED') return 'ok';
  if (status === 'LOST') return 'danger';
  if (status === 'ACTIVE' || status === 'PENDING') return 'warn';
  return 'neutral';
}

/** One row of A2; `player` is the cell of the player (a link to the sheet, built by the screen). */
export function roundBetCells(row: RoundBetRow, player: string | Node): TableCell[] {
  const money = (amount: number): string => formatMoney(amount, row.currency);
  return [
    player,
    row.operatorId,
    String(row.slot),
    money(row.amount),
    row.autoCashoutCents === null ? '—' : formatMultiplier(row.autoCashoutCents),
    { content: BET_STATUS_LABELS[row.status], tone: betStatusTone(row.status) },
    row.cashoutMultiplierCents === null ? '—' : formatMultiplier(row.cashoutMultiplierCents),
    row.payout === null ? '—' : money(row.payout),
    money(row.exposure),
  ];
}

// --- A3 ---

export const FINISHED_ROUND_COLUMNS: readonly TableColumn[] = [
  { label: 'Manche' },
  { label: 'Fin' },
  { label: 'Point d’arrêt', numeric: true },
  { label: 'Marge, multiplicateur max.' },
  { label: 'Par opérateur : mises, gains, GGR', wrap: true },
  { label: 'Graine révélée' },
];

/** The first 10 and the last 8 characters of a long identifier or seed: enough to compare, short on screen (the full value in its title). */
export function shortHex(hex: string): string {
  return hex.length <= 20 ? hex : `${hex.slice(0, 10)}…${hex.slice(-8)}`;
}

/** "2,5 % · 1 000,00x" — margin in basis points (two decimals), maximum multiplier. */
export function drawParameters(round: Pick<FinishedRound, 'houseEdgeBps' | 'maxMultiplierCents'>): string {
  const digits = String(round.houseEdgeBps).padStart(3, '0');
  return `marge ${digits.slice(0, -2)},${digits.slice(-2)}\u00A0% · max. ${formatMultiplier(round.maxMultiplierCents)}`;
}

export function perOperatorLines(round: FinishedRound): string[] {
  if (round.perOperator.length === 0) return ['Aucune mise dans votre portée'];
  return round.perOperator.map((entry) => {
    const money = (amount: number): string => formatMoney(amount, entry.currency);
    return `${entry.operatorId} : ${formatCount(entry.betCount)} ${entry.betCount > 1 ? 'mises' : 'mise'}, ${money(entry.turnover)} misés, ${money(entry.payouts)} gagnés, GGR ${money(entry.ggr)}`;
  });
}

export function roundOutcome(round: FinishedRound): { readonly text: string; readonly tone: CellTone } {
  if (round.voided) return { text: `Invalidée${round.voidReason === null ? '' : ` (${VOID_REASON_LABELS[round.voidReason]})`}`, tone: 'warn' };
  return { text: formatMultiplier(round.crashPointCents), tone: 'neutral' };
}

export function finishedRoundTime(round: FinishedRound, timeZone: string): string {
  return formatDateTime(round.endedAtMs, timeZone);
}

// --- A4 ---

export interface RoomStateView {
  readonly label: string;
  readonly tone: 'ok' | 'warn';
  /** What the button does now; a pause asked can be cancelled by a resume before the round ends. */
  readonly action: 'PAUSE' | 'RESUME';
  readonly actionLabel: string;
  readonly explanation: string;
}

export function roomStateView(state: RoomState): RoomStateView {
  switch (state) {
    case 'OPEN':
      return {
        label: ROOM_STATE_LABELS.OPEN,
        tone: 'ok',
        action: 'PAUSE',
        actionLabel: 'Mettre la salle en pause',
        explanation: 'Le moteur termine la manche en cours, puis n’en ouvre plus. Les joueurs de tous les opérateurs voient « jeu en pause ».',
      };
    case 'PAUSE_REQUESTED':
      return {
        label: ROOM_STATE_LABELS.PAUSE_REQUESTED,
        tone: 'warn',
        action: 'RESUME',
        actionLabel: 'Annuler la pause',
        explanation: 'La manche en cours va à son terme, puis la salle sera en pause. Reprendre maintenant annule la pause.',
      };
    case 'PAUSED':
      return {
        label: ROOM_STATE_LABELS.PAUSED,
        tone: 'warn',
        action: 'RESUME',
        actionLabel: 'Reprendre le jeu',
        explanation: 'Aucune manche ne s’ouvre. Reprendre : le moteur ouvre aussitôt la manche suivante.',
      };
  }
}

/** The confirmation sentence of a pause or a resume (one sentence, BACKOFFICE.md §5). */
export function roomActionSentence(action: RoomStateView['action'], roomId: string): string {
  return action === 'PAUSE'
    ? `La salle ${roomId} se mettra en pause à la fin de la manche en cours : aucune nouvelle manche ne s’ouvrira, pour tous les opérateurs.`
    : `La salle ${roomId} reprend : la manche suivante s’ouvre aussitôt (ou la pause demandée est annulée).`;
}

export function operatorActionSentence(suspended: boolean, name: string): string {
  return suspended
    ? `Les joueurs de ${name} pourront de nouveau miser dès la prochaine manche.`
    : `Les nouvelles mises des joueurs de ${name} seront refusées (« jeu suspendu ») ; les mises déjà acceptées vont au bout de la manche. Les autres opérateurs ne sont pas touchés.`;
}
