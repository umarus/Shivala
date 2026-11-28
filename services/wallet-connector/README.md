# @shivala/wallet-connector — connecteur portefeuille

**Propriétaire : Mariam** · Spécification : `docs/SPEC.md` §6, §1 (idempotence), §9.

## Rôle

Seul point de contact avec le portefeuille interne Bet360 : validation de session, solde, débit, crédit, annulation. Fournit aussi le **portefeuille simulé** utilisé tant que la documentation réelle n'est pas disponible, et pour tous les tests.

## Contrat de l'API portefeuille (J1-M1, J1-CM1 : version `1.0.0-draft.2`)

Dans `src/contract/`, exporté par la racine du paquet (`import { … } from '@shivala/wallet-connector'`). Document remis à l'équipe portefeuille Bet360 : `docs/WALLET-API.md`.

| Fichier | Contenu |
| --- | --- |
| `api.ts` | `WALLET_CALLS` (les cinq appels : méthode, chemin, schémas, codes de refus, délai), `WALLET_CALL_TIMEOUTS_MS`, `buildBalancePath`, `WALLET_CONTRACT_VERSION` |
| `schemas.ts` | Schémas Valibot et types des requêtes (objets stricts) et des réponses (champs inconnus ignorés, D-049) : `debitRequestSchema`, `DebitResponse`…, `walletProtocolErrorSchema`, `listIgnoredResponseFields` |
| `codes.ts` | Codes de refus (`REFUSED`) par appel et codes de requête rejetée (`ERROR`) avec leur statut HTTP |
| `client.ts` | Interface `WalletClient`, `WalletCallResult` (`OK`, `REFUSED`, `ERROR`, `UNKNOWN`), `isKnownOutcome` |
| `response.ts` | `readWalletResponse` : seul passage d'un statut HTTP et d'un corps vers une issue ; compare le `txId` de la réponse à celui de la requête ; dit quand alerter tout de suite |
| `signature.ts` | Signature HMAC-SHA256 : `signWalletRequest`, `verifyWalletSignature`, `buildWalletSigningString`, `generateWalletNonce`, `WALLET_NONCE_RETENTION_MS` |
| `examples.ts` | Un exemple valide par requête et par réponse (valeurs fictives) |

Règles à retenir pour qui utilise `WalletClient` :

- `UNKNOWN` (délai dépassé, coupure, 5xx, réponse illisible) n'est **ni un succès ni un échec** : rejouer le même `txId` jusqu'à une issue connue.
- `ERROR` (400, 401, 409) : rien n'a été fait ; c'est un défaut de notre côté, à alerter.
- Les `txId` viennent de `deriveTxId` (`@shivala/protocol`) ; les schémas de requête refusent tout autre `txId`.
- `rollback` : `txId` = `<betId>:rollback`, `originalTxId` = `<betId>:debit`, `playerId` (D-048).
- Toute réponse passe par `readWalletResponse` : un champ inconnu est ignoré et son nom rendu dans `ignoredFields` (à journaliser et compter, jamais la valeur) ; une réponse `OK` dont le `txId` ou `originalTxId` diffère de la requête est une issue `UNKNOWN` ; `immediateAlert` vaut `true` pour une réponse `200` illisible à un appel d'argent (D-049).
- `DEBIT_ROLLED_BACK` peut refuser un `debit` : le débit est arrivé après son annulation (D-051). La mise a déjà été refusée au joueur : trace, aucun mouvement (D-050).
- Aucune clé de signature dans le dépôt : les tests en génèrent une à chaque exécution.

## À construire (jalon 2)

- Client HTTP signé implémentant `WalletClient` : délais d'attente, erreurs typées, mesure du délai des appels.
- Portefeuille simulé (Fastify) : idempotence par `txId`, solde insuffisant, joueur bloqué, mémoire des nonces (`WALLET_NONCE_RETENTION_MS`), comportement de D-051 (annulation d'un débit inconnu : `OK` sans mouvement, mémorisée ; débit tardif : `DEBIT_ROLLED_BACK`) avec ses deux réglages de test, et injection de pannes (lenteur, indisponibilité, réponse perdue, réponse croisée).
- Alerte immédiate et mesure des champs ignorés à brancher sur `readWalletResponse` (J2-M2, J2-M4).

## Contraintes

- Le jeu ne détient aucun solde.
- Un même `txId` reçu deux fois renvoie la première réponse.

Tâches : `docs/PLAN.md` (J1-M*, J2-M*). Commandes : `npm test -w @shivala/wallet-connector`.
