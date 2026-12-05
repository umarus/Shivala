import { SESSION_REFUSAL_REASONS, verifiedSessionSchema, validate } from '@shivala/protocol';
import { SIMULATED_PLATFORM_DEV_KEY, SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE, SIMULATED_SESSION_TOKEN_EXAMPLE } from '@shivala/protocol/simulated';
import { describe, expect, it } from 'vitest';

import { DISPLAY_NAME_FALLBACK, verifiedSessionSchema as multiOperatorSessionSchema } from '@shivala/protocol/multi-operator';

import { OPAQUE_TOKEN_SESSION_LIFE_MS, createSessionVerifier, listSessionVerifierStartRefusals } from './session-verifier.js';
import type { GatewayAlert, SessionAdmission } from './session-verifier.js';
import { FakeWallet, claimsFor, signToken } from './testing/doubles.js';

// PLAN J3-Y1, addition of 2026-12-02: the one module that reads a token, check by check, in
// the order of docs/INTEGRATION-SIMULEE.md §B.1.6. The same refusals seen from a WebSocket
// client (one message, one close code, the reason in the journal) are in `gateway.admission.test.ts`.

const REFERENCE = SIMULATED_SESSION_TOKEN_CLAIMS_EXAMPLE;
const DEV_ENV = { NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' };

function verifierAt(nowMs: number, wallet = new FakeWallet()) {
  return { wallet, verifier: createSessionVerifier({ mode: 'simulated', wallet, nowMs: () => nowMs }) };
}
const reasonOf = (admission: SessionAdmission): string => (admission.ok ? 'ACCEPTED' : admission.reason);

describe('the reference token of the simulated contract (D-096)', () => {
  it.each([
    ['the instant it is issued', REFERENCE.issuedAtMs],
    ['the middle of its life', REFERENCE.issuedAtMs + 150_000],
    ['its last millisecond', REFERENCE.expiresAtMs - 1],
    ['five seconds before it is issued (tolerated gap between two clocks)', REFERENCE.issuedAtMs - 5_000],
  ])('is accepted at %s and gives the VerifiedSession of Jon Do', async (_when, nowMs) => {
    const { verifier, wallet } = verifierAt(nowMs);
    const admission = await verifier.verify(SIMULATED_SESSION_TOKEN_EXAMPLE);
    expect(admission).toEqual({
      ok: true,
      session: { playerId: 'sim-jon-do', displayName: 'Jon Do', currency: 'XOF', sessionId: 'sim-session-0001', issuedAtMs: REFERENCE.issuedAtMs, expiresAtMs: REFERENCE.expiresAtMs },
    });
    if (admission.ok) expect(validate(verifiedSessionSchema, admission.session).ok).toBe(true);
    // The token went to the wallet, once, and what comes back holds no token, no key, no issuer.
    expect(wallet.validated).toEqual([SIMULATED_SESSION_TOKEN_EXAMPLE]);
    expect(JSON.stringify(admission)).not.toContain('shsim1');
    expect(JSON.stringify(admission)).not.toContain('dev-sim');
  });
});

describe('each refusal, with its reason for the journal and UNAUTHENTICATED for the player', () => {
  const now = REFERENCE.issuedAtMs + 1_000;
  const flipLast = (text: string): string => `${text.slice(0, -1)}${text.endsWith('0') ? '1' : '0'}`;
  const [prefix, payload, signature] = SIMULATED_SESSION_TOKEN_EXAMPLE.split('.') as [string, string, string];
  const otherContent = signToken({ ...REFERENCE, playerId: 'sim-someone-else' }).split('.')[1] ?? '';

  const cases: readonly (readonly [string, unknown, string, number])[] = [
    ['no token (undefined)', undefined, 'TOKEN_MISSING', now],
    ['no token (empty text)', '', 'TOKEN_MISSING', now],
    ['not a text', 42, 'TOKEN_MISSING', now],
    ['two parts only', `${prefix}.${payload}`, 'TOKEN_MALFORMED', now],
    ['a payload that is not the canonical JSON of its claims', `${prefix}.${Buffer.from('{"issuer":"bet360-simulator"}').toString('base64url')}.${signature}`, 'TOKEN_MALFORMED', now],
    ['a character outside the alphabet', `${prefix}.${payload}!.${signature}`, 'TOKEN_MALFORMED', now],
    ['a key the gateway does not hold', signToken({ ...REFERENCE, keyId: 'dev-sim-unknown-9' }), 'TOKEN_KEY_UNKNOWN', now],
    ['a signature with one character changed', flipLast(SIMULATED_SESSION_TOKEN_EXAMPLE), 'TOKEN_SIGNATURE_INVALID', now],
    ['a content changed without signing again', `${prefix}.${otherContent}.${signature}`, 'TOKEN_SIGNATURE_INVALID', now],
    ['a token signed with another secret under the right key name', signToken(REFERENCE, 'dev-only-not-a-secret:another-secret-of-32-bytes-or-more'), 'TOKEN_SIGNATURE_INVALID', now],
    ['expired by one millisecond', SIMULATED_SESSION_TOKEN_EXAMPLE, 'TOKEN_EXPIRED', REFERENCE.expiresAtMs],
    ['issued more than 5 s in the future', SIMULATED_SESSION_TOKEN_EXAMPLE, 'TOKEN_NOT_YET_VALID', REFERENCE.issuedAtMs - 5_001],
    ['a life of more than one hour', signToken({ ...REFERENCE, expiresAtMs: REFERENCE.issuedAtMs + 3_600_001 }), 'TOKEN_LIFE_TOO_LONG', now],
  ];

  it.each(cases)('%s', async (_name, token, reason, nowMs) => {
    const { verifier, wallet } = verifierAt(nowMs);
    const admission = await verifier.verify(token);
    expect(admission).toMatchObject({ ok: false, reason, code: 'UNAUTHENTICATED' });
    expect(SESSION_REFUSAL_REASONS as readonly string[]).toContain(reason);
    // Refused before check 5: the wallet is never asked about a token the gateway already refused.
    expect(wallet.validated).toEqual([]);
    if (typeof token === 'string' && token.length > 20) expect(JSON.stringify(admission)).not.toContain(token);
  });

  it('check 5 — the wallet answers for ANOTHER PLAYER, or another currency, than the token: refused (EC-50 d)', async () => {
    const { verifier, wallet } = verifierAt(now);
    wallet.sessionAnswer = () => ({ outcome: 'OK', playerId: 'sim-someone-else', currency: 'XOF', limits: {} });
    expect(await verifier.verify(SIMULATED_SESSION_TOKEN_EXAMPLE)).toEqual({ ok: false, reason: 'SESSION_ANSWER_MISMATCH', code: 'UNAUTHENTICATED', sessionId: 'sim-session-0001' });
    wallet.sessionAnswer = () => ({ outcome: 'OK', playerId: 'sim-jon-do', currency: 'EUR' as 'XOF', limits: {} });
    expect(reasonOf(await verifier.verify(SIMULATED_SESSION_TOKEN_EXAMPLE))).toBe('SESSION_ANSWER_MISMATCH');
  });

  it('check 5 — the refusals of the wallet are translated, never passed on (D-050)', async () => {
    const { verifier, wallet } = verifierAt(now);
    const translate = async (answer: ReturnType<NonNullable<FakeWallet['sessionAnswer']>>) => {
      wallet.sessionAnswer = () => answer;
      const admission = await verifier.verify(SIMULATED_SESSION_TOKEN_EXAMPLE);
      return admission.ok ? null : [admission.reason, admission.code];
    };
    expect(await translate({ outcome: 'REFUSED', code: 'SESSION_INVALID' })).toEqual(['WALLET_SESSION_INVALID', 'UNAUTHENTICATED']);
    expect(await translate({ outcome: 'REFUSED', code: 'SESSION_EXPIRED' })).toEqual(['WALLET_SESSION_EXPIRED', 'UNAUTHENTICATED']);
    expect(await translate({ outcome: 'REFUSED', code: 'PLAYER_BLOCKED' })).toEqual(['WALLET_PLAYER_BLOCKED', 'PLAYER_BLOCKED']);
    expect(await translate({ outcome: 'UNKNOWN', reason: 'TIMEOUT' })).toEqual(['WALLET_UNAVAILABLE', 'SERVICE_UNAVAILABLE']);
  });

  it('the order is the one of the contract: a token wrong in every way is refused on its first defect', async () => {
    // Unknown key AND expired AND too long a life: the key speaks first (2 before 4).
    const { verifier } = verifierAt(REFERENCE.issuedAtMs + 10_000_000);
    expect(reasonOf(await verifier.verify(signToken({ ...REFERENCE, keyId: 'dev-sim-unknown-9', expiresAtMs: REFERENCE.issuedAtMs + 9_000_000 })))).toBe('TOKEN_KEY_UNKNOWN');
    // Known key, bad signature AND expired: the signature speaks first (3 before 4).
    expect(reasonOf(await verifier.verify(flipLast(SIMULATED_SESSION_TOKEN_EXAMPLE)))).toBe('TOKEN_SIGNATURE_INVALID');
    // Good signature, life too long AND expired: the life speaks first.
    expect(reasonOf(await verifier.verify(signToken({ ...REFERENCE, expiresAtMs: REFERENCE.issuedAtMs + 3_600_001 })))).toBe('TOKEN_LIFE_TOO_LONG');
  });
});

describe('a simulated token outside simulated mode (D-097 points 5 and 7; point 8 of the task)', () => {
  it('mode real, with a dummy verifier of real tokens: every shsim1. token is refused BEFORE any other check, and the alert is raised at most once a minute, with the count', async () => {
    let now = 1_000_000;
    const wallet = new FakeWallet();
    const alerts: GatewayAlert[] = [];
    const seenByRealVerifier: string[] = [];
    const verifier = createSessionVerifier({
      mode: 'real',
      wallet,
      nowMs: () => now,
      alerts: { raise: (alert) => alerts.push(alert) },
      realVerifier: (token) => {
        seenByRealVerifier.push(token);
        return Promise.resolve({ ok: true, session: { playerId: 'real-player-1', displayName: 'Awa', currency: 'XOF', sessionId: 'real-session-1', issuedAtMs: now - 1_000, expiresAtMs: now + 60_000 } });
      },
    });
    // A perfectly valid simulated token, a malformed one, and one that only has the prefix.
    for (const token of [signToken(claimsFor({}, now)), 'shsim1.garbage', 'shsim1.']) {
      expect(await verifier.verify(token)).toEqual({ ok: false, reason: 'SIMULATED_TOKEN_FORBIDDEN', code: 'UNAUTHENTICATED', sessionId: null });
    }
    expect(seenByRealVerifier).toEqual([]);
    expect(wallet.validated).toEqual([]);
    expect(alerts).toEqual([{ code: 'SIMULATED_TOKEN_PRESENTED', context: { count: 1 } }]);
    // 59 s later: still silent. One minute after the first alert: one more, with what was presented since.
    now += 59_000;
    await verifier.verify('shsim1.again');
    expect(alerts).toHaveLength(1);
    now += 1_000;
    await verifier.verify('shsim1.again');
    expect(alerts).toEqual([
      { code: 'SIMULATED_TOKEN_PRESENTED', context: { count: 1 } },
      { code: 'SIMULATED_TOKEN_PRESENTED', context: { count: 4 } },
    ]);
    expect(JSON.stringify(alerts)).not.toContain('shsim1');
    // A token that is not a simulated one goes to the real verifier, then to the wallet.
    wallet.sessionAnswer = () => ({ outcome: 'OK', playerId: 'real-player-1', currency: 'XOF', limits: {} });
    expect(await verifier.verify('opaque-real-token')).toMatchObject({ ok: true, session: { playerId: 'real-player-1' } });
    expect(seenByRealVerifier).toEqual(['opaque-real-token']);
    expect(wallet.validated).toEqual(['opaque-real-token']);
  });

  it('mode real without a real verifier accepts nothing — and the process does not even start', async () => {
    const verifier = createSessionVerifier({ mode: 'real', wallet: new FakeWallet() });
    expect(await verifier.verify('anything')).toMatchObject({ ok: false, code: 'UNAUTHENTICATED' });
    expect(listSessionVerifierStartRefusals({ mode: 'real', env: { NODE_ENV: 'production' } })).toEqual([{ code: 'REAL_SESSION_VERIFIER_MISSING', details: [] }]);
    expect(listSessionVerifierStartRefusals({ mode: 'real', env: DEV_ENV })).toEqual([{ code: 'REAL_SESSION_VERIFIER_MISSING', details: [] }]);
  });
});

describe('an operator\'s OPAQUE token in simulated mode: read by THAT operator\'s wallet, as contract 1.1 says (D-111, D-129; play:full, Jane Doe)', () => {
  const now = 1_800_000_000_000;
  /** A wallet of an operator that knows the tokens it issued, and nothing else (the simulated operator's ledger). */
  function operatorWallet(currency: 'XOF' | 'EUR', issued: Record<string, string>, displayNames: Record<string, unknown> = {}): FakeWallet {
    const wallet = new FakeWallet();
    wallet.sessionAnswer = (token) => {
      const playerId = issued[token];
      if (playerId === undefined) return { outcome: 'REFUSED', code: 'SESSION_INVALID' };
      return { outcome: 'OK', playerId, currency, limits: {}, ...(playerId in displayNames ? { displayName: displayNames[playerId] } : {}) } as never;
    };
    return wallet;
  }
  const JANE_TOKEN = `shop1.demo-eur.${'J'.repeat(43)}`;
  const JON_TOKEN = `shop1.demo-xof.${'X'.repeat(43)}`;

  it('a VALID opaque token: the wallet is asked once, and its answer makes the session (player and currency of the wallet, pseudo of the fallback, a sessionId that is not the token)', async () => {
    const wallet = operatorWallet('EUR', { [JANE_TOKEN]: 'sim-jane-doe' });
    const verifier = createSessionVerifier({ mode: 'simulated', wallet, nowMs: () => now });
    const admission = await verifier.verify(JANE_TOKEN);
    expect(admission).toMatchObject({ ok: true, session: { playerId: 'sim-jane-doe', currency: 'EUR', displayName: DISPLAY_NAME_FALLBACK, issuedAtMs: now, expiresAtMs: now + OPAQUE_TOKEN_SESSION_LIFE_MS } });
    expect(wallet.validated).toEqual([JANE_TOKEN]);
    if (!admission.ok) throw new Error('refused');
    // What the gateway and the launcher build from it is a multi-operator session of the contract.
    expect(validate(multiOperatorSessionSchema, { operatorId: 'demo-eur', ...admission.session }).ok).toBe(true);
    expect(admission.session.sessionId).toMatch(/^op-[A-Za-z0-9_-]{40}$/);
    // Nothing returned carries the token, nor any piece of it long enough to matter.
    expect(JSON.stringify(admission)).not.toContain(JANE_TOKEN);
    expect(JSON.stringify(admission)).not.toContain('J'.repeat(8));
    // Stable for the same token in this process, different for another one.
    const again = await verifier.verify(JANE_TOKEN);
    expect(again.ok && again.session.sessionId).toBe(admission.session.sessionId);
    const other = operatorWallet('EUR', { [JANE_TOKEN]: 'sim-jane-doe', [`${JANE_TOKEN}2`]: 'sim-jane-doe' });
    const second = createSessionVerifier({ mode: 'simulated', wallet: other, nowMs: () => now });
    const a = await second.verify(JANE_TOKEN);
    const b = await second.verify(`${JANE_TOKEN}2`);
    expect(a.ok && b.ok && a.session.sessionId !== b.session.sessionId).toBe(true);
  });

  it('D-124: the pseudo is the one the wallet gives when it is one; otherwise "Joueur" — never the identifier', async () => {
    const pseudo = async (displayName: unknown): Promise<string | null> => {
      const wallet = operatorWallet('EUR', { [JANE_TOKEN]: 'sim-jane-doe' }, { 'sim-jane-doe': displayName });
      const admission = await createSessionVerifier({ mode: 'simulated', wallet, nowMs: () => now }).verify(JANE_TOKEN);
      return admission.ok ? admission.session.displayName : null;
    };
    expect(await pseudo('Jane Doe')).toBe('Jane Doe');
    expect(await pseudo(' Jane ')).toBe(DISPLAY_NAME_FALLBACK);
    expect(await pseudo('Jane\u0000')).toBe(DISPLAY_NAME_FALLBACK);
    expect(await pseudo('')).toBe(DISPLAY_NAME_FALLBACK);
    expect(await pseudo(42)).toBe(DISPLAY_NAME_FALLBACK);
    expect(await pseudo(undefined)).toBe(DISPLAY_NAME_FALLBACK);
  });

  it('an INVALID opaque token: refused with UNAUTHENTICATED and no detail; the refusals of the wallet are translated (D-050)', async () => {
    const wallet = operatorWallet('EUR', {});
    const verifier = createSessionVerifier({ mode: 'simulated', wallet, nowMs: () => now });
    const unknown = `shop1.demo-eur.${'Z'.repeat(43)}`;
    const admission = await verifier.verify(unknown);
    expect(admission).toMatchObject({ ok: false, reason: 'WALLET_SESSION_INVALID', code: 'UNAUTHENTICATED' });
    expect(Object.keys(admission).sort()).toEqual(['code', 'ok', 'reason', 'sessionId']);
    expect(JSON.stringify(admission)).not.toContain(unknown);
    expect(wallet.validated).toEqual([unknown]);
    const translate = async (answer: ReturnType<NonNullable<FakeWallet['sessionAnswer']>>) => {
      wallet.sessionAnswer = () => answer;
      const refused = await verifier.verify(JANE_TOKEN);
      return refused.ok ? null : [refused.reason, refused.code];
    };
    expect(await translate({ outcome: 'REFUSED', code: 'SESSION_EXPIRED' })).toEqual(['WALLET_SESSION_EXPIRED', 'UNAUTHENTICATED']);
    expect(await translate({ outcome: 'REFUSED', code: 'PLAYER_BLOCKED' })).toEqual(['WALLET_PLAYER_BLOCKED', 'PLAYER_BLOCKED']);
    expect(await translate({ outcome: 'UNKNOWN', reason: 'TIMEOUT' })).toEqual(['WALLET_UNAVAILABLE', 'SERVICE_UNAVAILABLE']);
    // A 1.1 client that saw another currency than its operator's: not this operator's player.
    expect(await translate({ outcome: 'CURRENCY_MISMATCH', expected: 'EUR', received: 'XOF' })).toEqual(['SESSION_ANSWER_MISMATCH', 'UNAUTHENTICATED']);
    // A request the client refuses to send.
    wallet.validateSession = () => Promise.reject(new RangeError('refused by the contract'));
    expect(reasonOf(await verifier.verify(JANE_TOKEN))).toBe('WALLET_SESSION_INVALID');
  });

  it.each([
    ['too short (15 characters)', 'shop1.demo-eur.'],
    ['a space inside', `shop1.demo-eur ${'J'.repeat(43)}`],
    ['a character outside printable ASCII', `shop1.demo-eur.${'J'.repeat(42)}é`],
    ['longer than 4 096 characters', 'x'.repeat(4_097)],
  ])('an opaque token NOT OF THE CONTRACT FORM (%s): TOKEN_MALFORMED, the wallet is not asked', async (_name, token) => {
    const wallet = operatorWallet('EUR', { [token]: 'sim-jane-doe' });
    const admission = await createSessionVerifier({ mode: 'simulated', wallet, nowMs: () => now }).verify(token);
    expect(admission).toEqual({ ok: false, reason: 'TOKEN_MALFORMED', code: 'UNAUTHENTICATED', sessionId: null });
    expect(wallet.validated).toEqual([]);
  });

  it('demo-xof NOT WEAKENED: a token that begins with shsim1. is read as a simulated one, strictly, and never reaches the wallet as an opaque one, even if the wallet would know it', async () => {
    const forged = [`shsim1.${'a'.repeat(60)}`, `shsim1.${'a'.repeat(30)}.${'b'.repeat(64)}`, flipSignature(SIMULATED_SESSION_TOKEN_EXAMPLE)];
    const wallet = operatorWallet('XOF', Object.fromEntries(forged.map((token) => [token, 'sim-jon-do'])));
    const verifier = createSessionVerifier({ mode: 'simulated', wallet, nowMs: () => REFERENCE.issuedAtMs + 1_000 });
    for (const token of forged) expect(await verifier.verify(token)).toMatchObject({ ok: false, code: 'UNAUTHENTICATED' });
    expect(reasonOf(await verifier.verify(forged[2]))).toBe('TOKEN_SIGNATURE_INVALID');
    expect(wallet.validated).toEqual([]);
    // The reference token still goes the whole way, with the session the token states.
    const genuine = createSessionVerifier({ mode: 'simulated', wallet: new FakeWallet(), nowMs: () => REFERENCE.issuedAtMs + 1_000 });
    expect(await genuine.verify(SIMULATED_SESSION_TOKEN_EXAMPLE)).toMatchObject({ ok: true, session: { playerId: 'sim-jon-do', displayName: 'Jon Do', sessionId: 'sim-session-0001' } });
  });

  it('NO OPERATOR SPEAKS FOR ANOTHER: a token of demo-xof presented to the verifier of demo-eur is asked to demo-eur\'s wallet only, which does not know it', async () => {
    const xofWallet = operatorWallet('XOF', { [JON_TOKEN]: 'sim-jon-do' });
    const eurWallet = operatorWallet('EUR', { [JANE_TOKEN]: 'sim-jane-doe' });
    const eur = createSessionVerifier({ mode: 'simulated', wallet: eurWallet, nowMs: () => now });
    const xof = createSessionVerifier({ mode: 'simulated', wallet: xofWallet, nowMs: () => now });
    expect(reasonOf(await eur.verify(JON_TOKEN))).toBe('WALLET_SESSION_INVALID');
    expect(reasonOf(await xof.verify(JANE_TOKEN))).toBe('WALLET_SESSION_INVALID');
    expect(eurWallet.validated).toEqual([JON_TOKEN]);
    expect(xofWallet.validated).toEqual([JANE_TOKEN]);
    // The prefix that names an operator in the token is not believed: only the wallet asked decides.
    const disguised = `shop1.demo-eur.${'X'.repeat(43)}`;
    const xofKnowsDisguised = operatorWallet('XOF', { [disguised]: 'sim-jon-do' });
    const viaEur = await createSessionVerifier({ mode: 'simulated', wallet: eurWallet, nowMs: () => now }).verify(disguised);
    expect(viaEur.ok).toBe(false);
    expect(xofKnowsDisguised.validated).toEqual([]);
  });

  it('outside simulated mode nothing changes: an opaque token without a real verifier is refused, the wallet not asked (D-097 point 7)', async () => {
    const wallet = operatorWallet('EUR', { [JANE_TOKEN]: 'sim-jane-doe' });
    expect(await createSessionVerifier({ mode: 'real', wallet }).verify(JANE_TOKEN)).toMatchObject({ ok: false, reason: 'TOKEN_MALFORMED' });
    expect(wallet.validated).toEqual([]);
  });
});

function flipSignature(token: string): string {
  return `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`;
}

describe('start-up of the verifier (point 2)', () => {
  it('mode simulated in development with the published key: may start', () => {
    expect(listSessionVerifierStartRefusals({ mode: 'simulated', env: DEV_ENV })).toEqual([]);
    expect(listSessionVerifierStartRefusals({ mode: 'simulated', env: DEV_ENV, simulatedKeys: [SIMULATED_PLATFORM_DEV_KEY] })).toEqual([]);
  });

  it('mode simulated refuses to start outside development, with a key that is not a simulation key, with a real secret, or without a key', () => {
    const codes = (input: Parameters<typeof listSessionVerifierStartRefusals>[0]) => listSessionVerifierStartRefusals(input).flatMap((refusal) => [refusal.code, ...refusal.details]);
    expect(codes({ mode: 'simulated', env: { NODE_ENV: 'production', BET360_INTEGRATION_MODE: 'simulated' } })).toEqual(['SIMULATION_START_REFUSED', 'NOT_A_DEVELOPMENT_ENVIRONMENT']);
    expect(codes({ mode: 'simulated', env: { NODE_ENV: 'test' } })).toEqual(['SIMULATION_START_REFUSED', 'SIMULATED_MODE_NOT_REQUESTED']);
    expect(codes({ mode: 'simulated', env: DEV_ENV, simulatedKeys: [{ keyId: 'prod-key-1', secret: SIMULATED_PLATFORM_DEV_KEY.secret }] })).toEqual(['SIMULATION_START_REFUSED', 'KEY_ID_NOT_A_SIMULATION_KEY']);
    expect(codes({ mode: 'simulated', env: DEV_ENV, simulatedKeys: [{ keyId: 'dev-sim-bet360-1', secret: 'a-real-secret-pasted-here-by-mistake-0123456789' }] })).toEqual(['SIMULATION_START_REFUSED', 'SECRET_NOT_A_DEVELOPMENT_SECRET']);
    expect(codes({ mode: 'simulated', env: DEV_ENV, simulatedKeys: [] })).toEqual(['SESSION_KEY_MISSING']);
  });
});
