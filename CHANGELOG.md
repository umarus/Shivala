# Journal des changements

Tenu par Awa. Une entrée par version, la plus récente en haut. Tout changement de contrat (`packages/protocol`, API portefeuille, schéma de base) y figure explicitement, sous « Contrats ».

## 0.0.0 — 2026-11-28 — Fondations (jalon 0)

### Ajouté

- Monorepo npm workspaces, dix espaces de travail `@shivala/*` : `protocol`, `fairness`, `db`, `wallet-connector`, `bets`, `engine`, `gateway`, `game-client`, `simulation`, `tests`. Chacun ne contient qu'une constante de version et un test trivial.
- Configuration commune : TypeScript strict, ESLint, Vitest, `.editorconfig`, `.nvmrc` (Node 22), `.gitignore`, `.env.example` (valeurs fictives), `docker-compose.yml` (PostgreSQL et Redis de développement).
- Documentation : `README.md`, `docs/SPEC.md`, `docs/TEAM.md`, `docs/ARCHITECTURE.md`, `docs/CONVENTIONS.md`, `docs/DECISIONS.md` (D-001 à D-017), `docs/GAME-RULES.md`, `docs/PLAN.md`, `docs/JOURNAL.md`.

### Contrats

- Aucun contrat n'est encore défini. Ils arrivent au jalon 1 (J1-A1, J1-Y1, J1-M1).

### Non inclus

- Aucune logique métier, aucun service exécutable.
