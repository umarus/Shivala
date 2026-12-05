import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { BACKOFFICE_ADDITION_EXAMPLES, confirmEnrollmentResponseSchema, startEnrollmentResponseSchema } from '@shivala/protocol/backoffice';

import { ApiClient } from '../api/client.js';
import type { ApiFailure, Transport, TransportRequest } from '../api/client.js';
import { DOUBLE_ENROLMENT_CODE, DOUBLE_INVITATION_TOKEN, DOUBLE_LOCK_AFTER_FAILURES, createDoubleTransport } from '../api/double.js';
import { DOUBLE_CODES, DOUBLE_PASSWORD } from '../api/personas.js';
import { EnrolmentFlow } from './enrolment-flow.js';
import type { EnrolmentState } from './enrolment-flow.js';
import {
  PENDING_EXPIRED_TEXT,
  WRONG_CODE_TEXT,
  backupCodesText,
  confirmRefusal,
  groupSecret,
  invitationFromFragment,
  invitationLink,
  invitationView,
  isEnrolmentPath,
  mayBeInvited,
  newPasswordError,
  normaliseTotpCode,
  startRefusal,
} from './enrolment-model.js';

const TOKEN = DOUBLE_INVITATION_TOKEN;
const PASSWORD = 'une phrase de passe longue';
const api = (code: Extract<ApiFailure, { kind: 'API' }>['code'], status = 401): ApiFailure => ({ kind: 'API', code, status });

describe('enrolment: link and fragment (D-120)', () => {
  it('builds the link with the token in the fragment, and reads it back', () => {
    const link = invitationLink('http://127.0.0.1:5473', TOKEN);
    expect(link).toBe(`http://127.0.0.1:5473/enrolement#invitation=${TOKEN}`);
    const url = new URL(link);
    expect(isEnrolmentPath(url.pathname)).toBe(true);
    expect(url.search).toBe('');
    expect(invitationFromFragment(url.hash)).toBe(TOKEN);
  });

  it('reads no token from a missing, short, foreign or query-string invitation', () => {
    expect(invitationFromFragment('')).toBeNull();
    expect(invitationFromFragment('#invitation=')).toBeNull();
    expect(invitationFromFragment(`#invitation=${TOKEN.slice(1)}`)).toBeNull();
    expect(invitationFromFragment(`#invitation=${TOKEN.slice(1)}+`)).toBeNull();
    expect(invitationFromFragment(`#ticket=${TOKEN}`)).toBeNull();
    expect(isEnrolmentPath('/enrolement/')).toBe(true);
    expect(isEnrolmentPath('/')).toBe(false);
    expect(isEnrolmentPath('/enrolement/x')).toBe(false);
  });

  it('shows the link of a first answer once, and says « déjà remis » for a replay (token null)', () => {
    expect(invitationView('https://bo.example', { invitationToken: TOKEN, expiresAtMs: 5 })).toEqual({ kind: 'LINK', link: `https://bo.example/enrolement#invitation=${TOKEN}`, expiresAtMs: 5 });
    expect(invitationView('https://bo.example', { invitationToken: null, expiresAtMs: 5 })).toEqual({ kind: 'REPLAYED', expiresAtMs: 5 });
  });

  it('offers the invitation to active accounts whose second factor is not enrolled', () => {
    expect(mayBeInvited({ disabled: false, secondFactorEnrolled: false })).toBe(true);
    expect(mayBeInvited({ disabled: true, secondFactorEnrolled: false })).toBe(false);
    expect(mayBeInvited({ disabled: false, secondFactorEnrolled: true })).toBe(false);
  });
});

describe('enrolment: what the person types', () => {
  it('asks a password of 12 to 256 characters, typed twice the same', () => {
    expect(newPasswordError('court', 'court')).toMatch(/12 caractères/);
    expect(newPasswordError('x'.repeat(257), 'x'.repeat(257))).toMatch(/256/);
    expect(newPasswordError(PASSWORD, `${PASSWORD}!`)).toMatch(/diffèrent/);
    expect(newPasswordError(PASSWORD, PASSWORD)).toBeNull();
  });

  it('takes six digits, spaces tolerated, and never a backup code', () => {
    expect(normaliseTotpCode(' 492 039 ')).toBe('492039');
    expect(normaliseTotpCode('49203')).toBeNull();
    expect(normaliseTotpCode('7K2Q-M9XD')).toBeNull();
  });

  it('groups the secret by four for typing by hand', () => {
    expect(groupSecret('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')).toBe('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP');
  });

  it('writes the backup codes file: the account, the date, the ten codes numbered', () => {
    const codes = BACKOFFICE_ADDITION_EXAMPLES.confirmEnrollment.response.backupCodes;
    const text = backupCodesText('a@b.example', codes, '05/12/2026 10:00');
    expect(text).toContain('Compte : a@b.example');
    expect(text).toContain(' 1. 7K2Q-M9XD');
    expect(text).toContain('10. C4PD-9YLS');
    expect(text.split('\n').filter((line) => /^\s?\d+\. [A-Z0-9]{4}-[A-Z0-9]{4}$/.test(line))).toHaveLength(10);
  });
});

describe('enrolment: refusals, in words the person can act on', () => {
  it('step 2: an invitation refused (expired, used, replaced, disabled) ends the page; a lock too; the rest can be retried', () => {
    expect(startRefusal(api('UNAUTHENTICATED'))).toEqual({ kind: 'INVITATION_INVALID' });
    expect(startRefusal(api('ACCOUNT_LOCKED', 423))).toEqual({ kind: 'LOCKED' });
    expect(startRefusal(api('RATE_LIMITED', 429))).toMatchObject({ kind: 'RETRY', message: expect.stringMatching(/Patientez/) });
    expect(startRefusal({ kind: 'NETWORK' })).toMatchObject({ kind: 'RETRY', message: expect.stringMatching(/ne répond pas/) });
  });

  it('step 3: a refused code is a wrong code while the secret is valid, an expired secret after its 15 minutes', () => {
    expect(confirmRefusal(api('UNAUTHENTICATED'), 1_000, 2_000)).toEqual({ kind: 'RETRY', message: WRONG_CODE_TEXT });
    expect(confirmRefusal(api('UNAUTHENTICATED'), 2_000, 2_000)).toEqual({ kind: 'PENDING_EXPIRED' });
    expect(confirmRefusal(api('ACCOUNT_LOCKED', 423), 1_000, 2_000)).toEqual({ kind: 'LOCKED' });
    expect(confirmRefusal(api('INVALID_REQUEST', 400), 1_000, 2_000)).toMatchObject({ kind: 'RETRY', message: expect.stringMatching(/code de secours/) });
  });
});

/** A flow on the double of the API, with every state it went through and every request sent. */
function flowOn(token: string | null, now: () => number = Date.now) {
  const double = createDoubleTransport();
  const sent: TransportRequest[] = [];
  const transport: Transport = { send: (request) => (sent.push(request), double.send(request)) };
  const states: EnrolmentState[] = [];
  const flow = new EnrolmentFlow(new ApiClient(transport), token, (state) => states.push(state), now);
  return { flow, states, sent, double };
}

describe('enrolment: the three steps on the double of the API', () => {
  it('goes password → secret → ten backup codes, without session nor anti-forgery header, and forgets the token', async () => {
    const { flow, sent } = flowOn(TOKEN);
    expect(flow.state).toEqual({ step: 'PASSWORD', error: null, notice: null, busy: false });
    await flow.submitPassword(PASSWORD, PASSWORD);
    expect(flow.state.step).toBe('SECRET');
    const secret = flow.state.step === 'SECRET' ? flow.state.secret : null;
    expect(v.is(startEnrollmentResponseSchema, secret)).toBe(true);
    await flow.submitCode('492 039');
    expect(flow.state).toEqual({ step: 'CODES', email: secret?.email, codes: BACKOFFICE_ADDITION_EXAMPLES.confirmEnrollment.response.backupCodes });
    expect(v.is(confirmEnrollmentResponseSchema, { userId: 'u-cs-0009', backupCodes: flow.state.step === 'CODES' ? flow.state.codes : [] })).toBe(true);
    expect(flow.holdsInvitation).toBe(false);
    expect(sent.map((request) => [request.name, request.path, request.csrf])).toEqual([
      ['startEnrollment', '/bo/v1/auth/enrollment/start', null],
      ['confirmEnrollment', '/bo/v1/auth/enrollment/confirm', null],
    ]);
    expect(sent.map((request) => request.body)).toEqual([
      { invitationToken: TOKEN, password: PASSWORD },
      { invitationToken: TOKEN, code: DOUBLE_ENROLMENT_CODE },
    ]);
  });

  it('sends nothing for a short or mistyped password, nor for a code that is not six digits', async () => {
    const { flow, sent } = flowOn(TOKEN);
    await flow.submitPassword('court', 'court');
    await flow.submitPassword(PASSWORD, 'autre chose encore');
    expect(flow.state).toMatchObject({ step: 'PASSWORD', error: expect.stringMatching(/diffèrent/) });
    await flow.submitPassword(PASSWORD, PASSWORD);
    await flow.submitCode('7K2Q-M9XD');
    expect(flow.state).toMatchObject({ step: 'SECRET', error: expect.stringMatching(/six chiffres/) });
    expect(sent.map((request) => request.name)).toEqual(['startEnrollment']);
  });

  it('without a token in the fragment, says the link is incomplete and sends nothing', async () => {
    const { flow, sent } = flowOn(null);
    expect(flow.state).toEqual({ step: 'NO_INVITATION' });
    await flow.submitPassword(PASSWORD, PASSWORD);
    expect(sent).toEqual([]);
  });

  it('ends on « lien plus valable » for a token the API refuses, and for an invitation already used', async () => {
    const wrong = flowOn(`${TOKEN.slice(0, 42)}A`);
    await wrong.flow.submitPassword(PASSWORD, PASSWORD);
    expect(wrong.flow.state).toEqual({ step: 'INVITATION_INVALID' });
    expect(wrong.flow.holdsInvitation).toBe(false);

    const { flow, double } = flowOn(TOKEN);
    await flow.submitPassword(PASSWORD, PASSWORD);
    await flow.submitCode(DOUBLE_ENROLMENT_CODE);
    const again = new EnrolmentFlow(new ApiClient(double), TOKEN, () => undefined);
    await again.submitPassword(PASSWORD, PASSWORD);
    expect(again.state).toEqual({ step: 'INVITATION_INVALID' });
  });

  it('keeps the secret after a wrong code (retry), and locks after five: the page says so and stops', async () => {
    const { flow } = flowOn(TOKEN);
    await flow.submitPassword(PASSWORD, PASSWORD);
    for (let attempt = 1; attempt < DOUBLE_LOCK_AFTER_FAILURES; attempt += 1) {
      await flow.submitCode('000000');
      expect(flow.state).toMatchObject({ step: 'SECRET', error: WRONG_CODE_TEXT, busy: false });
    }
    await flow.submitCode('000000');
    expect(flow.state).toEqual({ step: 'LOCKED' });
  });

  it('after the 15 minutes of the secret, goes back to the password with the reason, and a new secret follows', async () => {
    let now = Date.now();
    const { flow, states } = flowOn(TOKEN, () => now);
    await flow.submitPassword(PASSWORD, PASSWORD);
    now += 16 * 60_000;
    await flow.submitCode('000000');
    expect(flow.state).toEqual({ step: 'PASSWORD', error: null, notice: PENDING_EXPIRED_TEXT, busy: false });
    await flow.submitPassword(PASSWORD, PASSWORD);
    expect(flow.state.step).toBe('SECRET');
    expect(states.filter((state) => state.step === 'SECRET' && !state.busy)).toHaveLength(2);
  });

  it('« recommencer » goes back to the password (a new secret will replace the one shown)', async () => {
    const { flow } = flowOn(TOKEN);
    await flow.submitPassword(PASSWORD, PASSWORD);
    flow.restart();
    expect(flow.state).toMatchObject({ step: 'PASSWORD', notice: expect.stringMatching(/nouveau secret/) });
    expect(flow.holdsInvitation).toBe(true);
  });
});

describe('invitation by an administrator, on the double of the API', () => {
  async function admin(): Promise<ApiClient> {
    const client = new ApiClient(createDoubleTransport());
    expect((await client.call('login', { body: { email: 'plateforme@plateforme.example', password: DOUBLE_PASSWORD } })).ok).toBe(true);
    expect((await client.call('secondFactor', { body: { code: DOUBLE_CODES[0] } })).ok).toBe(true);
    return client;
  }

  it('answers the token once; the replay of the same request answers without it; an enrolled account is refused (409)', async () => {
    const client = await admin();
    const body = BACKOFFICE_ADDITION_EXAMPLES.issueInvitation.body;
    const first = await client.call('issueInvitation', { params: { userId: 'u-cs-0009' }, body });
    expect(first).toMatchObject({ ok: true, value: { userId: 'u-cs-0009', invitationToken: TOKEN } });
    const replay = await client.call('issueInvitation', { params: { userId: 'u-cs-0009' }, body });
    expect(replay).toMatchObject({ ok: true, value: { invitationToken: null } });
    const enrolled = await client.call('issueInvitation', { params: { userId: 'u-plat-0001' }, body: { requestId: 'autre-demande-0001' } });
    expect(enrolled).toMatchObject({ ok: false, error: { code: 'STATE_CONFLICT', status: 409 } });
  });

  it('refuses the login of an account that never enrolled', async () => {
    const client = new ApiClient(createDoubleTransport());
    expect(await client.call('login', { body: { email: BACKOFFICE_ADDITION_EXAMPLES.startEnrollment.response.email, password: DOUBLE_PASSWORD } })).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
  });
});
