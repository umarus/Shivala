import type { BetRejectionCode, PlaceBetRequest } from '@shivala/protocol';

import type { RoundRow } from './store.js';

/**
 * Rules a `bet.place` must satisfy before anything is recorded (SPEC §5, §8), checked against
 * the configuration of ITS round (D-030): the one `engine.round_opened` carried, never the
 * configuration of the moment. Pure; the order of the checks is the order of the codes a
 * player would want to read first.
 *
 * What is NOT decided here, because only the database can arbitrate it between replicas: the
 * slot already held (D-054), the `requestId` already used (SPEC §7), the exposure cap of the
 * round (D-061).
 *
 * `nowMs` is the wall clock: it only serves the intake guard, which is a comfort and not a
 * guarantee (D-035, point 5). The engine has the last word on the close of betting.
 */
export function validatePlacement(
  request: Pick<PlaceBetRequest, 'slot' | 'amount' | 'autoCashoutCents'>,
  round: Pick<RoundRow, 'state' | 'voided' | 'config' | 'closesAtMs'> | null,
  nowMs: number,
): BetRejectionCode | null {
  if (round === null) return 'ROUND_NOT_FOUND';
  if (round.state !== 'BETTING' || round.voided) return 'BETTING_CLOSED';
  if (nowMs >= round.closesAtMs - round.config.betIntakeGuardMs) return 'BETTING_CLOSED';
  // A slot the round does not offer can never be free. No code of its own exists (asked of Awa).
  if (request.slot > round.config.slotsPerPlayer) return 'SLOT_TAKEN';
  if (request.amount < round.config.minBet) return 'AMOUNT_BELOW_MIN';
  if (request.amount > round.config.maxBet) return 'AMOUNT_ABOVE_MAX';
  if (request.autoCashoutCents !== null && request.autoCashoutCents > round.config.maxMultiplierCents) return 'AUTO_CASHOUT_OUT_OF_RANGE';
  return null;
}
