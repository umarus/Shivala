import type { BackofficeUser } from '@shivala/protocol/backoffice';

import { ROLE_LABELS } from '../i18n/labels.js';
import type { SessionController, SessionState } from '../state/session.js';
import { h } from '../ui/dom.js';
import { brandBlock } from './common.js';

/** What the sign-in page needs to know about the double (absent with the real API). */
export interface DemoAccounts {
  readonly users: readonly BackofficeUser[];
  readonly password: string;
  readonly codes: readonly string[];
}

type FormState = Extract<SessionState, { phase: 'PASSWORD' | 'CODE' }>;

function demoNote(demo: DemoAccounts): HTMLElement {
  return h(
    'aside',
    { class: 'demo-note', 'aria-label': 'Comptes de démonstration' },
    h('strong', {}, 'Doublure de l’API : aucune donnée réelle.'),
    ' Comptes tirés des exemples du contrat ; mot de passe ',
    h('code', {}, demo.password),
    ', code ',
    h('code', {}, demo.codes.join(' ou ')),
    '.',
    h(
      'ul',
      {},
      demo.users.filter((user) => user.secondFactorEnrolled).map((user) =>
        h('li', {}, h('code', {}, user.email), ` — ${user.roles.map((role) => ROLE_LABELS[role.role]).join(', ')} (${user.belongsTo.kind === 'PLATFORM' ? 'plateforme' : user.belongsTo.operatorId})`),
      ),
    ),
  );
}

function errorBlock(id: string, message: string | null): HTMLElement | null {
  return message === null ? null : h('p', { class: 'form-error', id, role: 'alert' }, message);
}

/** The two steps of sign-in, one form each. Returns the element to focus first. */
export function renderLogin(state: FormState, session: SessionController, demo: DemoAccounts | null): { readonly root: HTMLElement; readonly focus: HTMLElement } {
  const passwordStep = state.phase === 'PASSWORD';
  const errorId = 'login-error';
  const describedBy = state.error === null ? null : errorId;
  let focus: HTMLElement;
  let form: HTMLFormElement;

  if (passwordStep) {
    const email = h('input', { id: 'email', name: 'email', type: 'email', autocomplete: 'username', required: true, value: state.email, 'aria-invalid': state.error === null ? null : 'true', 'aria-describedby': describedBy });
    const password = h('input', { id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', required: true, minlength: 12, 'aria-invalid': state.error === null ? null : 'true', 'aria-describedby': describedBy });
    form = h(
      'form',
      { class: 'login-form', novalidate: true },
      h('div', { class: 'field' }, h('label', { for: 'email' }, 'Adresse électronique'), email),
      h('div', { class: 'field' }, h('label', { for: 'password' }, 'Mot de passe'), password, h('span', { class: 'hint' }, '12 caractères au moins.')),
      errorBlock(errorId, state.error),
      h('button', { class: 'button button-primary', type: 'submit', disabled: state.busy }, state.busy ? 'Vérification…' : 'Continuer'),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const typed = password.value;
      password.value = '';
      void session.submitPassword(email.value, typed);
    });
    focus = state.email === '' ? email : password;
  } else {
    const code = h('input', { id: 'code', name: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', required: true, maxlength: 12, 'aria-invalid': state.error === null ? null : 'true', 'aria-describedby': describedBy ?? 'code-hint' });
    form = h(
      'form',
      { class: 'login-form', novalidate: true },
      h('p', {}, 'Compte ', h('strong', {}, state.email), '.'),
      h('div', { class: 'field' }, h('label', { for: 'code' }, 'Code à usage unique'), code, h('span', { class: 'hint', id: 'code-hint' }, 'Les six chiffres de votre application d’authentification, ou un code de secours.')),
      errorBlock(errorId, state.error),
      h('button', { class: 'button button-primary', type: 'submit', disabled: state.busy }, state.busy ? 'Vérification…' : 'Se connecter'),
      h('button', { class: 'button button-quiet', type: 'button', onclick: () => session.restart() }, 'Changer de compte'),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const typed = code.value;
      code.value = '';
      void session.submitCode(typed);
    });
    focus = code;
  }

  const root = h(
    'main',
    { class: 'login', id: 'contenu' },
    h(
      'section',
      { class: 'login-card', 'aria-labelledby': 'login-title' },
      brandBlock(),
      h('h1', { id: 'login-title' }, 'Connexion au back-office'),
      h(
        'ol',
        { class: 'login-steps', 'aria-label': 'Étapes' },
        h('li', { 'aria-current': passwordStep ? 'step' : null }, '1. Mot de passe'),
        h('li', { 'aria-hidden': 'true' }, '→'),
        h('li', { 'aria-current': passwordStep ? null : 'step' }, '2. Code à usage unique'),
      ),
      form,
      demo === null ? null : demoNote(demo),
    ),
  );
  return { root, focus };
}
