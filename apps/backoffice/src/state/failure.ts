import type { ApiFailure } from '../api/client.js';
import { ERROR_LABELS, NETWORK_ERROR_LABEL, UNREADABLE_ANSWER_LABEL } from '../i18n/labels.js';

/** One French sentence for any failure of a call. */
export function failureMessage(failure: ApiFailure): string {
  switch (failure.kind) {
    case 'API':
      return ERROR_LABELS[failure.code];
    case 'NETWORK':
      return NETWORK_ERROR_LABEL;
    case 'UNREADABLE':
      return UNREADABLE_ANSWER_LABEL;
    case 'INVALID_INPUT':
      return 'Saisie refusée avant envoi : vérifiez les champs.';
  }
}
