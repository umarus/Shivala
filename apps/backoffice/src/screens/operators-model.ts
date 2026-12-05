import type { ResponseOf } from '../api/client.js';
import { formatBps } from '../format/money.js';
import { formatDateTime } from '../format/time.js';
import { CURRENCY_NAMES } from '../i18n/labels.js';
import type { Tone } from './dashboard-model.js';

/**
 * Rows of the list of operators (E1), first paginated table of the application (J6-I1). From
 * the answer of `GET /bo/v1/operators` only (already limited to the user's scope by the API).
 */
export type OperatorSheet = ResponseOf<'operators'>['items'][number];

export const OPERATOR_STATUS_LABELS = {
  DRAFT: 'Brouillon',
  TEST: 'Recette',
  LIVE: 'Production',
  CLOSED: 'Fermé',
} as const satisfies Record<OperatorSheet['status'], string>;

export interface Column {
  readonly key: string;
  readonly label: string;
  readonly numeric: boolean;
}

export interface Cell {
  readonly text: string;
  readonly tone?: Tone;
}

export const OPERATOR_COLUMNS: readonly Column[] = [
  { key: 'name', label: 'Opérateur', numeric: false },
  { key: 'currency', label: 'Devise', numeric: false },
  { key: 'country', label: 'Pays', numeric: false },
  { key: 'timeZone', label: 'Journée comptable', numeric: false },
  { key: 'status', label: 'Statut', numeric: false },
  { key: 'playState', label: 'État du jeu', numeric: false },
  { key: 'fee', label: 'Part plateforme', numeric: true },
  { key: 'created', label: 'Créé le', numeric: true },
];

export function operatorRow(sheet: OperatorSheet): Record<string, Cell> {
  return {
    name: { text: `${sheet.name} — ${sheet.operatorId}` },
    currency: { text: CURRENCY_NAMES[sheet.currency] },
    country: { text: sheet.country },
    timeZone: { text: sheet.timeZone },
    status: { text: OPERATOR_STATUS_LABELS[sheet.status], tone: sheet.status === 'LIVE' ? 'ok' : sheet.status === 'CLOSED' ? 'neutral' : 'warn' },
    playState: sheet.playState.state === 'SUSPENDED' ? { text: 'Suspendu', tone: 'danger' } : { text: 'Actif', tone: 'ok' },
    fee: { text: sheet.feeRateBps === null ? '—' : formatBps(sheet.feeRateBps) },
    created: { text: formatDateTime(sheet.createdAtMs, sheet.timeZone) },
  };
}
