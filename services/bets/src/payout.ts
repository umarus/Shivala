import type { CashoutKind, EngineCashoutDecided } from '@shivala/protocol';

/**
 * THE place where the payout of a cashout is computed (PLAN J2-M4; D-021, D-032), and the
 * cross-check a decision of the engine passes before any money moves (D-060). Integers only
 * (CONVENTIONS §4); the product goes through BigInt, it may exceed `Number.MAX_SAFE_INTEGER`
 * before the division. No other file of the repository multiplies a stake by a multiplier to
 * pay it.
 */

const HUNDREDTHS = 100n;

/**
 * Payout of a bet cashed at `multiplierCents`, in XOF:
 * `min(floor(amount x multiplierCents / 100), maxPayoutPerBet)`.
 *
 * - rounded DOWN to the franc (R-3, D-021): never above `amount x multiplier`;
 * - never above the maximum payout per bet (Q-11, D-032): a forced cashout at the threshold
 *   `forcedCashoutCents` pays exactly the cap, not a franc more.
 */
export function cashoutPayout(amount: number, multiplierCents: number, maxPayoutPerBet: number): number {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new RangeError('cashoutPayout: amount must be a positive integer of XOF');
  if (!Number.isSafeInteger(multiplierCents) || multiplierCents < 100) throw new RangeError('cashoutPayout: multiplierCents must be an integer >= 100');
  if (!Number.isSafeInteger(maxPayoutPerBet) || maxPayoutPerBet <= 0) throw new RangeError('cashoutPayout: maxPayoutPerBet must be a positive integer of XOF');
  const raw = (BigInt(amount) * BigInt(multiplierCents)) / HUNDREDTHS;
  const cap = BigInt(maxPayoutPerBet);
  return Number(raw > cap ? cap : raw);
}

/** Why a cashout decision failed the cross-check (D-060). Stable codes, for the operator. */
export const DECISION_REJECTION_REASONS = [
  'PLAYER_MISMATCH',
  'ROUND_MISMATCH',
  'ROUND_NOT_RUNNING',
  'ABOVE_MAX_MULTIPLIER',
  'AUTO_NOT_AT_TARGET',
  'MAX_PAYOUT_NOT_AT_THRESHOLD',
  'MAX_MULTIPLIER_NOT_AT_MAXIMUM',
  'MANUAL_WITHOUT_REQUEST_ID',
  'MANUAL_ABOVE_TARGET',
  'MANUAL_ABOVE_FORCED_THRESHOLD',
  'UNEXPECTED_REQUEST_ID',
  /** J6-M3, room mode: the decision names another operator than the bet's (D-060 on (operator, player)). */
  'OPERATOR_MISMATCH',
] as const;
export type DecisionRejectionReason = (typeof DECISION_REJECTION_REASONS)[number];

/** What the bets service knows of the bet and of its round when the decision is applied. */
export interface DecisionContext {
  readonly bet: {
    readonly roundId: string;
    readonly playerId: string;
    /** Operator of the bet; checked when the decision names one (room mode, J6-M3). */
    readonly operatorId?: string;
    readonly autoCashoutCents: number | null;
    readonly forcedCashoutCents: number;
  };
  readonly round: {
    readonly id: string;
    /** `true` when `engine.round_started` is applied and the round neither crashed nor was voided. */
    readonly running: boolean;
    readonly maxMultiplierCents: number;
  };
}

type Decision = Pick<EngineCashoutDecided, 'roundId' | 'playerId' | 'kind' | 'multiplierCents' | 'requestId'> & {
  /** The operator the engine of a room names with the player (multi-operator contract); absent in the single-operator contract. */
  readonly operatorId?: string;
};

const KIND_CHECKS: Readonly<Record<CashoutKind, (decision: Decision, context: DecisionContext) => DecisionRejectionReason | null>> = {
  // Decided at the reception time: never beyond a threshold at which the engine itself cashes the bet.
  MANUAL: (decision, { bet }) => {
    if (decision.requestId === null) return 'MANUAL_WITHOUT_REQUEST_ID';
    if (bet.autoCashoutCents !== null && decision.multiplierCents > bet.autoCashoutCents) return 'MANUAL_ABOVE_TARGET';
    if (decision.multiplierCents > bet.forcedCashoutCents) return 'MANUAL_ABOVE_FORCED_THRESHOLD';
    return null;
  },
  AUTO: (decision, { bet }) => (bet.autoCashoutCents !== null && decision.multiplierCents === bet.autoCashoutCents ? null : 'AUTO_NOT_AT_TARGET'),
  MAX_PAYOUT: (decision, { bet }) => (decision.multiplierCents === bet.forcedCashoutCents ? null : 'MAX_PAYOUT_NOT_AT_THRESHOLD'),
  MAX_MULTIPLIER: (decision, { round }) => (decision.multiplierCents === round.maxMultiplierCents ? null : 'MAX_MULTIPLIER_NOT_AT_MAXIMUM'),
};

/**
 * D-060: everything the bets service can check of a cashout decision without knowing the
 * crash point. `null`: the decision stands. Otherwise no money moves: the event is kept as a
 * disputed gain and `ENGINE_DECISION_REJECTED` is raised.
 */
export function crossCheckCashoutDecision(decision: Decision, context: DecisionContext): DecisionRejectionReason | null {
  const { bet, round } = context;
  if (decision.playerId !== bet.playerId) return 'PLAYER_MISMATCH';
  if (decision.operatorId !== undefined && decision.operatorId !== bet.operatorId) return 'OPERATOR_MISMATCH';
  if (decision.roundId !== bet.roundId || round.id !== bet.roundId) return 'ROUND_MISMATCH';
  if (!round.running) return 'ROUND_NOT_RUNNING';
  if (decision.multiplierCents > round.maxMultiplierCents) return 'ABOVE_MAX_MULTIPLIER';
  if (decision.kind !== 'MANUAL' && decision.requestId !== null) return 'UNEXPECTED_REQUEST_ID';
  return KIND_CHECKS[decision.kind](decision, context);
}
