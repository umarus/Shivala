import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS,
  NOTICE_BOUND_PENDING_CHANGES_MAX,
  NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY,
} from '../shared/draw-parameter-notice.js';
import { ERROR_CODES } from '../shared/error-codes.js';
import { CLIENT_MESSAGE_CATALOG, CLIENT_MESSAGE_TYPES, SERVER_MESSAGE_CATALOG, SERVER_MESSAGE_TYPES } from './catalog.js';
import { SESSION_OPEN_TIMEOUT_MS } from './client-messages.js';
import { PROTOCOL_VERSION } from './common.js';
import { CLIENT_MESSAGE_EXAMPLES, SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { protocolV8 } from './index.js';
import { parseClientMessage, parseServerMessage } from './parse.js';
import { HISTORY_MAX_ROUNDS, VOIDED_MAX_ROUNDS, WS_CLOSE_CATALOG, WS_CLOSE_CODES } from './server-messages.js';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * docs/PROTOCOL.md is the contract read by humans: every JSON block it contains is validated
 * against the schemas, so that the document cannot drift from the code.
 */

const DOCUMENT = readFileSync(new URL('../../../../docs/PROTOCOL.md', import.meta.url), 'utf8');

interface JsonBlock {
  readonly line: number;
  readonly text: string;
  /** `8` for a block fenced ```json v8 (§9), `7` for a plain ```json block. */
  readonly version: 7 | 8;
}

function extractJsonBlocks(markdown: string): JsonBlock[] {
  const blocks: JsonBlock[] = [];
  const pattern = /^```json([^\n]*)\n([\s\S]*?)^```/gm;
  for (const match of markdown.matchAll(pattern)) {
    const line = markdown.slice(0, match.index).split('\n').length;
    blocks.push({ line, text: match[2] ?? '', version: (match[1] ?? '').trim() === 'v8' ? 8 : 7 });
  }
  return blocks;
}

/** Text of the section whose heading starts with `prefix`, up to the next heading of the same level. */
function sectionOf(markdown: string, prefix: string): string {
  const start = markdown.indexOf(`\n${prefix}`);
  if (start < 0) return '';
  const end = markdown.indexOf('\n## ', start + 1);
  return markdown.slice(start, end < 0 ? undefined : end);
}

const ALL_BLOCKS = extractJsonBlocks(DOCUMENT);
/** The version 7 examples; the version 8 ones (§9) are checked by their own test, below. */
const BLOCKS = ALL_BLOCKS.filter((block) => block.version === 7);
const V8_BLOCKS = ALL_BLOCKS.filter((block) => block.version === 8);
const CLIENT_TYPES: readonly string[] = CLIENT_MESSAGE_TYPES;
const SERVER_TYPES: readonly string[] = SERVER_MESSAGE_TYPES;

const typeOfBlock = (block: JsonBlock): string => {
  const value: unknown = JSON.parse(block.text);
  return isRecord(value) && typeof value['type'] === 'string' ? value['type'] : '';
};

describe('docs/PROTOCOL.md', () => {
  it('finds the JSON blocks of the document', () => {
    expect(BLOCKS.length).toBeGreaterThanOrEqual(CLIENT_TYPES.length + SERVER_TYPES.length);
    // No fenced block is closed twice or left open: fences come in pairs.
    expect((DOCUMENT.match(/^```/gm) ?? []).length % 2).toBe(0);
  });

  it.each(BLOCKS)('the JSON block at line $line is a valid message of the protocol', (block) => {
    let value: unknown;
    expect(() => {
      value = JSON.parse(block.text);
    }).not.toThrow();
    const type = typeOfBlock(block);
    expect(type).not.toBe('');
    if (CLIENT_TYPES.includes(type)) {
      expect(parseClientMessage(value)).toEqual({ ok: true, value });
      expect(parseClientMessage(block.text)).toEqual({ ok: true, value });
    } else {
      expect(parseServerMessage(value)).toEqual({ ok: true, value });
      expect(parseServerMessage(block.text)).toEqual({ ok: true, value });
    }
  });

  it.each(V8_BLOCKS)('the version 8 JSON block at line $line is a valid version 8 message, in §9 only', (block) => {
    const value: unknown = JSON.parse(block.text);
    const type = typeOfBlock(block);
    expect(block.line).toBeGreaterThan(DOCUMENT.split('\n').findIndex((line) => line.startsWith('## 9. ')));
    if ((protocolV8.CLIENT_MESSAGE_TYPES as readonly string[]).includes(type)) expect(protocolV8.parseClientMessage(value)).toEqual({ ok: true, value });
    else expect(protocolV8.parseServerMessage(value)).toEqual({ ok: true, value });
  });

  it('§9 shows the version 8 example of every message that changed, and of each scope of game.state', () => {
    const documented = V8_BLOCKS.map((block) => JSON.parse(block.text) as unknown);
    const changed = [...protocolV8.CLIENT_MESSAGE_CATALOG, ...protocolV8.SERVER_MESSAGE_CATALOG].filter((descriptor) => descriptor.changedIn8).map((descriptor) => descriptor.type);
    const examples: Record<string, unknown> = { ...protocolV8.CLIENT_MESSAGE_EXAMPLES, ...protocolV8.SERVER_MESSAGE_EXAMPLES };
    for (const type of changed) expect(documented, type).toContainEqual(examples[type]);
    for (const example of [...Object.values(protocolV8.GAME_STATE_EXAMPLES), protocolV8.SESSION_OPEN_WITH_TOKEN_EXAMPLE, protocolV8.STATE_SYNC_XOF_SUSPENDED_EXAMPLE]) {
      expect(documented).toContainEqual(example);
    }
    // The version and the table of changes are in §3, like every version.
    expect(DOCUMENT).toMatch(/^### 3\.7 Version 8 \(J6-Y1\)/m);
    expect(DOCUMENT).toContain('`protocolV8`');
  });

  it.each([...CLIENT_TYPES, ...SERVER_TYPES])('has a heading and a JSON example for %s', (type) => {
    expect(DOCUMENT).toMatch(new RegExp(`^### \\d+\\.\\d+ \`${type.replace('.', '\\.')}\` — `, 'm'));
    expect(BLOCKS.map(typeOfBlock)).toContain(type);
  });

  it('shows the exported example of every message', () => {
    const documented = BLOCKS.map((block) => JSON.parse(block.text) as unknown);
    for (const example of [...Object.values(CLIENT_MESSAGE_EXAMPLES), ...Object.values(SERVER_MESSAGE_EXAMPLES)]) {
      expect(documented, example.type).toContainEqual(example);
    }
  });

  it('documents the additions in their own section, and the SPEC §5 messages in theirs', () => {
    const spec = sectionOf(DOCUMENT, '## 5. ');
    const additions = sectionOf(DOCUMENT, '## 6. ');
    expect(additions).toContain('hors SPEC §5');
    expect(additions).toContain('validés (D-044');
    for (const descriptor of [...CLIENT_MESSAGE_CATALOG, ...SERVER_MESSAGE_CATALOG]) {
      const heading = '`' + descriptor.type + '` — ';
      expect(spec.includes(heading), `${descriptor.type} in §5`).toBe(descriptor.inSpec);
      expect(additions.includes(heading), `${descriptor.type} in §6`).toBe(!descriptor.inSpec);
    }
  });

  it('documents D-039 on round.betting as a product addition to SPEC §5', () => {
    const betting = DOCUMENT.slice(DOCUMENT.indexOf('### 5.1 '), DOCUMENT.indexOf('### 5.2 '));
    expect(betting).toContain('D-039');
    expect(betting).toContain('houseEdgeBps');
    expect(betting).toContain('maxMultiplierCents');
    expect(betting).toMatch(/Ajout à SPEC §5, décidé par le produit/);
  });

  it('shows state.sync during betting, after the crash and after a cashout confirmed in the previous round', () => {
    const documented = BLOCKS.map((block) => JSON.parse(block.text) as unknown);
    for (const name of ['BETTING', 'RUNNING', 'CRASHED', 'AFTER_CASHOUT', 'VOIDED'] as const) {
      expect(documented, name).toContainEqual(STATE_SYNC_EXAMPLES[name]);
    }
  });

  it('documents D-046 on round.betting and publicConfig in every form of the round of state.sync', () => {
    const betting = DOCUMENT.slice(DOCUMENT.indexOf('### 5.1 '), DOCUMENT.indexOf('### 5.2 '));
    expect(betting).toContain('D-046');
    for (const key of Object.keys(SERVER_MESSAGE_EXAMPLES['round.betting'].publicConfig)) {
      expect(betting, key).toContain('`' + key + '`');
    }
    const sync = DOCUMENT.slice(DOCUMENT.indexOf('### 5.12 '), DOCUMENT.indexOf('## 6. '));
    expect(sync.match(/^\| `(BETTING|RUNNING|SETTLED)` \|.*`publicConfig`/gm) ?? []).toHaveLength(3);
    expect(sync).toContain('previousRoundBets');
    expect(sync).toContain('PublicRoundSnapshot');
    expect(sync).toContain('playerState');
  });

  it('no longer presents anything as waiting for a validation that was given (D-044)', () => {
    expect(DOCUMENT).not.toMatch(/à valider par Awa/);
    expect(DOCUMENT).not.toMatch(/Attend la relecture/);
    for (const decision of ['D-044', 'D-045', 'D-046', 'D-047', 'D-053']) {
      expect(DOCUMENT, decision).toContain(decision);
    }
    expect(DOCUMENT).toContain('§8.8');
  });

  it('§2.4 names the five messages that carry an outcome, history.rounds, voided.rounds and round.voided included (EC-25)', () => {
    const secrecy = DOCUMENT.slice(DOCUMENT.indexOf('### 2.4 '), DOCUMENT.indexOf('### 2.5 '));
    const carriers = SERVER_MESSAGE_CATALOG.filter((descriptor) => descriptor.mayCarryOutcome).map((descriptor) => descriptor.type);
    expect(carriers).toHaveLength(5);
    for (const type of carriers) expect(secrecy, type).toContain('`' + type + '`');
    expect(secrecy).toContain('openRoundId');
    // The sentence that lists the messages WITHOUT an outcome names none of the carriers.
    const without = secrecy.split('\n').find((line) => line.startsWith('- **Messages sans résultat.**')) ?? '';
    expect(without).toContain('`round.betting`');
    expect(without).not.toContain('`history.rounds`');
    expect(without).not.toContain('`voided.rounds`');
    for (const type of ['balance.updated', 'parameters.announced', 'parameters.schedule']) {
      expect(without, type).toContain('`' + type + '`');
    }
    expect(without).not.toContain('`round.voided`');
    expect(without).not.toContain('`round.crashed`');
  });

  it('says that a refused or cancelled bet frees its slot', () => {
    const slots = DOCUMENT.slice(DOCUMENT.indexOf('### 2.6 '), DOCUMENT.indexOf('## 3. '));
    expect(slots).toMatch(/refusée .* ou annulée .* le libère/);
    expect(slots).toContain('SLOT_TAKEN');
  });

  it('says that bet.cancel has no requestId on purpose, and how a replay is answered (D-062, EC-28)', () => {
    const idempotency = DOCUMENT.slice(DOCUMENT.indexOf('### 2.3 '), DOCUMENT.indexOf('### 2.4 '));
    expect(idempotency).toContain('exception voulue');
    expect(idempotency).toContain('D-062');
    expect(idempotency).toContain('La mise est la clé d\'idempotence');
    expect(idempotency).toMatch(/tout rejeu .* reçoit de nouveau `bet\.cancelled`/);
    expect(idempotency).toMatch(/refus n'est pas mémorisé/);
    expect(idempotency).toContain('`BET_NOT_ACTIVE`');
    for (const section of ['### 5.7 ', '### 6.1 ', '### 6.2 ']) {
      const start = DOCUMENT.indexOf(section);
      const text = DOCUMENT.slice(start, DOCUMENT.indexOf('\n### ', start + 1));
      expect(text, section).not.toMatch(/^\| `requestId` \|/m);
    }
  });

  it('limits REQUEST_ID_CONFLICT to bet.place and gives the scope of a requestId (D-062, EC-29)', () => {
    const idempotency = DOCUMENT.slice(DOCUMENT.indexOf('### 2.3 '), DOCUMENT.indexOf('### 2.4 '));
    expect(idempotency).toContain('`REQUEST_ID_CONFLICT` ne concerne que `bet.place`');
    expect(idempotency).toContain('unique pour tout le jeu');
    expect(idempotency).toContain('générateur cryptographique');
    expect(idempotency).not.toMatch(/n'est pas fixée/);
  });

  it('§2.4 gives the rule of history.rounds: recorded outcomes only, never the round in progress (EC-25)', () => {
    const secrecy = DOCUMENT.slice(DOCUMENT.indexOf('### 2.4 '), DOCUMENT.indexOf('### 2.5 '));
    expect(secrecy).toContain('uniquement des manches dont l\'arrêt ou l\'invalidation est enregistré');
    expect(secrecy).toContain('jamais l\'identifiant de la manche en cours');
  });

  it('§5.10 no longer promises that nothing stays debited (D-057, W-3, EC-21)', () => {
    const rejected = DOCUMENT.slice(DOCUMENT.indexOf('### 5.10 '), DOCUMENT.indexOf('### 5.11 '));
    expect(rejected).not.toContain('rien ne reste débité');
    expect(rejected).toContain('tout prélèvement est annulé');
    expect(rejected).toContain('D-057');
    expect(rejected).toContain('`WALLET_UNAVAILABLE`');
  });

  it('§5.11 says that balance is the last balance returned by the wallet, never one increased by the payout (D-062, EC-42)', () => {
    const cashed = DOCUMENT.slice(DOCUMENT.indexOf('### 5.11 '), DOCUMENT.indexOf('### 5.12 '));
    expect(cashed).toContain('Dernier solde rendu par le portefeuille');
    expect(cashed).toContain('jamais un solde augmenté du gain');
    const example = SERVER_MESSAGE_EXAMPLES['bet.cashed'];
    // The example does not add the payout to the balance read after the debit of the stake.
    expect(example.balance).toBe(SERVER_MESSAGE_EXAMPLES['bet.accepted'].balance);
  });

  it('explains SLOT_TAKEN and the new requestId of a bet placed on a freed slot (D-054)', () => {
    const slots = DOCUMENT.slice(DOCUMENT.indexOf('### 2.6 '), DOCUMENT.indexOf('## 3. '));
    expect(slots).toContain('D-054');
    expect(slots).toContain('nouveau `requestId`');
    expect(slots).toMatch(/`CANCELLED` .* n'est jamais listée/);
  });

  it('describes what the player sees of D-055 and D-056, with the messages of J2-Y1 that carry them', () => {
    const betting = DOCUMENT.slice(DOCUMENT.indexOf('### 5.1 '), DOCUMENT.indexOf('### 5.2 '));
    expect(betting).toContain('D-055');
    expect(betting).toContain('24 heures');
    expect(betting).toContain('`parameters.announced`');
    expect(betting).toContain('`openedAtMs`');
    const voided = DOCUMENT.slice(DOCUMENT.indexOf('### 6.4 '), DOCUMENT.indexOf('### 6.5 '));
    expect(voided).toContain('D-056');
    expect(voided).toContain('`ENGINE_FAILOVER`');
    expect(voided).toContain('`ENGINE_ABORT`');
    expect(voided).toMatch(/^\| `reason` \|/m);
    expect(voided).toContain('`voided.rounds`');
    // Nothing is left "to come": what J1-CY2 announced for J2-Y1 is defined.
    expect(DOCUMENT).not.toContain('À venir (J2-Y1)');
    expect(DOCUMENT).not.toContain("n'existe pas dans cette version");
    expect(Object.keys(SERVER_MESSAGE_EXAMPLES['round.voided'])).toContain('reason');
  });

  it('no longer presents versions 4 and 5 as proposals: they are validated (D-071, D-077)', () => {
    expect(DOCUMENT).not.toMatch(/proposition/i);
    expect(DOCUMENT).not.toMatch(/proposé/i);
    for (const type of ['balance.updated', 'state.request', 'parameters.announced', 'parameters.request', 'parameters.schedule', 'voided.request', 'voided.rounds']) {
      const start = DOCUMENT.search(new RegExp(`^### \\d+\\.\\d+ \`${type.replace('.', '\\.')}\` — `, 'm'));
      expect(start, type).toBeGreaterThan(0);
      const section = DOCUMENT.slice(start, DOCUMENT.indexOf('\n### ', start + 1));
      expect(section, type).toContain('> **Ajout de J2-Y1, validé (D-071');
    }
    expect(DOCUMENT).toContain('Les versions 4 et 5 sont validées');
    expect(DOCUMENT).toContain('### 3.3 Version 4 (J2-Y1) — validée (D-071)');
    expect(DOCUMENT).toContain('### 3.4 Version 5 (J2-Y1b) — validée (D-077)');
  });

  it('says how the notice period is checked from outside, and what cannot be checked yet (EC-46)', () => {
    const schedule = DOCUMENT.slice(DOCUMENT.indexOf('### 6.13 '), DOCUMENT.indexOf('### 6.14 '));
    expect(schedule).toContain("Vérifier le préavis de l'extérieur");
    expect(schedule).toContain('à sa propre horloge');
    expect(schedule).toContain('`openedAtMs`');
    expect(schedule).toContain('antidaté');
    expect(schedule).toContain('`pending` est complet');
    expect(schedule).toContain("Ce qui reste invérifiable de l'extérieur");
    expect(schedule).toContain(String(SERVER_MESSAGE_EXAMPLES['parameters.schedule'].noticeMs));
  });

  it('gives the rule of a player who stayed connected: state.request, never "lost" without a confirmation (EC-27)', () => {
    const crashed = DOCUMENT.slice(DOCUMENT.indexOf('### 5.3 '), DOCUMENT.indexOf('### 5.4 '));
    expect(crashed).toContain('`state.request`');
    expect(crashed).toContain('sans se reconnecter');
    expect(crashed).toContain('« à confirmer », pas « perdue »');
    const balance = DOCUMENT.slice(DOCUMENT.indexOf('### 6.9 '), DOCUMENT.indexOf('### 6.10 '));
    expect(balance).toContain('Aucun appel supplémentaire au portefeuille');
    expect(balance).toContain('`REFUNDED`');
  });

  it('lists the impossible states that state.sync refuses (EC-38)', () => {
    const sync = DOCUMENT.slice(DOCUMENT.indexOf('### 5.12 '), DOCUMENT.indexOf('## 6. '));
    expect(sync).toContain('États impossibles refusés par le schéma');
    expect(sync).toMatch(/^\| `RUNNING` \| `PENDING`, `ACTIVE`, `CASHED` \| `LOST`, `REFUNDED`/m);
    expect(sync).toContain('jamais en avance');
  });

  it('documents every close code of the gateway (réserve 2 de D-044)', () => {
    const codes = DOCUMENT.slice(DOCUMENT.indexOf('### 6.16 '), DOCUMENT.indexOf('## 7. '));
    for (const [name, code] of Object.entries(WS_CLOSE_CODES)) {
      expect(codes, name).toContain(`| **${String(code)}** | \`${name}\` |`);
    }
    expect(Object.keys(WS_CLOSE_CODES)).toHaveLength(WS_CLOSE_CATALOG.length);
  });

  it('lists the changes of version 3 and of version 4', () => {
    const version3 = DOCUMENT.slice(DOCUMENT.indexOf('### 3.2 '), DOCUMENT.indexOf('### 3.3 '));
    expect(version3).toContain('Retrait de `requestId`');
    expect(version3).toContain('`previousRoundBets`');
    const version4 = DOCUMENT.slice(DOCUMENT.indexOf('### 3.3 '), DOCUMENT.indexOf('### 3.4 '));
    for (const type of ['balance.updated', 'state.request', 'parameters.announced', 'parameters.schedule', 'voided.rounds']) {
      expect(version4, type).toContain('`' + type + '`');
    }
    expect(version4).toContain('`openedAtMs`');
    expect(version4).toContain('`reason`');
    expect(version4).toContain('`protocolVersion` vaut `4`');
  });

  it('lists the changes of version 5: currentLimits, five bound keys, previousRoundBets after D-068', () => {
    const version5 = DOCUMENT.slice(DOCUMENT.indexOf('### 3.4 '), DOCUMENT.indexOf('### 3.5 '));
    expect(version5).toContain('`currentLimits`');
    expect(version5).toContain('D-063');
    expect(version5).toContain('D-068');
    expect(version5).toContain('`protocolVersion` vaut `5`');
  });

  it('lists the changes of version 6: history.rounds, the cap of pending, the announcement after the commit', () => {
    const version6 = DOCUMENT.slice(DOCUMENT.indexOf('### 3.5 '), DOCUMENT.indexOf('### 3.6 '));
    for (const type of ['history.rounds', 'parameters.schedule', 'parameters.announced', 'state.sync']) {
      expect(version6, type).toContain('`' + type + '`');
    }
    expect(version6).toContain('`chainIndex`');
    expect(version6).toContain('`openedAtMs`');
    expect(version6).toContain(`au plus ${String(NOTICE_BOUND_PENDING_CHANGES_MAX)} changements`);
    expect(version6).toContain(`au plus ${String(NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY)} par clé`);
    expect(version6).toContain('D-072');
    expect(version6).toContain('`protocolVersion` vaut `6`');
  });

  it('lists the changes of version 7: session.open, first frame of a connection, carries the token and the version of the client', () => {
    const version7 = DOCUMENT.slice(DOCUMENT.indexOf('### 3.6 '), DOCUMENT.indexOf('## 4. '));
    expect(version7).toContain('`session.open`');
    expect(version7).toContain('D-096');
    expect(version7).toContain('`protocolVersion` vaut `' + String(PROTOCOL_VERSION) + '`');
    const transport = DOCUMENT.slice(DOCUMENT.indexOf('## 1. Transport'), DOCUMENT.indexOf('## 2. '));
    expect(transport).toContain('`session.open`');
    expect(transport).toMatch(/jamais dans l'URL/i);
    expect(transport).toContain(`${String(SESSION_OPEN_TIMEOUT_MS / 1_000)} secondes`);
    // The points left open by version 6 are closed.
    expect(DOCUMENT).not.toContain("La façon de transmettre le jeton n'est pas fixée ici");
    expect(DOCUMENT).not.toContain('Non fixées : attendent Q-13');
  });

  it('§6.8 documents chainIndex and openedAtMs of an archived round, and §2.4 why they reveal nothing (version 6)', () => {
    const historySection = DOCUMENT.slice(DOCUMENT.indexOf('### 6.8 '), DOCUMENT.indexOf('### 6.9 '));
    expect(historySection).toMatch(/^\| `chainIndex` \|/m);
    expect(historySection).toMatch(/^\| `openedAtMs` \|/m);
    expect(historySection).toContain('strictement décroissant');
    expect(historySection).toContain('`mayRoundUseNoticeBoundChange`');
    for (const field of Object.keys(SERVER_MESSAGE_EXAMPLES['history.rounds'].rounds[0])) {
      expect(historySection, field).toContain('`' + field + '`');
    }
    const secrecy = DOCUMENT.slice(DOCUMENT.indexOf('### 2.4 '), DOCUMENT.indexOf('### 2.5 '));
    expect(secrecy).toContain("`chainIndex` d'une manche terminée : est-ce une information sur la graine suivante ? Non.");
    expect(secrecy).toContain("`openedAtMs` d'une manche terminée");
    expect(secrecy).toContain('inverser SHA-256');
    expect(secrecy).toContain('Ce que le schéma ne peut pas voir');
  });

  it('gives one definition of openedAtMs, in §2.2, and points to it from §5.1 (D-071)', () => {
    const units = DOCUMENT.slice(DOCUMENT.indexOf('### 2.2 '), DOCUMENT.indexOf('### 2.3 '));
    expect(units).toContain("l'heure murale du moteur, en millisecondes Unix entières, à l'instant de son horloge monotone où la manche entre en `BETTING`");
    expect(units).toContain("jamais l'horloge de la base");
    const betting = DOCUMENT.slice(DOCUMENT.indexOf('### 5.1 '), DOCUMENT.indexOf('### 5.2 '));
    expect(betting).toMatch(/^\| `openedAtMs` \| heure \| \*\*Heure murale du moteur à l'instant où la manche entre en `BETTING`\*\*.*§2\.2/m);
  });

  it('says that parameters.announced is sent after the commit of the insertion, in §6.11 and in §7.1 (D-072)', () => {
    const announced = DOCUMENT.slice(DOCUMENT.indexOf('### 6.11 '), DOCUMENT.indexOf('### 6.12 '));
    expect(announced).toContain("**après la validation de l'insertion**");
    expect(announced).toContain('D-072');
    const authors = DOCUMENT.slice(DOCUMENT.indexOf('### 7.1 '), DOCUMENT.indexOf('## 8. '));
    expect(authors).toMatch(/^\| `parameters\.announced` \| Service de mises, \*\*après la validation de l'insertion\*\*.*D-072/m);
    expect(DOCUMENT).not.toContain("**dès l'insertion de la ligne**");
    expect(DOCUMENT).not.toContain("à l'insertion de la ligne dans `game_config` |");
  });

  it('§6.13 states the cap of pending and no longer the page rule; §5.12 the split of D-077 and the balance of D-073', () => {
    const schedule = DOCUMENT.slice(DOCUMENT.indexOf('### 6.13 '), DOCUMENT.indexOf('### 6.14 '));
    expect(schedule).toContain('`NOTICE_BOUND_PENDING_CHANGES_MAX`');
    expect(schedule).toContain('`NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY`');
    expect(schedule).toContain(`**${String(NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY)}** changements en attente`);
    expect(schedule).toContain(`**${String(NOTICE_BOUND_PENDING_CHANGES_MAX)}** pour les cinq clés`);
    expect(schedule).not.toContain('SCHEDULE_MAX_PENDING_CHANGES');
    expect(schedule).not.toContain('49 changements');
    const sync = DOCUMENT.slice(DOCUMENT.indexOf('### 5.12 '), DOCUMENT.indexOf('## 6. '));
    expect(sync).toContain('D-077');
    expect(sync).toContain("la première manche de la liste qui n'est pas `round`");
    expect(sync).toContain('`splitPlayerStateBets`');
    expect(sync).toContain('D-073');
    expect(sync).toContain("n'appelle jamais le portefeuille");
  });

  it('§8 no longer lists as open what D-071, D-073 and D-077 decided', () => {
    const open = DOCUMENT.slice(DOCUMENT.indexOf('## 8. '));
    const stillOpen = open.slice(open.indexOf('Reste ouvert :'));
    expect(stillOpen).not.toContain('Ordre des deux manches');
    expect(stillOpen).not.toContain('`state.request` sans appel au portefeuille');
    expect(stillOpen).not.toContain('Demande à Awa');
    for (const decision of ['D-071', 'D-073', 'D-077']) expect(open, decision).toContain(decision);
    expect(stillOpen).toContain('Q-24');
  });

  it('names the five keys bound by the notice wherever it lists them, and currentLimits in §6.13 (D-063)', () => {
    const betting = DOCUMENT.slice(DOCUMENT.indexOf('### 5.1 '), DOCUMENT.indexOf('### 5.2 '));
    const announced = DOCUMENT.slice(DOCUMENT.indexOf('### 6.11 '), DOCUMENT.indexOf('### 6.12 '));
    const schedule = DOCUMENT.slice(DOCUMENT.indexOf('### 6.13 '), DOCUMENT.indexOf('### 6.14 '));
    for (const key of NOTICE_BOUND_GAME_CONFIG_KEYS) {
      for (const section of [betting, announced, schedule]) expect(section, key).toContain('`' + key + '`');
    }
    expect(schedule).toMatch(/^\| `currentLimits` \|/m);
    expect(schedule).toContain('D-063');
    expect(Object.keys(SERVER_MESSAGE_EXAMPLES['parameters.schedule'].currentLimits).sort()).toEqual(
      [...NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS].sort(),
    );
    expect(DOCUMENT).not.toContain('inscription par Awa en cours');
  });

  it('says what stays unverifiable from outside, maxRoundExposure first (D-063, EC-46)', () => {
    const schedule = DOCUMENT.slice(DOCUMENT.indexOf('### 6.13 '), DOCUMENT.indexOf('### 6.14 '));
    const unverifiable = schedule.slice(schedule.indexOf("Ce qui reste invérifiable de l'extérieur"));
    expect(unverifiable).toContain('`maxRoundExposure`');
    expect(unverifiable).toContain("publié avec aucune manche");
    expect(unverifiable).toContain('`ROUND_EXPOSURE_EXCEEDED`');
    // D-071, D-077: the archived round (for the two draw parameters) and the incomplete calendar left the list.
    expect(unverifiable).not.toContain('`history.rounds` n\'a ni instant d\'ouverture ni `chainIndex`');
    expect(unverifiable).not.toContain("n'a pas de curseur");
    expect(unverifiable).toContain("pas opposable à l'opérateur");
    expect(unverifiable).toContain('Sont sortis de cette liste avec la version 6');
    expect(unverifiable).toContain('signé ni chaîné');
    expect(ERROR_CODES).toContain('ROUND_EXPOSURE_EXCEEDED');
    expect(ERROR_CODES).toContain('AMOUNT_ABOVE_MAX');
  });

  it('§5.12 follows D-068: previousRoundBets is still filled when round is CRASHED or SETTLED', () => {
    const sync = DOCUMENT.slice(DOCUMENT.indexOf('### 5.12 '), DOCUMENT.indexOf('## 6. '));
    expect(sync).toContain('D-068');
    expect(sync).toContain('les deux manches les plus récentes');
    expect(sync).toContain("La liste n'est donc pas vide quand `round` est `CRASHED` ou `SETTLED`");
    expect(sync).not.toContain('dans la dernière manche terminée');
    expect(sync).not.toContain("celle qui s'est terminée juste avant `round`");
  });

  it('states the constants of the code', () => {
    expect(DOCUMENT).toContain(`Version du protocole : **${PROTOCOL_VERSION}**`);
    expect(DOCUMENT).toContain(`**${WS_CLOSE_CODES.sessionReplaced}**`);
    expect(DOCUMENT).toContain(`${HISTORY_MAX_ROUNDS} au plus`);
    expect(DOCUMENT).toContain(`${VOIDED_MAX_ROUNDS} au plus (\`VOIDED_MAX_ROUNDS\``);
  });
});
