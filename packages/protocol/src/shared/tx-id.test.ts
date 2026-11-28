import { describe, expect, it } from 'vitest';

import { WALLET_TX_TYPES } from './enums.js';
import { deriveTxId, parseTxId, txIdSchema } from './tx-id.js';
import { validate } from './validation.js';

const BET_ID = '3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11';

describe('txId derivation (SPEC §1, §6; CONVENTIONS §4)', () => {
  it('derives the txId from the bet and the movement type', () => {
    expect(deriveTxId(BET_ID, 'DEBIT')).toBe(`${BET_ID}:debit`);
    expect(deriveTxId(BET_ID, 'CREDIT')).toBe(`${BET_ID}:credit`);
    expect(deriveTxId(BET_ID, 'ROLLBACK')).toBe(`${BET_ID}:rollback`);
  });

  it('gives the same txId when the same movement is replayed (no second effect)', () => {
    expect(deriveTxId(BET_ID, 'CREDIT')).toBe(deriveTxId(BET_ID, 'CREDIT'));
  });

  it('gives distinct txIds for distinct movements and distinct bets', () => {
    const ids = ['bet-1', 'bet-2', 'bet-1-debit'].flatMap((betId) =>
      WALLET_TX_TYPES.map((type) => deriveTxId(betId, type)),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('produces values accepted by the schema and reads them back', () => {
    for (const type of WALLET_TX_TYPES) {
      const txId = deriveTxId(BET_ID, type);
      expect(validate(txIdSchema, txId).ok).toBe(true);
      expect(parseTxId(txId)).toEqual({ betId: BET_ID, type });
    }
  });

  it.each([
    ['a random identifier', 'c0a8012e-7f3b-4d6a-b1f0-2e9d4a5c6b70'],
    ['an unknown movement', `${BET_ID}:refund`],
    ['an upper-case suffix', `${BET_ID}:DEBIT`],
    ['an attempt number', `${BET_ID}:credit:2`],
    ['an empty bet id', ':debit'],
    ['a prototype key as suffix', `${BET_ID}:constructor`],
  ])('refuses %s', (_label, value) => {
    expect(validate(txIdSchema, value).ok).toBe(false);
    expect(parseTxId(value)).toBeNull();
  });
});
