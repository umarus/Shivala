# @shivala/fairness — bibliothèque de tirage

**Propriétaire : Koffi** · Spécification : `docs/SPEC.md` §4, §2 (« Nombres »), §9 (tests).

## Rôle

Fonctions pures et déterministes : chaîne de graines, calcul du point d'arrêt, vérification d'une manche. Utilisée par le moteur, par la page publique de vérification et par la simulation.

## À construire

- Génération d'une chaîne de N graines (chaque graine est le SHA-256 de la suivante).
- `crashPoint(seed, publicSalt, houseEdge, maxMultiplier)` : HMAC-SHA256, 52 bits lus sur 13 caractères hexadécimaux, arrondi inférieur à 2 décimales, bornes 1,00 et multiplicateur maximal.
- `verifyRound(...)` : la graine révélée redonne l'empreinte publiée et le point d'arrêt affiché.
- Vecteurs de test figés (fichier JSON) réutilisables par la seconde implémentation de Seydou.
- `docs/FAIRNESS.md`, lisible par un joueur.

## Contraintes

- Aucune dépendance autre que le module `crypto` natif ; aucune entrée/sortie ; aucune graine réelle dans le dépôt.
- Doit pouvoir être exécutée telle quelle dans le navigateur ou y être portée sans changement de résultat (page de vérification).

Tâches : `docs/PLAN.md` (J1-K*). Commandes : `npm test -w @shivala/fairness`.
