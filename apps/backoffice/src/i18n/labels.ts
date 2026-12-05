import type { BackofficeErrorCode, BackofficeRole } from '@shivala/protocol/backoffice';
import type { OperatorCurrency } from '@shivala/protocol';

/** French labels of the back-office (V1 in French only, BACKOFFICE.md §11). Exhaustive records: a new code does not compile without its label. */

export const ROLE_LABELS: Readonly<Record<BackofficeRole, string>> = {
  PLATFORM_SUPER_ADMIN: 'Super-administrateur plateforme',
  OPERATOR_ADMIN: 'Administrateur opérateur',
  RISK: 'Gestion des risques',
  FINANCE: 'Finance',
  CUSTOMER_SERVICE: 'Service client',
  READ_ONLY: 'Lecture seule',
};

export const CURRENCY_NAMES: Readonly<Record<OperatorCurrency, string>> = {
  XOF: 'franc CFA (XOF)',
  EUR: 'euro (EUR)',
  USD: 'dollar US (USD)',
};

/** What the staff reads for an error of the API. Never a technical detail (the API sends none). */
export const ERROR_LABELS: Readonly<Record<BackofficeErrorCode, string>> = {
  INVALID_REQUEST: 'La demande est mal formée. Rechargez la page ; si cela continue, signalez-le.',
  UNAUTHENTICATED: 'Votre session a pris fin. Reconnectez-vous.',
  SECOND_FACTOR_REQUIRED: 'Saisissez le code de votre application d’authentification.',
  REAUTHENTICATION_REQUIRED: 'Cette action demande de saisir à nouveau votre code à usage unique.',
  FORBIDDEN: 'Vous n’avez pas le droit de faire cela, ou pas sur cette portée.',
  CSRF_REJECTED: 'La demande a été refusée par sécurité. Rechargez la page.',
  NOT_FOUND: 'Introuvable dans votre portée.',
  STATE_CONFLICT: 'L’état a changé entre-temps (déjà validé, déjà retiré…). Rechargez.',
  REQUEST_ID_CONFLICT: 'Cette demande a déjà été envoyée avec un autre contenu.',
  OWN_REQUEST: 'Vous ne pouvez pas valider votre propre demande : une seconde personne doit le faire.',
  NOTICE_TOO_SHORT: 'Entrée en vigueur trop proche : 24 heures de préavis sont dues aux joueurs.',
  OPERATOR_NOTICE_TOO_SHORT: 'Entrée en vigueur trop proche : 30 jours de préavis sont dus aux opérateurs.',
  OUT_OF_ALLOWED_RANGE: 'Valeur hors de la plage autorisée par le contrat de l’opérateur.',
  INCOHERENT_LIMITS: 'Limites incohérentes : il faut mise minimale ≤ mise maximale ≤ gain maximal par mise.',
  PENDING_CHANGES_EXCEEDED: 'Déjà quatre changements en attente pour ce réglage.',
  CURRENCY_FIXED: 'La devise d’un opérateur ne change jamais.',
  LAST_SUPER_ADMINS: 'Il doit toujours rester au moins deux super-administrateurs actifs.',
  NO_FX_RATE: 'Aucun taux de consolidation saisi pour cette date.',
  ACCOUNT_LOCKED: 'Compte verrouillé après plusieurs échecs. Réessayez dans 15 minutes.',
  RATE_LIMITED: 'Trop de demandes. Patientez un instant.',
  INTERNAL_ERROR: 'Erreur du serveur. Réessayez ; si cela continue, prévenez l’exploitation.',
  SERVICE_UNAVAILABLE: 'Service momentanément indisponible. Réessayez dans un instant.',
};

/** Error of the transport itself (no answer, unreadable answer): not an API code. */
export const NETWORK_ERROR_LABEL = 'Le back-office ne répond pas. Vérifiez la connexion et réessayez.';
export const UNREADABLE_ANSWER_LABEL = 'Réponse illisible du serveur : rien n’a été affiché. Prévenez l’exploitation.';
