import { DISPLAY_NAME_FALLBACK } from '@shivala/protocol/multi-operator';
import { SIMULATOR_DEV_OPERATOR_WALLET_KEYS } from '@shivala/wallet-connector';
import { JANE_DOE_EUR_DEMO_ACCOUNT, createSimulatedOperators } from '@shivala/wallet-connector/simulated';
import type { SimulatedOperators } from '@shivala/wallet-connector/simulated';
import { afterEach, describe, expect, it } from 'vitest';

import type { OperatorConfig } from './config.js';
import { createGatewayWallet } from './main.js';
import { createSessionVerifier } from './session-verifier.js';
import { CapturedLog } from './testing/doubles.js';

// `npm run play:full` (J6): Jane Doe of `demo-eur` was refused at the launch. Two causes, both
// in the gateway: (1) in simulated mode the verifier read only `shsim1.` tokens and refused the
// opaque `shop1.…` of an operator as TOKEN_MALFORMED, without asking its wallet; (2) the gateway
// spoke contract 1.0 to every wallet, and 1.0 reads an answer in EUR as unreadable. Here, the
// REAL simulated operators (their wallets over HTTP, their tokens), the REAL wallet client the
// gateway process builds, the REAL verifier.

const DEV_ENV = { NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' };
const running: SimulatedOperators[] = [];

afterEach(async () => {
  for (const each of running.splice(0)) await each.close();
});

async function demoOperators(): Promise<{ readonly simulated: SimulatedOperators; readonly configOf: (operatorId: 'demo-xof' | 'demo-eur') => OperatorConfig }> {
  const simulated = createSimulatedOperators({ env: DEV_ENV });
  running.push(simulated);
  const addresses = await simulated.listen();
  const configOf = (operatorId: 'demo-xof' | 'demo-eur'): OperatorConfig => ({
    operatorId,
    currency: operatorId === 'demo-eur' ? 'EUR' : 'XOF',
    live: true,
    walletBaseUrl: addresses.get(operatorId)?.walletBaseUrl ?? '',
    walletKeyId: SIMULATOR_DEV_OPERATOR_WALLET_KEYS[operatorId].keyId,
    walletSecret: new TextEncoder().encode(SIMULATOR_DEV_OPERATOR_WALLET_KEYS[operatorId].secret),
    fallbackPublicConfig: null,
  });
  return { simulated, configOf };
}

function verifierOf(config: OperatorConfig, log = new CapturedLog()) {
  const wallet = createGatewayWallet(config, { isDefault: false, development: true, logger: log });
  return { wallet, log, verifier: createSessionVerifier({ mode: 'simulated', wallet }) };
}

describe('Jane Doe of demo-eur, validated by the wallet of demo-eur (contract 1.1) — the defect of play:full', () => {
  it('a token demo-eur issued to Jane opens her session in EUR; the wallet of demo-eur was asked, over HTTP, and the token is nowhere in the journal', async () => {
    const { simulated, configOf } = await demoOperators();
    const { verifier, wallet, log } = verifierOf(configOf('demo-eur'));
    const issued = simulated.operators.get('demo-eur')?.issueSession(JANE_DOE_EUR_DEMO_ACCOUNT.playerId);
    expect(issued?.token).toMatch(/^shop1\.demo-eur\./);
    const admission = await verifier.verify(issued?.token);
    expect(admission).toMatchObject({ ok: true, session: { playerId: 'sim-jane-doe', currency: 'EUR' } });
    // D-124: the pseudo is the one demo-eur's wallet gives (contract 1.1, `displayName`), never the identifier.
    expect(admission.ok && admission.session.displayName).toBe(JANE_DOE_EUR_DEMO_ACCOUNT.displayName);
    expect(DISPLAY_NAME_FALLBACK).not.toBe(JANE_DOE_EUR_DEMO_ACCOUNT.displayName);
    expect(simulated.operators.get('demo-eur')?.wallet.receivedRequests().map((request) => request.call)).toEqual(['sessionValidate']);
    expect(log.text()).not.toContain(issued?.token ?? 'no-token');
    // Her balance is read in EUR too.
    expect(await wallet.getBalance({ playerId: 'sim-jane-doe' })).toMatchObject({ outcome: 'OK', balance: JANE_DOE_EUR_DEMO_ACCOUNT.openingBalance, currency: 'EUR' });
  });

  it('an invalid token is refused without detail; a token of demo-xof is refused by demo-eur, and the reverse: no operator speaks for another', async () => {
    const { simulated, configOf } = await demoOperators();
    const eur = verifierOf(configOf('demo-eur'));
    const xof = verifierOf(configOf('demo-xof'));
    const invalid = await eur.verifier.verify(`shop1.demo-eur.${'A'.repeat(43)}`);
    expect(invalid).toMatchObject({ ok: false, reason: 'WALLET_SESSION_INVALID', code: 'UNAUTHENTICATED' });
    const jon = simulated.operators.get('demo-xof')?.issueSession('sim-jon-do')?.token;
    const jane = simulated.operators.get('demo-eur')?.issueSession('sim-jane-doe')?.token;
    expect(await eur.verifier.verify(jon)).toMatchObject({ ok: false, reason: 'WALLET_SESSION_INVALID', code: 'UNAUTHENTICATED' });
    expect(await xof.verifier.verify(jane)).toMatchObject({ ok: false, reason: 'WALLET_SESSION_INVALID', code: 'UNAUTHENTICATED' });
    // Each token, presented to its own operator, is good.
    expect(await xof.verifier.verify(jon)).toMatchObject({ ok: true, session: { playerId: 'sim-jon-do', currency: 'XOF' } });
    expect(await eur.verifier.verify(jane)).toMatchObject({ ok: true, session: { playerId: 'sim-jane-doe', currency: 'EUR' } });
  });

  it('the second cause, kept in view: a contract 1.0 client (the default operator\'s) cannot read the EUR answer of demo-eur — the wallet is unavailable to it', async () => {
    const { simulated, configOf } = await demoOperators();
    const wallet = createGatewayWallet(configOf('demo-eur'), { isDefault: true, development: true, logger: new CapturedLog() });
    const verifier = createSessionVerifier({ mode: 'simulated', wallet });
    const jane = simulated.operators.get('demo-eur')?.issueSession('sim-jane-doe')?.token;
    expect(await verifier.verify(jane)).toMatchObject({ ok: false, reason: 'WALLET_UNAVAILABLE', code: 'SERVICE_UNAVAILABLE' });
  });
});
