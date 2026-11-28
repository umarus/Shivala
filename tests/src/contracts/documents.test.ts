import {
  BET_REJECTION_CODES,
  CANCEL_REJECTION_CODES,
  CASHOUT_REJECTION_CODES,
  CLIENT_MESSAGE_CATALOG,
  SERVER_MESSAGE_CATALOG,
  parseClientMessage,
  parseServerMessage,
} from '@shivala/protocol';
import { WALLET_CALLS, walletProtocolErrorSchema } from '@shivala/wallet-connector';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { codeBlocks, readDoc, sectionOf, tableRows } from './spec.js';

/**
 * Critical reading of PROTOCOL.md, WALLET-API.md and FAIRNESS.md against the specification, the
 * decisions and the code, for the part a machine can check. The rest of the reading is in
 * docs/TEST-REPORT.md §6. A statement that a document gets wrong, or no longer gets right, is
 * an `it.fails` with its gap number: it turns red the day the document is corrected, which is
 * the signal to close the gap.
 */

const protocolDoc = readDoc('PROTOCOL.md');
const walletDoc = readDoc('WALLET-API.md');
const fairnessDoc = readDoc('FAIRNESS.md');

const backticked = (text: string): readonly string[] => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');

describe('PROTOCOL.md against the exported contract', () => {
  it('§4: the overview lists every message, with the right direction, origin and audience', () => {
    const rows = tableRows(sectionOf(protocolDoc, 4));
    const listed = rows.map(([sense = '', name = '', origin = '', audience = '']) => ({
      type: backticked(name)[0] ?? '',
      client: sense.startsWith('Client'),
      inSpec: origin.startsWith('SPEC'),
      audience,
    }));
    const catalogue = [
      ...CLIENT_MESSAGE_CATALOG.map((descriptor) => ({ type: descriptor.type, client: true, inSpec: descriptor.inSpec, audience: '—' })),
      ...SERVER_MESSAGE_CATALOG.map((descriptor) => ({
        type: descriptor.type,
        client: false,
        inSpec: descriptor.inSpec,
        audience: descriptor.audience === 'ALL' ? 'Tous' : 'Le joueur',
      })),
    ];
    const byType = (a: { type: string }, b: { type: string }): number => a.type.localeCompare(b.type);
    expect([...listed].sort(byType)).toEqual([...catalogue].sort(byType));
  });

  it('every JSON example of the document is a valid message of exactly one direction', () => {
    const blocks = codeBlocks(protocolDoc, 'json');
    expect(blocks.length).toBeGreaterThanOrEqual(22);
    const seen = new Set<string>();
    for (const block of blocks) {
      const asClient = parseClientMessage(block);
      const asServer = parseServerMessage(block);
      expect(Number(asClient.ok) + Number(asServer.ok), block).toBe(1);
      seen.add(asClient.ok ? asClient.value.type : asServer.ok ? asServer.value.type : '?');
    }
    const all = [...CLIENT_MESSAGE_CATALOG, ...SERVER_MESSAGE_CATALOG].map((descriptor) => descriptor.type);
    expect([...seen].sort()).toEqual([...all].sort());
  });

  it('the refusal codes written for bet.rejected, bet.cancel_rejected and bet.cashout_rejected are the exported ones', () => {
    const codesAfter = (heading: string): readonly string[] => {
      const start = protocolDoc.indexOf(heading);
      expect(start, heading).toBeGreaterThan(-1);
      const row = protocolDoc
        .slice(start)
        .split('\n')
        .find((line) => line.startsWith('| `code`'));
      return backticked(row ?? '').filter((name) => /^[A-Z_]+$/.test(name));
    };
    expect(codesAfter('### 5.10 `bet.rejected`')).toEqual([...BET_REJECTION_CODES]);
    expect(codesAfter('### 6.2 `bet.cancel_rejected`')).toEqual([...CANCEL_REJECTION_CODES]);
    expect(codesAfter('### 6.3 `bet.cashout_rejected`')).toEqual([...CASHOUT_REJECTION_CODES]);
  });

  it.fails('EC-25 — §2.4 should name every message that can leave before round.crashed, history.rounds and round.voided included', () => {
    const start = protocolDoc.indexOf('### 2.4');
    const section = protocolDoc.slice(start, protocolDoc.indexOf('### 2.5'));
    expect(section).toContain('history.rounds');
    expect(section).toContain('round.voided');
  });

  it.fails('EC-41 — the additions of §6 should no longer be "à valider par Awa" (D-029, J1-A2)', () => {
    expect(protocolDoc).not.toContain('à valider par Awa');
  });
});

describe('WALLET-API.md against the exported contract', () => {
  it('every JSON example of the document is valid for one of the wallet schemas', () => {
    const schemas: readonly v.GenericSchema[] = [
      ...Object.values(WALLET_CALLS).flatMap((call) => [call.requestSchema, call.responseSchema]),
      walletProtocolErrorSchema,
    ];
    const blocks = codeBlocks(walletDoc, 'json');
    expect(blocks.length).toBeGreaterThanOrEqual(15);
    for (const block of blocks) {
      const value: unknown = JSON.parse(block);
      expect(schemas.some((schema) => v.safeParse(schema, value).success), block).toBe(true);
    }
  });

  it('the document still lists the three open questions that money rules depend on (P-1, P-2, P-3)', () => {
    const questions = tableRows(sectionOf(walletDoc, 10)).map(([number = '']) => number);
    expect(questions).toEqual(['P-1', 'P-2', 'P-3', 'P-4', 'P-5', 'P-6', 'P-7', 'P-8', 'P-9', 'P-10', 'P-11', 'P-12']);
  });
});

describe('FAIRNESS.md against the decisions (gap EC-19, still open)', () => {
  it.fails('EC-19 — §2 should say that the edge and the maximum multiplier of a round are published in round.betting (D-039)', () => {
    expect(sectionOf(fairnessDoc, 2)).toMatch(/houseEdgeBps/);
  });

  it.fails('EC-19 — §2 should say where the seed of a voided round is revealed (round.voided)', () => {
    expect(sectionOf(fairnessDoc, 2)).toContain('round.voided');
  });

  it.fails('EC-19 — §6 should no longer describe a configuration that stores the edge as a fraction (D-040 replaced `houseEdge` by `houseEdgeBps`)', () => {
    expect(sectionOf(fairnessDoc, 6)).not.toMatch(/`houseEdge` = 0,03/);
  });

  it.fails('EC-19 — §10 should no longer present R-2 and R-4 as rules to come (D-020, D-022 are decided)', () => {
    expect(sectionOf(fairnessDoc, 10)).not.toContain('seront reportées');
  });

  it('the document does describe the chain the way the protocol relies on it: the published hash is the previous seed', () => {
    expect(sectionOf(fairnessDoc, 3)).toContain("L'empreinte publiée avant une manche est la graine révélée par la manche précédente");
  });
});
