import {
  BET_REJECTION_CODES,
  BET_STATUS_TRANSITIONS,
  BETS_API_EXAMPLES,
  BETS_EVENT_EXAMPLES,
  CANCEL_REJECTION_CODES,
  CASHOUT_REJECTION_CODES,
  CLIENT_MESSAGE_CATALOG,
  CLIENT_MESSAGE_EXAMPLES,
  ENGINE_COMMAND_EXAMPLES,
  ENGINE_EVENT_EXAMPLES,
  INTERNAL_MESSAGE_CATALOG,
  SERVER_MESSAGE_CATALOG,
  SESSION_OPEN_TOKEN_MAX_LENGTH,
  WALLET_TX_TYPES,
  cancelBetRequestSchema,
  cancelBetResponseSchema,
  deriveEventId,
  deriveTxId,
  parseClientMessage,
  parseTxId,
  placeBetRequestSchema,
  sessionHolderSchema,
  sessionOpenMessageSchema,
  validate,
  verifiedSessionSchema,
} from '@shivala/protocol';
import { WALLET_API_EXAMPLES, WALLET_CALLS } from '@shivala/wallet-connector';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { walkSchema } from './schema-walk.js';
import { readDoc } from './spec.js';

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
  it('my reading of which client messages move money matches the catalogue (three do, three only read, one opens the session)', () => {
    // bet.place -> debit; bet.cancel -> rollback; bet.cashout -> credit.
    // J2-S1: the three requests added since (protocol 2 and 4) read and move nothing; none has
    // a field for an amount, a bet or a transaction.
    expect(CLIENT_MESSAGE_CATALOG.map((descriptor) => [descriptor.type, descriptor.movesMoney])).toEqual([
      ['bet.place', true],
      ['bet.cancel', true],
      ['bet.cashout', true],
      ['state.request', false],
      ['parameters.request', false],
      ['voided.request', false],
      // J3-S1 — protocol 7. `session.open` moves nothing: it is answered by `state.sync`, whose
      // balance is READ at the wallet (D-073). Proven on the running stack by
      // tests/src/integration/front-door.exclusive.integration.test.ts: opening, re-opening and
      // evicting sessions leaves every balance and every table untouched.
      ['session.open', false],
    ]);
    for (const descriptor of CLIENT_MESSAGE_CATALOG.filter((candidate) => !candidate.movesMoney)) {
      const names = Object.keys((descriptor.schema as { entries: Record<string, unknown> }).entries);
      expect(names.filter((name) => /amount|bet|tx|slot|requestId/i.test(name)), descriptor.type).toEqual([]);
    }
  });

  it.each(['bet.place', 'bet.cashout'] as const)('%s cannot be sent without a well-formed requestId', (type) => {
    requiresKey((candidate) => parseClientMessage(candidate).ok, CLIENT_MESSAGE_EXAMPLES[type], 'requestId');
  });

  it('bet.cancel has no requestId; its only key is the mandatory betId', () => {
    expect(walkSchema(CLIENT_MESSAGE_CATALOG[1].schema, 'bet.cancel').fieldNames).toEqual(['betId', 'type']);
    requiresKey((candidate) => parseClientMessage(candidate).ok, CLIENT_MESSAGE_EXAMPLES['bet.cancel'], 'betId');
  });

  it('EC-28 — bet.cancel is the ONE money request without a requestId, and the exception is written down with its replay rule (D-062)', () => {
    const missing = CLIENT_MESSAGE_CATALOG.filter(
      (descriptor) => descriptor.movesMoney && !walkSchema(descriptor.schema, descriptor.type).fieldNames.includes('requestId'),
    );
    expect(missing.map((descriptor) => descriptor.type)).toEqual(['bet.cancel']);
    // Same choice inside: the bet is the key of the internal route, and its two answers.
    expect(walkSchema(cancelBetRequestSchema, 'cancel').fieldNames).toEqual(['betId', 'playerId']);
    expect(walkSchema(cancelBetResponseSchema, 'answer').fieldNames).not.toContain('requestId');
    for (const type of ['bet.cancelled', 'bet.cancel_rejected'] as const) {
      const descriptor = SERVER_MESSAGE_CATALOG.find((candidate) => candidate.type === type);
      const names = walkSchema(descriptor?.schema, type).fieldNames;
      expect(names).toContain('betId');
      expect(names).not.toContain('requestId');
    }
    // The decision and the player-facing document both say "deliberate exception" and give the
    // answer to a replay: ACCEPTED again once the cancellation succeeded, a refusal is not kept.
    const decision = readDoc('DECISIONS.md');
    const d062 = decision.slice(decision.indexOf('## D-062'));
    expect(d062).toMatch(/`bet\.cancel` sans `requestId` \(EC-28\)\.\*\* Exception \*\*voulue\*\* à SPEC §1/);
    expect(d062).toMatch(/tout rejeu répond `ACCEPTED` avec la même mise/);
    const protocol = readDoc('PROTOCOL.md');
    const idempotence = protocol.slice(protocol.indexOf('### 2.3'), protocol.indexOf('### 2.4'));
    expect(idempotence).toMatch(/`bet\.cancel` n'en porte pas : c'est une exception voulue/);
    expect(idempotence).toMatch(/un \*\*refus n'est pas mémorisé\*\*/);
  });

  it('EC-28 — a replayed cancellation cannot touch another bet: the key names one bet, and a bet placed again on the freed slot is another bet', () => {
    // D-054 frees the slot of a cancelled bet. A late replay of `bet.cancel` still names the
    // old `betId`; the rollback it could trigger has the `txId` of the old bet only.
    const oldBet = 'bet-old';
    const newBet = 'bet-new';
    expect(deriveTxId(oldBet, 'ROLLBACK')).not.toBe(deriveTxId(newBet, 'ROLLBACK'));
    expect(parseTxId(deriveTxId(oldBet, 'ROLLBACK'))).toEqual({ betId: oldBet, type: 'ROLLBACK' });
    // And the request cannot name a slot or a round instead of a bet.
    for (const field of ['slot', 'roundId', 'requestId']) {
      expect(parseClientMessage({ ...CLIENT_MESSAGE_EXAMPLES['bet.cancel'], [field]: 1 }).ok, field).toBe(false);
    }
  });

  // DONE by execution (J2-S1): tests/src/integration/idempotency.integration.test.ts and play.ts (replayed cancellation).
  // Was the todo: "EC-28 — J2-S1: bet.cancel replayed after success answers ACCEPTED with the same bet and sends no second rollback; replayed after a refusal, it reflect…"

  it('a client message can never name a player: the identity comes from the session only — and the session from ONE opaque token, in ONE message', () => {
    for (const descriptor of CLIENT_MESSAGE_CATALOG) {
      const names = walkSchema(descriptor.schema, descriptor.type).fieldNames;
      // J3-S1 — protocol 7 adds the one field of this family the contract may carry: `token`,
      // in `session.open` and nowhere else. No message carries a second one, nor a field that
      // could say WHO the token is for.
      const identityFields = names.filter((name) => /player|account|user|session|token|name|bearer|auth|key|signature/i.test(name));
      expect(identityFields, descriptor.type).toEqual(descriptor.type === 'session.open' ? ['token'] : []);
      for (const field of ['playerId', 'player', 'userId', 'accountId', 'onBehalfOf', 'sessionId', 'displayName', 'currency', 'token2']) {
        const forged = { ...CLIENT_MESSAGE_EXAMPLES[descriptor.type], [field]: 'player-9999' };
        expect(parseClientMessage(forged).ok, `${descriptor.type} with ${field}`).toBe(false);
      }
      // A token slipped into any other message is refused: a message that is logged or
      // forwarded can therefore not carry one.
      if (descriptor.type !== 'session.open') {
        expect(parseClientMessage({ ...CLIENT_MESSAGE_EXAMPLES[descriptor.type], token: 'opaque' }).ok, `${descriptor.type} with a token`).toBe(false);
      }
    }
  });

  it('J3-S1 — session.open: the token is one bounded opaque text; the message cannot name a player, a round or an amount beside it', () => {
    const base = CLIENT_MESSAGE_EXAMPLES['session.open'];
    expect(parseClientMessage(base).ok).toBe(true);
    expect(walkSchema(sessionOpenMessageSchema, 'session.open').fieldNames).toEqual(['protocolVersion', 'token', 'type']);
    for (const token of [null, '', 42, true, [], {}, ['a'], { token: 'a' }, 'x'.repeat(SESSION_OPEN_TOKEN_MAX_LENGTH + 1)]) {
      expect(parseClientMessage({ ...base, token }).ok, `token=${JSON.stringify(token).slice(0, 40)}`).toBe(false);
    }
    expect(parseClientMessage({ ...base, token: 'x'.repeat(SESSION_OPEN_TOKEN_MAX_LENGTH) }).ok).toBe(true);
    // The reference token of the simulation fits, with room: the bound is the wallet's (4 096).
    expect(SESSION_OPEN_TOKEN_MAX_LENGTH).toBe(4_096);
    for (const protocolVersion of [null, '7', 7.5, -1, {}]) {
      expect(parseClientMessage({ ...base, protocolVersion }).ok, `protocolVersion=${JSON.stringify(protocolVersion)}`).toBe(false);
    }
    expect(parseClientMessage({ type: 'session.open', token: base.token }).ok).toBe(false);
    expect(parseClientMessage({ type: 'session.open', protocolVersion: base.protocolVersion }).ok).toBe(false);
    for (const field of ['requestId', 'roundId', 'amount', 'betId', 'slot', 'balance']) {
      expect(parseClientMessage({ ...base, [field]: 1 }).ok, field).toBe(false);
    }
  });

  it('J3-S1 — no server message, internal message or Redis record of the contract has a field that could carry the token back', () => {
    // The token goes one way: client -> gateway -> wallet (`POST /session/validate`). Nothing
    // the gateway publishes, stores or sends to a client may have a field for it. The running
    // proof (every Redis key, every channel, every log file, every table searched for the
    // token) is tests/src/integration/front-door.exclusive.integration.test.ts.
    for (const descriptor of SERVER_MESSAGE_CATALOG) {
      expect(walkSchema(descriptor.schema, descriptor.type).fieldNames.filter((name) => /token|secret|signature|bearer/i.test(name)), descriptor.type).toEqual([]);
    }
    for (const [name, schema] of Object.entries({ sessionHolderSchema, verifiedSessionSchema })) {
      expect(walkSchema(schema, name).fieldNames.filter((field) => /token|secret|signature|bearer/i.test(field)), name).toEqual([]);
    }
    // Bets internal API: the gateway forwards the player of the verified session, never the token.
    for (const [name, schema] of Object.entries({ placeBetRequestSchema, cancelBetRequestSchema })) {
      expect(walkSchema(schema, name).fieldNames.filter((field) => /token|session/i.test(field)), name).toEqual([]);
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

  it('D-058, D-059 — each of the ten engine events carries a mandatory epoch and position, integers from 1; no other durable message has them', () => {
    const engineTypes: string[] = [];
    for (const descriptor of INTERNAL_MESSAGE_CATALOG) {
      const names = walkSchema(descriptor.schema, descriptor.type).fieldNames;
      if (descriptor.from !== 'engine') {
        expect(names.filter((name) => name === 'seq' || name === 'engineEpoch'), descriptor.type).toEqual([]);
        continue;
      }
      engineTypes.push(descriptor.type);
      const example: Json = ENGINE_EVENT_EXAMPLES[descriptor.type as keyof typeof ENGINE_EVENT_EXAMPLES];
      expect(validate(descriptor.schema, example).ok, descriptor.type).toBe(true);
      for (const field of ['seq', 'engineEpoch']) {
        expect(validate(descriptor.schema, without(example, field)).ok, `${descriptor.type} without ${field}`).toBe(false);
        for (const bad of [0, -1, 1.5, '7', null, Number.MAX_SAFE_INTEGER + 1, Number.NaN]) {
          expect(validate(descriptor.schema, { ...example, [field]: bad }).ok, `${descriptor.type} ${field}=${String(bad)}`).toBe(false);
        }
        expect(validate(descriptor.schema, { ...example, [field]: 1 }).ok).toBe(true);
      }
    }
    expect(engineTypes).toHaveLength(10);
    // Internal counters: no message to or from a client has a field of either name.
    for (const descriptor of [...CLIENT_MESSAGE_CATALOG, ...SERVER_MESSAGE_CATALOG]) {
      const names = walkSchema(descriptor.schema, descriptor.type).fieldNames;
      expect(names.filter((name) => /^(seq|engineEpoch|lastSeq)$/.test(name)), descriptor.type).toEqual([]);
    }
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

  it('EC-29 — REQUEST_ID_CONFLICT belongs to bet.place only; the code and the document now say the same thing (D-062)', () => {
    // My gap was a contradiction: PROTOCOL.md §2.3 announced the refusal for bet.cashout, the
    // code had no such code. Awa kept the code and had the document corrected: the key of a
    // cashout is the bet (one decision per bet, D-036). I accept that answer.
    expect(BET_REJECTION_CODES).toContain('REQUEST_ID_CONFLICT');
    expect(CASHOUT_REJECTION_CODES).not.toContain('REQUEST_ID_CONFLICT');
    expect(CANCEL_REJECTION_CODES).not.toContain('REQUEST_ID_CONFLICT');
    const protocol = readDoc('PROTOCOL.md');
    const idempotence = protocol.slice(protocol.indexOf('### 2.3'), protocol.indexOf('### 2.4'));
    expect(idempotence).toMatch(/`REQUEST_ID_CONFLICT` ne concerne que `bet\.place`/);
    expect(idempotence).toMatch(/unique pour tout le jeu/);
    expect(idempotence).toMatch(/générateur cryptographique/);
    // A cashout is still tied to its bet at every level, whatever its requestId.
    const command = INTERNAL_MESSAGE_CATALOG.find((candidate) => candidate.type === 'gateway.cashout_requested');
    expect(walkSchema(command?.schema, 'command').fieldNames).toEqual(expect.arrayContaining(['betId', 'playerId', 'requestId']));
  });

  it('EC-49, closed BY DECISION (D-087 point 5), not by the contract — FACT: the schema accepts any 1 to 64 characters as a requestId, guessable ones included', () => {
    // J3-S0: was an `it.fails` asking the schema to refuse guessable identifiers. D-087 keeps the
    // form and accepts the risk: a format would not impose randomness; what protects is the
    // client drawing its identifiers at random (`crypto.randomUUID()`, criterion of J4-I2), and
    // a collision costs a refusal `REQUEST_ID_CONFLICT` without any money movement.
    // What stays true, and is the tester's to check on the real client (J4-S1): "1" is a valid
    // requestId, and whoever uses it first holds it for the whole game.
    for (const guessable of ['1', 'a', '2026-11-28', 'bet']) {
      expect(parseClientMessage({ ...CLIENT_MESSAGE_EXAMPLES['bet.place'], requestId: guessable }).ok, guessable).toBe(true);
    }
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
