import type { StartEnrollmentResponse } from '@shivala/protocol/backoffice';

import type { ApiClient } from '../api/client.js';
import { PENDING_EXPIRED_TEXT, confirmRefusal, newPasswordError, normaliseTotpCode, startRefusal } from './enrolment-model.js';

/**
 * The three steps of an enrolment (D-120), as a state machine without the DOM: choose the
 * password (`startEnrollment`, no session, no anti-forgery header), register the secret in the
 * authenticator application and type one of its codes (`confirmEnrollment`), keep the ten backup
 * codes. The invitation token, the secret and the backup codes live in this object only (never
 * in storage, the address or a log) and are forgotten as soon as they have served.
 */
export type EnrolmentState =
  | { readonly step: 'NO_INVITATION' }
  | { readonly step: 'PASSWORD'; readonly error: string | null; readonly notice: string | null; readonly busy: boolean }
  | { readonly step: 'SECRET'; readonly secret: StartEnrollmentResponse; readonly error: string | null; readonly busy: boolean }
  | { readonly step: 'CODES'; readonly email: string; readonly codes: readonly string[] }
  | { readonly step: 'INVITATION_INVALID' }
  | { readonly step: 'LOCKED' };

export class EnrolmentFlow {
  #state: EnrolmentState;
  #token: string | null;
  readonly #client: ApiClient;
  readonly #onChange: (state: EnrolmentState) => void;
  readonly #now: () => number;

  constructor(client: ApiClient, token: string | null, onChange: (state: EnrolmentState) => void, now: () => number = Date.now) {
    this.#client = client;
    this.#token = token;
    this.#onChange = onChange;
    this.#now = now;
    this.#state = token === null ? { step: 'NO_INVITATION' } : { step: 'PASSWORD', error: null, notice: null, busy: false };
  }

  get state(): EnrolmentState {
    return this.#state;
  }

  /** `true` while the page still holds an invitation token (tests: forgotten once used). */
  get holdsInvitation(): boolean {
    return this.#token !== null;
  }

  #set(state: EnrolmentState): void {
    this.#state = state;
    this.#onChange(state);
  }

  async submitPassword(password: string, confirmation: string): Promise<void> {
    if (this.#state.step !== 'PASSWORD' || this.#state.busy || this.#token === null) return;
    const notice = this.#state.notice;
    const invalid = newPasswordError(password, confirmation);
    if (invalid !== null) return this.#set({ step: 'PASSWORD', error: invalid, notice, busy: false });
    this.#set({ step: 'PASSWORD', error: null, notice, busy: true });
    const result = await this.#client.call('startEnrollment', { body: { invitationToken: this.#token, password } });
    if (result.ok) return this.#set({ step: 'SECRET', secret: result.value, error: null, busy: false });
    const refusal = startRefusal(result.error);
    if (refusal.kind === 'INVITATION_INVALID') return this.#end('INVITATION_INVALID');
    if (refusal.kind === 'LOCKED') return this.#end('LOCKED');
    this.#set({ step: 'PASSWORD', error: refusal.message, notice, busy: false });
  }

  async submitCode(typed: string): Promise<void> {
    if (this.#state.step !== 'SECRET' || this.#state.busy || this.#token === null) return;
    const secret = this.#state.secret;
    const code = normaliseTotpCode(typed);
    if (code === null) return this.#set({ step: 'SECRET', secret, error: 'Le code compte six chiffres : ceux affichés maintenant par votre application.', busy: false });
    this.#set({ step: 'SECRET', secret, error: null, busy: true });
    const result = await this.#client.call('confirmEnrollment', { body: { invitationToken: this.#token, code } });
    if (result.ok) {
      // The invitation is consumed: nothing of it, nor of the secret, stays in the page.
      this.#token = null;
      return this.#set({ step: 'CODES', email: secret.email, codes: result.value.backupCodes });
    }
    const refusal = confirmRefusal(result.error, this.#now(), secret.pendingExpiresAtMs);
    if (refusal.kind === 'PENDING_EXPIRED') return this.#set({ step: 'PASSWORD', error: null, notice: PENDING_EXPIRED_TEXT, busy: false });
    if (refusal.kind === 'LOCKED') return this.#end('LOCKED');
    this.#set({ step: 'SECRET', secret, error: refusal.message, busy: false });
  }

  /** Back to the password (a new secret will replace the one shown, D-120). */
  restart(): void {
    if (this.#state.step !== 'SECRET' || this.#state.busy) return;
    this.#set({ step: 'PASSWORD', error: null, notice: 'Choisissez de nouveau votre mot de passe : un nouveau secret remplacera celui qui était affiché.', busy: false });
  }

  #end(step: 'INVITATION_INVALID' | 'LOCKED'): void {
    this.#token = null;
    this.#set({ step });
  }
}
