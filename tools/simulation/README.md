# @shivala/simulation — simulation et charge

**Propriétaire : Seydou** · Spécification : `docs/SPEC.md` §9, §4.

## Rôle

Outils en ligne de commande pour mesurer ce que les tests unitaires ne montrent pas : RTP sur un grand nombre de manches, comportement sous charge.

## À construire

- Simulation de 10 millions de manches : RTP mesuré conforme à la marge, distribution des points d'arrêt, part des manches à 1,00x.
- Stratégies de joueur simulées (encaissement automatique à cible fixe, cibles variées).
- Générateur de charge WebSocket à trois fois le pic attendu, réseau mobile dégradé.
- Résultats consignés dans `docs/TEST-REPORT.md`.

## Simulateur de RTP (J1-S3, première version)

```
npm run simulate -w @shivala/simulation -- --rounds 1000000
npm run simulate -w @shivala/simulation -- --help
```

Mesure, pour des cibles d'encaissement automatique fixes (1,01x ; 2x ; 10x ; 100x par défaut) : le RTP et son intervalle de confiance à 99 % (Wilson), la distribution des points d'arrêt avec un test du khi-deux, la part des manches à 1,00x comparée au chiffre exact de la formule (3,96 % pour 3 % de marge) et à l'ancien « environ 3 % ».

| Option | Rôle | Défaut |
| --- | --- | --- |
| `--rounds` | Nombre de manches | 1 000 000 |
| `--source` | `reference` : oracle indépendant de `@shivala/tests` ; `fairness` : `computeCrashPoint` de `@shivala/fairness` (marge convertie exactement en points de base ; refusée si elle n'en est pas un nombre entier) | `reference` |
| `--cross-check` | Calcule aussi chaque manche avec l'autre source et compte les désaccords ; chacun est affiché avec l'indice de la manche, sa graine jetable et les deux valeurs ; code de sortie 1 s'il y en a | non |
| `--house-edge` | Marge, en décimal | 0.03 |
| `--max-multiplier` | Plafond (valeur de test, non décidée par le produit) | 1000 |
| `--targets` | Cibles, séparées par des virgules | 1.01,2,10,100 |
| `--tie-rule` | `win` (règle R-2, décision D-020) ou `lose` (contre-hypothèse) quand le point d'arrêt égale la cible | `win` |
| `--chain-label` | Dérive la chaîne jetable d'une étiquette publique, pour rejouer à l'identique | chaîne aléatoire |
| `--salt` | Sel public | sel de test |
| `--json` | Sortie JSON au lieu du texte | texte |

- Le simulateur ne calcule jamais un point d'arrêt lui-même : il interroge une source injectable (`CrashPointSource`, `src/sources.ts`).
- La chaîne de graines est jetable, générée en mémoire, jamais écrite sur disque. Une graine n'est affichée que dans un seul cas : `--cross-check` a trouvé un désaccord entre les deux sources, et la graine de la manche en cause est alors l'information utile.
- Exécution directe du TypeScript par Node (≥ 22.15) : `ts-loader.mjs` fait correspondre les imports `.js` aux fichiers `.ts` ; aucune dépendance ajoutée.
- Le code de sortie vaut 0 quand la simulation se termine (1 si `--cross-check` trouve un désaccord, 2 si les arguments sont invalides) ; le verdict (« expected in CI ») se lit dans la sortie.

## RTP à travers le moteur (J2-S2)

```
npm run simulate:engine -w @shivala/simulation -- --rounds 1000000
npm run simulate:engine -w @shivala/simulation -- --rounds 1000000 --caps off
```

Fait jouer la vraie machine à états de `@shivala/engine` sur horloge simulée, avec dix stratégies fixes (cibles automatiques, joueur qui n'encaisse jamais, encaissements manuels), et compare chaque décision du moteur à la simulation directe faite avec l'oracle de `@shivala/tests`. Code de sortie 1 au premier désaccord. Options : `--rounds`, `--caps on|off`, `--chain-label`, `--json`. Résultats : `docs/TEST-REPORT.md` §10.

Tâches : `docs/PLAN.md` (J1-S3, J2-S2, J5-S1, J5-S4). Commandes : `npm test -w @shivala/simulation`, `npm run simulate -w @shivala/simulation`.
