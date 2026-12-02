import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { validate } from '../../shared/validation.js';
import { DEVELOPMENT_SECRET_MARKER, INTEGRATION_MODE_ENV, SESSION_REFUSAL_REASONS } from '../session-admission.js';
import { SIMULATED_PLATFORM_EXAMPLES, SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE, SIMULATED_SESSION_TOKEN_EXAMPLE } from './examples.js';
import {
  JON_DO_DEMO_ACCOUNT,
  SIMULATED_INTEGRATION_DEFAULTS,
  SIMULATED_PLATFORM_API,
  SIMULATED_PLATFORM_DEV_KEY,
  SIMULATED_PLATFORM_REFUSALS,
  simulatedIntegrationSettingsSchema,
  simulatedPlatformRefusalSchema,
} from './platform.js';
import { simulatedSessionTokenClaimsSchema } from './session-token.js';

/**
 * docs/INTEGRATION-SIMULEE.md is what Mariam and Yao build from: every JSON example in it must
 * be valid for the contract, and the reference token must be the one of the contract.
 * Each example is announced by a marker `<!-- exemple: <name> -->` on the line before its block.
 */
const DOC = readFileSync(new URL('../../../../../docs/INTEGRATION-SIMULEE.md', import.meta.url), 'utf8');

const examples = [...DOC.matchAll(/<!-- exemple: ([a-z.]+) -->\n```json\n([\s\S]*?)\n```/g)].map((match) => ({
  name: match[1] ?? '',
  value: JSON.parse(match[2] ?? 'null') as unknown,
}));
const named = (name: string): unknown[] => examples.filter((example) => example.name === name).map((example) => example.value);

describe('docs/INTEGRATION-SIMULEE.md against the contract', () => {
  it('every JSON block of the document is a marked example', () => {
    expect(examples.length).toBe([...DOC.matchAll(/```json\n/g)].length);
    expect([...new Set(examples.map((example) => example.name))].sort()).toEqual(
      ['jeton.contenu', 'plateforme.refus', 'plateforme.reponse', 'plateforme.requete', 'reglages'].sort(),
    );
  });

  it('the claims shown are the claims of the reference token, in the order of the contract', () => {
    expect(named('jeton.contenu')).toEqual([SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE]);
    for (const value of named('jeton.contenu')) expect(validate(simulatedSessionTokenClaimsSchema, value).ok).toBe(true);
  });

  it('the reference token is quoted exactly', () => {
    expect(DOC.split(SIMULATED_SESSION_TOKEN_EXAMPLE).length - 1).toBe(2);
    expect([...DOC.matchAll(/shsim1\.[A-Za-z0-9_-]{20,}\.[0-9a-f]+/g)].map((match) => match[0])).toEqual([
      SIMULATED_SESSION_TOKEN_EXAMPLE,
      SIMULATED_SESSION_TOKEN_EXAMPLE,
    ]);
  });

  it('the requests, the answer and the refusal of POST /sim/session are valid and are the examples of the contract', () => {
    const { requestSchema, responseSchema, path, method } = SIMULATED_PLATFORM_API.issueSession;
    expect(DOC).toContain(`\`${method} ${path}\``);
    expect(named('plateforme.requete')).toEqual([SIMULATED_PLATFORM_EXAMPLES.request, SIMULATED_PLATFORM_EXAMPLES.renewalRequest]);
    for (const value of named('plateforme.requete')) expect(validate(requestSchema, value).ok).toBe(true);
    expect(named('plateforme.reponse')).toEqual([SIMULATED_PLATFORM_EXAMPLES.response]);
    for (const value of named('plateforme.reponse')) expect(validate(responseSchema, value).ok).toBe(true);
    for (const value of named('plateforme.refus')) expect(validate(simulatedPlatformRefusalSchema, value).ok).toBe(true);
    for (const [code, status] of Object.entries(SIMULATED_PLATFORM_REFUSALS)) {
      expect(DOC, code).toContain(`| ${String(status)} | \`${code}\` |`);
    }
  });

  it('the settings shown are the defaults: the provisional answers to P-1, P-2 and P-3', () => {
    expect(named('reglages')).toEqual([SIMULATED_INTEGRATION_DEFAULTS]);
    for (const value of named('reglages')) expect(validate(simulatedIntegrationSettingsSchema, value).ok).toBe(true);
    for (const question of ['**P-1**', '**P-2**', '**P-3**']) expect(DOC).toContain(question);
  });

  it('names Jon Do, his identifier and his balance as the contract has them', () => {
    expect(DOC).toContain(`**${JON_DO_DEMO_ACCOUNT.displayName}**`);
    expect(DOC).toContain(`**\`${JON_DO_DEMO_ACCOUNT.playerId}\`**`);
    expect(JON_DO_DEMO_ACCOUNT.openingBalance).toBe(5_000_000);
    expect(DOC).toContain('**5 000 000 F CFA**');
  });

  it('shows the development key for what it is, and names the two settings that turn the simulation on', () => {
    expect(DOC).toContain(`\`${SIMULATED_PLATFORM_DEV_KEY.keyId}\``);
    expect(DOC).toContain(`\`${SIMULATED_PLATFORM_DEV_KEY.secret}\` — **ce n'est pas un secret**`);
    expect(SIMULATED_PLATFORM_DEV_KEY.secret.startsWith(DEVELOPMENT_SECRET_MARKER)).toBe(true);
    expect(DOC).toContain(`\`${INTEGRATION_MODE_ENV}=simulated\``);
    expect(DOC).toContain('`NODE_ENV`');
  });

  it('lists every reason of a refusal in the order of the checks', () => {
    const checks = DOC.slice(DOC.indexOf('#### B.1.6'), DOC.indexOf('### B.2'));
    for (const reason of SESSION_REFUSAL_REASONS) expect(checks, reason).toContain(`\`${reason}\``);
  });

  it('keeps the proposal to Bet360 and the simulation hypotheses in two separate parts', () => {
    const partA = DOC.indexOf('## Partie A — Ce que nous proposons et demandons à Bet360');
    const partB = DOC.indexOf('## Partie B — Hypothèses de simulation (à confirmer par Bet360)');
    const partC = DOC.indexOf('## Partie C — Remplacer la simulation');
    expect(partA).toBeGreaterThan(0);
    expect(partB).toBeGreaterThan(partA);
    expect(partC).toBeGreaterThan(partB);
    // Nothing of the simulated token is shown before part B.
    expect(DOC.slice(0, partB)).not.toContain('shsim1.eyJ');
  });
});
