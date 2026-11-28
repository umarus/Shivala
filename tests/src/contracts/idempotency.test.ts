import {
  BET_STATUS_TRANSITIONS,
  BETS_API_EXAMPLES,
  BETS_EVENT_EXAMPLES,
  CASHOUT_REJECTION_CODES,
  CLIENT_MESSAGE_CATALOG,
  CLIENT_MESSAGE_EXAMPLES,
  ENGINE_COMMAND_EXAMPLES,
  ENGINE_EVENT_EXAMPLES,
  INTERNAL_MESSAGE_CATALOG,
  WALLET_TX_TYPES,
  cancelBetRequestSchema,
  deriveEventId,
  deriveTxId,
  parseClientMessage,
  parseTxId,
  placeBetRequestSchema,
  validate,
} from '@shivala/protocol';
import { WALLET_API_EXAMPLES, WALLET_CALLS } from '@shivala/wallet-connector';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { walkSchema } from './schema-walk.js';

/**
 * J1-S2, third point (SPEC §1: "toute opération d'argent porte un identifiant unique"): every
 * request that moves money carries a mandatory idempotency key, at each of the three levels
 * (client message, internal contract, wallet call). Then the abuse surfaces a contract can
 * close by itself: a player naming another player, a `txId` detached from its bet.
 */

type Json = Readonly<Record<string, unknown>>;

const without = (example: Json, field: string): Json => {
  const { [field]: _removed, ...rest } = example;
  return rest;
};

/** Values an idempotency key must never be allowed to take. */
const BAD_KEYS: readonly unknown[] = [null, '', ' ', 'a b', 'a:b', 'x'.repeat(65), 42, true, [], {}];

/** `schema` refuses `example` once `field` is removed or set to a bad key. */
const requiresKey = (accepts: (candidate: unknown) => boolean, example: Json, field: string): void => {
  expect(accepts(example), 'the unmodified example must be valid').toBe(true);
  expect(accepts(without(example, field)), `${field} omitted`).toBe(false);
  for (const bad of BAD_KEYS) {
    expect(accepts({ ...example, [field]: bad }), `${field}=${JSON.stringify(bad)}`).toBe(false);
  }
};

describe('client -> server: money requests', () => {
  it('my reading of which client messages move money matches the catalogue (all three do)', () => {
    // bet.place -> debit; bet.cancel -> rollback; bet.cashout -> credit.
    expect(CLIENT_MESSAGE_CATALOG.map((descriptor) => [descriptor.type, descriptor.movesMoney])).toEqual([
      ['bet.place', true],
      ['bet.cancel', true],
      ['bet.cashout', true],
    ]);
  });

  it.each(['bet.place', 'bet.cashout'] as const)('%s cannot be sent without a well-formed requestId', (type) => {
    requiresKey((candidate) => parseClientMessage(candidate).ok, CLIENT_MESSAGE_EXAMPLES[type], 'requestId');
  });

  it('bet.cancel has no requestId; its only key is the mandatory betId', () => {
    expect(walkSchema(CLIENT_MESSAGE_CATALOG[1].schema, 'bet.cancel').fieldNames).toEqual(['betId', 'type']);
    requiresKey((candidate) => parseClientMessage(candidate).ok, CLIENT_MESSAGE_EXAMPLES['bet.cancel'], 'betId');
  });

  it.fails('EC-28 — every client message that moves money should carry a requestId (SPEC §1); bet.cancel does not (SPEC §5)', () => {
    const missing = CLIENT_MESSAGE_CATALOG.filter(
      (descriptor) => descriptor.movesMoney && !walkSchema(descriptor.schema, descriptor.type).fieldNames.includes('requestId'),
    );
    expect(missing.map((descriptor) => descriptor.type)).toEqual([]);
  });

  it('a client message can never name a player: the identity comes from the session only', () => {
    for (const descriptor of CLIENT_MESSAGE_CATALOG) {
      const names = walkSchema(descriptor.schema, descriptor.type).fieldNames;
      expect(names.filter((name) => /player|account|user|session|token/i.test(name)), descriptor.type).toEqual([]);
      for (const field of ['playerId', 'player', 'userId', 'accountId', 'onBehalfOf']) {
        const forged = { ...CLIENT_MESSAGE_EXAMPLES[descriptor.type], [field]: 'player-9999' };
        expect(parseClientMessage(forged).ok, `${descriptor.type} with ${field}`).toBe(false);
      }
    }
  });

  it('a client message can carry neither a multiplier, nor a time, nor a payout of its choosing', () => {
    for (const descriptor of CLIENT_MESSAGE_CATALOG) {
      for (const field of ['multiplier', 'multiplierCents', 'payout', 'at', 'clientTime', 'receivedAt', 'balance']) {
        const forged = { ...CLIENT_MESSAGE_EXAMPLES[descriptor.type], [field]: 1_000_000 };
        expect(parseClientMessage(forged).ok, `${descriptor.type} with ${field}`).toBe(false);
      }
    }
  });

  it('bet.place refuses the amounts and targets that would break the money rules', () => {
    const base = CLIENT_MESSAGE_EXAMPLES['bet.place'];
    for (const amount of [0, -1, 0.5, 1e21, Number.MAX_SAFE_INTEGER + 1, '1000', null, Number.NaN]) {
      expect(parseClientMessage({ ...base, amount }).ok, `amount=${String(amount)}`).toBe(false);
    }
    // R-4 (D-022): the smallest target is 1.01x.
    for (const autoCashout of [100, 0, -150, 1.5, '250']) {
      expect(parseClientMessage({ ...base, autoCashout }).ok, `autoCashout=${String(autoCashout)}`).toBe(false);
    }
    for (const slot of [0, 3, '1', null]) {
      expect(parseClientMessage({ ...base, slot }).ok, `slot=${String(slot)}`).toBe(false);
    }
  });
});

describe('internal contracts: the idempotency key travels all the way', () => {
  it('placing a bet: requestId and playerId are mandatory in the internal API', () => {
    const accepts = (candidate: unknown): boolean => validate(placeBetRequestSchema, candidate).ok;
    requiresKey(accepts, BETS_API_EXAMPLES.placeBetRequest, 'requestId');
    expect(accepts(without(BETS_API_EXAMPLES.placeBetRequest, 'playerId'))).toBe(false);
  });

  it('cancelling a bet: betId and playerId are mandatory in the internal API', () => {
    const accepts = (candidate: unknown): boolean => validate(cancelBetRequestSchema, candidate).ok;
    requiresKey(accepts, BETS_API_EXAMPLES.cancelBetRequest, 'betId');
    expect(accepts(without(BETS_API_EXAMPLES.cancelBetRequest, 'playerId'))).toBe(false);
  });

  it('cashing out: the command to the engine carries requestId, betId and the authenticated playerId', () => {
    const descriptor = INTERNAL_MESSAGE_CATALOG.find((candidate) => candidate.type === 'gateway.cashout_requested');
    const accepts = (candidate: unknown): boolean => descriptor !== undefined && validate(descriptor.schema, candidate).ok;
    const example = ENGINE_COMMAND_EXAMPLES['gateway.cashout_requested'];
    requiresKey(accepts, example, 'requestId');
    requiresKey(accepts, example, 'betId');
    expect(accepts(without(example, 'playerId'))).toBe(false);
  });

  it('every durable event tied to a round carries a mandatory eventId', () => {
    const examples: Readonly<Record<string, Json>> = { ...ENGINE_EVENT_EXAMPLES, ...BETS_EVENT_EXAMPLES };
    const withoutEventId: string[] = [];
    for (const descriptor of INTERNAL_MESSAGE_CATALOG) {
      const example = examples[descriptor.type];
      if (example === undefined) {
        continue; // the engine command, checked above
      }
      if (!('eventId' in example)) {
        withoutEventId.push(descriptor.type);
        continue;
      }
      expect(validate(descriptor.schema, without(example, 'eventId')).ok, descriptor.type).toBe(false);
      expect(validate(descriptor.schema, { ...example, eventId: null }).ok, descriptor.type).toBe(false);
    }
    // The configuration event is idempotent by `configVersion` (D-030).
    expect(withoutEventId).toEqual(['bets.config_published']);
  });

  it('an event identifier depends on the fact only: same fact, same identifier; another bet, another identifier', () => {
    expect(deriveEventId('engine.cashout_decided', 'r-1', 'b-1')).toBe(deriveEventId('engine.cashout_decided', 'r-1', 'b-1'));
    const ids = new Set([
      deriveEventId('engine.cashout_decided', 'r-1', 'b-1'),
      deriveEventId('engine.cashout_decided', 'r-1', 'b-2'),
      deriveEventId('engine.cashout_decided', 'r-2', 'b-1'),
      deriveEventId('engine.bet_registered', 'r-1', 'b-1'),
      deriveEventId('engine.round_crashed', 'r-1'),
    ]);
    expect(ids.size).toBe(5);
  });

  it.fails('EC-29 — a requestId reused with another content must be refusable for a cashout too (PROTOCOL.md §2.3)', () => {
    expect(CASHOUT_REJECTION_CODES).toContain('REQUEST_ID_CONFLICT');
  });
});

describe('wallet calls: txId', () => {
  const money = ['debit', 'credit', 'rollback'] as const;

  it('the three money calls are the ones marked idempotent by txId; the two others move nothing', () => {
    const marked = (Object.keys(WALLET_CALLS) as (keyof typeof WALLET_CALLS)[]).filter(
      (name) => WALLET_CALLS[name].idempotentByTxId,
    );
    expect(marked).toEqual([...money]);
    for (const name of ['sessionValidate', 'balance'] as const) {
      const names = walkSchema(WALLET_CALLS[name].requestSchema, name).fieldNames;
      expect(names.filter((field) => /amount|txId/i.test(field))).toEqual([]);
    }
  });

  it.each(money)('%s cannot be sent without a well-formed txId', (name) => {
    const schema: v.GenericSchema = WALLET_CALLS[name].requestSchema;
    requiresKey((candidate) => v.safeParse(schema, candidate).success, WALLET_API_EXAMPLES[name].request, 'txId');
  });

  it('a debit or a credit whose txId is not the one derived from its bet is refused before it leaves', () => {
    for (const name of ['debit', 'credit'] as const) {
      const schema: v.GenericSchema = WALLET_CALLS[name].requestSchema;
      const request = WALLET_API_EXAMPLES[name].request;
      const other = name === 'debit' ? 'credit' : 'debit';
      for (const txId of [`other-bet:${name}`, `${request.betId}:${other}`, `${request.betId}:rollback`, request.betId]) {
        expect(v.safeParse(schema, { ...request, txId }).success, `${name} with txId=${txId}`).toBe(false);
      }
      for (const amount of [0, -5, 10.5, '500', null]) {
        expect(v.safeParse(schema, { ...request, amount }).success, `${name} with amount=${String(amount)}`).toBe(false);
      }
    }
  });

  it('a rollback must name the debit of the same bet, and nothing else', () => {
    const schema: v.GenericSchema = WALLET_CALLS.rollback.requestSchema;
    const request = WALLET_API_EXAMPLES.rollback.request;
    const betId = parseTxId(request.txId)?.betId ?? '';
    expect(v.safeParse(schema, request).success).toBe(true);
    const forged = [
      { ...request, originalTxId: 'other-bet:debit' }, // the debit of another bet
      { ...request, originalTxId: `${betId}:credit` }, // would cancel a credit
      { ...request, originalTxId: request.txId },
      { ...request, txId: `${betId}:debit` },
      { txId: request.txId },
      { originalTxId: request.originalTxId },
    ];
    for (const candidate of forged) {
      expect(v.safeParse(schema, candidate).success, JSON.stringify(candidate)).toBe(false);
    }
  });

  it('txId derivation: deterministic, one identifier per bet and movement, readable back', () => {
    const seen = new Set<string>();
    for (const betId of ['b-1', 'b-2', '3f2c1a9e-5b7d-4c1e-9a55-0d6f2b8e7c11', 'debit', 'x'.repeat(64)]) {
      for (const type of WALLET_TX_TYPES) {
        const txId = deriveTxId(betId, type);
        expect(deriveTxId(betId, type)).toBe(txId);
        expect(parseTxId(txId)).toEqual({ betId, type });
        seen.add(txId);
      }
    }
    expect(seen.size).toBe(5 * 3);
    for (const malformed of ['b-1', 'b-1:', ':debit', 'b-1:DEBIT', 'b:1:debit', 'b-1:debit:2', 'b-1:refund']) {
      expect(parseTxId(malformed), malformed).toBeNull();
    }
  });

  it('a bet gives at most one debit, then at most one credit OR one rollback: no path does both', () => {
    // From each status, follow every path of the transition table and collect the movements.
    const pathsFrom = (status: string, movements: readonly string[]): readonly (readonly string[])[] => {
      const next = BET_STATUS_TRANSITIONS.filter((transition) => transition.from === status);
      if (next.length === 0) {
        return [movements];
      }
      return next.flatMap((transition) =>
        pathsFrom(transition.to, transition.walletMovement === null ? movements : [...movements, transition.walletMovement]),
      );
    };
    const paths = pathsFrom('PENDING', []);
    expect(paths.length).toBeGreaterThan(0);
    for (const movements of paths) {
      expect(movements.length, movements.join(',')).toBeLessThanOrEqual(1);
    }
    // A credit is only ever recorded for a bet the engine had registered (ACTIVE).
    const credits = BET_STATUS_TRANSITIONS.filter((transition) => transition.walletMovement === 'CREDIT');
    expect(credits.map((transition) => `${transition.from}->${transition.to}`)).toEqual(['ACTIVE->CASHED']);
  });
});
