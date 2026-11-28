# @shivala/bets — service de mises

**Propriétaire : Mariam** · Spécification : `docs/SPEC.md` §2, §6, §7, §8 (encaissement, plafonds d'exposition), §9.

## Rôle

Valide et enregistre les mises, applique les encaissements arbitrés par le moteur, calcule les gains, tient les écritures `bets` et `wallet_tx`. Sans état en mémoire, répliqué.

## À construire

- API HTTP interne (Fastify) : placer, annuler, lire l'état d'un joueur (`state.sync`).
- Débit avant acceptation ; refus et annulation du débit si pas de réponse à la fermeture des mises.
- Application des décisions d'encaissement, calcul du gain en XOF entiers, crédit.
- File des crédits à retenter (BullMQ) et alerte au-delà du délai.
- Plafonds : mise min/max, gain maximal par mise, plafond d'exposition par manche.
- Remboursements des manches invalidées ; persistance des manches (`rounds`).
- Rapprochement quotidien `wallet_tx` / portefeuille.

## Interdits

- Ne décide jamais du résultat d'une manche et ne connaît pas le point d'arrêt avant `CRASHED`.
- Aucune ligne d'argent modifiée ou supprimée : on ajoute.

Tâches : `docs/PLAN.md` (J2-M*, J3-M*). Commandes : `npm test -w @shivala/bets`.
