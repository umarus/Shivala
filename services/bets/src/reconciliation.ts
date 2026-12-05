import { parseTxId } from '@shivala/protocol';
import type { OperatorCurrency, ReservedMultiOperatorAlertCode, WalletTxType } from '@shivala/protocol';
import type { WalletStatement, WalletStatementMovement } from '@shivala/wallet-connector';

import type { BetsAlert, LogContext } from './ports.js';

/**
 * J3-M2 — DAILY RECONCILIATION of `wallet_tx` against the statement of the wallet (SPEC §9,
 * WALLET-API.md §9), ONE OPERATOR at a time, in its currency (D-104, D-114). Pure: the
 * database reading and the settlement of the watch list are in `reconciliation-store.ts`.
 *
 * Order (D-057): the WATCH LIST first — the debits cancelled while their outcome was never
 * known (`UNRESOLVED`, any day) —, then the movements of the day, then the refused credits
 * (D-066). What it finds:
 *
 * - `LATE_DEBIT_APPLIED` (D-057, EC-21): a debit of the watch list the wallet applied and never
 *   gave back — a stake taken without a bet. Alert `LATE_DEBIT_REPORTED`, bet, player, amount;
 *   the debit stays on the watch list (W-6: the game repairs nothing, RUNBOOK procedure).
 * - `REFUSED_DEBIT_APPLIED` (D-076): a debit REFUSED on our side that the wallet applied and
 *   never gave back. Money owed to the player; alert `LATE_DEBIT_REPORTED`.
 * - `SAFETY_ROLLBACK_REFUNDED` (D-081): a debit REFUSED on our side that the wallet applied, and
 *   that the safety rollback really gave back. No money owed; listed apart: the wallet
 *   answered a refusal for a movement it made.
 * - `MISSING_AT_WALLET`: a movement that succeeded on our side and is not in the statement
 *   (a rollback that the wallet answered `OK` without movement is not missing when the wallet
 *   has no debit for the bet either, D-051).
 * - `MISSING_AT_GAME`: a movement of the statement that the game does not know.
 * - `MOVEMENT_MISMATCH`: the same `txId` with another type, player, amount or currency.
 * - `DUPLICATE_AT_WALLET`: one `txId` applied more than once by the wallet.
 * - `APPLIED_THOUGH_NOT_SUCCEEDED`: a credit or a rollback the wallet applied while our row
 *   says it was refused, or that a rollback was not applicable.
 * - `CREDIT_NOT_COMPLETED`, `ROLLBACK_NOT_COMPLETED`, `DEBIT_NOT_COMPLETED`: a movement still
 *   `PENDING` (the credits not delivered of the plan), with what the wallet says of it.
 * - `MANUAL_PAYOUT_NOT_FOUND` (D-066): a refused gain recorded "paid" whose payment reference
 *   is not in the statement.
 *
 * Every discrepancy that is not a late debit (`LATE_DEBIT_APPLIED`, `REFUSED_DEBIT_APPLIED`:
 * `LATE_DEBIT_REPORTED`) nor `SAFETY_ROLLBACK_REFUNDED` (listed, not alerted, D-081) raises
 * `RECONCILIATION_DISCREPANCY` (D-128), one per line: operator, kind, bet, player, `txId`,
 * amount and currency. The code is reserved in the contract until J6-A2 (D-119): the report
 * carries it beside the live alerts, the command writes it as every other alert.
 *
 * Any of these makes the report NOT CLEAN (the command exits non-zero). Settled from the watch
 * list: a debit the wallet never applied (`NOT_APPLICABLE`), or applied and gave back
 * (`SUCCEEDED`) — `settlements`, written by the store.
 */

export const RECONCILIATION_DISCREPANCY_KINDS = [
  'LATE_DEBIT_APPLIED',
  'REFUSED_DEBIT_APPLIED',
  'SAFETY_ROLLBACK_REFUNDED',
  'MISSING_AT_WALLET',
  'MISSING_AT_GAME',
  'MOVEMENT_MISMATCH',
  'DUPLICATE_AT_WALLET',
  'APPLIED_THOUGH_NOT_SUCCEEDED',
  'DEBIT_NOT_COMPLETED',
  'CREDIT_NOT_COMPLETED',
  'ROLLBACK_NOT_COMPLETED',
  'MANUAL_PAYOUT_NOT_FOUND',
] as const;
export type ReconciliationDiscrepancyKind = (typeof RECONCILIATION_DISCREPANCY_KINDS)[number];

/** The kinds that do not raise `RECONCILIATION_DISCREPANCY` (D-128): late debits have their own alert, a safety rollback that gave back is listed only. */
export const RECONCILIATION_KINDS_WITHOUT_DISCREPANCY_ALERT: readonly ReconciliationDiscrepancyKind[] = ['LATE_DEBIT_APPLIED', 'REFUSED_DEBIT_APPLIED', 'SAFETY_ROLLBACK_REFUNDED'];

/** An alert of the reconciliation: a live one (`OPERATIONAL_ALERTS`), or `RECONCILIATION_DISCREPANCY`, reserved until J6-A2 (D-119, D-128). */
export type ReconciliationAlert = BetsAlert | { readonly code: Extract<ReservedMultiOperatorAlertCode, 'RECONCILIATION_DISCREPANCY'>; readonly context: LogContext };

/** One `wallet_tx` row of the operator, with its bet. Amounts in minor units of `currency`. */
export interface GameMovement {
  readonly txId: string;
  readonly betId: string;
  readonly roundId: string;
  readonly playerId: string;
  readonly type: WalletTxType;
  readonly amount: number;
  readonly currency: OperatorCurrency;
  readonly status: 'PENDING' | 'SUCCEEDED' | 'REFUSED' | 'NOT_APPLICABLE' | 'UNRESOLVED';
  readonly walletCode: string | null;
  readonly createdAtMs: number;
}

/** A gain whose credit was refused (D-066), with its payment when one is recorded. */
export interface RefusedCreditEntry {
  readonly txId: string;
  readonly betId: string;
  readonly playerId: string;
  readonly amount: number;
  readonly currency: OperatorCurrency;
  readonly refusedAtMs: number;
  readonly payoutDueAtMs: number;
  readonly paidAtMs: number | null;
  readonly paymentReference: string | null;
}

export interface ReconciliationInput {
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  /** The accounting day of the operator, `[fromMs, toMs)` (BACKOFFICE.md §6.5); `null`: the watch list alone. */
  readonly day: { readonly label: string; readonly fromMs: number; readonly toMs: number } | null;
  /** Every row of the bets concerned: of the day, of the watch list, and those the statement names. */
  readonly movements: readonly GameMovement[];
  readonly refusedCredits: readonly RefusedCreditEntry[];
  readonly statement: WalletStatement;
  /** Instant of the reconciliation (database clock), for the overdue refused credits. */
  readonly asOfMs: number;
}

export interface ReconciliationDiscrepancy {
  readonly kind: ReconciliationDiscrepancyKind;
  readonly txId: string;
  readonly betId: string;
  readonly playerId: string;
  /** Amount concerned, minor units of the operator's currency. */
  readonly amount: number;
  readonly detail: string;
}

export interface WatchListSettlement {
  readonly txId: string;
  readonly betId: string;
  readonly playerId: string;
  readonly amount: number;
  /** `NOT_APPLICABLE`: the wallet never applied the debit; `SUCCEEDED`: it applied it and gave it back. */
  readonly to: 'NOT_APPLICABLE' | 'SUCCEEDED';
}

export interface RefusedCreditLine extends RefusedCreditEntry {
  readonly state: 'DUE' | 'OVERDUE' | 'PAID';
  /** For a paid gain: whether its reference is in the statement; `null` when the statement carries no manual payout. */
  readonly foundAtWallet: boolean | null;
}

export interface ReconciliationReport {
  readonly operatorId: string;
  readonly currency: OperatorCurrency;
  readonly day: ReconciliationInput['day'];
  readonly asOfMs: number;
  readonly counts: { readonly gameMovements: number; readonly walletMovements: number; readonly matched: number };
  readonly watchList: {
    readonly watched: number;
    readonly settled: readonly WatchListSettlement[];
    /** Still on the list: a late debit applied, or a period the statement does not cover. */
    readonly kept: readonly { readonly txId: string; readonly reason: 'LATE_DEBIT_APPLIED' | 'NOT_COVERED' }[];
  };
  readonly discrepancies: readonly ReconciliationDiscrepancy[];
  readonly refusedCredits: readonly RefusedCreditLine[];
  readonly alerts: readonly ReconciliationAlert[];
  /** No discrepancy: the command exits 0. */
  readonly clean: boolean;
}

/** Why a reconciliation cannot even start: the statement is not that of this operator. */
export class ReconciliationInputError extends Error {
  override readonly name = 'ReconciliationInputError';
}

interface BetSides {
  readonly game: Partial<Record<WalletTxType, GameMovement>>;
  readonly wallet: Partial<Record<WalletTxType, WalletStatementMovement[]>>;
}

const inPeriod = (instantMs: number, period: { readonly fromMs: number; readonly toMs: number }): boolean => instantMs >= period.fromMs && instantMs < period.toMs;

export function reconcile(input: ReconciliationInput): ReconciliationReport {
  const { statement } = input;
  if (statement.operatorId !== input.operatorId || statement.currency !== input.currency) {
    throw new ReconciliationInputError(`the statement is that of ${statement.operatorId} (${statement.currency}), not of ${input.operatorId} (${input.currency})`);
  }
  for (const movement of input.movements) {
    if (movement.currency !== input.currency) throw new ReconciliationInputError(`movement ${movement.txId} is not in ${input.currency}`);
  }

  const bets = new Map<string, BetSides>();
  const sides = (betId: string): BetSides => {
    let entry = bets.get(betId);
    if (entry === undefined) {
      entry = { game: {}, wallet: {} };
      bets.set(betId, entry);
    }
    return entry;
  };
  for (const movement of input.movements) sides(movement.betId).game[movement.type] = movement;

  const discrepancies: ReconciliationDiscrepancy[] = [];
  const alerts: ReconciliationAlert[] = [];
  const add = (kind: ReconciliationDiscrepancyKind, of: { readonly txId: string; readonly betId: string; readonly playerId: string; readonly amount: number }, detail: string): void => {
    discrepancies.push({ kind, txId: of.txId, betId: of.betId, playerId: of.playerId, amount: of.amount, detail });
  };

  // Wallet movements: those of the bets we know, wherever they fall in the statement; the
  // others only when they fall in the day (outside it they belong to another reconciliation).
  for (const movement of statement.movements) {
    const parsed = parseTxId(movement.txId);
    const betId = parsed?.betId ?? movement.txId;
    const known = bets.get(betId);
    if (known === undefined) {
      const ofTheDay = input.day === null ? false : inPeriod(movement.appliedAtMs, input.day);
      if (ofTheDay) {
        add('MISSING_AT_GAME', { txId: movement.txId, betId, playerId: movement.playerId, amount: movement.amount }, `${movement.type} applied by the wallet, unknown to the game`);
      }
      continue;
    }
    (known.wallet[movement.type] ??= []).push(movement);
  }

  let matched = 0;
  const settled: WatchListSettlement[] = [];
  const kept: { txId: string; reason: 'LATE_DEBIT_APPLIED' | 'NOT_COVERED' }[] = [];
  let watched = 0;
  const covers = (game: GameMovement): boolean => game.createdAtMs >= statement.fromMs && game.createdAtMs < statement.toMs;

  // The watch list first (D-057).
  const ordered = [...bets.entries()].sort(([, a], [, b]) => Number(b.game.DEBIT?.status === 'UNRESOLVED') - Number(a.game.DEBIT?.status === 'UNRESOLVED'));

  for (const [betId, { game, wallet }] of ordered) {
    // Same txId, same content; one application only.
    for (const type of ['DEBIT', 'CREDIT', 'ROLLBACK'] as const) {
      const ours = game[type];
      const theirs = wallet[type] ?? [];
      if (theirs.length > 1) {
        const first = theirs[0]!;
        add('DUPLICATE_AT_WALLET', { txId: first.txId, betId, playerId: first.playerId, amount: first.amount }, `${type} applied ${String(theirs.length)} times by the wallet`);
      }
      const first = theirs[0];
      if (first !== undefined && ours === undefined) {
        add('MISSING_AT_GAME', { txId: first.txId, betId, playerId: first.playerId, amount: first.amount }, `${type} applied by the wallet, unknown to the game`);
      }
      if (first !== undefined && ours !== undefined) {
        const differences = [
          first.playerId === ours.playerId ? null : `player ${first.playerId} at the wallet, ${ours.playerId} in the game`,
          first.amount === ours.amount ? null : `amount ${String(first.amount)} at the wallet, ${String(ours.amount)} in the game`,
          first.currency === ours.currency ? null : `currency ${first.currency} at the wallet, ${ours.currency} in the game`,
        ].filter((difference): difference is string => difference !== null);
        if (differences.length > 0) add('MOVEMENT_MISMATCH', ours, differences.join('; '));
      }
    }

    const debit = game.DEBIT;
    const walletDebit = wallet.DEBIT?.[0];
    const walletRollback = wallet.ROLLBACK?.[0];
    const netDebitAtWallet = walletDebit !== undefined && walletRollback === undefined;

    // --- debit ---
    if (debit !== undefined) {
      if (debit.status === 'UNRESOLVED') {
        watched += 1;
        if (netDebitAtWallet) {
          add('LATE_DEBIT_APPLIED', debit, `debit cancelled without a known outcome, applied by the wallet and never given back (round ${debit.roundId})`);
          alerts.push({ code: 'LATE_DEBIT_REPORTED', context: { operatorId: input.operatorId, betId, playerId: debit.playerId, roundId: debit.roundId, txId: debit.txId, amount: debit.amount, currency: debit.currency } });
          kept.push({ txId: debit.txId, reason: 'LATE_DEBIT_APPLIED' });
        } else if (walletDebit !== undefined) {
          settled.push({ txId: debit.txId, betId, playerId: debit.playerId, amount: debit.amount, to: 'SUCCEEDED' });
        } else if (covers(debit)) {
          settled.push({ txId: debit.txId, betId, playerId: debit.playerId, amount: debit.amount, to: 'NOT_APPLICABLE' });
        } else {
          kept.push({ txId: debit.txId, reason: 'NOT_COVERED' });
        }
      } else if (debit.status === 'REFUSED' && walletDebit !== undefined) {
        if (netDebitAtWallet) {
          add('REFUSED_DEBIT_APPLIED', debit, `debit refused on our side (${debit.walletCode ?? 'no code'}), applied by the wallet and never given back: owed to the player`);
          alerts.push({ code: 'LATE_DEBIT_REPORTED', context: { operatorId: input.operatorId, betId, playerId: debit.playerId, roundId: debit.roundId, txId: debit.txId, amount: debit.amount, currency: debit.currency, cause: 'REFUSED_DEBIT_APPLIED' } });
        } else {
          add('SAFETY_ROLLBACK_REFUNDED', debit, `debit refused on our side (${debit.walletCode ?? 'no code'}) but applied by the wallet; the safety rollback gave it back (D-081)`);
        }
      } else if (debit.status === 'SUCCEEDED') {
        if (walletDebit !== undefined) matched += 1;
        else if (covers(debit)) add('MISSING_AT_WALLET', debit, 'debit confirmed by the wallet, absent from its statement');
      } else if (debit.status === 'PENDING') {
        add('DEBIT_NOT_COMPLETED', debit, walletDebit === undefined ? 'debit still without a final answer' : 'debit still without a final answer; applied by the wallet');
      } else if (walletDebit !== undefined) {
        add('APPLIED_THOUGH_NOT_SUCCEEDED', debit, `debit ${debit.status} on our side, applied by the wallet`);
      }
    }

    // --- rollback ---
    const rollback = game.ROLLBACK;
    if (rollback !== undefined) {
      if (rollback.status === 'SUCCEEDED') {
        if (walletRollback !== undefined) matched += 1;
        else if (walletDebit !== undefined && debit?.status === 'SUCCEEDED') {
          add('MISSING_AT_WALLET', rollback, 'rollback confirmed by the wallet, absent from its statement: the debit was never given back');
        }
        // Otherwise: OK without movement for a debit the wallet never applied (D-051), or the
        // net debit already named above.
      } else if (rollback.status === 'PENDING') {
        add('ROLLBACK_NOT_COMPLETED', rollback, walletRollback === undefined ? 'rollback still without a final answer' : 'rollback still without a final answer; applied by the wallet');
      } else if (walletRollback !== undefined) {
        add('APPLIED_THOUGH_NOT_SUCCEEDED', rollback, `rollback ${rollback.status} on our side, applied by the wallet`);
      }
    }

    // --- credit ---
    const credit = game.CREDIT;
    const walletCredit = wallet.CREDIT?.[0];
    if (credit !== undefined) {
      if (credit.status === 'SUCCEEDED') {
        if (walletCredit !== undefined) matched += 1;
        else if (covers(credit)) add('MISSING_AT_WALLET', credit, 'credit confirmed by the wallet, absent from its statement: the gain was not paid');
      } else if (credit.status === 'PENDING') {
        add('CREDIT_NOT_COMPLETED', credit, walletCredit === undefined ? 'gain not delivered yet' : 'gain applied by the wallet, its answer never received');
      } else if (walletCredit !== undefined) {
        add('APPLIED_THOUGH_NOT_SUCCEEDED', credit, `credit ${credit.status} on our side, applied by the wallet: a manual payment would pay it twice`);
      }
    }
  }

  // --- refused credits (D-066) ---
  const references = statement.manualPayouts === null ? null : new Set(statement.manualPayouts.map((payout) => payout.reference));
  const refusedCredits: RefusedCreditLine[] = input.refusedCredits.map((entry) => {
    const paid = entry.paidAtMs !== null;
    const foundAtWallet = !paid || references === null ? null : references.has(entry.paymentReference ?? '');
    if (foundAtWallet === false) {
      add('MANUAL_PAYOUT_NOT_FOUND', entry, `gain recorded paid (reference ${entry.paymentReference ?? '?'}), payment absent from the statement`);
    }
    return { ...entry, state: paid ? 'PAID' : input.asOfMs > entry.payoutDueAtMs ? 'OVERDUE' : 'DUE', foundAtWallet };
  });
  for (const line of refusedCredits) {
    if (line.state === 'OVERDUE') {
      alerts.push({ code: 'REFUSED_CREDIT_PAYOUT_OVERDUE', context: { operatorId: input.operatorId, betId: line.betId, playerId: line.playerId, txId: line.txId, amount: line.amount, currency: line.currency } });
    }
  }

  const order = (kind: ReconciliationDiscrepancyKind): number => RECONCILIATION_DISCREPANCY_KINDS.indexOf(kind);
  discrepancies.sort((a, b) => order(a.kind) - order(b.kind) || a.txId.localeCompare(b.txId));
  for (const discrepancy of discrepancies) {
    if (RECONCILIATION_KINDS_WITHOUT_DISCREPANCY_ALERT.includes(discrepancy.kind)) continue;
    alerts.push({
      code: 'RECONCILIATION_DISCREPANCY',
      context: { operatorId: input.operatorId, kind: discrepancy.kind, betId: discrepancy.betId, playerId: discrepancy.playerId, txId: discrepancy.txId, amount: discrepancy.amount, currency: input.currency },
    });
  }
  return {
    operatorId: input.operatorId,
    currency: input.currency,
    day: input.day,
    asOfMs: input.asOfMs,
    counts: { gameMovements: input.movements.length, walletMovements: statement.movements.length, matched },
    watchList: { watched, settled, kept },
    discrepancies,
    refusedCredits,
    alerts,
    clean: discrepancies.length === 0,
  };
}

const formatAmount = (amount: number, currency: OperatorCurrency): string => {
  if (currency === 'XOF') return `${String(amount)} F`;
  const units = Math.trunc(amount / 100);
  const cents = String(amount % 100).padStart(2, '0');
  return `${String(units)},${cents} ${currency === 'EUR' ? '€' : '$'}`;
};

/** The report as a person reads it (French: it is read by the operations of the operator). */
export function renderReconciliationReport(report: ReconciliationReport): string {
  const money = (amount: number): string => `${formatAmount(amount, report.currency)} (${String(amount)})`;
  const lines: string[] = [];
  lines.push(`Rapprochement — opérateur ${report.operatorId} (${report.currency})${report.day === null ? ' — liste de surveillance seule' : ` — journée ${report.day.label}`}`);
  lines.push(`Mouvements du jeu : ${String(report.counts.gameMovements)} ; du portefeuille : ${String(report.counts.walletMovements)} ; concordants : ${String(report.counts.matched)}`);
  lines.push(`Liste de surveillance (D-057) : ${String(report.watchList.watched)} débit(s) ; soldé(s) : ${String(report.watchList.settled.length)} ; maintenu(s) : ${String(report.watchList.kept.length)}`);
  for (const settlement of report.watchList.settled) {
    lines.push(`  soldé   ${settlement.txId} joueur ${settlement.playerId} ${money(settlement.amount)} -> ${settlement.to === 'NOT_APPLICABLE' ? 'jamais appliqué' : 'appliqué puis rendu'}`);
  }
  for (const keep of report.watchList.kept) {
    lines.push(`  maintenu ${keep.txId} (${keep.reason === 'NOT_COVERED' ? 'relevé hors période' : 'débit tardif appliqué'})`);
  }
  if (report.discrepancies.length === 0) {
    lines.push('Aucun écart.');
  } else {
    lines.push(`ÉCARTS : ${String(report.discrepancies.length)}`);
    for (const discrepancy of report.discrepancies) {
      lines.push(`  ${discrepancy.kind} mise ${discrepancy.betId} joueur ${discrepancy.playerId} ${money(discrepancy.amount)} — ${discrepancy.txId} — ${discrepancy.detail}`);
    }
  }
  if (report.refusedCredits.length > 0) {
    lines.push(`Gains au crédit refusé (D-066) : ${String(report.refusedCredits.length)}`);
    for (const line of report.refusedCredits) {
      const found = line.foundAtWallet === null ? '' : line.foundAtWallet ? ', retrouvé au relevé' : ', ABSENT du relevé';
      lines.push(`  ${line.state === 'PAID' ? 'versé' : line.state === 'OVERDUE' ? 'EN RETARD' : 'dû'} mise ${line.betId} joueur ${line.playerId} ${money(line.amount)}${line.paymentReference === null ? '' : ` réf. ${line.paymentReference}`}${found}`);
    }
  }
  for (const alert of report.alerts) lines.push(`ALERTE ${alert.code} ${JSON.stringify(alert.context)}`);
  return `${lines.join('\n')}\n`;
}
