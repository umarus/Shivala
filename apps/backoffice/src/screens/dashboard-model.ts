import type { ResponseOf } from '../api/client.js';
import { formatCount, formatMoney } from '../format/money.js';

/**
 * What the dashboard (A1, frame of J6-I1) writes, computed from the answer of `GET /bo/v1/live`
 * only: no figure is invented, none is added across currencies (D-115), each amount is written
 * in the currency of its operator. Pure, so that it is tested without a browser.
 */
export type LiveDashboard = ResponseOf<'live'>;
type LiveOperator = LiveDashboard['operators'][number];

export type Tone = 'ok' | 'warn' | 'danger' | 'neutral';

export interface Figure {
  readonly label: string;
  readonly value: string;
  readonly tone: Tone;
  /** Shown under the value (provisional, worst case explained…). */
  readonly note?: string;
}

export interface OperatorCard {
  readonly operatorId: string;
  readonly title: string;
  readonly currency: string;
  readonly playState: { readonly label: string; readonly tone: Tone; readonly detail: string | null };
  /** Exposure of the round over the cap, in basis points rounded down; `null` when the cap is 0. */
  readonly exposureShareBps: number | null;
  readonly exposureText: string;
  readonly figures: readonly Figure[];
  readonly idle: boolean;
}

export interface DashboardModel {
  readonly room: { readonly label: string; readonly tone: Tone };
  readonly round: { readonly id: string; readonly state: string; readonly multiplier: string } | null;
  readonly connectedTotal: string | null;
  readonly cards: readonly OperatorCard[];
  /** Nothing to show for the scope: no operator in it. */
  readonly noOperator: boolean;
}

const ROOM_STATES = {
  OPEN: { label: 'Salle ouverte', tone: 'ok' },
  PAUSE_REQUESTED: { label: 'Pause demandée : fin de la manche en cours', tone: 'warn' },
  PAUSED: { label: 'Salle en pause', tone: 'warn' },
} as const satisfies Record<LiveDashboard['roomPlayState'], { label: string; tone: Tone }>;

const ROUND_STATES = {
  BETTING: 'Mises ouvertes',
  RUNNING: 'Course en cours',
  CRASHED: 'Arrêtée',
  SETTLED: 'Réglée',
} as const satisfies Record<NonNullable<LiveDashboard['round']>['state'], string>;

/** Exposure over cap in basis points, rounded down, exactly (BigInt: no overflow, no float). */
export function exposureShareBps(exposure: number, cap: number): number | null {
  if (cap <= 0) return null;
  return Number((BigInt(exposure) * 10_000n) / BigInt(cap));
}

/** 132 -> "1,32x". */
export function formatMultiplier(cents: number): string {
  const digits = String(cents).padStart(3, '0');
  return `${digits.slice(0, -2)},${digits.slice(-2)}x`;
}

function toneOfResult(amount: number): Tone {
  if (amount > 0) return 'ok';
  if (amount < 0) return 'danger';
  return 'neutral';
}

function card(entry: LiveOperator, names: ReadonlyMap<string, string>): OperatorCard {
  const money = (amount: number): string => formatMoney(amount, entry.currency);
  const share = exposureShareBps(entry.exposure, entry.exposureCap);
  const suspended = entry.playState.state === 'SUSPENDED';
  const refused = entry.refusedCreditsDue + entry.refusedCreditsOverdue;
  return {
    operatorId: entry.operatorId,
    title: names.get(entry.operatorId) ?? entry.operatorId,
    currency: entry.currency,
    playState: suspended
      ? { label: 'Jeu suspendu', tone: 'danger', detail: entry.playState.reason }
      : { label: 'Jeu actif', tone: 'ok', detail: null },
    exposureShareBps: share,
    exposureText: `${money(entry.exposure)} sur ${money(entry.exposureCap)}`,
    figures: [
      { label: 'Joueurs connectés', value: formatCount(entry.connectedPlayers), tone: 'neutral' },
      { label: 'Mises de la manche', value: money(entry.staked), tone: 'neutral', note: `${formatCount(entry.betCount)} ${entry.betCount > 1 ? 'mises' : 'mise'}` },
      { label: 'Résultat de la manche', value: money(entry.currentResult), tone: toneOfResult(entry.currentResult), note: 'si elle s’arrêtait maintenant' },
      { label: 'Pire cas de la manche', value: money(entry.worstCaseResult), tone: toneOfResult(entry.worstCaseResult), note: 'si toutes les mises actives gagnaient le maximum' },
      { label: 'GGR du jour', value: money(entry.dayGgrProvisional), tone: toneOfResult(entry.dayGgrProvisional), note: 'provisoire' },
      {
        label: 'Gains à verser',
        value: formatCount(refused),
        tone: entry.refusedCreditsOverdue > 0 ? 'danger' : refused > 0 ? 'warn' : 'neutral',
        note: entry.refusedCreditsOverdue > 0 ? `dont ${formatCount(entry.refusedCreditsOverdue)} en retard` : 'crédits refusés (D-066)',
      },
      { label: 'Portefeuille (p95)', value: entry.walletLatencyP95Ms === null ? '—' : `${formatCount(entry.walletLatencyP95Ms)}\u00A0ms`, tone: 'neutral' },
    ],
    idle: entry.betCount === 0 && entry.connectedPlayers === 0,
  };
}

export function dashboardModel(live: LiveDashboard, names: ReadonlyMap<string, string>): DashboardModel {
  return {
    room: ROOM_STATES[live.roomPlayState],
    round:
      live.round === null
        ? null
        : { id: live.round.roundId, state: ROUND_STATES[live.round.state], multiplier: live.round.multiplierCents === null ? '—' : formatMultiplier(live.round.multiplierCents) },
    connectedTotal: live.connectedPlayersTotal === null ? null : formatCount(live.connectedPlayersTotal),
    cards: live.operators.map((entry) => card(entry, names)),
    noOperator: live.operators.length === 0,
  };
}
