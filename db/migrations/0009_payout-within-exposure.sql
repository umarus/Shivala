-- 0009_payout-within-exposure.sql (task J2-M4)
--
-- Asked by the review of wave 1 (D-070) and added WITHOUT editing an applied migration
-- (db/README.md):
--
--   * last rampart on a payout: it never exceeds the exposure the bet was counted for in the
--     per-round cap (D-031, D-061). The exposure is the smallest of the maximum payout per
--     bet, `amount x maximum multiplier` and `amount x target`; a payout is
--     `min(floor(amount x multiplier / 100), maxPayoutPerBet)` (D-021, D-032) at a multiplier
--     the bets service cross-checked against the target and the maximum of the round (D-060):
--     a payout above the exposure is a defect, and the database refuses it;
--   * the comment of the statuses of `wallet_tx`, corrected (D-070 point 6): `REFUSED` is the
--     answer `REFUSED` of the wallet and nothing else. A rejected request (`ERROR`) leaves a
--     credit or a rollback `PENDING` (replayed, alert at once) and makes a debit `UNRESOLVED`.
--     The header of migration 0004 says otherwise and cannot be edited.
--
-- RULE: once applied anywhere, this file is never edited, renamed or deleted (db/README.md).

ALTER TABLE bets ADD CONSTRAINT bets_payout_within_exposure CHECK (payout <= exposure);

COMMENT ON COLUMN wallet_tx.status IS
  'PENDING: to send or to replay with the same tx_id (no answer, unreadable answer, or rejected request ERROR for a credit or a rollback). SUCCEEDED: the wallet answered OK. REFUSED: the wallet answered REFUSED, and only that (D-062, D-070): final, never replayed. NOT_APPLICABLE: rollback of a debit the wallet says it never applied (D-050). UNRESOLVED: debit cancelled while its outcome was never known, or whose request was rejected (D-057, D-067).';
