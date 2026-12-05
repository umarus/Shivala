import { describe, expect, it } from 'vitest';

import type { BackofficeUser } from '@shivala/protocol/backoffice';

import { ApiClient } from '../api/client.js';
import { createDoubleTransport } from '../api/double.js';
import { DOUBLE_CODES, DOUBLE_PASSWORD, DOUBLE_PERSONAS } from '../api/personas.js';
import { ALL_SCREENS, HOME_SCREEN_ID, MODULES, mayOpen, screenTarget, visibleModules } from '../nav/modules.js';
import { hashOf, parseHash } from '../nav/router.js';
import { failureMessage } from './failure.js';
import { FIRST_PAGE, canGoBack, canGoNext, currentCursor, goBack, goNext, pageNumber, withAnswer } from './pager.js';
import { ALL_OPERATORS_LABEL, chooseOperator, initialScope, scopeLabel, scopeTimeZone } from './scope.js';
import type { OperatorOption } from './scope.js';
import { SessionController, codeFormError, normaliseCode, passwordFormError } from './session.js';
import type { SessionState } from './session.js';

function persona(email: string): BackofficeUser {
  const found = DOUBLE_PERSONAS.find((candidate) => candidate.email === email);
  if (found === undefined) throw new Error(email);
  return found;
}
const SUPER_ADMIN = persona('plateforme@plateforme.example');
const FINANCE_PLATFORM = persona('finance@plateforme.example');
const EUR_ADMIN = persona('admin@operateur.example');
const EUR_SUPPORT = persona('support@operateur.example');
const XOF_READER = persona('lecture@demo-xof.example');

const menu = (user: BackofficeUser, operatorId: string | null): string[] => visibleModules(user.roles, operatorId).flatMap((module) => module.screens.map((entry) => entry.id));
const ownOperator = (user: BackofficeUser): string | null => (user.belongsTo.kind === 'OPERATOR' ? user.belongsTo.operatorId : null);

describe('modules and screens', () => {
  it('are the four modules and the administration of BACKOFFICE.md §5, each screen once', () => {
    expect(MODULES.map((module) => module.letter)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(new Set(ALL_SCREENS.map((entry) => entry.id)).size).toBe(ALL_SCREENS.length);
    expect(ALL_SCREENS.find((entry) => entry.id === HOME_SCREEN_ID)?.anyOf).toEqual(['VIEW_LIVE']);
    for (const entry of ALL_SCREENS) expect(entry.anyOf.length).toBeGreaterThan(0);
  });

  it('check a screen of the scope against the operator chosen, or the platform for « tous »', () => {
    expect(screenTarget('SCOPE', 'demo-eur')).toEqual({ kind: 'OPERATOR', operatorId: 'demo-eur' });
    expect(screenTarget('SCOPE', null)).toEqual({ kind: 'PLATFORM' });
    expect(screenTarget('PLATFORM', 'demo-eur')).toEqual({ kind: 'PLATFORM' });
    expect(screenTarget('ROOM', null)).toEqual({ kind: 'ROOM', roomId: 'main' });
  });
});

describe('menus follow the rights (J6-I1: a user sees the menus of its rights only)', () => {
  it('a super-administrator of the platform sees every screen', () => {
    expect(menu(SUPER_ADMIN, null)).toEqual(ALL_SCREENS.map((entry) => entry.id));
    expect(menu(SUPER_ADMIN, 'demo-xof')).toEqual(ALL_SCREENS.map((entry) => entry.id));
  });

  it('an operator administrator sees no platform screen (consolidated, rates)', () => {
    const screens = menu(EUR_ADMIN, ownOperator(EUR_ADMIN));
    expect(screens).not.toContain('consolide');
    expect(screens).not.toContain('taux');
    expect(screens).toEqual(expect.arrayContaining(['direct', 'etat-du-jeu', 'validations', 'exports', 'utilisateurs', 'audit']));
  });

  it('customer service has no reports module, no approval, no suspension, no users, no audit', () => {
    const modules = visibleModules(EUR_SUPPORT.roles, ownOperator(EUR_SUPPORT)).map((module) => module.id);
    expect(modules).not.toContain('rapports');
    const screens = menu(EUR_SUPPORT, ownOperator(EUR_SUPPORT));
    for (const hidden of ['validations', 'etat-du-jeu', 'utilisateurs', 'audit', 'exports']) expect(screens).not.toContain(hidden);
    expect(screens).toEqual(expect.arrayContaining(['direct', 'joueurs', 'gains-a-verser', 'verification']));
  });

  it('read only sees reports but no export without the box ticked, and acts on nothing', () => {
    const screens = menu(XOF_READER, ownOperator(XOF_READER));
    expect(screens).toEqual(expect.arrayContaining(['synthese', 'journees', 'audit']));
    for (const hidden of ['exports', 'etat-du-jeu', 'validations', 'utilisateurs']) expect(screens).not.toContain(hidden);
    const withExports = XOF_READER.roles.map((role) => ({ ...role, exportsAllowed: true }));
    expect(visibleModules(withExports, ownOperator(XOF_READER)).flatMap((module) => module.screens.map((entry) => entry.id))).toContain('exports');
  });

  it('finance of the platform sees the consolidated report and the rates, not the approvals of settings', () => {
    const screens = menu(FINANCE_PLATFORM, null);
    expect(screens).toEqual(expect.arrayContaining(['consolide', 'taux', 'exports', 'gains-a-verser']));
    expect(screens).not.toContain('validations');
    expect(screens).not.toContain('etat-du-jeu');
  });

  it('a user of an operator may open nothing of another operator', () => {
    for (const entry of ALL_SCREENS) expect(mayOpen(EUR_ADMIN.roles, entry, 'demo-xof'), entry.id).toBe(false);
  });
});

describe('router', () => {
  it('reads the screen from the hash, home by default, unknown paths reported', () => {
    expect(parseHash('')).toMatchObject({ kind: 'SCREEN', screen: { id: HOME_SCREEN_ID } });
    expect(parseHash('#/')).toMatchObject({ kind: 'SCREEN', screen: { id: HOME_SCREEN_ID } });
    expect(parseHash('#/operateurs/')).toMatchObject({ kind: 'SCREEN', screen: { id: 'operateurs' } });
    expect(parseHash('#/nulle-part')).toEqual({ kind: 'NOT_FOUND', path: 'nulle-part' });
    expect(parseHash(hashOf('audit'))).toMatchObject({ kind: 'SCREEN', screen: { id: 'audit' } });
  });
});

describe('scope', () => {
  const options: OperatorOption[] = [
    { operatorId: 'demo-xof', name: 'Démo XOF', currency: 'XOF', timeZone: 'Africa/Abidjan' },
    { operatorId: 'demo-eur', name: 'Démo EUR', currency: 'EUR', timeZone: 'Europe/Paris' },
  ];

  it('lets the platform choose an operator or every one', () => {
    let scope = initialScope(SUPER_ADMIN, options);
    expect(scope).toMatchObject({ fixed: false, operatorId: null });
    expect(scopeLabel(scope)).toBe(ALL_OPERATORS_LABEL);
    expect(scopeTimeZone(scope)).toBeNull();
    scope = chooseOperator(scope, 'demo-eur');
    expect(scopeLabel(scope)).toBe('Démo EUR (EUR)');
    expect(scopeTimeZone(scope)).toBe('Europe/Paris');
    expect(chooseOperator(scope, 'inconnu')).toBe(scope);
    expect(chooseOperator(scope, null).operatorId).toBeNull();
  });

  it('fixes a user of an operator to its operator, without other options', () => {
    const scope = initialScope(EUR_ADMIN, options);
    expect(scope).toMatchObject({ fixed: true, operatorId: 'demo-eur' });
    expect(scope.options.map((option) => option.operatorId)).toEqual(['demo-eur']);
    expect(chooseOperator(scope, null)).toBe(scope);
    expect(chooseOperator(scope, 'demo-xof')).toBe(scope);
  });
});

describe('pager', () => {
  it('walks forward with the cursor of the answer and back with the trail', () => {
    let pager = withAnswer(FIRST_PAGE, 'c2');
    expect([currentCursor(pager), pageNumber(pager), canGoBack(pager), canGoNext(pager)]).toEqual([null, 1, false, true]);
    pager = withAnswer(goNext(pager), null);
    expect([currentCursor(pager), pageNumber(pager), canGoBack(pager), canGoNext(pager)]).toEqual(['c2', 2, true, false]);
    expect(goNext(pager)).toBe(pager);
    pager = goBack(pager);
    expect([currentCursor(pager), pageNumber(pager)]).toEqual([null, 1]);
    expect(goBack(pager)).toBe(pager);
  });
});

describe('failure messages', () => {
  it('are French sentences for every kind of failure', () => {
    expect(failureMessage({ kind: 'API', code: 'FORBIDDEN', status: 403 })).toMatch(/droit/);
    expect(failureMessage({ kind: 'NETWORK' })).toMatch(/ne répond pas/);
    expect(failureMessage({ kind: 'UNREADABLE' })).toMatch(/illisible/);
    expect(failureMessage({ kind: 'INVALID_INPUT', issues: ['x'] })).toMatch(/avant envoi/);
  });
});

describe('sign-in (password, then one-time code, for everyone)', () => {
  function setup() {
    const client = new ApiClient(createDoubleTransport());
    const seen: SessionState[] = [];
    const session = new SessionController(client, (state) => seen.push(state));
    return { client, session, seen };
  }

  it('checks the form before sending', () => {
    expect(passwordFormError('pas-une-adresse', 'x'.repeat(12))).toMatch(/adresse/);
    expect(passwordFormError('a@b.example', 'court')).toMatch(/12 caractères/);
    expect(passwordFormError(' a@b.example ', 'x'.repeat(12))).toBeNull();
    expect(normaliseCode(' k7q2-9xpa ')).toBe('K7Q2-9XPA');
    expect(codeFormError('12345')).not.toBeNull();
    expect(codeFormError('123456')).toBeNull();
    expect(codeFormError('K7Q2-9XPA')).toBeNull();
  });

  it('goes CHECKING -> PASSWORD -> CODE -> IN, and back to PASSWORD at logout', async () => {
    const { client, session, seen } = setup();
    expect(session.state.phase).toBe('CHECKING');
    await session.restore();
    expect(session.state).toEqual({ phase: 'PASSWORD', email: '', error: null, busy: false });
    await session.submitPassword(` ${EUR_ADMIN.email} `, DOUBLE_PASSWORD);
    expect(session.state).toMatchObject({ phase: 'CODE', email: EUR_ADMIN.email });
    await session.submitCode(` ${DOUBLE_CODES[0] ?? ''} `);
    expect(session.state.phase === 'IN' && session.state.me.user.userId).toBe(EUR_ADMIN.userId);
    expect(client.hasCsrf).toBe(true);
    expect(seen.some((state) => state.phase === 'PASSWORD' && state.busy)).toBe(true);
    await session.logout();
    expect(session.state).toMatchObject({ phase: 'PASSWORD', email: '' });
    expect(client.hasCsrf).toBe(false);
  });

  it('never keeps the password or the code in its state', async () => {
    const { session, seen } = setup();
    await session.submitPassword(EUR_ADMIN.email, DOUBLE_PASSWORD);
    await session.submitCode(DOUBLE_CODES[0] ?? '');
    const everything = JSON.stringify(seen);
    expect(everything).not.toContain(DOUBLE_PASSWORD);
    expect(everything).not.toContain(`"${DOUBLE_CODES[0] ?? ''}"`);
  });

  it('says why a step is refused, in French', async () => {
    const { session } = setup();
    await session.submitPassword(EUR_ADMIN.email, 'mauvais mot de passe');
    expect(session.state).toMatchObject({ phase: 'PASSWORD', error: 'Adresse ou mot de passe incorrect.' });
    await session.submitPassword(EUR_ADMIN.email, DOUBLE_PASSWORD);
    await session.submitCode('000000');
    expect(session.state).toMatchObject({ phase: 'CODE', error: expect.stringMatching(/Code incorrect/) });
    await session.submitCode('abc');
    expect(session.state).toMatchObject({ phase: 'CODE', error: expect.stringMatching(/six chiffres/) });
    session.restart();
    expect(session.state).toMatchObject({ phase: 'PASSWORD', email: EUR_ADMIN.email, error: null });
    session.expired();
    expect(session.state).toMatchObject({ phase: 'PASSWORD', error: expect.stringMatching(/session a pris fin/) });
  });

  it('ignores a code when no password step is pending', async () => {
    const { session, seen } = setup();
    await session.submitCode('123456');
    expect(seen).toEqual([]);
  });
});
