import type { ApiClient, ResponseOf } from '../api/client.js';
import { failureMessage } from './failure.js';

/**
 * Sign-in of the staff (D-110, BACKOFFICE.md §7.2): an address and a password, then the code of
 * the authenticator application (or a backup code), for EVERYONE. The session itself is a cookie
 * the API sets and the page never sees; the page keeps only who is connected, in memory. Nothing
 * typed here is kept: neither the password nor the code survive the call that sends them.
 */
export type Me = ResponseOf<'me'>;

export type SessionState =
  | { readonly phase: 'CHECKING' }
  | { readonly phase: 'PASSWORD'; readonly email: string; readonly error: string | null; readonly busy: boolean }
  | { readonly phase: 'CODE'; readonly email: string; readonly error: string | null; readonly busy: boolean }
  | { readonly phase: 'IN'; readonly me: Me };

export const PASSWORD_MIN_LENGTH = 12;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_PATTERN = /^(\d{6}|[A-Z0-9]{4}-[A-Z0-9]{4})$/;

/** Checks made before sending, so that the staff reads why at once. `null` when the form may go. */
export function passwordFormError(email: string, password: string): string | null {
  if (!EMAIL_PATTERN.test(email.trim())) return 'Saisissez une adresse électronique valide.';
  if (password.length < PASSWORD_MIN_LENGTH) return `Le mot de passe compte au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  return null;
}

/** A code is six digits, or a backup code `XXXX-XXXX` (spaces and lower case tolerated). */
export function normaliseCode(typed: string): string {
  return typed.replace(/\s+/g, '').toUpperCase();
}

export function codeFormError(code: string): string | null {
  return CODE_PATTERN.test(code) ? null : 'Le code compte six chiffres (ou un code de secours de la forme XXXX-XXXX).';
}

export class SessionController {
  #state: SessionState = { phase: 'CHECKING' };
  readonly #client: ApiClient;
  readonly #onChange: (state: SessionState) => void;

  constructor(client: ApiClient, onChange: (state: SessionState) => void) {
    this.#client = client;
    this.#onChange = onChange;
  }

  get state(): SessionState {
    return this.#state;
  }

  #set(state: SessionState): void {
    this.#state = state;
    this.#onChange(state);
  }

  /** At start: is a session already open (cookie of the API)? */
  async restore(): Promise<void> {
    const me = await this.#client.call('me');
    if (me.ok) this.#set({ phase: 'IN', me: me.value });
    else this.#set({ phase: 'PASSWORD', email: '', error: me.error.kind === 'API' && me.error.code === 'UNAUTHENTICATED' ? null : failureMessage(me.error), busy: false });
  }

  async submitPassword(email: string, password: string): Promise<void> {
    const trimmed = email.trim();
    const invalid = passwordFormError(trimmed, password);
    if (invalid !== null) return this.#set({ phase: 'PASSWORD', email: trimmed, error: invalid, busy: false });
    this.#set({ phase: 'PASSWORD', email: trimmed, error: null, busy: true });
    const result = await this.#client.call('login', { body: { email: trimmed, password } });
    if (result.ok) return this.#set({ phase: 'CODE', email: trimmed, error: null, busy: false });
    const wrong = result.error.kind === 'API' && result.error.code === 'UNAUTHENTICATED';
    this.#set({ phase: 'PASSWORD', email: trimmed, error: wrong ? 'Adresse ou mot de passe incorrect.' : failureMessage(result.error), busy: false });
  }

  async submitCode(typed: string): Promise<void> {
    if (this.#state.phase !== 'CODE') return;
    const email = this.#state.email;
    const code = normaliseCode(typed);
    const invalid = codeFormError(code);
    if (invalid !== null) return this.#set({ phase: 'CODE', email, error: invalid, busy: false });
    this.#set({ phase: 'CODE', email, error: null, busy: true });
    const result = await this.#client.call('secondFactor', { body: { code } });
    if (result.ok) return this.#set({ phase: 'IN', me: result.value });
    if (result.error.kind === 'API' && result.error.code === 'UNAUTHENTICATED') {
      return this.#set({ phase: 'CODE', email, error: 'Code incorrect ou expiré. Saisissez le code affiché maintenant par votre application.', busy: false });
    }
    this.#set({ phase: 'CODE', email, error: failureMessage(result.error), busy: false });
  }

  /** The API told who is connected again (after a second-factor check asked again). */
  updateMe(me: Me): void {
    if (this.#state.phase === 'IN') this.#state = { phase: 'IN', me };
  }

  /** Back to the first step (another account, or the code never came). */
  restart(): void {
    const email = this.#state.phase === 'CODE' || this.#state.phase === 'PASSWORD' ? this.#state.email : '';
    this.#set({ phase: 'PASSWORD', email, error: null, busy: false });
  }

  async logout(): Promise<void> {
    await this.#client.call('logout', { body: {} });
    this.#client.setCsrf(null);
    this.#set({ phase: 'PASSWORD', email: '', error: null, busy: false });
  }

  /** The API said the session is over (401 on any call): back to sign-in, with a word. */
  expired(): void {
    this.#client.setCsrf(null);
    this.#set({ phase: 'PASSWORD', email: '', error: 'Votre session a pris fin. Reconnectez-vous.', busy: false });
  }
}
