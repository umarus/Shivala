# @shivala/wallet-connector — connecteur portefeuille

**Propriétaire : Mariam** · Spécification : `docs/SPEC.md` §6, §1 (idempotence), §9.

## Rôle

Seul point de contact avec le portefeuille interne Bet360 : validation de session, solde, débit, crédit, annulation. Fournit aussi le **portefeuille simulé** utilisé tant que la documentation réelle n'est pas disponible, et pour tous les tests.

## À construire

- Le contrat de l'API portefeuille (types et schémas, exportés pour `@shivala/bets` et `@shivala/tests`) et `docs/WALLET-API.md`.
- Client HTTP signé (HMAC), délais d'attente, erreurs typées.
- Portefeuille simulé (Fastify) : idempotence par `txId`, solde insuffisant, joueur bloqué, et injection de pannes pour les tests (lenteur, indisponibilité, réponse perdue).

## Contraintes

- Le jeu ne détient aucun solde.
- Un même `txId` reçu deux fois renvoie la première réponse.

Tâches : `docs/PLAN.md` (J1-M*, J2-M*). Commandes : `npm test -w @shivala/wallet-connector`.
