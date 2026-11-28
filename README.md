# Shivala — jeu crash Bet360

Jeu de type « crash » pour l'opérateur Bet360 : un aventurier adulte poursuivi par des animaux dans la jungle. Univers, personnage et nom originaux.

Monorepo Node.js / TypeScript strict (npm workspaces). La spécification qui fait foi est [`docs/SPEC.md`](docs/SPEC.md) ; l'organisation de l'équipe est dans [`docs/TEAM.md`](docs/TEAM.md).

> **État au 2026-11-28 au soir : jalon 1 (contrats et tirage) fusionné dans `main` ; jalon 2 (moteur, mises, portefeuille simulé, base) démarré.** Les contrats sont écrits et testés ; la bibliothèque de tirage existe et une seconde implémentation indépendante donne les mêmes résultats. **Aucun service ne tourne encore : on ne peut pas jouer une manche.** Les services sont en cours d'écriture. La suite est dans [`docs/PLAN.md`](docs/PLAN.md).

## Où en est le projet

| | État |
| --- | --- |
| **Fait** | Messages client ↔ serveur (`packages/protocol/src/client/`, [`docs/PROTOCOL.md`](docs/PROTOCOL.md)) ; types transverses et contrats entre services (`src/shared/`, `src/internal/`, [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §8) ; contrat proposé au portefeuille Bet360 (`services/wallet-connector/src/contract/`, [`docs/WALLET-API.md`](docs/WALLET-API.md), transmis à son équipe le 2026-11-28) ; bibliothèque de tirage et outil de vérification d'une manche (`packages/fairness/`, [`docs/FAIRNESS.md`](docs/FAIRNESS.md)) ; oracle indépendant du tirage et vérification des contrats (`tests/`) ; simulateur de RTP (`tools/simulation/`) ; outil de migration (`db/`) |
| **Prouvé par des tests exécutés** | Les deux implémentations du tirage donnent exactement le même résultat (aucun écart sur plus de 5,5 millions de comparaisons) ; RTP conforme à 97 % sur 2 × 1 000 000 de manches ; aucun message antérieur à l'arrêt ne peut porter le point d'arrêt ni la graine (sur les schémas) ; chaque demande d'argent porte une clé d'idempotence ; la règle d'ordre des événements du moteur ne perd aucun gain, quel que soit l'ordre d'arrivée (sur un modèle) |
| **Pas encore** | Moteur, service de mises, connecteur et portefeuille simulé, passerelle, client : dossiers vides de logique. Rien n'est prouvé en exécution (pannes, double mouvement d'argent, 50 ms, charge). Détail : [`docs/TEST-REPORT.md`](docs/TEST-REPORT.md) |
| **En cours (jalon 2)** | Vague 1 : commande de tests d'intégration (J2-A1, faite), schéma de base (J2-M1), connecteur et portefeuille simulé (J2-M2), machine à états du moteur (J2-K1), proposition de protocole (J2-Y1) : `docs/PLAN.md` §5. Les décisions d'ouverture du jalon (D-063 à D-069) ont étendu des listes que quelques tests de `tests/src/contracts/` figent : ces tests échouent jusqu'à leur réexamen par leur auteur, c'est consigné dans le journal |
| **Attendu de l'extérieur** | Réponses de l'équipe du portefeuille Bet360 aux questions P-1 à P-12 ; P-3 bloque la mise en ligne ([`docs/DECISIONS.md`](docs/DECISIONS.md), D-057). Questions ouvertes pour le décideur produit : index en tête de [`docs/JOURNAL.md`](docs/JOURNAL.md) |

Règles de jeu décidées par le produit, à connaître avant de lire le code : le moteur seul horodate un encaissement (D-013) ; la marge et le multiplicateur maximal d'une manche sont publiés avant les mises (D-039) et ne changent qu'avec un préavis de 24 heures, étendu au gain maximal par mise, à la mise maximale et au plafond par manche (D-055, D-063) ; un gain dont le crédit est refusé est versé par le service client de Bet360 sous 24 heures (D-066) ; les manches invalidées figurent dans un journal public (D-056) ; une mise refusée ou annulée libère son emplacement (D-054). Tout est dans [`docs/GAME-RULES.md`](docs/GAME-RULES.md).

## Démarrer

Prérequis : Node.js 22 (voir `.nvmrc`), npm 10 ou plus ; Docker pour PostgreSQL et Redis en local (à défaut : PostgreSQL 16 ou plus et Redis 7 installés sur la machine, voir « Sans Docker »).

```bash
nvm use                 # Node 22
npm ci                  # installe tous les espaces de travail (versions du fichier de verrouillage)
cp .env.example .env    # valeurs de développement, aucun secret réel
npm run dev:infra       # PostgreSQL + Redis (docker compose up -d)
```

Vérifier :

```bash
npm run typecheck       # TypeScript strict sur tous les espaces de travail
npm test                # Vitest, tous les tests
npm run lint            # ESLint
npm run build           # compile chaque espace de travail dans dist/
npm run test:integration  # tests qui demandent PostgreSQL et Redis (fichiers *.integration.test.ts)
```

`npm test` n'exécute aucun test d'intégration. `npm run test:integration` lit `DATABASE_URL` et `REDIS_URL` dans l'environnement ou dans `.env`, donne à chaque fichier de test sa propre base migrée et sa propre base logique Redis, et s'arrête avec un message explicite si l'infrastructure ne répond pas (règles : [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) §8).

**Sans Docker.** Si PostgreSQL et Redis sont installés sur la machine :

```bash
npm run dev:infra:local        # démarre un PostgreSQL et un Redis jetables (127.0.0.1, ports 5432 et 6379)
npm run test:integration
npm run dev:infra:local:down   # les arrête et efface leurs données
```

Les ports se changent par `POSTGRES_PORT` et `REDIS_PORT` (le script affiche alors les deux variables à exporter). Détail et options : en-tête de `scripts/dev-infra-local.sh`.

Travailler sur un seul espace de travail :

```bash
npm test -w @shivala/fairness
npm run typecheck -w @shivala/bets
```

Ce qui s'exécute déjà :

```bash
# Vérifier une manche (exemple et options : docs/FAIRNESS.md §5.1)
npm run verify-round -w @shivala/fairness -- --help
# Mesurer le RTP sur un million de manches, avec les deux implémentations du tirage
npm run simulate -w @shivala/simulation -- --rounds 1000000 --source fairness --cross-check
# Outil de migration (demande PostgreSQL : npm run dev:infra)
npm run migrate:status -w @shivala/db
```

Le lancement des services en une commande (`npm run dev`) arrive au jalon 3 (tâche J3-A1) : il n'y a encore aucun service à lancer.

## Arborescence

```
.
├── apps/
│   └── game-client/        Écran de jeu web mobile                      Inès
├── db/                     Schéma et migrations PostgreSQL              Mariam
├── docs/                   Spécification, architecture, plan, journal   Awa
├── packages/
│   ├── fairness/           Chaîne de graines, point d'arrêt, vérif.     Koffi
│   └── protocol/           Types et schémas des messages                Yao (src/shared, src/internal : Awa)
├── services/
│   ├── bets/               Mises, encaissements, gains                  Mariam
│   ├── engine/             Horloge du jeu, cycle des manches            Koffi
│   ├── gateway/            WebSocket, diffusion, reconnexion            Yao
│   └── wallet-connector/   Portefeuille Bet360 + portefeuille simulé    Mariam
├── tests/                  Intégration, pannes, sécurité                Seydou
├── tools/
│   └── simulation/         Simulation du RTP, charge                    Seydou
├── scripts/
│   ├── dev-infra-local.sh  PostgreSQL + Redis locaux jetables, sans Docker   Awa
│   └── integration/        Préparation et tests de contrôle de `npm run test:integration`   Awa
├── docker-compose.yml      PostgreSQL + Redis de développement
├── eslint.config.js
├── tsconfig.base.json      Base TypeScript stricte commune
├── vitest.config.ts        Tests unitaires (`npm test`)
└── vitest.integration.config.ts   Tests d'intégration (`npm run test:integration`)
```

## Qui possède quoi

| Dossiers | Propriétaire | Poste |
| --- | --- | --- |
| `docs/`, configuration racine, types partagés (`packages/protocol/src/shared/`, `src/internal/` : D-016) | Awa | Architecte et cheffe technique |
| `services/engine/`, `packages/fairness/` | Koffi | Moteur de jeu |
| `services/bets/`, `services/wallet-connector/`, `db/` | Mariam | Mises et portefeuille |
| `services/gateway/`, `packages/protocol/` (`src/client/`) | Yao | Temps réel |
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
| [`docs/PROTOCOL.md`](docs/PROTOCOL.md) | Messages temps réel | Yao | En place ; corrections J1-CY1 et J1-CY2 attendues |
| [`docs/WALLET-API.md`](docs/WALLET-API.md) | Contrat proposé au portefeuille Bet360 | Mariam | En place, transmis le 2026-11-28 ; version `1.0.0-draft.2` attendue (J1-CM1) |
| [`docs/FAIRNESS.md`](docs/FAIRNESS.md) | Tirage et vérification ; le §6 fait foi pour le calcul | Koffi | En place ; correction J1-CK1 attendue |
| `docs/RUNBOOK.md` | Démarrage, pannes, reprise | Mariam et Koffi | À venir (J5) |
| [`docs/TEST-REPORT.md`](docs/TEST-REPORT.md) | Vérifications et écarts ouverts (EC-01 à EC-42) | Seydou | En place ; mise à jour attendue (J1-CS1) |

Tout agent commence sa session en lisant `docs/JOURNAL.md` et la termine en y écrivant une entrée.

## Limites

L'équipe ne déploie pas en production et ne produit pas le graphisme final. Tout code lié à l'argent doit être relu par un développeur humain expérimenté avant mise en ligne (`docs/TEAM.md`).
