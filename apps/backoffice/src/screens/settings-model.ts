import { ROOM_GAME_CONFIG_KEYS, OPERATOR_RANGED_GAME_CONFIG_KEYS, OPERATOR_MONEY_GAME_CONFIG_KEYS, isNoticeBoundGameConfigKey } from '@shivala/protocol';
import type { GameConfigKey, OperatorAllowedRanges, OperatorCurrency } from '@shivala/protocol';
import { changeRequestAction, earliestSettingEffectiveAtMs, mayApprove } from '@shivala/protocol/backoffice';
import type { ActionTarget, ChangeRequest, ChangeRequestPayload } from '@shivala/protocol/backoffice';

import type { ResponseOf } from '../api/client.js';
import { formatBps, formatCount, formatMoney, parseAmountInput } from '../format/money.js';
import { formatDateTime } from '../format/time.js';
import { CURRENCY_NAMES, ROLE_LABELS } from '../i18n/labels.js';
import type { Me } from '../state/session.js';
import type { CellTone } from '../ui/table.js';
import { formatMultiplier } from './dashboard-model.js';
import { OPERATOR_STATUS_LABELS } from './operators-model.js';

/**
 * Module B (J6-I3): settings in force, proposals, the queue of requests at two people, their
 * history. Pure functions: labels and formats of the sixteen keys, the checks made before a
 * proposal is sent, one French sentence per request, who may approve what.
 */
export type SettingsView = ResponseOf<'operatorSettings'>;

export const SETTING_LABELS: Readonly<Record<GameConfigKey, string>> = {
  bettingDurationMs: 'Durée des mises',
  crashedDurationMs: 'Pause après l’arrêt',
  growthRatePerMs: 'Vitesse de la courbe (k par ms)',
  houseEdgeBps: 'Marge de la maison',
  slotsPerPlayer: 'Mises par joueur et par manche',
  syncIntervalMs: 'Battement de synchronisation',
  betIntakeGuardMs: 'Garde de fin des mises',
  engineFailoverMaxMs: 'Délai maximal de reprise du moteur',
  maxMultiplierCents: 'Multiplicateur maximal',
  currency: 'Devise',
  creditAlertAfterMs: 'Alerte de crédit en attente après',
  minBet: 'Mise minimale',
  maxBet: 'Mise maximale',
  maxPayoutPerBet: 'Gain maximal par mise',
  maxRoundExposure: 'Exposition maximale d’une manche',
  requestsPerSecondLimit: 'Demandes par seconde et par joueur',
};

type KeyKind = 'MONEY' | 'MS' | 'BPS' | 'MULTIPLIER' | 'RATE' | 'COUNT' | 'CURRENCY';

export function keyKind(key: GameConfigKey): KeyKind {
  if ((OPERATOR_MONEY_GAME_CONFIG_KEYS as readonly string[]).includes(key)) return 'MONEY';
  if (key.endsWith('Ms')) return 'MS';
  if (key === 'houseEdgeBps') return 'BPS';
  if (key === 'maxMultiplierCents') return 'MULTIPLIER';
  if (key === 'growthRatePerMs') return 'RATE';
  if (key === 'currency') return 'CURRENCY';
  return 'COUNT';
}

/** What the input of a key expects, said under the field. */
export function inputHint(key: GameConfigKey, currency: OperatorCurrency | null): string {
  switch (keyKind(key)) {
    case 'MONEY':
      return currency === 'XOF' ? 'En francs CFA, sans centimes.' : `En ${currency === null ? 'unités' : CURRENCY_NAMES[currency]}, deux décimales au plus.`;
    case 'MS':
      return 'En millisecondes, nombre entier.';
    case 'BPS':
      return 'En pour cent, deux décimales au plus (3 = 3 %).';
    case 'MULTIPLIER':
      return 'Multiplicateur, deux décimales au plus (1000 = 1 000,00x).';
    case 'RATE':
      return 'Nombre décimal strictement positif.';
    case 'COUNT':
      return key === 'slotsPerPlayer' ? '1 ou 2.' : 'Nombre entier.';
    case 'CURRENCY':
      return 'Fixée à la création de l’opérateur.';
  }
}

export function formatSettingValue(key: GameConfigKey, value: number | string, currency: OperatorCurrency | null): string {
  if (typeof value === 'string') return key === 'currency' && (value === 'XOF' || value === 'EUR' || value === 'USD') ? CURRENCY_NAMES[value] : value;
  switch (keyKind(key)) {
    case 'MONEY':
      return currency === null ? formatCount(value) : formatMoney(value, currency);
    case 'MS':
      return `${formatCount(value)}\u00A0ms`;
    case 'BPS':
      return formatBps(value);
    case 'MULTIPLIER':
      return formatMultiplier(value);
    case 'RATE':
      return String(value).replace('.', ',');
    default:
      return formatCount(value);
  }
}

/** Exact text -> integer with `decimals` decimals ("2,5" with 2 -> 250). Never a float. */
export function parseFixed(text: string, decimals: number): number | null {
  const match = /^(\d{1,15})(?:[.,](\d+))?$/.exec(text.trim().replace(/[\s\u00A0\u202F]/g, ''));
  if (match === null) return null;
  const fraction = match[2] ?? '';
  if (fraction.length > decimals) return null;
  const value = BigInt(match[1] ?? '0') * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0');
  return value > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(value);
}

/** A typed value of `key` -> the value of the contract, or the reason it is refused (before sending). */
export function parseSettingInput(key: GameConfigKey, text: string, currency: OperatorCurrency | null): { ok: true; value: number } | { ok: false; error: string } {
  const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });
  switch (keyKind(key)) {
    case 'MONEY': {
      if (currency === null) return refuse('Devise de l’opérateur inconnue.');
      const parsed = parseAmountInput(text, currency);
      return parsed.ok ? parsed : refuse(parsed.error);
    }
    case 'BPS': {
      const value = parseFixed(text, 2);
      return value === null || value > 10_000 ? refuse('Un pourcentage entre 0 et 100, deux décimales au plus.') : { ok: true, value };
    }
    case 'MULTIPLIER': {
      const value = parseFixed(text, 2);
      return value === null || value < 100 ? refuse('Un multiplicateur d’au moins 1,00, deux décimales au plus.') : { ok: true, value };
    }
    case 'RATE': {
      const value = Number(text.trim().replace(',', '.'));
      return /^\d+([.,]\d+)?$/.test(text.trim()) && Number.isFinite(value) && value > 0 ? { ok: true, value } : refuse('Un nombre décimal strictement positif.');
    }
    case 'CURRENCY':
      return refuse('La devise d’un opérateur ne change jamais.');
    default: {
      const value = parseFixed(text, 0);
      if (value === null) return refuse('Un nombre entier.');
      if (key === 'slotsPerPlayer' && value !== 1 && value !== 2) return refuse('1 ou 2.');
      return { ok: true, value };
    }
  }
}

/** Current values of an operator's keys, read from the settings in force. */
export function currentValues(view: SettingsView): Partial<Record<GameConfigKey, number | string>> {
  return Object.fromEntries(view.values.map((row) => [row.entry.key, row.entry.value]));
}

/**
 * Checks made before a change of one operator key is sent (the API checks them again):
 * within the allowed range of the operator, and `minBet <= maxBet <= maxPayoutPerBet` with the
 * values in force. `null` when the proposal may go.
 */
export function proposalError(key: GameConfigKey, value: number, current: Partial<Record<GameConfigKey, number | string>>, ranges: OperatorAllowedRanges | null, currency: OperatorCurrency | null): string | null {
  if (ranges !== null && (OPERATOR_RANGED_GAME_CONFIG_KEYS as readonly string[]).includes(key)) {
    const range = ranges[key as keyof OperatorAllowedRanges];
    if (value < range.min || value > range.max) return `Hors de la plage autorisée par le contrat : de ${formatSettingValue(key, range.min, currency)} à ${formatSettingValue(key, range.max, currency)}.`;
  }
  const next = { ...current, [key]: value };
  const [min, max, payout] = [next.minBet, next.maxBet, next.maxPayoutPerBet];
  if (typeof min === 'number' && typeof max === 'number' && typeof payout === 'number' && (min > max || max > payout)) {
    return 'Limites incohérentes : il faut mise minimale ≤ mise maximale ≤ gain maximal par mise.';
  }
  return null;
}

/** The earliest entry into force, said before the approval (30 days for the draw of the room, 24 h for a bound key, else at once). */
export function earliestEffectSentence(scopeKind: 'ROOM' | 'OPERATOR', key: GameConfigKey): string {
  const scope = scopeKind === 'ROOM' ? ({ kind: 'ROOM', roomId: 'main' } as const) : ({ kind: 'OPERATOR', operatorId: 'x' } as const);
  const delay = earliestSettingEffectiveAtMs(scope, [key], 0);
  if (delay >= 30 * 24 * 3_600_000) return 'Entrée en vigueur au plus tôt 30 jours après la validation (préavis dû aux opérateurs de la salle, et annonce publique aux joueurs).';
  if (delay > 0 || isNoticeBoundGameConfigKey(key)) return 'Entrée en vigueur au plus tôt 24 heures après la validation : la validation vaut annonce publique aux joueurs.';
  return 'Entrée en vigueur à la manche qui suit la validation.';
}

/** Keys a person may propose for a scope (never the currency of an operator). */
export function proposableKeys(scopeKind: 'ROOM' | 'OPERATOR'): readonly GameConfigKey[] {
  return scopeKind === 'ROOM' ? ROOM_GAME_CONFIG_KEYS : OPERATOR_RANGED_GAME_CONFIG_KEYS;
}

// --- Requests at two people ---

export const CHANGE_STATE_LABELS: Readonly<Record<ChangeRequest['state'], { readonly label: string; readonly tone: CellTone }>> = {
  PROPOSED: { label: 'À valider', tone: 'warn' },
  APPROVED: { label: 'Validée', tone: 'ok' },
  REJECTED: { label: 'Refusée', tone: 'danger' },
  WITHDRAWN: { label: 'Retirée', tone: 'neutral' },
  EXPIRED: { label: 'Expirée', tone: 'neutral' },
};

export interface DescribeContext {
  readonly operatorName: (operatorId: string) => string;
  readonly currencyOf: (operatorId: string) => OperatorCurrency | null;
  /** Values in force, to write « de … à … » ; absent: « passe à … ». */
  readonly current?: (operatorId: string, key: GameConfigKey) => number | string | undefined;
}

const RANGE_KEYS_LABELS = OPERATOR_RANGED_GAME_CONFIG_KEYS.map((key) => [key, SETTING_LABELS[key]] as const);

/** One French sentence (or a few) per request: what will change if it is approved. */
export function describeChange(payload: ChangeRequestPayload, context: DescribeContext): string[] {
  switch (payload.kind) {
    case 'SETTING': {
      const where = payload.scope.kind === 'ROOM' ? `la salle ${payload.scope.roomId}` : context.operatorName(payload.scope.operatorId);
      const currency = payload.scope.kind === 'OPERATOR' ? context.currencyOf(payload.scope.operatorId) : null;
      const lines = payload.entries.map((entry) => {
        const before = payload.scope.kind === 'OPERATOR' ? context.current?.(payload.scope.operatorId, entry.key) : undefined;
        const after = formatSettingValue(entry.key, entry.value, currency);
        return before === undefined ? `${SETTING_LABELS[entry.key]} de ${where} : passe à ${after}.` : `${SETTING_LABELS[entry.key]} de ${where} : de ${formatSettingValue(entry.key, before, currency)} à ${after}.`;
      });
      if (payload.requestedEffectiveAtMs !== null) lines.push(`Entrée en vigueur demandée : ${formatDateTime(payload.requestedEffectiveAtMs)} (heure d’Abidjan).`);
      return lines;
    }
    case 'ALLOWED_RANGES': {
      const currency = context.currencyOf(payload.operatorId);
      return [
        `Plages autorisées de ${context.operatorName(payload.operatorId)} :`,
        ...RANGE_KEYS_LABELS.map(([key, label]) => `${label} : de ${formatSettingValue(key, payload.ranges[key].min, currency)} à ${formatSettingValue(key, payload.ranges[key].max, currency)}.`),
      ];
    }
    case 'PLAYER_UNBLOCK':
      return [`Débloquer au jeu le joueur ${payload.player.playerId} de ${context.operatorName(payload.player.operatorId)}.`];
    case 'FX_RATE':
      return [`Taux de consolidation ${payload.from} → ${payload.to} : 1 ${payload.from} = ${payload.rate.replace('.', ',')} ${payload.to}, à partir du ${payload.effectiveDate} (indicatif, jamais pour un mouvement d’argent).`];
    case 'PLATFORM_FEE':
      return [`Part de la plateforme pour ${context.operatorName(payload.operatorId)} : ${formatBps(payload.feeRateBps)} du GGR positif, à partir du mois ${payload.fromMonth}.`];
    case 'OPERATOR_CREATION':
      return [
        `Créer l’opérateur ${payload.name} (${payload.operatorId}), ${payload.legalEntity}, pays ${payload.country}.`,
        `Devise : ${CURRENCY_NAMES[payload.currency]}, fixée pour toujours ; journée comptable : ${payload.timeZone} ; salle ${payload.roomId} ; part de la plateforme ${formatBps(payload.feeRateBps)}.`,
      ];
    case 'OPERATOR_STATUS':
      return [`Statut de ${context.operatorName(payload.operatorId)} : ${OPERATOR_STATUS_LABELS[payload.status]}.`];
    case 'OPERATOR_WALLET':
      return [`Portefeuille de ${context.operatorName(payload.operatorId)} (${payload.environment === 'TEST' ? 'recette' : 'production'}) : ${payload.baseUrl}.`];
    case 'KEY_ROTATION':
      return [`Nouvelle clé du portefeuille de ${context.operatorName(payload.operatorId)} (${payload.environment === 'TEST' ? 'recette' : 'production'}).`];
    case 'ROLE_ASSIGNMENT':
      return [`Donner le rôle ${ROLE_LABELS[payload.assignment.role]} (${payload.assignment.scope.kind === 'PLATFORM' ? 'plateforme' : payload.assignment.scope.operatorId}) à l’utilisateur ${payload.userId}.`];
    case 'ROLE_REMOVAL':
      return [`Retirer le rôle ${ROLE_LABELS[payload.role]} à l’utilisateur ${payload.userId}.`];
    case 'SECOND_FACTOR_RESET':
      return [`Réinitialiser le second facteur de l’utilisateur ${payload.userId} (il devra l’enrôler de nouveau).`];
  }
}

/** The operator (or room, or platform) a request is about: where the right to decide is checked. */
export function changeTarget(payload: ChangeRequestPayload, me: Me): ActionTarget {
  switch (payload.kind) {
    case 'SETTING':
      return payload.scope.kind === 'ROOM' ? { kind: 'ROOM', roomId: payload.scope.roomId } : { kind: 'OPERATOR', operatorId: payload.scope.operatorId };
    case 'PLAYER_UNBLOCK':
      return { kind: 'OPERATOR', operatorId: payload.player.operatorId };
    case 'FX_RATE':
    case 'OPERATOR_CREATION':
      return { kind: 'PLATFORM' };
    case 'ROLE_ASSIGNMENT':
      return payload.assignment.scope.kind === 'PLATFORM' ? { kind: 'PLATFORM' } : { kind: 'OPERATOR', operatorId: payload.assignment.scope.operatorId };
    case 'ROLE_REMOVAL':
    case 'SECOND_FACTOR_RESET':
      return me.user.belongsTo.kind === 'PLATFORM' ? { kind: 'PLATFORM' } : { kind: 'OPERATOR', operatorId: me.user.belongsTo.operatorId };
    default:
      return { kind: 'OPERATOR', operatorId: payload.operatorId };
  }
}

export type RequestButtons = { readonly approve: boolean; readonly reject: boolean; readonly withdraw: boolean; readonly own: boolean };

/**
 * The buttons of a request: the author sees « retirer », never « valider » (D-108; the API
 * refuses anyway: `422 OWN_REQUEST`); another person sees « valider » and « refuser » when the
 * contract lets them approve it.
 */
export function requestButtons(request: ChangeRequest, me: Me): RequestButtons {
  const own = request.proposedBy === me.user.userId;
  if (request.state !== 'PROPOSED') return { approve: false, reject: false, withdraw: false, own };
  const may = !own && mayApprove({ userId: me.user.userId, assignments: me.user.roles }, request.proposedBy, changeRequestAction(request.payload), changeTarget(request.payload, me));
  return { approve: may, reject: may, withdraw: own, own };
}

/** What the database recorded for an approved setting (announcement, entry into force). */
export function effectSentence(request: ChangeRequest, timeZone: string): string | null {
  if (request.effectiveAtMs === null) return null;
  const announced = request.announcedAtMs === null ? '' : `annoncé le ${formatDateTime(request.announcedAtMs, timeZone)}, `;
  return `${announced}en vigueur le ${formatDateTime(request.effectiveAtMs, timeZone)}`;
}

/** Ranges typed in major units (money) or integers -> the ranges of the contract, or the first error. */
export function parseRanges(values: Readonly<Record<string, string>>, currency: OperatorCurrency | null): { ok: true; ranges: OperatorAllowedRanges } | { ok: false; error: string } {
  const ranges: Record<string, { min: number; max: number }> = {};
  for (const key of OPERATOR_RANGED_GAME_CONFIG_KEYS) {
    const bounds: number[] = [];
    for (const side of ['min', 'max'] as const) {
      const parsed = parseSettingInput(key, values[`${key}.${side}`] ?? '', currency);
      if (!parsed.ok) return { ok: false, error: `${SETTING_LABELS[key]} (${side === 'min' ? 'minimum' : 'maximum'}) : ${parsed.error}` };
      bounds.push(parsed.value);
    }
    const [min = 0, max = 0] = bounds;
    if (min < 1 || min > max) return { ok: false, error: `${SETTING_LABELS[key]} : le minimum doit être au moins 1 et ne pas dépasser le maximum.` };
    ranges[key] = { min, max };
  }
  return { ok: true, ranges: ranges as unknown as OperatorAllowedRanges };
}

/** The text of a value in an input (major units for money, percent for basis points). */
export function inputText(key: GameConfigKey, value: number, currency: OperatorCurrency | null): string {
  switch (keyKind(key)) {
    case 'MONEY':
      return currency === null ? String(value) : formatMoney(value, currency).replace(/\u00A0(F\u00A0CFA|€|\$)$/, '').replace(/[\u202F]/g, ' ');
    case 'BPS':
    case 'MULTIPLIER': {
      const digits = String(value).padStart(3, '0');
      return `${digits.slice(0, -2)},${digits.slice(-2)}`;
    }
    default:
      return String(value);
  }
}
