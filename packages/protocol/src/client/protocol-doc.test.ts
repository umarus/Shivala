import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CLIENT_MESSAGE_CATALOG, CLIENT_MESSAGE_TYPES, SERVER_MESSAGE_CATALOG, SERVER_MESSAGE_TYPES } from './catalog.js';
import { PROTOCOL_VERSION } from './common.js';
import { CLIENT_MESSAGE_EXAMPLES, SERVER_MESSAGE_EXAMPLES } from './examples.js';
import { parseClientMessage, parseServerMessage } from './parse.js';
import { HISTORY_MAX_ROUNDS, WS_CLOSE_CODES } from './server-messages.js';
import { isRecord } from './test-helpers.js';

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
    expect(additions).toContain('Awa');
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

  it('states the constants of the code', () => {
    expect(DOCUMENT).toContain(`Version du protocole : **${PROTOCOL_VERSION}**`);
    expect(DOCUMENT).toContain(`**${WS_CLOSE_CODES.sessionReplaced}**`);
    expect(DOCUMENT).toContain(`${HISTORY_MAX_ROUNDS} au plus`);
  });
});
