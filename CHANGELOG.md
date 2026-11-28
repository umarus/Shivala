# Journal des changements

Tenu par Awa. Une entrée par version, la plus récente en haut. Tout changement de contrat (`packages/protocol`, API portefeuille, schéma de base) y figure explicitement, sous « Contrats ».

## Non publié — jalon 1 en cours

### Contrats

- **`@shivala/protocol` : types transverses et contrats internes (J1-A1).** Nouveaux dossiers `src/shared/` (types de base, énumérations, codes d'erreur, tables de transitions, dérivation des `txId`, clés typées de `game_config`, fonction `validate`) et `src/internal/` (événements moteur ↔ mises, commande passerelle → moteur, API HTTP interne passerelle → mises, état public de la manche, enveloppe de diffusion, noms des canaux Redis). Description : `docs/ARCHITECTURE.md` §8.
- La clé de configuration `maxMultiplier` s'appelle désormais `maxMultiplierCents` (valeur en centièmes). Nouvelle clé technique `betIntakeGuardMs`.

- **Marge en points de base (D-040).** La clé de configuration `houseEdge` (nombre à virgule, 0,03) est **remplacée** par `houseEdgeBps` (entier en points de base, 300). Changement incompatible pour qui lisait `houseEdge` dans `GameConfig`, `TEST_GAME_CONFIG` ou une ligne de `game_config`. Nouveaux schémas `houseEdgeBpsSchema`, `maxMultiplierCentsSchema` (au moins 101) et constantes `MAX_HOUSE_EDGE_BPS`, `MIN_MAX_MULTIPLIER_CENTS`.
- **Paramètres du tirage publiés avec la manche (D-039).** Nouveau schéma `roundDrawParametersSchema` (`houseEdgeBps`, `maxMultiplierCents`). L'état public de la manche (`PublicRoundSnapshot`, clé Redis `REDIS_KEYS.roundSnapshot`) porte ces deux champs, **obligatoires**, dans ses quatre variantes. `engine.round_opened` les portait déjà dans `config` ; sa forme ne change pas, hormis le renommage ci-dessus. Le message client `round.betting` (J1-Y1, Yao) doit les porter sous les mêmes noms.
- Nouveau schéma `publicSaltSchema` : forme du sel public d'une chaîne (1 à 256 caractères ASCII imprimables, sans espace : D-041).

### Ajouté

- Dépendance `valibot` (schémas de validation) dans `@shivala/protocol` (D-018).
- **`@shivala/fairness` (J1-K1, J1-K2, J1-K3, Koffi).** Calcul du point d'arrêt en arithmétique entière exacte (`computeCrashPoint(seed, publicSalt, houseEdgeBps, maxMultiplierCents)`, résultat en centièmes), vérification d'une manche et d'un maillon de chaîne (`verifyRound`, `verifyChainLink`), chaîne de graines à points de reprise (`buildSeedChain`), courbe du multiplicateur et son inverse (`multiplierCentsAt`, `elapsedMsToReach`), SHA-256 et HMAC sans dépendance pour le navigateur, point d'entrée `@shivala/fairness/node`, outil `npm run verify-round -w @shivala/fairness`, vecteurs figés `packages/fairness/vectors/*.json`. Document `docs/FAIRNESS.md`, dont le §6 est le texte normatif du calcul (D-040).
- **`@shivala/db` (J1-M2, Mariam).** Outil de migration : `postgres-migrations` 5.3.0 derrière une surcouche (`npm run migrate -w @shivala/db`, `npm run migrate:status -w @shivala/db`), nommage strict `NNNN_nom.sql`, refus si une migration appliquée a été modifiée ou supprimée. Migration de contrôle `0001_migration-control.sql` (base en UTF8 exigée, aucune table métier). Dépendances `pg` et `postgres-migrations`.
- **`@shivala/tests` (J1-S1, Seydou).** Seconde implémentation indépendante du tirage (oracle exact), 62 vecteurs figés recalculés par un script Python, test de comparaison avec `@shivala/fairness`. `docs/TEST-REPORT.md` : matrice des règles critiques, écarts EC-01 à EC-16.
- **`@shivala/simulation` (J1-S3, Seydou).** Simulateur de RTP en ligne de commande (`npm run simulate -w @shivala/simulation`), sources `reference` (oracle) et `fairness`.

### Modifié

- Ordre des espaces de travail à la racine : `tests` est compilé avant `tools/simulation`, qui en dépend (D-042, EC-16). `package-lock.json` suit.
- `.gitignore` : le motif des artefacts de chaîne de graines est restreint à `*.seed` et `seed-chain*.json|.bin|.txt` ; un fichier source `seed-chain.ts` n'est plus ignoré.

### Défauts connus

- Quatre tests de `tests/src/fairness/comparison.test.ts` échouent : le raccord de comparaison passe encore la marge en fraction (0,03) à `computeCrashPoint`, qui attend des points de base. **Tant qu'ils échouent, l'identité des deux implémentations du tirage (SPEC §9) n'est pas prouvée par l'exécution.** Correction en cours (Seydou).
- `npm run migrate` n'a pas été exécuté sur l'image PostgreSQL 17 du dépôt (vérifié sur un PostgreSQL 16.15 local seulement).

### Décisions

- Réponses du décideur produit du 2026-11-28 inscrites au registre : D-013 et D-016 confirmées, D-019 à D-033 et D-038 ajoutées ; règles R-1 à R-7 et R-11 passées dans `docs/GAME-RULES.md` §6.2. Décisions techniques D-018, D-034 à D-037 ; D-014 et D-017 confirmées.
- Décision produit **D-039** (2026-11-28) : la marge et le multiplicateur maximal d'une manche sont publiés dans `round.betting` avant l'ouverture des mises.
- Décisions techniques **D-040** (calcul exact du tirage, `FAIRNESS.md` §6 normatif, unités), **D-041** (bornes des paramètres, casse de la graine, forme du sel), **D-042** (`tools/simulation` dépend de `tests`), **D-043** (longueur de la chaîne : 10 000 000). **D-005** complétée : outil de migration et base en UTF8.

## 0.0.0 — 2026-11-28 — Fondations (jalon 0)

### Ajouté

- Monorepo npm workspaces, dix espaces de travail `@shivala/*` : `protocol`, `fairness`, `db`, `wallet-connector`, `bets`, `engine`, `gateway`, `game-client`, `simulation`, `tests`. Chacun ne contient qu'une constante de version et un test trivial.
- Configuration commune : TypeScript strict, ESLint, Vitest, `.editorconfig`, `.nvmrc` (Node 22), `.gitignore`, `.env.example` (valeurs fictives), `docker-compose.yml` (PostgreSQL et Redis de développement).
- Documentation : `README.md`, `docs/SPEC.md`, `docs/TEAM.md`, `docs/ARCHITECTURE.md`, `docs/CONVENTIONS.md`, `docs/DECISIONS.md` (D-001 à D-017), `docs/GAME-RULES.md`, `docs/PLAN.md`, `docs/JOURNAL.md`.

### Contrats

- Aucun contrat n'est encore défini. Ils arrivent au jalon 1 (J1-A1, J1-Y1, J1-M1).

### Non inclus

- Aucune logique métier, aucun service exécutable.
