# @shivala/tests — tests transverses

**Propriétaire : Seydou** · Spécification : `docs/SPEC.md` §9 (tests à passer), §8 (règles critiques).

## Rôle

Vérifier le résultat intégré, sans avoir suivi son écriture : tests d'intégration bout en bout, de panne, de rejeu, de sécurité. Chaque règle critique de SPEC §8 doit avoir un test qui la prouve.

## À construire

- Matrice « règle critique → test » tenue dans `docs/TEST-REPORT.md`.
- Seconde implémentation indépendante du tirage (sans lire le code de `@shivala/fairness`).
- Rejeu en double de chaque demande d'argent ; coupure du moteur à chaque état ; portefeuille lent ou indisponible.
- Recherche de fuites du point d'arrêt (réseau, Redis, journaux, client).

Seydou signale les écarts, il ne corrige pas le code des autres. Tâches : `docs/PLAN.md` (J*-S*). Commandes : `npm test -w @shivala/tests`.
