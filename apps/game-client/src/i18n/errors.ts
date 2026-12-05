import type { ErrorCode } from '../net/protocol.js';

/**
 * Text shown to the player for each stable code of the protocol (PROTOCOL §2.5). Plain French,
 * no internal word. `WALLET_UNAVAILABLE` promises no more than the protocol does (D-057): the
 * bet is refused and any debit is being rolled back.
 */
export const ERROR_LABELS: Readonly<Record<ErrorCode, string>> = {
  INVALID_MESSAGE: 'Demande non comprise par le serveur. Rechargez la page.',
  UNAUTHENTICATED: 'Session expirée. Reconnexion en cours…',
  SESSION_REPLACED: 'Votre session a été ouverte sur un autre appareil.',
  RATE_LIMITED: 'Trop de demandes à la suite. Patientez une seconde.',
  SERVICE_UNAVAILABLE: 'Le serveur ne répond pas. Nouvelle tentative…',
  INTERNAL_ERROR: 'Un problème est survenu. Réessayez.',
  BETTING_CLOSED: 'Trop tard : les mises sont fermées pour cette manche.',
  ROUND_NOT_FOUND: 'Cette manche n’est plus ouverte. Misez sur la suivante.',
  SLOT_TAKEN: 'Vous avez déjà une mise sur cet emplacement.',
  AMOUNT_BELOW_MIN: 'Montant inférieur à la mise minimale.',
  AMOUNT_ABOVE_MAX: 'Montant supérieur à la mise maximale.',
  AUTO_CASHOUT_OUT_OF_RANGE: 'Encaissement automatique hors limites (minimum 1,01x).',
  ROUND_EXPOSURE_EXCEEDED: 'Cette manche ne peut plus accepter cette mise. Essayez un montant plus petit.',
  INSUFFICIENT_FUNDS: 'Solde insuffisant.',
  PLAYER_BLOCKED: 'Votre compte ne peut pas miser pour le moment. Contactez le service client.',
  WALLET_UNAVAILABLE: 'Mise refusée : le portefeuille n’a pas répondu. Tout prélèvement est annulé.',
  REQUEST_ID_CONFLICT: 'Demande en double. Réessayez.',
  BET_NOT_FOUND: 'Mise introuvable.',
  BET_NOT_ACTIVE: 'Cette mise n’est plus en jeu.',
  ROUND_NOT_RUNNING: 'La course n’est pas en cours.',
  CASHOUT_TOO_LATE: 'Trop tard : le bison a rattrapé le coureur avant votre encaissement.',
  // Version 8 (D-107): the reason typed by the staff is never known to the player.
  GAME_SUSPENDED: 'Les mises sont suspendues par votre opérateur pour le moment. Vos mises en cours vont à leur terme.',
  PLAYER_EXCLUDED: 'Vous ne pouvez plus miser à ce jeu. Vos mises en cours vont à leur terme. Contactez le service client.',
};

export function errorLabel(code: ErrorCode): string {
  return ERROR_LABELS[code];
}
