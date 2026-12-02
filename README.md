# Shivala — jeu crash Bet360

Jeu de type « crash » pour l'opérateur Bet360 : un aventurier adulte poursuivi par des animaux dans la jungle. Univers, personnage et nom originaux.

Monorepo Node.js / TypeScript strict (npm workspaces). La spécification qui fait foi est [`docs/SPEC.md`](docs/SPEC.md) ; l'organisation de l'équipe est dans [`docs/TEAM.md`](docs/TEAM.md).

> **État au 2026-12-01 : jalon 2 (moteur, mises, portefeuille simulé, base) relu, clôture proposée ; version `0.2.0`.** Une manche complète se joue entre le moteur, le service de mises, le portefeuille simulé et la base, **pilotée par des tests** : il n'y a encore ni passerelle ni écran, donc aucun joueur ne peut s'y connecter. **Rien de ceci n'est prêt pour une mise en ligne** : une panne réelle du moteur en cours de manche n'est pas encore remboursée (ligne « Pas encore » ci-dessous). La suite est dans [`docs/PLAN.md`](docs/PLAN.md) ; la note de jalon au décideur est la dernière entrée d'Awa dans [`docs/JOURNAL.md`](docs/JOURNAL.md).
>
> **Depuis le 2026-12-02 : l'intégration Bet360 est simulée** (décision du propriétaire du produit). En attendant la réponse de Bet360, le jeu se construit contre un faux Bet360 de développement — une plateforme simulée, un jeton de session simulé et un compte de démonstration « Jon Do » doté de 5 000 000 F CFA fictifs. Rien de cela ne tourne ni n'est accepté hors développement, et **aucune condition de mise en ligne n'est levée** : [`docs/INTEGRATION-SIMULEE.md`](docs/INTEGRATION-SIMULEE.md). Aujourd'hui seul le contrat est écrit ; la plateforme (Mariam) et la passerelle (Yao) restent à construire.

## Où en est le projet

| | État |
| --- | --- |
| **Fait** | Contrats : messages client ↔ serveur en **version 6** (`packages/protocol/src/client/`, [`docs/PROTOCOL.md`](docs/PROTOCOL.md)), types transverses et contrats entre services ([`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §8), contrat proposé au portefeuille Bet360 ([`docs/WALLET-API.md`](docs/WALLET-API.md), `1.0.0-draft.2`). Bibliothèque de tirage et outil de vérification d'une manche (`packages/fairness/`). **Moteur** (`services/engine/`) : cycle des manches, arbitrage des encaissements, écriture atomique dans Redis. **Service de mises** (`services/bets/`) : placement, annulation, encaissements, gains, file des crédits, clôture, configuration et préavis de 24 heures. **Connecteur et portefeuille simulé** (`services/wallet-connector/`). **Base** (`db/`) : migrations `0001` à `0010`, rôles non propriétaires |
| **Prouvé par le testeur indépendant** (ses propres essais, sa propre comptabilité : [`docs/TEST-REPORT.md`](docs/TEST-REPORT.md) §9 à §12) | Sur le vrai moteur et le vrai service de mises : 3 920 manches, 25 431 mises, environ 204 millions de francs joués **sans un franc d'écart**, avec pannes du portefeuille, demandes rejouées, événements dans le désordre, trois instances, et le service de mises réellement tué ; aucune graine ni point d'arrêt visible avant la fin d'une manche (185 manches, tout ce qui sort des deux services) ; un moteur destitué n'écrit plus rien ; RTP de 97 % pour toute cible automatique, et moteur d'accord avec la simulation directe sur 20 millions de mises |
| **Affirmé par les développeurs seulement** (leurs propres essais) | Configuration du jeu, préavis au niveau de la base et du service, rôles PostgreSQL (livrés après le passage du testeur) ; refus d'une décision d'encaissement falsifiée ; file des crédits BullMQ |
| **Pas encore** | **Panne réelle du moteur en cours de manche : la manche n'est ni invalidée ni remboursée** (écart EC-52, tâche J3-K1). Passerelle, client de jeu, lancement des services en une commande, moteur de secours, authentification entre services, rapprochement quotidien. Rien n'a tourné sous Docker, sur PostgreSQL 17, en HTTPS, contre un portefeuille réel ni en charge. La suite d'intégration est instable sur une petite machine (EC-55) |
| **Attendu de l'extérieur** | Réponses de l'équipe du portefeuille Bet360 : **P-3** (un débit annulé peut-il encore être appliqué ? — écart EC-21) et **Q-25** (les refus répètent-ils l'identifiant du mouvement ?) bloquent la mise en ligne. Questions ouvertes pour le décideur produit : index en tête de [`docs/JOURNAL.md`](docs/JOURNAL.md) |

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

`npm test` n'exécute aucun test d'intégration. **À la clôture du jalon 2, `npm test` compte un échec qui n'est pas un défaut** : l'essai `EC-41 (6)` de `tests/src/contracts/documents.test.ts` est un « écart attendu » que la mise à jour de la documentation a corrigé ; il attend d'être retourné par son auteur (`docs/DECISIONS.md`, D-089).

`npm run test:integration` passe en deux temps : les fichiers `*.integration.test.ts` en parallèle, puis, un par un, les fichiers `*.exclusive.integration.test.ts`, qui agissent sur tout le serveur. Les deux passes tournent toujours, même si la première échoue ; la commande échoue si l'une des deux échoue. Elle demande environ trois minutes et **peut échouer au hasard sur une machine à 2 processeurs** (EC-55) : relancer, et noter au journal l'essai en cause. `npm run test:integration` lit `DATABASE_URL` et `REDIS_URL` dans l'environnement ou dans `.env`, donne à chaque fichier de test sa propre base migrée et sa propre base logique Redis, et s'arrête avec un message explicite si l'infrastructure ne répond pas (règles : [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) §8).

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
# Mesurer le RTP à travers la vraie machine à états du moteur
npm run simulate:engine -w @shivala/simulation
# Outil de migration (demande PostgreSQL : npm run dev:infra)
npm run migrate:status -w @shivala/db
```

Une manche réelle, moteur et service de mises ensemble, se regarde dans les essais d'intégration : `services/bets/src/real-engine.integration.test.ts` (développeurs) et `tests/src/integration/` (testeur).

Le lancement des services en une commande (`npm run dev`) arrive au jalon 3 (tâche J3-A1) : les services existent comme bibliothèques, pas encore comme processus.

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
├── vitest.integration.config.ts            Tests d'intégration, passe parallèle (`npm run test:integration`)
└── vitest.integration.exclusive.config.ts  Tests d'intégration qui agissent sur tout le serveur, passe en série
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
| [`docs/PROTOCOL.md`](docs/PROTOCOL.md) | Messages temps réel | Yao | En place, version 6 |
| [`docs/WALLET-API.md`](docs/WALLET-API.md) | Contrat proposé au portefeuille Bet360 | Mariam | En place, `1.0.0-draft.2`, remis au décideur pour transmission ; réponses attendues |
| [`docs/FAIRNESS.md`](docs/FAIRNESS.md) | Tirage et vérification ; le §6 fait foi pour le calcul | Koffi | En place |
| [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | Démarrage, réglages, pannes, reprise | Mariam et Koffi | **En cours** : première version (part de Mariam) ; complet au jalon 5 |
| [`docs/TEST-REPORT.md`](docs/TEST-REPORT.md) | Vérifications et écarts (EC-01 à EC-55) ; avis du testeur sur chaque jalon | Seydou | En place (jalon 2 : §9 à §12) |

Tout agent commence sa session en lisant `docs/JOURNAL.md` et la termine en y écrivant une entrée.

## Limites

L'équipe ne déploie pas en production et ne produit pas le graphisme final. Tout code lié à l'argent doit être relu par un développeur humain expérimenté avant mise en ligne (`docs/TEAM.md`). La liste de ce qu'il doit lire en priorité, fichier par fichier, est tenue dans `docs/JOURNAL.md` (entrée « Awa — J2-A2 », « À faire vérifier par un humain avant mise en ligne »).
