import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CLIENT_MESSAGE_CATALOG, CLIENT_MESSAGE_TYPES, SERVER_MESSAGE_CATALOG, SERVER_MESSAGE_TYPES } from './catalog.js';
import { PROTOCOL_VERSION } from './common.js';
import { CLIENT_MESSAGE_EXAMPLES, SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES } from './examples.js';
import { parseClientMessage, parseServerMessage } from './parse.js';
import { HISTORY_MAX_ROUNDS, WS_CLOSE_CODES } from './server-messages.js';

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
}

function extractJsonBlocks(markdown: string): JsonBlock[] {
  const blocks: JsonBlock[] = [];
  const pattern = /^```json[^\n]*\n([\s\S]*?)^```/gm;
  for (const match of markdown.matchAll(pattern)) {
    const line = markdown.slice(0, match.index).split('\n').length;
    blocks.push({ line, text: match[1] ?? '' });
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

const BLOCKS = extractJsonBlocks(DOCUMENT);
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
    for (const name of ['BETTING', 'RUNNING', 'CRASHED', 'AFTER_CASHOUT'] as const) {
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

  it('§2.4 names the four messages that carry an outcome, history.rounds and round.voided included (EC-25)', () => {
    const secrecy = DOCUMENT.slice(DOCUMENT.indexOf('### 2.4 '), DOCUMENT.indexOf('### 2.5 '));
    const carriers = SERVER_MESSAGE_CATALOG.filter((descriptor) => descriptor.mayCarryOutcome).map((descriptor) => descriptor.type);
    expect(carriers).toHaveLength(4);
    for (const type of carriers) expect(secrecy, type).toContain('`' + type + '`');
    expect(secrecy).toContain('openRoundId');
    // The sentence that lists the messages WITHOUT an outcome names none of the carriers.
    const without = secrecy.split('\n').find((line) => line.startsWith('- **Messages sans résultat.**')) ?? '';
    expect(without).toContain('`round.betting`');
    expect(without).not.toContain('`history.rounds`');
    expect(without).not.toContain('`round.voided`');
    expect(without).not.toContain('`round.crashed`');
  });

  it('says that a refused or cancelled bet frees its slot', () => {
    const slots = DOCUMENT.slice(DOCUMENT.indexOf('### 2.6 '), DOCUMENT.indexOf('## 3. '));
    expect(slots).toMatch(/refusée .* ou annulée .* le libère/);
    expect(slots).toContain('SLOT_TAKEN');
  });

  it('gives bet.cancel a requestId and says which key makes the cancellation idempotent (EC-28)', () => {
    const idempotency = DOCUMENT.slice(DOCUMENT.indexOf('### 2.3 '), DOCUMENT.indexOf('### 2.4 '));
    expect(idempotency).toContain('La clé d\'idempotence de l\'annulation reste la mise');
    expect(idempotency).not.toMatch(/`bet\.cancel` n'a pas de `requestId`/);
  });

  it('states the constants of the code', () => {
    expect(DOCUMENT).toContain(`Version du protocole : **${PROTOCOL_VERSION}**`);
    expect(DOCUMENT).toContain(`**${WS_CLOSE_CODES.sessionReplaced}**`);
    expect(DOCUMENT).toContain(`${HISTORY_MAX_ROUNDS} au plus`);
  });
});
