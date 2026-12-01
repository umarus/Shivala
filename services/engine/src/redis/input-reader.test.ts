import { BETS_EVENT_EXAMPLES, ENGINE_COMMAND_EXAMPLES, REDIS_STREAMS } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { decodeEntry, decodeReadReply } from './input-reader.js';

const bet = BETS_EVENT_EXAMPLES['bets.bet_placed'];
const cashout = ENGINE_COMMAND_EXAMPLES['gateway.cashout_requested'];

describe('inputs read from Redis (PLAN J2-K3, CONVENTIONS §3)', () => {
  it('a valid entry of each stream becomes an input of the machine', () => {
    expect(decodeEntry('BETS', '1-0', ['payload', JSON.stringify(bet)])).toEqual({ stream: 'BETS', id: '1-0', input: bet, problem: null });
    expect(decodeEntry('COMMANDS', '2-0', ['other', 'x', 'payload', JSON.stringify(cashout)])).toEqual({ stream: 'COMMANDS', id: '2-0', input: cashout, problem: null });
  });

  it('a message of the other stream, an unknown field, a missing payload or a broken JSON never reaches the machine', () => {
    const refused = (stream: 'BETS' | 'COMMANDS', fields: unknown): string | null => {
      const entry = decodeEntry(stream, '1-0', fields);
      expect(entry.input).toBeNull();
      return entry.problem;
    };
    expect(refused('BETS', ['payload', JSON.stringify(cashout)])).toMatch(/^schema: /);
    expect(refused('COMMANDS', ['payload', JSON.stringify(bet)])).toMatch(/^schema: /);
    expect(refused('BETS', ['payload', JSON.stringify({ ...bet, crashPointCents: 250 })])).toBe('schema: crashPointCents');
    expect(refused('BETS', ['payload', JSON.stringify({ ...bet, amount: 12.5 })])).toBe('schema: amount');
    expect(refused('BETS', ['payload', '{not json'])).toBe('payload is not JSON');
    expect(refused('BETS', ['event', JSON.stringify(bet)])).toBe('no "payload" field');
    expect(refused('BETS', null)).toBe('no "payload" field');
    expect(refused('BETS', ['payload'])).toBe('no "payload" field');
  });

  it('the reason of a refusal names fields, never a value', () => {
    const secretLooking = 'a'.repeat(64);
    const entry = decodeEntry('BETS', '1-0', ['payload', JSON.stringify({ ...bet, playerId: { nested: secretLooking }, seed: secretLooking })]);
    expect(entry.input).toBeNull();
    expect(entry.problem).not.toContain(secretLooking);
  });

  it('decodes a reply of XREADGROUP in the order Redis gave it, and ignores what is not a known stream', () => {
    const reply = [
      [REDIS_STREAMS.betsEvents, [['1-0', ['payload', JSON.stringify(bet)]], ['1-1', null], 'garbage', [42, []]]],
      ['some-other-stream', [['9-0', ['payload', '{}']]]],
      [REDIS_STREAMS.engineCommands, [['2-0', ['payload', JSON.stringify(cashout)]]]],
    ];
    expect(decodeReadReply(reply).map((entry) => [entry.stream, entry.id, entry.input?.type ?? null])).toEqual([
      ['BETS', '1-0', 'bets.bet_placed'],
      ['BETS', '1-1', null],
      ['COMMANDS', '2-0', 'gateway.cashout_requested'],
    ]);
    expect(decodeReadReply(null)).toEqual([]);
    expect(decodeReadReply('nothing')).toEqual([]);
  });
});
