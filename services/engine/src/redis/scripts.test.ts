import { ENGINE_EVENT_EXAMPLES, ROUND_SNAPSHOT_EXAMPLES } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { CLAIM_EPOCH_SCRIPT, decodeWriteReply, encodeWriteBatch, ENGINE_WRITE_SCRIPT, writeOpOf } from './scripts.js';

describe('engine write batch (PLAN J2-K3, D-058, D-059)', () => {
  it('encodes the epoch first, then the operations in the order they were produced', () => {
    const event = ENGINE_EVENT_EXAMPLES['engine.bet_registered'];
    const argv = encodeWriteBatch(4, [
      { kind: 'CHAIN_CURSOR', chainIndex: 12, json: '{"c":1}' },
      writeOpOf({ kind: 'EVENT', event }),
      { kind: 'SNAPSHOT', json: '{"s":1}' },
      { kind: 'BROADCAST', json: '{"b":1}' },
      { kind: 'ACK', stream: 'BETS', id: '5-1' },
      { kind: 'ACK', stream: 'COMMANDS', id: '6-2' },
    ]);
    expect(argv).toEqual([
      '4',
      'payload',
      'engine',
      'shivala:pubsub:broadcast',
      ...['C', '12', '{"c":1}'],
      ...['E', String(event.seq), JSON.stringify(event)],
      ...['S', '{"s":1}'],
      ...['B', '{"b":1}'],
      ...['A', '6', '5-1'],
      ...['A', '7', '6-2'],
    ]);
  });

  it('carries an output of the machine as it is: nothing is added to what the machine let out', () => {
    const snapshot = ROUND_SNAPSHOT_EXAMPLES.RUNNING;
    expect(writeOpOf({ kind: 'SNAPSHOT', snapshot })).toEqual({ kind: 'SNAPSHOT', json: JSON.stringify(snapshot) });
    const cursor = { chainIndex: 3, roundId: 'r-1', updatedAtMs: 1 };
    expect(writeOpOf({ kind: 'CHAIN_CURSOR', cursor })).toEqual({ kind: 'CHAIN_CURSOR', chainIndex: 3, json: JSON.stringify(cursor) });
  });

  it('reads the reply of the script; a reply it does not understand is never a success', () => {
    expect(decodeWriteReply(['OK', '41'])).toEqual({ ok: true, lastSeq: 41 });
    expect(decodeWriteReply(['STALE_EPOCH'])).toEqual({ ok: false, rejection: 'STALE_EPOCH' });
    expect(decodeWriteReply(['SEQ_MISMATCH'])).toEqual({ ok: false, rejection: 'SEQ_MISMATCH' });
    expect(decodeWriteReply(['CHAIN_INDEX_NOT_INCREASING'])).toEqual({ ok: false, rejection: 'CHAIN_INDEX_NOT_INCREASING' });
    for (const reply of [null, undefined, 'OK', ['OK'], ['OK', 'x'], ['OK', 41], [], ['SOMETHING_ELSE'], 1]) {
      expect(decodeWriteReply(reply)).toEqual({ ok: false, rejection: 'BAD_BATCH' });
    }
  });

  it('the scripts check the epoch before any write, and never give a key a time to live', () => {
    const firstWrite = ENGINE_WRITE_SCRIPT.search(/redis\.call\('(XADD|SET|PUBLISH|XACK)'/);
    expect(ENGINE_WRITE_SCRIPT.indexOf("return {'STALE_EPOCH'}")).toBeGreaterThan(0);
    expect(ENGINE_WRITE_SCRIPT.indexOf("return {'STALE_EPOCH'}")).toBeLessThan(firstWrite);
    for (const script of [ENGINE_WRITE_SCRIPT, CLAIM_EPOCH_SCRIPT]) {
      expect(script).not.toMatch(/EXPIRE|SETEX|'PX'|'EX'|KEEPTTL|MAXLEN|MINID|\bDEL\b|XTRIM|XDEL/i);
    }
  });
});
