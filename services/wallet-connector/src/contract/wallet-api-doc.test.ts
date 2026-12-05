import { readFileSync } from 'node:fs';

import { validate } from '@shivala/protocol';
import type * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import {
  WALLET_CALLS,
  WALLET_CALLS_V1_1,
  WALLET_CALL_NAMES,
  WALLET_CALL_TIMEOUTS_MS,
  WALLET_CONTRACT_VERSION,
  WALLET_CONTRACT_VERSION_V1_1,
  buildBalancePath,
} from './api.js';
import { WALLET_PROTOCOL_ERROR_CODES, WALLET_PROTOCOL_ERROR_HTTP_STATUS, WALLET_REFUSAL_CODES } from './codes.js';
import { WALLET_API_EXAMPLES, WALLET_API_EXAMPLES_V1_1, WALLET_SIGNATURE_EXAMPLE_PARTS } from './examples.js';
import { WALLET_STATEMENT_EXAMPLE, walletStatementSchema } from '../statement.js';
import { walletProtocolErrorSchema } from './schemas.js';
import {
  WALLET_NONCE_RETENTION_MS,
  WALLET_SIGNATURE_HEADERS,
  WALLET_SIGNATURE_MAX_SKEW_MS,
  buildWalletSigningString,
  hashWalletBody,
} from './signature.js';

/**
 * docs/WALLET-API.md is handed over as is to the Bet360 wallet team: every example in it must
 * be valid against the contract (PLAN J1-M1, J1-CM1). Each fenced block to check is preceded by a
 * marker line `<!-- exemple: <key> -->`.
 */
const DOC = readFileSync(new URL('../../../../docs/WALLET-API.md', import.meta.url), 'utf8');

interface DocBlock {
  readonly key: string | null;
  /** Key of a block of contract 1.1 (`<!-- exemple-1.1: <key> -->`), fenced `json v1.1`. */
  readonly keyV11: string | null;
  readonly language: string;
  readonly content: string;
}

const readBlocks = (markdown: string): DocBlock[] => {
  const blocks: DocBlock[] = [];
  const lines = markdown.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const language = /^```([a-z]+(?: v1\.1)?)$/.exec(lines[index] ?? '')?.[1];
    if (language === undefined) {
      continue;
    }
    const key = /^<!-- exemple: ([A-Za-z.-]+) -->$/.exec(lines[index - 1] ?? '')?.[1] ?? null;
    const keyV11 = /^<!-- exemple-1\.1: ([A-Za-z.-]+) -->$/.exec(lines[index - 1] ?? '')?.[1] ?? null;
    const content: string[] = [];
    index += 1;
    while (index < lines.length && lines[index] !== '```') {
      content.push(lines[index] ?? '');
      index += 1;
    }
    blocks.push({ key, keyV11, language, content: content.join('\n') });
  }
  return blocks;
};

const BLOCKS = readBlocks(DOC);
const JSON_BLOCKS = BLOCKS.filter((block) => block.language === 'json');

const SCHEMAS: Record<string, v.GenericSchema> = {
  error: walletProtocolErrorSchema,
  ...Object.fromEntries(
    WALLET_CALL_NAMES.flatMap((name) => [
      [`${name}.request`, WALLET_CALLS[name].requestSchema],
      [`${name}.response`, WALLET_CALLS[name].responseSchema],
    ]),
  ),
};

const parsedExamples = (key: string): unknown[] =>
  JSON_BLOCKS.filter((block) => block.key === key).map((block) => JSON.parse(block.content) as unknown);

describe('docs/WALLET-API.md examples', () => {
  it('marks every JSON block with a known example key', () => {
    expect(JSON_BLOCKS.length).toBeGreaterThan(0);
    for (const block of JSON_BLOCKS) {
      expect(block.key, block.content).not.toBeNull();
      expect(Object.keys(SCHEMAS), block.content).toContain(block.key);
    }
  });

  it('contains only JSON blocks that are valid against the schema of their call', () => {
    for (const block of JSON_BLOCKS) {
      const schema = SCHEMAS[block.key ?? ''];
      expect(schema, block.content).toBeDefined();
      if (schema !== undefined) {
        expect(validate(schema, JSON.parse(block.content)), block.content).toMatchObject({ ok: true });
      }
    }
  });

  it.each(WALLET_CALL_NAMES)('shows the request, an OK response and a REFUSED response of %s', (name) => {
    const examples = WALLET_API_EXAMPLES[name];
    if (name === 'balance') {
      // GET: no body; the request is shown as a request line.
      expect(DOC).toContain(`GET ${buildBalancePath(WALLET_API_EXAMPLES.balance.request.playerId)}`);
    } else {
      expect(parsedExamples(`${name}.request`)).toEqual([examples.request]);
    }
    expect(parsedExamples(`${name}.response`)).toEqual([examples.ok, examples.refused]);
    expect(DOC).toContain(`\`${WALLET_CALLS[name].method} ${WALLET_CALLS[name].path}\``);
  });

  it('shows a rejected request', () => {
    expect(parsedExamples('error').length).toBe(1);
  });

  it('documents every code, with the HTTP status of each protocol error', () => {
    for (const code of WALLET_REFUSAL_CODES) {
      expect(DOC, code).toMatch(new RegExp(`^\\| \`${code}\` \\|`, 'm'));
    }
    for (const code of WALLET_PROTOCOL_ERROR_CODES) {
      expect(DOC, code).toContain(`| \`${code}\` | \`${WALLET_PROTOCOL_ERROR_HTTP_STATUS[code]}\` |`);
    }
  });

  it('lists for each call exactly the refusal codes of the contract', () => {
    const section = (name: string): string => {
      const start = DOC.indexOf(`### 3.${WALLET_CALL_NAMES.indexOf(name as (typeof WALLET_CALL_NAMES)[number]) + 1} `);
      const end = DOC.indexOf('\n### ', start + 1);
      return DOC.slice(start, end);
    };
    for (const name of WALLET_CALL_NAMES) {
      // One line per call, "Refus possible(s) : `A`, `B`.": the codes up to the first full stop.
      const lines = section(name)
        .split('\n')
        .filter((line) => /^Refus possibles? : /.test(line));
      expect(lines, name).toHaveLength(1);
      const listed = [...(lines[0] ?? '').split('. ')[0]!.matchAll(/`([A-Z_]+)`/g)].map((match) => match[1]);
      expect([...listed].sort(), name).toEqual([...WALLET_CALLS[name].refusalCodes].sort());
    }
  });

  it('says what changed since the version already handed over, and asks the priority question first (J1-CM1)', () => {
    expect(DOC).toContain('## Historique des versions');
    expect(DOC).toContain('| `1.0.0-draft.1` |');
    expect(DOC.indexOf('## Historique des versions')).toBeLessThan(DOC.indexOf('## 1. En bref'));
    const questions = DOC.slice(DOC.indexOf('## 10. '), DOC.indexOf('## 11. '));
    const numbers = [...questions.matchAll(/^\| (P-[0-9]+) \|/gm)].map((match) => match[1]);
    expect(numbers).toEqual(['P-3', 'P-1', 'P-2', 'P-4', 'P-5', 'P-6', 'P-7', 'P-8', 'P-9', 'P-10', 'P-11', 'P-12', 'P-13', 'P-14']);
    expect(questions.indexOf('### 10.1 Question prioritaire — P-3')).toBeLessThan(questions.indexOf('| P-1 |'));
    expect(questions).toContain('`DEBIT_ROLLED_BACK`');
  });

  it('states the rules of D-048, D-049 and D-051 in the words the plan asks for', () => {
    expect(DOC).toContain('**Seul `outcome` porte l\'issue.**');
    expect(DOC).toContain('**Réponses : un champ inconnu est ignoré.**');
    expect(DOC).toContain('reprend le `txId` de la requête');
    expect(DOC).toContain('**les réponses ne sont pas signées**');
    expect(DOC).not.toContain('à relire par l\'architecte');
    expect(DOC).toContain(`**${WALLET_NONCE_RETENTION_MS / 1_000} dernières secondes**`);
  });

  it('documents the timeouts, the signature headers, the window and the contract version of the code', () => {
    const formatMs = (value: number): string => `${new Intl.NumberFormat('fr-FR').format(value).replace(/\s/g, ' ')} ms`;
    for (const name of WALLET_CALL_NAMES) {
      const call = WALLET_CALLS[name];
      expect(DOC).toContain(`| \`${call.method} ${call.path}\` | ${formatMs(WALLET_CALL_TIMEOUTS_MS[name])} |`);
    }
    for (const header of Object.values(WALLET_SIGNATURE_HEADERS)) {
      expect(DOC.toLowerCase()).toContain(`| \`${header}\` |`);
    }
    expect(DOC).toContain(`d'au plus **${WALLET_SIGNATURE_MAX_SKEW_MS / 1_000} secondes**`);
    expect(DOC).toContain(`\`${WALLET_CONTRACT_VERSION}\``);
  });
});

describe('docs/WALLET-API.md signature example', () => {
  const bodyText = JSON.stringify(WALLET_API_EXAMPLES.debit.request);
  const body = new TextEncoder().encode(bodyText);

  it('shows the exact body bytes of the signed example and their length', () => {
    expect(BLOCKS.some((block) => block.language === 'text' && block.content === bodyText)).toBe(true);
    expect(DOC).toContain(`(${body.byteLength} octets,`);
  });

  it('shows the signing string computed by the code', () => {
    const shown = BLOCKS.filter((block) => block.key === 'signature.signing-string').map((block) => block.content);
    expect(shown).toEqual([buildWalletSigningString({ ...WALLET_SIGNATURE_EXAMPLE_PARTS, body })]);
  });

  it('shows the hash of an empty body and the example header values', () => {
    expect(DOC).toContain(hashWalletBody(new Uint8Array()));
    expect(DOC).toContain(`| \`${WALLET_SIGNATURE_EXAMPLE_PARTS.keyId}\` |`);
    expect(DOC).toContain(`| \`${WALLET_SIGNATURE_EXAMPLE_PARTS.timestampMs}\` |`);
    expect(DOC).toContain(`| \`${WALLET_SIGNATURE_EXAMPLE_PARTS.nonce}\` |`);
  });

  it('contains no key and no computed signature', () => {
    expect(DOC).not.toMatch(/v1=[0-9a-f]{64}/);
  });
});

describe('docs/WALLET-API.md §12: contract 1.1, written as a new version (J6-M5)', () => {
  const V11_BLOCKS = BLOCKS.filter((block) => block.language === 'json v1.1');
  const section12 = DOC.slice(DOC.indexOf('## 12. '));
  const SCHEMAS_V11: Record<string, v.GenericSchema> = {
    error: walletProtocolErrorSchema,
    statement: walletStatementSchema,
    'debitXof.request': WALLET_CALLS_V1_1.debit.requestSchema,
    'debitXof.response': WALLET_CALLS_V1_1.debit.responseSchema,
    ...Object.fromEntries(
      WALLET_CALL_NAMES.flatMap((name) => [
        [`${name}.request`, WALLET_CALLS_V1_1[name].requestSchema],
        [`${name}.response`, WALLET_CALLS_V1_1[name].responseSchema],
      ]),
    ),
  };
  const parsedV11 = (key: string): unknown[] =>
    V11_BLOCKS.filter((block) => block.keyV11 === key).map((block) => JSON.parse(block.content) as unknown);

  it('keeps 1.0 readable as handed over: every block of §1 to §11 is plain json, every block of §12 is json v1.1', () => {
    const start12 = DOC.indexOf('## 12. ');
    expect(start12).toBeGreaterThan(DOC.indexOf('## 11. '));
    expect(DOC.slice(0, start12)).not.toContain('```json v1.1');
    expect(section12).not.toMatch(/^```json$/m);
    expect(V11_BLOCKS.length).toBeGreaterThanOrEqual(15);
    for (const block of V11_BLOCKS) {
      expect(block.keyV11, block.content).not.toBeNull();
    }
  });

  it('every json v1.1 block is valid against the 1.1 schema of its call', () => {
    for (const block of V11_BLOCKS) {
      const schema = SCHEMAS_V11[block.keyV11 ?? ''];
      expect(schema, block.content).toBeDefined();
      if (schema !== undefined) {
        expect(validate(schema, JSON.parse(block.content)), block.content).toMatchObject({ ok: true });
      }
    }
  });

  it('shows exactly the exported 1.1 examples (EUR in cents, and a debit in XOF)', () => {
    for (const name of WALLET_CALL_NAMES) {
      const examples = WALLET_API_EXAMPLES_V1_1[name];
      if (name === 'balance') {
        expect(section12).toContain(`GET ${buildBalancePath(WALLET_API_EXAMPLES_V1_1.balance.request.playerId)}`);
      } else {
        expect(parsedV11(`${name}.request`), name).toEqual([examples.request]);
      }
      expect(parsedV11(`${name}.response`), name).toEqual([examples.ok, examples.refused]);
    }
    expect(parsedV11('debitXof.request')).toEqual([WALLET_API_EXAMPLES_V1_1.debitXof.request]);
    expect(parsedV11('debitXof.response')).toEqual([WALLET_API_EXAMPLES_V1_1.debitXof.ok]);
    expect(parsedV11('error')).toEqual([{ outcome: 'ERROR', code: 'INVALID_REQUEST' }]);
    expect(parsedV11('statement')).toEqual([WALLET_STATEMENT_EXAMPLE]);
  });

  it('D-124 — displayName of session/validate is described as the only optional field, with its fallback', () => {
    expect(section12).toContain('`displayName`');
    expect(section12).toContain('« Joueur »');
    expect(WALLET_API_EXAMPLES_V1_1.sessionValidate.ok.displayName).toBeDefined();
  });

  it('D-128 — §12.8 describes the statement (walletStatementSchema) as the provisional shape of P-9', () => {
    const section128 = section12.slice(section12.indexOf('### 12.8'));
    expect(section12.indexOf('### 12.8')).toBeGreaterThan(0);
    expect(section128).toContain('P-9');
    expect(section128).toContain('provisoire');
    for (const field of ['operatorId', 'currency', 'fromMs', 'toMs', 'movements', 'manualPayouts', 'txId', 'type', 'playerId', 'amount', 'appliedAtMs', 'reference']) {
      expect(section128, field).toMatch(new RegExp('[`.]' + field + '`'));
    }
  });

  it('the examples of 1.1 are not requests of 1.0: currency is new in a movement (strict requests)', () => {
    for (const name of ['debit', 'credit', 'rollback'] as const) {
      expect(validate(WALLET_CALLS[name].requestSchema, WALLET_API_EXAMPLES_V1_1[name].request).ok, name).toBe(false);
      const { currency: _currency, ...withoutCurrency } = WALLET_API_EXAMPLES_V1_1[name].request;
      expect(validate(WALLET_CALLS_V1_1[name].requestSchema, withoutCurrency).ok, name).toBe(false);
      expect(validate(WALLET_CALLS_V1_1[name].requestSchema, { ...WALLET_API_EXAMPLES_V1_1[name].request, currency: 'XAF' }).ok, name).toBe(false);
    }
    expect(validate(WALLET_CALLS_V1_1.debit.requestSchema, { ...WALLET_API_EXAMPLES_V1_1.debit.request, amount: 12.34 }).ok).toBe(false);
    expect(validate(WALLET_CALLS_V1_1.debit.requestSchema, { ...WALLET_API_EXAMPLES_V1_1.debit.request, amount: '1234' }).ok).toBe(false);
    expect(validate(WALLET_CALLS_V1_1.debit.requestSchema, { ...WALLET_API_EXAMPLES_V1_1.debit.request, amount: 0 }).ok).toBe(false);
  });

  it('states the version, the history, the rounding of a gain in cents and the key per operator', () => {
    expect(WALLET_CONTRACT_VERSION_V1_1).toBe('1.1.0');
    expect(DOC).toContain(`| \`${WALLET_CONTRACT_VERSION_V1_1}\` | 2026-12-05 |`);
    expect(DOC).toContain(`\`${WALLET_CONTRACT_VERSION}\``);
    expect(section12).toContain('⌊ 1234 × 137 / 100 ⌋ = `1690`');
    expect(Math.floor((1_234 * 137) / 100)).toBe(WALLET_API_EXAMPLES_V1_1.credit.request.amount);
    expect(section12).toContain('**Une clé par opérateur et par environnement**');
    expect(section12).toContain('`400`, `"outcome": "ERROR"`, `"code": "INVALID_REQUEST"`');
    expect(section12).toContain('D-116');
    for (const currency of ['XOF', 'EUR', 'USD']) {
      expect(section12).toContain(`| \`${currency}\` |`);
    }
  });
});
