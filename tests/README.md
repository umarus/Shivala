# @shivala/tests — tests transverses

**Propriétaire : Seydou** · Spécification : `docs/SPEC.md` §9 (tests à passer), §8 (règles critiques).

## Rôle

Vérifier le résultat intégré, sans avoir suivi son écriture : tests d'intégration bout en bout, de panne, de rejeu, de sécurité. Chaque règle critique de SPEC §8 doit avoir un test qui la prouve.

## À construire

- Matrice « règle critique → test » tenue dans `docs/TEST-REPORT.md`.
- Seconde implémentation indépendante du tirage (sans lire le code de `@shivala/fairness`).
- Rejeu en double de chaque demande d'argent ; coupure du moteur à chaque état ; portefeuille lent ou indisponible.
- Recherche de fuites du point d'arrêt (réseau, Redis, journaux, client).

## Ce qui existe (J1-S1)

| Fichier | Rôle |
| --- | --- |
| `src/fairness/reference.ts` | Oracle : seconde implémentation du tirage de SPEC §4, en arithmétique entière exacte (`BigInt`), écrite et figée avant toute lecture de `@shivala/fairness`. Exportée par `src/index.ts` |
| `vectors/reference-vectors.json` | Vecteurs figés de l'oracle (graine → point d'arrêt, tirage → point d'arrêt, chaînage), cas limites compris |
| `vectors/cross_check.py` | Troisième calcul des vecteurs en Python (`python3 tests/vectors/cross_check.py`), hors `npm test` |
| `src/fairness/interpretations.ts` | Autres lectures possibles de SPEC §4 (clé en texte, sel décodé, flottants) : preuves des écarts et diagnostic d'une divergence |
| `src/fairness/fairness-adapter.ts` | Seul point de contact avec `@shivala/fairness` : import statique, conversion exacte des unités (marge décimale → points de base, tirage `bigint` → `number`) |
| `src/fairness/vectors.ts` | Lecture stricte des vecteurs des deux côtés ; un fichier ou un cas incompris est une erreur, jamais un cas sauté |
| `src/fairness/comparison.test.ts` | Comparaison avec `@shivala/fairness` : vecteurs des deux côtés, 1 000 000 de graines, paramètres variés, toutes les frontières de centième et les pièges à flottants par `crashPointFromDraw`, chaînage et `verifyRound`. Aucun test ignoré ; environ 15 s |

Les choix d'encodage et d'arithmétique de l'oracle, et les écarts trouvés, sont dans `docs/TEST-REPORT.md` §2 et §4.

Seydou signale les écarts, il ne corrige pas le code des autres. Tâches : `docs/PLAN.md` (J*-S*). Commandes : `npm test -w @shivala/tests`.
