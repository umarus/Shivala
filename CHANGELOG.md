# Journal des changements

Tenu par Awa. Une entrée par version, la plus récente en haut. Tout changement de contrat (`packages/protocol`, API portefeuille, schéma de base) y figure explicitement, sous « Contrats ».

## Non publié — jalon 1 en cours

### Contrats

- **`@shivala/protocol` : types transverses et contrats internes (J1-A1).** Nouveaux dossiers `src/shared/` (types de base, énumérations, codes d'erreur, tables de transitions, dérivation des `txId`, clés typées de `game_config`, fonction `validate`) et `src/internal/` (événements moteur ↔ mises, commande passerelle → moteur, API HTTP interne passerelle → mises, état public de la manche, enveloppe de diffusion, noms des canaux Redis). Description : `docs/ARCHITECTURE.md` §8.
- La clé de configuration `maxMultiplier` s'appelle désormais `maxMultiplierCents` (valeur en centièmes). Nouvelle clé technique `betIntakeGuardMs`.

### Ajouté

- Dépendance `valibot` (schémas de validation) dans `@shivala/protocol` (D-018).

### Décisions

- Réponses du décideur produit du 2026-11-28 inscrites au registre : D-013 et D-016 confirmées, D-019 à D-033 et D-038 ajoutées ; règles R-1 à R-7 et R-11 passées dans `docs/GAME-RULES.md` §6.2. Décisions techniques D-018, D-034 à D-037 ; D-014 et D-017 confirmées.

## 0.0.0 — 2026-11-28 — Fondations (jalon 0)

### Ajouté

- Monorepo npm workspaces, dix espaces de travail `@shivala/*` : `protocol`, `fairness`, `db`, `wallet-connector`, `bets`, `engine`, `gateway`, `game-client`, `simulation`, `tests`. Chacun ne contient qu'une constante de version et un test trivial.
- Configuration commune : TypeScript strict, ESLint, Vitest, `.editorconfig`, `.nvmrc` (Node 22), `.gitignore`, `.env.example` (valeurs fictives), `docker-compose.yml` (PostgreSQL et Redis de développement).
- Documentation : `README.md`, `docs/SPEC.md`, `docs/TEAM.md`, `docs/ARCHITECTURE.md`, `docs/CONVENTIONS.md`, `docs/DECISIONS.md` (D-001 à D-017), `docs/GAME-RULES.md`, `docs/PLAN.md`, `docs/JOURNAL.md`.

### Contrats

- Aucun contrat n'est encore défini. Ils arrivent au jalon 1 (J1-A1, J1-Y1, J1-M1).

### Non inclus

- Aucune logique métier, aucun service exécutable.
