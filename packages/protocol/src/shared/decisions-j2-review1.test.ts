import { describe, expect, it } from 'vitest';

import {
  DRAW_PARAMETER_NOTICE_MS,
  NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS,
  NOTICE_PUBLICATION_GUARD_MS,
  earliestPublicationToEngineAtMs,
  isAnnouncementCommittedPromptly,
  mayRoundUseNoticeBoundChange,
} from './draw-parameter-notice.js';
import {
  FINAL_WALLET_TX_STATUSES,
  WALLET_TX_STATUSES,
  WALLET_TX_STATUSES_BY_TYPE,
  WALLET_TX_TYPES,
  walletTxStatusSchema,
} from './enums.js';
import { publicGameConfigSchema } from './game-config.js';
import { validate } from './validation.js';

/** Decisions of the review of the first wave of milestone 2 (D-070 to D-076), shared side. */

describe('statuses of a wallet movement (D-070)', () => {
  it('are the five values of the database, in its order', () => {
    expect(WALLET_TX_STATUSES).toEqual(['PENDING', 'SUCCEEDED', 'REFUSED', 'NOT_APPLICABLE', 'UNRESOLVED']);
    expect(validate(walletTxStatusSchema, 'UNRESOLVED').ok).toBe(true);
    expect(validate(walletTxStatusSchema, 'FAILED').ok).toBe(false);
  });

  it('PENDING and UNRESOLVED are the only statuses a row may leave', () => {
    expect(WALLET_TX_STATUSES.filter((status) => !(FINAL_WALLET_TX_STATUSES as readonly string[]).includes(status))).toEqual([
      'PENDING',
      'UNRESOLVED',
    ]);
  });

  it('a credit is always due and only a debit can stay unresolved', () => {
    expect(Object.keys(WALLET_TX_STATUSES_BY_TYPE).sort()).toEqual([...WALLET_TX_TYPES].sort());
    expect(WALLET_TX_STATUSES_BY_TYPE.CREDIT).not.toContain('NOT_APPLICABLE');
    expect(WALLET_TX_STATUSES_BY_TYPE.CREDIT).not.toContain('UNRESOLVED');
    expect(WALLET_TX_STATUSES_BY_TYPE.ROLLBACK).not.toContain('UNRESOLVED');
    expect(WALLET_TX_STATUSES_BY_TYPE.DEBIT).not.toContain('NOT_APPLICABLE');
    for (const statuses of Object.values(WALLET_TX_STATUSES_BY_TYPE)) {
      expect(statuses).toContain('PENDING');
      expect(statuses).toContain('SUCCEEDED');
      expect(statuses).toContain('REFUSED');
    }
  });
});

describe('the notice is checked against the opening instant of the round (D-071)', () => {
  const effectiveAtMs = 1_800_000_000_000;

  it('a round opened before the instant of effect may not carry the new value', () => {
    expect(mayRoundUseNoticeBoundChange({ openedAtMs: effectiveAtMs - 1 }, { effectiveAtMs })).toBe(false);
    expect(mayRoundUseNoticeBoundChange({ openedAtMs: effectiveAtMs }, { effectiveAtMs })).toBe(true);
    expect(mayRoundUseNoticeBoundChange({ openedAtMs: effectiveAtMs + 60_000 }, { effectiveAtMs })).toBe(true);
  });

  it('the bets service hands the value to the engine only after a margin for the two clocks', () => {
    expect(NOTICE_PUBLICATION_GUARD_MS).toBe(5_000);
    expect(earliestPublicationToEngineAtMs(effectiveAtMs)).toBe(effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS);
    // An engine clock late by less than the margin still stamps the round after the instant of effect.
    const engineClockLateByMs = NOTICE_PUBLICATION_GUARD_MS - 1;
    const openedAtMs = earliestPublicationToEngineAtMs(effectiveAtMs) - engineClockLateByMs;
    expect(mayRoundUseNoticeBoundChange({ openedAtMs }, { effectiveAtMs })).toBe(true);
    // The margin is negligible next to the notice itself.
    expect(NOTICE_PUBLICATION_GUARD_MS * 1_000).toBeLessThan(DRAW_PARAMETER_NOTICE_MS);
  });
});

describe('an announcement counts from the moment it can be read (D-072)', () => {
  it('a row committed later than the tolerance after its insertion is never applied', () => {
    const createdAtMs = 1_800_000_000_000;
    expect(NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS).toBe(5_000);
    expect(isAnnouncementCommittedPromptly(createdAtMs, createdAtMs)).toBe(true);
    expect(isAnnouncementCommittedPromptly(createdAtMs, createdAtMs + NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS)).toBe(true);
    expect(isAnnouncementCommittedPromptly(createdAtMs, createdAtMs + NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS + 1)).toBe(false);
  });
});

describe('maxRoundExposure stays out of the public configuration of a round (D-071)', () => {
  it('publicConfig has no field for it', () => {
    expect(Object.keys(publicGameConfigSchema.entries)).not.toContain('maxRoundExposure');
  });
});
