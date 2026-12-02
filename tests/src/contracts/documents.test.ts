import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  BET_REJECTION_CODES,
  CANCEL_REJECTION_CODES,
  CASHOUT_REJECTION_CODES,
  CLIENT_MESSAGE_CATALOG,
  OPERATIONAL_ALERTS,
  PROTOCOL_VERSION,
  SERVER_MESSAGE_CATALOG,
  SERVER_MESSAGE_EXAMPLES,
  parseClientMessage,
  parseServerMessage,
} from '@shivala/protocol';
import { WALLET_CALLS, WALLET_CONTRACT_VERSION, walletProtocolErrorSchema } from '@shivala/wallet-connector';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { codeBlocks, readDoc, sectionOf, tableRows } from './spec.js';

/**
 * Critical reading of PROTOCOL.md, WALLET-API.md and FAIRNESS.md against the specification, the
 * decisions and the code, for the part a machine can check. The rest of the reading is in
 * docs/TEST-REPORT.md §6. A statement that a document gets wrong, or no longer gets right, is
 * an `it.fails` with its gap number: it turns red the day the document is corrected, which is
 * the signal to close the gap.
 *
 * J1-CS1: the `it.fails` of EC-19, EC-25 and EC-41 (point 1) turned red after the corrections
 * of Koffi and Yao. Each corrected passage was read again before its test became an ordinary
 * one; the tests now pin the corrected statement.
 */

/** A file of the repository root (CHANGELOG.md, a package README). */
const readRootFile = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8');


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

  it('EC-25 — §2.4 names the five messages that carry a result, and gives the rule of history.rounds and voided.rounds', () => {
    const start = protocolDoc.indexOf('### 2.4');
    const section = protocolDoc.slice(start, protocolDoc.indexOf('### 2.5'));
    expect(section).toContain('history.rounds');
    expect(section).toContain('round.voided');
    // The rule I asked for, in its words: only recorded outcomes, never the round in progress.
    expect(section).toMatch(/uniquement des manches dont l'arrêt ou l'invalidation est enregistré/);
    expect(section).toMatch(/jamais l'identifiant de la manche en cours/);
    expect(section).toContain('openRoundId');
    // The five carriers the section names are the five the schemas have (secrecy.test.ts).
    expect(section).toMatch(/Cinq messages ont les champs `crashPoint` et `seed`/);
    for (const carrier of ['round.crashed', 'round.voided', 'state.sync', 'history.rounds', 'voided.rounds']) {
      expect(section, carrier).toContain(`\`${carrier}\``);
    }
  });

  it('EC-41 (1) — the additions of §6 are no longer "à valider par Awa" (D-044)', () => {
    expect(protocolDoc).not.toContain('à valider par Awa');
    expect(protocolDoc).toContain('D-044');
  });

  it('the document states the protocol version the code exports, and what each version since the first changed', () => {
    // J2-S1: versions 4, 5 and 6 were examined field by field (secrecy.test.ts) before this
    // number was accepted here.
    // J3-S1: version 7 examined the same way (idempotency.test.ts: one message, one opaque
    // token, no field that names a player; front-door integration tests for the running proof).
    expect(PROTOCOL_VERSION).toBe(7);
    expect(protocolDoc).toContain(`Version du protocole : **${String(PROTOCOL_VERSION)}**`);
    for (let version = 2; version <= PROTOCOL_VERSION; version += 1) {
      expect(protocolDoc, `version ${String(version)}`).toMatch(new RegExp(`### 3\\.${String(version - 1)} Version ${String(version)} `));
    }
  });

  it('EC-21, EC-42 — a refused bet no longer promises "nothing stays debited", and bet.cashed shows a balance the wallet returned', () => {
    const rejected = protocolDoc.slice(protocolDoc.indexOf('### 5.10'), protocolDoc.indexOf('### 5.11'));
    expect(rejected).not.toMatch(/rien ne reste débité/i);
    expect(rejected).toMatch(/tout prélèvement fait pour elle est annulé/);
    expect(rejected).toMatch(/sans attendre la fin de l'annulation du débit/);
    const cashed = protocolDoc.slice(protocolDoc.indexOf('### 5.11'), protocolDoc.indexOf('### 5.12'));
    expect(cashed).toMatch(/jamais un solde augmenté du gain/);
    // The example: the balance after the stake was debited, the payout not added by the game.
    const example = SERVER_MESSAGE_EXAMPLES['bet.cashed'];
    const accepted = SERVER_MESSAGE_EXAMPLES['bet.accepted'];
    expect(example.balance).toBe(accepted.balance);
    expect(cashed).toContain(`"balance": ${String(example.balance)}`);
  });

  it('D-054 — the document tells the player that a refused or cancelled bet frees its slot, and that a new bet needs a new requestId', () => {
    const start = protocolDoc.indexOf('### 2.6');
    expect(start).toBeGreaterThan(-1);
    const section = protocolDoc.slice(start, protocolDoc.indexOf('\n## ', start));
    expect(section).toMatch(/D-054/);
    expect(section).toMatch(/nouveau `requestId`/);
  });

  it('EC-41 (6) CLOSED (J2-A2), confirmed by the tester (J3-S0) — CHANGELOG.md names every contract addition of J3-A0, and neither file announces changes "not yet made"', () => {
    // J3-S1: the half of this test that asked for the CURRENT version is the next one (EC-58):
    // version 7 arrived and the two files were not followed. What J2-A2 fixed stays fixed.
    const changelog = readRootFile('CHANGELOG.md');
    const readme = readRootFile('packages/protocol/README.md');
    expect(changelog).toContain('protocole version 6');
    expect(changelog).not.toMatch(/Changements? annoncés?, pas encore faits?/);
    expect(readme).not.toContain('Protocole version 1');
    // The changelog names every contract addition of J3-A0 (D-090 to D-093).
    for (const name of ['engineActiveLock', 'sessionGeneration', 'sessionOwnerKey', 'gateway.session_opened', 'INTERNAL_AUTH_HEADERS', 'ROUND_LEFT_OPEN', 'voidedRoundsTotalsSchema']) {
      expect(changelog, name).toContain(name);
    }
  });

  it.fails('EC-58 — CHANGELOG.md and the README of @shivala/protocol should state protocol version 7 and name `session.open` (same defect as EC-41 (6), one version later)', () => {
    // Version 7 changes how EVERY client connects (first frame, token). The two files a
    // developer reads first still say "version 6" and do not name the message. Asked by Yao
    // to the coordinator on 2026-12-02; not done. Minor, documentation. Owner: Awa / coordinator.
    const changelog = readRootFile('CHANGELOG.md');
    const readme = readRootFile('packages/protocol/README.md');
    expect(changelog).toContain(`protocole version ${String(PROTOCOL_VERSION)}`);
    expect(readme).toContain(`Protocole version ${String(PROTOCOL_VERSION)}`);
    expect(changelog).toContain('session.open');
    expect(readme).toContain('session.open');
  });

  it('J3-S1 — FACT: version 7 is in use by every client and is not validated by the architect yet; the document says so in three places', () => {
    // Not a defect of the document, which is honest. It is a state to close (J3-A1): this test
    // fails the day the mention disappears, and must then be replaced by the decision number.
    // (The check of EC-41 (1), above, looks for the words "à valider par Awa": version 7 is
    // written "à valider par la relecture d'Awa" and does not trip it. Said here so that nobody
    // reads EC-41 (1) as "nothing awaits validation".)
    expect(protocolDoc.match(/à valider par la relecture d'Awa/g)?.length).toBe(3);
    expect(protocolDoc).toMatch(/### 3\.6 Version 7 \(J3-Y1\) — à valider/);
  });

  it('EC-56 CLOSED (Awa, 2026-12-02), confirmed by the tester (J3-S1) — the README of @shivala/protocol describes src/shared and src/internal: twenty alert codes, gateway-sessions.ts, internal-auth.ts, session-admission.ts and the separate simulated entry', () => {
    const readme = readRootFile('packages/protocol/README.md');
    expect(Object.keys(OPERATIONAL_ALERTS)).toHaveLength(20);
    expect(readme).not.toMatch(/quinze codes|dix-neuf codes/);
    expect(readme).toContain('vingt codes');
    expect(readme).toContain('`gateway-sessions.ts`');
    expect(readme).toContain('`internal-auth.ts`');
    expect(readme).toContain('`session-admission.ts`');
    expect(readme).toContain('@shivala/protocol/simulated');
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

  it('the document lists fourteen questions to the wallet team; P-3 (a debit received after its rollback) comes first and has a section of its own', () => {
    const questions = tableRows(sectionOf(walletDoc, 10)).map(([number = '']) => number);
    // draft.2: P-3 was moved to the top (priority), P-13 (signed answers) and P-14 (a credit
    // that cannot succeed) were added. No question of draft.1 was dropped.
    expect(questions[0]).toBe('P-3');
    expect([...questions].sort()).toEqual(Array.from({ length: 14 }, (_, index) => `P-${String(index + 1)}`).sort());
    const priority = walletDoc.slice(walletDoc.indexOf('### 10.1'), walletDoc.indexOf('### 10.2'));
    expect(priority).toMatch(/P-3/);
    expect(priority).toMatch(/débit reçu après son annulation/);
  });

  it('the document states the contract version the code exports, and says what draft.2 changed', () => {
    expect(WALLET_CONTRACT_VERSION).toBe('1.0.0-draft.2');
    expect(walletDoc).toContain(`\`${WALLET_CONTRACT_VERSION}\``);
    const history = walletDoc.slice(walletDoc.indexOf('## Historique des versions'), walletDoc.indexOf('## 1. '));
    for (const change of ['DEBIT_ROLLED_BACK', 'playerId', 'txId']) {
      expect(history, change).toContain(change);
    }
  });

  it('EC-31 — §2.4 asks the wallet to echo the txId, and §7.7 says plainly that answers are not signed', () => {
    const echo = walletDoc.slice(walletDoc.indexOf('### 2.4'), walletDoc.indexOf('## 3. '));
    expect(echo).toContain('txId');
    expect(walletDoc).toMatch(/### 7\.7 Réponses du portefeuille : non signées dans cette version/);
  });

  it('EC-37 — §7.3 keeps a nonce 90 seconds, longer than the 60 seconds a request stays acceptable', () => {
    const verification = walletDoc.slice(walletDoc.indexOf('### 7.3'), walletDoc.indexOf('### 7.4'));
    expect(verification).toMatch(/90 dernières secondes/);
    expect(verification).not.toMatch(/60 dernières secondes/);
  });
});

describe('FAIRNESS.md against the decisions (gap EC-19, closed by J1-CK1)', () => {
  it('EC-19 — the header says which text is normative: §6 of the document (D-040)', () => {
    const header = fairnessDoc.slice(0, fairnessDoc.indexOf('## 1. '));
    expect(header).toMatch(/le §6 de ce document fait foi/);
    expect(header).not.toMatch(/SPEC\.md`?\]?\(?[^)]*\)? §4,? qui fait foi/);
  });

  it('EC-19 — §2 says that the edge and the maximum multiplier of a round are published in round.betting (D-039)', () => {
    const section = sectionOf(fairnessDoc, 2);
    expect(section).toMatch(/houseEdgeBps/);
    expect(section).toMatch(/maxMultiplierCents/);
    expect(section).toContain('round.betting');
  });

  it('EC-19 — §2 says where the seed of a voided round is revealed (round.voided)', () => {
    expect(sectionOf(fairnessDoc, 2)).toContain('round.voided');
  });

  it('EC-19 — §6 no longer describes a configuration that stores the edge as a fraction (D-040)', () => {
    expect(sectionOf(fairnessDoc, 6)).not.toMatch(/`houseEdge` = 0,03/);
  });

  it('EC-19 — §10 no longer presents R-2 and R-4 as rules to come (D-020, D-022)', () => {
    expect(sectionOf(fairnessDoc, 10)).not.toContain('seront reportées');
  });

  it('EC-20 — §5.1 gives the three results of the tool with their exit codes, and reserves "vérifiée" for a compared crash point', () => {
    const section = sectionOf(fairnessDoc, 5);
    const rows = tableRows(section.slice(section.indexOf('| Dernière ligne')));
    const codes = Object.fromEntries(rows.map(([label = '', code = '']) => [code, label]));
    expect(codes['0']).toContain('manche vérifiée');
    expect(codes['1']).toContain('ÉCHEC');
    expect(codes['3']).toContain('non comparé');
    expect(section).toMatch(/Le code 3 n'est pas une réussite/);
    for (const verdict of ['VERIFIED', 'CHAIN_ONLY', 'FAILED']) {
      expect(section).toContain(verdict);
    }
  });

  it('D-055, D-056 — the document tells the player about the 24-hour notice and the public log of voided rounds, and what remains to be believed', () => {
    const section11 = sectionOf(fairnessDoc, 11);
    expect(section11).toMatch(/24 heures/);
    expect(section11).toMatch(/journal/i);
    expect(sectionOf(fairnessDoc, 12)).toMatch(/croire sur parole/);
  });

  it('the document does describe the chain the way the protocol relies on it: the published hash is the previous seed', () => {
    expect(sectionOf(fairnessDoc, 3)).toContain("L'empreinte publiée avant une manche est la graine révélée par la manche précédente");
  });
});
