import * as v from 'valibot';

import { BACKUP_CODE_COUNT, invitationTokenSchema, newPasswordSchema } from '@shivala/protocol/backoffice';

import type { ApiFailure } from '../api/client.js';
import { failureMessage } from '../state/failure.js';

/**
 * Enrolment of a user created by an administrator (D-120, README of `services/backoffice-api`):
 * what the pages write and decide, without the DOM. The invitation token travels in the FRAGMENT
 * of the link (`<back-office>/enrolement#invitation=<token>`): a fragment is never sent to a
 * server, nor in a `Referer`; the page reads it, then erases it from the address bar.
 */
export const ENROLMENT_PATH = '/enrolement';
const INVITATION_KEY = 'invitation';

/** Is this the address of the public enrolment page (no session needed)? */
export function isEnrolmentPath(pathname: string): boolean {
  return pathname === ENROLMENT_PATH || pathname === `${ENROLMENT_PATH}/`;
}

/** The link an administrator hands to the person (never sent anywhere by the back-office). */
export function invitationLink(origin: string, token: string): string {
  return `${origin}${ENROLMENT_PATH}#${INVITATION_KEY}=${token}`;
}

/** The token of the fragment (`#invitation=<43 base64url chars>`), or `null` when absent or malformed. */
export function invitationFromFragment(hash: string): string | null {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get(INVITATION_KEY);
  return value !== null && v.is(invitationTokenSchema, value) ? value : null;
}

/** A secret of 32 base32 characters in groups of four, easier to type by hand. */
export function groupSecret(secret: string): string {
  return (secret.match(/.{1,4}/g) ?? []).join(' ');
}

/** Checks made before sending the chosen password (the API checks again). */
export function newPasswordError(password: string, confirmation: string): string | null {
  if (password.length < 12) return 'Le mot de passe compte au moins 12 caractères.';
  if (!v.is(newPasswordSchema, password)) return 'Le mot de passe compte au plus 256 caractères.';
  if (password !== confirmation) return 'Les deux saisies du mot de passe diffèrent.';
  return null;
}

/** Six digits of the application, spaces tolerated (« 492 039 »). `null` when it is not that. */
export function normaliseTotpCode(typed: string): string | null {
  const code = typed.replace(/\s+/g, '');
  return /^\d{6}$/.test(code) ? code : null;
}

export const INVITATION_INVALID_TITLE = 'Ce lien d’invitation n’est plus valable';
export const INVITATION_INVALID_TEXT =
  'Il a pu expirer (une invitation vaut 24 heures), avoir déjà servi à un enrôlement, avoir été remplacé par une invitation plus récente, ou le compte a été désactivé. Pour votre sécurité, le serveur ne dit pas laquelle de ces raisons s’applique. Demandez une nouvelle invitation à votre administrateur.';
export const LOCKED_TITLE = 'Compte verrouillé';
export const LOCKED_TEXT =
  'Cinq codes erronés ont été saisis : le compte est verrouillé pendant 15 minutes. Attendez, puis rouvrez le lien d’invitation et recommencez depuis le début ; si le lien n’est plus valable, demandez-en un nouveau à votre administrateur.';
export const NO_INVITATION_TITLE = 'Lien d’invitation incomplet';
export const NO_INVITATION_TEXT =
  'Cette page s’ouvre avec le lien complet que votre administrateur vous a remis (il se termine par « #invitation= » suivi de 43 caractères). Si vous avez rechargé la page après l’avoir ouverte, rouvrez le lien : il n’est jamais gardé dans la barre d’adresse.';

/** What the page does with a refusal of step 2 (`start`). */
export type StartRefusal = { readonly kind: 'INVITATION_INVALID' } | { readonly kind: 'LOCKED' } | { readonly kind: 'RETRY'; readonly message: string };

export function startRefusal(failure: ApiFailure): StartRefusal {
  if (failure.kind === 'API') {
    switch (failure.code) {
      case 'UNAUTHENTICATED':
        return { kind: 'INVITATION_INVALID' };
      case 'ACCOUNT_LOCKED':
        return { kind: 'LOCKED' };
      case 'RATE_LIMITED':
        return { kind: 'RETRY', message: 'Trop de tentatives depuis cette adresse. Patientez quelques minutes, puis réessayez.' };
      case 'INVALID_REQUEST':
        return { kind: 'RETRY', message: 'Mot de passe refusé : de 12 à 256 caractères.' };
      default:
        break;
    }
  }
  if (failure.kind === 'INVALID_INPUT') return { kind: 'RETRY', message: 'Mot de passe refusé : de 12 à 256 caractères.' };
  return { kind: 'RETRY', message: failureMessage(failure) };
}

/** What the page does with a refusal of step 3 (`confirm`). */
export type ConfirmRefusal = { readonly kind: 'PENDING_EXPIRED' } | { readonly kind: 'LOCKED' } | { readonly kind: 'RETRY'; readonly message: string };

export const WRONG_CODE_TEXT =
  'Code refusé. Saisissez le code affiché maintenant par l’application (il change toutes les 30 secondes) et vérifiez que l’heure du téléphone est juste. Au cinquième code erroné, le compte est verrouillé 15 minutes. Si le code est juste, l’invitation a pu être remplacée entre-temps : demandez-en une nouvelle.';
export const PENDING_EXPIRED_TEXT =
  'Le secret affiché a expiré (il vaut 15 minutes). Choisissez de nouveau votre mot de passe : un nouveau secret sera affiché ; supprimez l’ancienne entrée de votre application et enregistrez la nouvelle.';

export function confirmRefusal(failure: ApiFailure, nowMs: number, pendingExpiresAtMs: number): ConfirmRefusal {
  if (failure.kind === 'API') {
    switch (failure.code) {
      case 'UNAUTHENTICATED':
        return nowMs >= pendingExpiresAtMs ? { kind: 'PENDING_EXPIRED' } : { kind: 'RETRY', message: WRONG_CODE_TEXT };
      case 'ACCOUNT_LOCKED':
        return { kind: 'LOCKED' };
      case 'RATE_LIMITED':
        return { kind: 'RETRY', message: 'Trop de tentatives depuis cette adresse. Patientez quelques minutes, puis réessayez.' };
      case 'INVALID_REQUEST':
        return { kind: 'RETRY', message: 'Le code compte six chiffres ; un code de secours ne convient pas ici.' };
      default:
        break;
    }
  }
  return { kind: 'RETRY', message: failureMessage(failure) };
}

/** The text file of the backup codes (« Télécharger »): who, when, how to use them. */
export function backupCodesText(email: string, codes: readonly string[], when: string): string {
  return [
    'Back-office Bet360 — codes de secours',
    `Compte : ${email}`,
    `Créés le : ${when}`,
    '',
    `Chaque code sert une seule fois, à la place du code de l’application d’authentification (${BACKUP_CODE_COUNT} codes).`,
    'Gardez ce fichier hors de l’ordinateur de travail (coffre de mots de passe, papier sous clé).',
    '',
    ...codes.map((code, index) => `${String(index + 1).padStart(2, ' ')}. ${code}`),
    '',
  ].join('\n');
}

export const BACKUP_CODES_FILE_NAME = 'codes-de-secours-back-office.txt';

/** The answer of an invitation, for the administrator: the link once, or why there is none. */
export type InvitationView = { readonly kind: 'LINK'; readonly link: string; readonly expiresAtMs: number } | { readonly kind: 'REPLAYED'; readonly expiresAtMs: number };

export function invitationView(origin: string, answer: { readonly invitationToken: string | null; readonly expiresAtMs: number }): InvitationView {
  return answer.invitationToken === null ? { kind: 'REPLAYED', expiresAtMs: answer.expiresAtMs } : { kind: 'LINK', link: invitationLink(origin, answer.invitationToken), expiresAtMs: answer.expiresAtMs };
}

/** Who may receive an invitation: an active user whose second factor is not enrolled (else `409`). */
export function mayBeInvited(user: { readonly disabled: boolean; readonly secondFactorEnrolled: boolean }): boolean {
  return !user.disabled && !user.secondFactorEnrolled;
}

export const INVITATION_CONFLICT_TEXT =
  'Invitation impossible : le compte est désactivé, ou son second facteur est déjà enrôlé (pour enrôler de nouveau, demandez d’abord la réinitialisation du second facteur, validée par une seconde personne).';
