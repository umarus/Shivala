# Shivala — jeu crash Bet360

Jeu de type « crash » pour l'opérateur Bet360 : un aventurier adulte poursuivi par des animaux dans la jungle. Univers, personnage et nom originaux.

Monorepo Node.js / TypeScript strict (npm workspaces). La spécification qui fait foi est [`docs/SPEC.md`](docs/SPEC.md) ; l'organisation de l'équipe est dans [`docs/TEAM.md`](docs/TEAM.md).

> **État : jalon 0 (fondations).** Le squelette, les conventions et le plan sont posés. Aucune logique métier n'est encore écrite : chaque espace de travail ne contient qu'une constante de version et un test trivial. La suite est dans [`docs/PLAN.md`](docs/PLAN.md).

## Démarrer

Prérequis : Node.js 22 (voir `.nvmrc`), npm 10 ou plus ; Docker pour PostgreSQL et Redis en local.

```bash
nvm use                 # Node 22
npm install             # installe tous les espaces de travail
cp .env.example .env    # valeurs de développement, aucun secret réel
npm run dev:infra       # PostgreSQL + Redis (docker compose up -d)
```

Vérifier :

```bash
npm run typecheck       # TypeScript strict sur tous les espaces de travail
npm test                # Vitest, tous les tests
npm run lint            # ESLint
npm run build           # compile chaque espace de travail dans dist/
```

Travailler sur un seul espace de travail :

```bash
npm test -w @shivala/fairness
npm run typecheck -w @shivala/bets
```

Le lancement des services en une commande (`npm run dev`) arrive au jalon 3 (tâche J3-A1) : il n'y a encore rien à lancer.

## Arborescence

```
.
├── apps/
│   └── game-client/        Écran de jeu web mobile                      Inès
├── db/                     Schéma et migrations PostgreSQL              Mariam
├── docs/                   Spécification, architecture, plan, journal   Awa
├── packages/
│   ├── fairness/           Chaîne de graines, point d'arrêt, vérif.     Koffi
│   └── protocol/           Types et schémas des messages                Yao
├── services/
│   ├── bets/               Mises, encaissements, gains                  Mariam
│   ├── engine/             Horloge du jeu, cycle des manches            Koffi
│   ├── gateway/            WebSocket, diffusion, reconnexion            Yao
│   └── wallet-connector/   Portefeuille Bet360 + portefeuille simulé    Mariam
├── tests/                  Intégration, pannes, sécurité                Seydou
├── tools/
│   └── simulation/         Simulation du RTP, charge                    Seydou
├── docker-compose.yml      PostgreSQL + Redis de développement
├── eslint.config.js
├── tsconfig.base.json      Base TypeScript stricte commune
└── vitest.config.ts
```

## Qui possède quoi

| Dossiers | Propriétaire | Poste |
| --- | --- | --- |
| `docs/`, configuration racine, types partagés | Awa | Architecte et cheffe technique |
| `services/engine/`, `packages/fairness/` | Koffi | Moteur de jeu |
| `services/bets/`, `services/wallet-connector/`, `db/` | Mariam | Mises et portefeuille |
| `services/gateway/`, `packages/protocol/` | Yao | Temps réel |
| `apps/game-client/` | Inès | Client de jeu |
| `tests/`, `tools/simulation/` | Seydou | Tests et sécurité |

Règle : **chacun dans ses dossiers**. On ne modifie pas le code d'un autre, on demande le changement (voir [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md)).

## Documentation

| Document | Contenu | Auteur | État |
| --- | --- | --- | --- |
| [`docs/SPEC.md`](docs/SPEC.md) | Spécification technique (fait foi) | — | En place |
| [`docs/TEAM.md`](docs/TEAM.md) | Équipe, circuit d'une tâche | — | En place |
| [`docs/PLAN.md`](docs/PLAN.md) | Tâches par jalons, dépendances, critères | Awa | En place |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Services, échanges, choix structurants | Awa | En place |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Registre daté des décisions | Awa | En place |
| [`docs/GAME-RULES.md`](docs/GAME-RULES.md) | Règles, paramètres, cas limites | Awa | En place |
| [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) | Conventions de code, tests, commits | Awa | En place |
| [`docs/JOURNAL.md`](docs/JOURNAL.md) | Qui a fait quoi, ce qui reste | Tous | En place |
| [`CHANGELOG.md`](CHANGELOG.md) | Changements par version | Awa | En place |
| `docs/PROTOCOL.md` | Messages temps réel | Yao | À venir (J1) |
| `docs/WALLET-API.md` | Contrat avec le portefeuille | Mariam | À venir (J1) |
| `docs/FAIRNESS.md` | Tirage et vérification | Koffi | À venir (J1) |
| `docs/RUNBOOK.md` | Démarrage, pannes, reprise | Mariam et Koffi | À venir (J5) |
| `docs/TEST-REPORT.md` | Vérifications et écarts ouverts | Seydou | À venir (dès J1) |

Tout agent commence sa session en lisant `docs/JOURNAL.md` et la termine en y écrivant une entrée.

## Limites

L'équipe ne déploie pas en production et ne produit pas le graphisme final. Tout code lié à l'argent doit être relu par un développeur humain expérimenté avant mise en ligne (`docs/TEAM.md`).
