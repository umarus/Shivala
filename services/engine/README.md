# @shivala/engine — moteur de manches

**Propriétaire : Koffi** · Spécification : `docs/SPEC.md` §2, §3, §4, §8 (encaissement, pannes, multiplicateur maximal), §9.

## Rôle

Horloge du jeu. Fait tourner le cycle `BETTING → RUNNING → CRASHED → SETTLED`, tire le point d'arrêt à la création de la manche (via `@shivala/fairness`) et le garde en mémoire jusqu'à `CRASHED`. Un seul processus actif, un second en secours.

## À construire

- Machine à états de la manche et ses durées configurables (6 s de mises, 3 s après l'arrêt).
- Courbe `m(t) = exp(0.00006 × t)` mesurée avec l'horloge monotone.
- Arbitrage des encaissements : horodatage, multiplicateur retenu, refus après l'arrêt.
- Encaissement automatique, encaissement d'office au gain maximal, arrêt d'office au multiplicateur maximal.
- Publication des événements de manche et du battement de synchronisation (1 s).
- Verrou actif/secours et invalidation de la manche après une panne.

## Interdits

- Aucun mouvement d'argent, aucun appel au portefeuille ni à PostgreSQL (SPEC §2, boucle d'événements).
- Le point d'arrêt ne sort du processus (réseau, Redis, journaux) qu'à `CRASHED`.
- Jamais `Date.now()` pour mesurer la course (règle ESLint active sur ce dossier).

Tâches : `docs/PLAN.md` (J2-K*, J3-K*). Commandes : `npm test -w @shivala/engine`.
