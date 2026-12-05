import type { StartEnrollmentResponse } from '@shivala/protocol/backoffice';

import type { ApiClient } from '../api/client.js';
import { formatDateTime } from '../format/time.js';
import { brandBlock } from '../screens/common.js';
import { h, replaceChildren } from '../ui/dom.js';
import { copyText, downloadText } from '../ui/clipboard.js';
import { EnrolmentFlow } from './enrolment-flow.js';
import type { EnrolmentState } from './enrolment-flow.js';
import {
  BACKUP_CODES_FILE_NAME,
  INVITATION_INVALID_TEXT,
  INVITATION_INVALID_TITLE,
  LOCKED_TEXT,
  LOCKED_TITLE,
  NO_INVITATION_TEXT,
  NO_INVITATION_TITLE,
  backupCodesText,
  groupSecret,
} from './enrolment-model.js';
import { encodeQr, qrPath } from './qr.js';

/**
 * The public enrolment page (`/enrolement#invitation=<token>`, D-120): no session, no menu. One
 * card per step; the secret and the backup codes are shown once and never kept.
 */
const SVG = 'http://www.w3.org/2000/svg';
const STEP_LABELS = ['1. Mot de passe', '2. Application d’authentification', '3. Codes de secours'] as const;

function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function steps(current: 0 | 1 | 2): HTMLElement {
  return h('ol', { class: 'login-steps enrol-steps', 'aria-label': 'Étapes' }, STEP_LABELS.map((label, index) => h('li', { 'aria-current': index === current ? 'step' : null }, label)));
}

function card(title: string, ...children: readonly (Node | null)[]): HTMLElement {
  return h('main', { class: 'login', id: 'contenu' }, h('section', { class: 'login-card enrol-card', 'aria-labelledby': 'enrol-title' }, brandBlock(), h('h1', { id: 'enrol-title', tabindex: -1 }, title), ...children));
}

function errorBlock(message: string | null): HTMLElement | null {
  return message === null ? null : h('p', { class: 'form-error', id: 'enrol-error', role: 'alert' }, message);
}

/** The QR code of the `otpauth://` URI, drawn here (`qr.ts`): nothing leaves the page. */
export function qrFigure(uri: string): SVGSVGElement {
  const { viewBox, d } = qrPath(encodeQr(uri));
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('class', 'qr');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR code à scanner avec votre application d’authentification');
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('data-role', 'qr');
  const background = document.createElementNS(SVG, 'rect');
  background.setAttribute('width', '100%');
  background.setAttribute('height', '100%');
  background.setAttribute('fill', '#ffffff');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#000000');
  svg.append(background, path);
  return svg;
}

function copyButton(label: string, text: () => string, status: HTMLElement): HTMLButtonElement {
  return h('button', {
    class: 'button',
    type: 'button',
    onclick: () => {
      void copyText(text()).then((done) => replaceChildren(status, done ? 'Copié dans le presse-papiers.' : 'Copie impossible ici : sélectionnez le texte et copiez-le à la main.'));
    },
  }, label);
}

function passwordCard(flow: EnrolmentFlow, state: Extract<EnrolmentState, { step: 'PASSWORD' }>): { root: HTMLElement; focus: HTMLElement } {
  const invalid = state.error === null ? null : 'true';
  const describedBy = state.error === null ? 'new-password-hint' : 'enrol-error new-password-hint';
  const password = h('input', { id: 'new-password', name: 'new-password', type: 'password', autocomplete: 'new-password', required: true, minlength: 12, maxlength: 256, 'aria-invalid': invalid, 'aria-describedby': describedBy });
  const confirmation = h('input', { id: 'new-password-again', name: 'new-password-again', type: 'password', autocomplete: 'new-password', required: true, minlength: 12, maxlength: 256, 'aria-invalid': invalid, 'aria-describedby': state.error === null ? null : 'enrol-error' });
  const form = h(
    'form',
    { class: 'login-form', novalidate: true },
    state.notice === null ? null : h('p', { class: 'form-info', role: 'status' }, state.notice),
    h('div', { class: 'field' }, h('label', { for: 'new-password' }, 'Mot de passe'), password, h('span', { class: 'hint', id: 'new-password-hint' }, '12 caractères au moins ; une phrase de plusieurs mots convient bien. Il n’est connu que de vous.')),
    h('div', { class: 'field' }, h('label', { for: 'new-password-again' }, 'Le même mot de passe, une seconde fois'), confirmation),
    errorBlock(state.error),
    h('button', { class: 'button button-primary', type: 'submit', disabled: state.busy, 'data-role': 'enrol-password-submit' }, state.busy ? 'Vérification…' : 'Continuer'),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const typed = password.value;
    const again = confirmation.value;
    password.value = '';
    confirmation.value = '';
    void flow.submitPassword(typed, again);
  });
  const root = card('Activer votre accès au back-office', steps(0), h('p', {}, 'Votre administrateur vous a invité. Choisissez votre mot de passe, puis enregistrez le second facteur dans une application d’authentification (Google Authenticator, Microsoft Authenticator, FreeOTP…).'), form);
  return { root, focus: password };
}

/** What the page remembers between two drawings of a step (the key typed by hand stays open after a refused code). */
export interface ViewMemory {
  manualOpen: boolean;
}

function secretCard(flow: EnrolmentFlow, state: Extract<EnrolmentState, { step: 'SECRET' }>, memory: ViewMemory): { root: HTMLElement; focus: HTMLElement } {
  const secret: StartEnrollmentResponse = state.secret;
  const status = h('p', { class: 'muted copy-status', role: 'status' });
  const code = h('input', {
    id: 'totp-code',
    name: 'totp-code',
    type: 'text',
    inputmode: 'numeric',
    autocomplete: 'one-time-code',
    required: true,
    maxlength: 7,
    'aria-invalid': state.error === null ? null : 'true',
    'aria-describedby': state.error === null ? 'totp-code-hint' : 'enrol-error totp-code-hint',
  });
  const form = h(
    'form',
    { class: 'login-form', novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'totp-code' }, 'Code affiché par l’application'), code, h('span', { class: 'hint', id: 'totp-code-hint' }, 'Six chiffres ; ils changent toutes les 30 secondes.')),
    errorBlock(state.error),
    h('button', { class: 'button button-primary', type: 'submit', disabled: state.busy, 'data-role': 'enrol-code-submit' }, state.busy ? 'Vérification…' : 'Confirmer'),
    h('button', { class: 'button button-quiet', type: 'button', disabled: state.busy, onclick: () => flow.restart() }, 'Recommencer avec un nouveau secret'),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const typed = code.value;
    code.value = '';
    void flow.submitCode(typed);
  });
  const root = card(
    'Enregistrer le second facteur',
    steps(1),
    h('p', {}, 'Compte ', h('strong', { 'data-role': 'enrol-email' }, secret.email), '. Scannez ce QR code avec votre application d’authentification :'),
    h('div', { class: 'qr-frame' }, qrFigure(secret.otpauthUri)),
    h(
      'details',
      { class: 'secret-manual', open: memory.manualOpen, ontoggle: (event: Event) => (memory.manualOpen = (event.currentTarget as HTMLDetailsElement).open) },
      h('summary', {}, 'Impossible de scanner ? Saisir la clé à la main'),
      h('p', {}, 'Clé : ', h('code', { class: 'secret', 'data-role': 'totp-secret' }, groupSecret(secret.totpSecret))),
      h('p', { class: 'muted' }, `Type : basé sur l’heure (TOTP) · ${secret.algorithm} · ${secret.digits} chiffres · ${secret.periodSeconds} secondes.`),
      copyButton('Copier la clé', () => secret.totpSecret, status),
      status,
    ),
    h('p', { class: 'muted' }, `Ce secret n’est affiché qu’une fois et vaut jusqu’au ${formatDateTime(secret.pendingExpiresAtMs, localTimeZone())} (15 minutes). Ne le photographiez pas, ne l’envoyez à personne.`),
    form,
  );
  return { root, focus: code };
}

function codesCard(state: Extract<EnrolmentState, { step: 'CODES' }>): { root: HTMLElement; focus: HTMLElement } {
  const status = h('p', { class: 'muted copy-status', role: 'status' });
  const text = (): string => backupCodesText(state.email, state.codes, formatDateTime(Date.now(), localTimeZone()));
  const go = h('a', { class: 'button button-primary', href: '/', 'aria-disabled': 'true', 'data-role': 'enrol-to-login' }, 'Aller à la connexion');
  const kept = h('input', { id: 'codes-kept', type: 'checkbox' });
  const guard = (event: Event): void => {
    if (!kept.checked) {
      event.preventDefault();
      replaceChildren(status, 'Cochez d’abord la case : ces codes ne seront plus jamais affichés.');
    }
  };
  go.addEventListener('click', guard);
  kept.addEventListener('change', () => go.setAttribute('aria-disabled', kept.checked ? 'false' : 'true'));
  const title = h('h2', { class: 'codes-title' }, 'Vos dix codes de secours');
  const root = card(
    'Second facteur enregistré',
    steps(2),
    h('p', { class: 'form-info', role: 'status' }, 'Enrôlement réussi. Vous pouvez maintenant vous connecter avec votre adresse, votre mot de passe et le code de votre application.'),
    title,
    h('p', {}, 'Chaque code remplace une fois le code de l’application (téléphone perdu, changé). Ils ne seront ', h('strong', {}, 'plus jamais affichés'), ' : copiez-les ou téléchargez-les maintenant, et gardez-les hors de cet ordinateur.'),
    h('ol', { class: 'backup-codes', 'data-role': 'backup-codes', 'aria-label': 'Codes de secours' }, state.codes.map((code) => h('li', {}, h('code', {}, code)))),
    h(
      'div',
      { class: 'actions-row' },
      copyButton('Copier les codes', text, status),
      h('button', { class: 'button', type: 'button', onclick: () => (downloadText(BACKUP_CODES_FILE_NAME, text()), replaceChildren(status, `Fichier « ${BACKUP_CODES_FILE_NAME} » téléchargé.`)) }, 'Télécharger (texte)'),
    ),
    status,
    h('div', { class: 'check-field' }, kept, h('label', { for: 'codes-kept' }, 'J’ai mis ces codes en lieu sûr.')),
    go,
  );
  return { root, focus: title };
}

function endCard(title: string, text: string): { root: HTMLElement; focus: HTMLElement } {
  const root = card(title, h('p', { class: 'form-error', role: 'alert' }, text), h('a', { class: 'button', href: '/' }, 'Page de connexion'));
  return { root, focus: root.querySelector<HTMLElement>('#enrol-title') ?? root };
}

export function enrolmentView(flow: EnrolmentFlow, state: EnrolmentState, memory: ViewMemory = { manualOpen: false }): { readonly root: HTMLElement; readonly focus: HTMLElement } {
  switch (state.step) {
    case 'NO_INVITATION':
      return endCard(NO_INVITATION_TITLE, NO_INVITATION_TEXT);
    case 'INVITATION_INVALID':
      return endCard(INVITATION_INVALID_TITLE, INVITATION_INVALID_TEXT);
    case 'LOCKED':
      return endCard(LOCKED_TITLE, LOCKED_TEXT);
    case 'PASSWORD':
      return passwordCard(flow, state);
    case 'SECRET':
      return secretCard(flow, state, memory);
    case 'CODES':
      return codesCard(state);
  }
}

/**
 * Shows the page in `root`, then each step as the flow moves; the focus goes where to type.
 * Returns the flow (tests drive it).
 */
export function mountEnrolment(root: HTMLElement, client: ApiClient, token: string | null, now: () => number = Date.now): EnrolmentFlow {
  let last: EnrolmentState['step'] | null = null;
  const memory: ViewMemory = { manualOpen: false };
  const show = (state: EnrolmentState): void => {
    if (state.step !== 'SECRET') memory.manualOpen = false;
    const { root: view, focus } = enrolmentView(flow, state, memory);
    replaceChildren(root, view);
    document.title = 'Activation de l’accès — Back-office';
    const busy = 'busy' in state && state.busy;
    if (state.step !== last || !busy) focus.focus();
    last = state.step;
  };
  const flow: EnrolmentFlow = new EnrolmentFlow(client, token, show, now);
  show(flow.state);
  return flow;
}
