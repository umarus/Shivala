# Architecture

Auteur : Awa. Référence : [`SPEC.md`](SPEC.md) (fait foi). Ce document décrit qui fait quoi, qui appelle qui, et les choix structurants. Les contrats détaillés (champs, exemples) sont dans `PROTOCOL.md` (Yao) et `WALLET-API.md` (Mariam), à venir au jalon 1.

Légende : **[SPEC]** = imposé par la spécification ; **[ARCHI]** = choix d'architecture d'Awa, consigné dans [`DECISIONS.md`](DECISIONS.md), à confirmer lors de l'écriture des contrats internes (tâche J1-A1).

## 1. Vue d'ensemble

```mermaid
flowchart LR
    subgraph Navigateur
        C[Client de jeu<br/>apps/game-client]
    end

    subgraph Jeu
        G[Passerelle temps réel<br/>services/gateway<br/>N instances]
        E[Moteur de manches<br/>services/engine<br/>1 actif + 1 secours]
        B[Service de mises<br/>services/bets<br/>N instances, sans état]
        W[Connecteur portefeuille<br/>services/wallet-connector]
    end

    subgraph Stockage
        R[(Redis<br/>Pub/Sub, état de manche,<br/>flux durables, BullMQ)]
        P[(PostgreSQL<br/>rounds, bets, wallet_tx,<br/>game_config, audit_log)]
    end

    X[Portefeuille Bet360<br/>ou portefeuille simulé]

    C <-->|WebSocket JSON| G
    G -->|HTTP interne : bet.place, bet.cancel, état joueur| B
    G -->|HTTP interne : session/validate| W
    G -->|demande d'encaissement horodatée| E
    E -->|Pub/Sub : round.*, battement| R
    R -->|diffusion| G
    E -->|flux durable : cycle de manche, décisions d'encaissement| R
    R -->|consommation| B
    B -->|flux durable : mises acceptées / annulées| R
    R --> E
    B -->|Pub/Sub : bet.*, feed.*| R
    B -->|SQL| P
    B -->|HTTP interne : debit, credit, rollback, balance| W
    W -->|HTTP signé| X
```

`packages/protocol` (types et schémas) est importé par tous les services et par le client ; `packages/fairness` par le moteur, la simulation et la page de vérification.

## 2. Responsabilités et frontières

| Composant | Fait | Ne fait jamais |
| --- | --- | --- |
| `services/engine` | Cycle des manches, tirage, horloge monotone, arbitrage des encaissements (heure, multiplicateur, refus), encaissement automatique et d'office, arrêt au multiplicateur maximal, battement | Mouvement d'argent, appel portefeuille, requête SQL ; révéler le point d'arrêt avant `CRASHED` |
| `services/bets` | Valider, débiter, enregistrer les mises ; appliquer les décisions d'encaissement ; calculer les gains ; créditer et retenter ; rembourser ; persister les manches ; rapprocher | Décider du résultat ; connaître le point d'arrêt avant `CRASHED` |
| `services/wallet-connector` | Parler au portefeuille (signature, délais, erreurs) ; fournir le portefeuille simulé | Règle de jeu ; tenir un solde côté jeu (hors simulateur) |
| `services/gateway` | Connexions, authentification, validation des messages, diffusion, reconnexion, limitation de débit | Règle de jeu, calcul de gain, SQL |
| `packages/fairness` | Fonctions pures de tirage et de vérification | Entrée/sortie, détention de graines |
| `packages/protocol` | Types, schémas, énumérations | Logique métier |
| `apps/game-client` | Afficher, animer, envoyer les demandes | Calculer un résultat |

## 3. Qui appelle qui

| De | Vers | Moyen | Objet | Garantie attendue |
| --- | --- | --- | --- | --- |
| Client | Passerelle | WebSocket | `bet.place`, `bet.cancel`, `bet.cashout` | Rejouable grâce au `requestId` [SPEC §5] |
| Passerelle | Connecteur | HTTP interne | `POST /session/validate` à chaque connexion | [SPEC §6] |
| Passerelle | Mises | HTTP interne (Fastify) | Placer, annuler, lire l'état d'un joueur pour `state.sync` | Idempotent par `requestId` |
| Passerelle | Moteur | Canal de commande interne (à figer en J1-A1) | Demande d'encaissement | Faible latence ; rejouable |
| Mises | Connecteur | HTTP interne | `debit`, `credit`, `rollback`, `balance` | Idempotent par `txId` [SPEC §6] |
| Connecteur | Portefeuille Bet360 | HTTP signé (HMAC ou TLS mutuel) | Idem | Réseau interne uniquement [SPEC §6] |
| Moteur | Passerelles | Redis Pub/Sub | `round.betting`, `round.started`, `round.crashed`, battement (1 s) | Perte tolérée : rattrapée par `state.sync` |
| Moteur | Mises | Flux durable Redis [ARCHI] | Cycle de manche, décisions d'encaissement, invalidation | **Aucune perte** : chaque décision vaut de l'argent |
| Mises | Moteur | Flux durable Redis [ARCHI] | Mises acceptées et annulées de la manche (montant, encaissement automatique, seuil de gain maximal) | Aucune perte |
| Mises | Passerelles | Redis Pub/Sub | `bet.accepted`, `bet.rejected`, `bet.cashed`, `feed.bet`, `feed.cashout` | Perte tolérée : état relu par `state.sync` |
| Mises | PostgreSQL | `pg` | Toutes les écritures | Transactions ; lignes d'argent en ajout seul [SPEC §7] |
| Mises | BullMQ | Redis | Crédits à retenter | Persistant, jusqu'au succès [SPEC §6] |

Le moteur n'écrit pas en base [SPEC §2, « Boucle d'événements »] : c'est le service de mises qui persiste la table `rounds` à partir des événements du moteur.

## 4. Déroulé d'une manche

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as Passerelle
    participant E as Moteur
    participant B as Mises
    participant W as Connecteur

    Note over E: Nouvelle manche : graine suivante, point d'arrêt tiré et gardé en mémoire
    E-->>G: round.betting (roundId, seedHash, closesAt)
    G-->>C: round.betting
    C->>G: bet.place (roundId, slot, amount, autoCashout, requestId)
    G->>B: placer la mise
    B->>W: POST /debit (txId)
    W-->>B: débit accepté
    B-->>E: mise acceptée (flux durable)
    B-->>G: bet.accepted + feed.bet
    G-->>C: bet.accepted
    Note over E: Fermeture des mises (6 s)
    E-->>G: round.started (roundId, startedAt)
    G-->>C: round.started
    C->>G: bet.cashout (betId, requestId)
    G->>E: demande d'encaissement
    Note over E: Heure prise à la réception, multiplicateur calculé, refus si après l'arrêt
    E-->>B: décision d'encaissement (betId, multiplier) — flux durable
    B->>W: POST /credit (txId)
    B-->>G: bet.cashed + feed.cashout
    G-->>C: bet.cashed
    Note over E: Point d'arrêt atteint
    E-->>G: round.crashed (roundId, crashPoint, seed)
    G-->>C: round.crashed
    E-->>B: manche arrêtée (flux durable)
    Note over B: Mises encore actives : LOST. Manche archivée.
    Note over E: 3 s puis SETTLED et manche suivante
```

## 5. Choix structurants

### 5.1 Le moteur est l'arbitre du temps [ARCHI]

Le point d'arrêt ne quitte pas la mémoire du moteur avant `CRASHED` [SPEC §3]. Or décider si un encaissement arrive « avant l'instant d'arrêt » [SPEC §8] exige de connaître cet instant. Conséquence : **seul le moteur peut accepter ou refuser un encaissement et fixer son multiplicateur.** Le service de mises applique la décision (gain, écritures, crédit) sans jamais voir le point d'arrêt.

Les horloges monotones ne sont pas comparables d'un processus à l'autre. L'horloge de référence de la course est donc celle du moteur : l'heure d'un encaissement est prise **à la réception par le moteur**, avant tout traitement asynchrone. La passerelle horodate aussi à la réception, sur sa propre horloge, pour mesurer le délai de transit passerelle → moteur et l'exposer comme mesure. Ce délai, de l'ordre de la milliseconde sur le réseau interne, joue toujours en défaveur du joueur, jamais en sa faveur.

> Point à confirmer (voir `JOURNAL.md`) : SPEC §2 dit « à la réception du message » sans préciser par quel processus. Cette lecture est la seule compatible avec « le point d'arrêt reste en mémoire du moteur ».

Pour arbitrer, le moteur tient en mémoire le registre des mises actives de la manche (identifiant, montant, cible d'encaissement automatique, seuil de gain maximal), alimenté par le service de mises. Ce sont des recherches en mémoire : rien de lourd ni de bloquant dans la boucle d'événements.

### 5.2 Rien de ce qui vaut de l'argent ne passe par un canal qui peut perdre [ARCHI]

Redis Pub/Sub ne garantit pas la livraison. Il sert à la diffusion vers les joueurs, où une perte est rattrapée par `state.sync`. Les événements dont dépend de l'argent (décision d'encaissement, mise acceptée, manche arrêtée ou invalidée) passent par un canal durable avec accusé de réception et consommation idempotente. Proposition : flux Redis (Redis Streams, via `ioredis`), ce qui n'ajoute aucune brique à la pile de la spécification. BullMQ reste réservé à la file des crédits à retenter [SPEC §2].

### 5.3 Idempotence de bout en bout [SPEC §1]

| Niveau | Clé | Effet d'un rejeu |
| --- | --- | --- |
| Client → serveur | `requestId` (généré par le client) | Même réponse, aucun second effet |
| Mise | Unicité (`round_id`, `player_id`, `slot`) et `request_id` | Insertion refusée par la base |
| Portefeuille | `txId` | Le portefeuille renvoie la première réponse |
| Événements internes | Identifiant d'événement | Consommation ignorée si déjà traitée |

Les `txId` sont dérivés de manière déterministe de la mise et du type de mouvement, pour qu'une reprise après panne réutilise le même identifiant au lieu d'en créer un nouveau.

### 5.4 Une mise n'existe que si elle est débitée et connue du moteur

Ordre imposé [SPEC §6] : débit réussi, puis acceptation. Une mise n'est `ACTIVE` que si le débit a réussi **et** que le moteur l'a prise en compte avant le début de la montée. Sinon : mise refusée, débit annulé (`rollback`). Le détail de la fermeture des mises (qui a le dernier mot, quelle marge de temps) est figé dans le contrat interne, tâche J1-A1.

### 5.5 Moteur actif et secours [SPEC §2, §8, §9]

Un seul moteur actif, désigné par un verrou à durée limitée dans Redis ; le secours le reprend en moins de 10 s. Le secours ne connaît pas le point d'arrêt de la manche interrompue : il l'invalide (mises actives remboursées, encaissements confirmés acquis, graine révélée quand même), puis ouvre une nouvelle manche. L'état public de la manche en cours (identifiant, état, heures) est tenu dans Redis ; le point d'arrêt n'y figure jamais.

### 5.6 Configuration du jeu

Les paramètres de jeu (durées, marge, plafonds) vivent dans la table `game_config`, en ajout seul [SPEC §7]. Les variables d'environnement ne portent que l'infrastructure (`.env.example`). Un changement de paramètre ne s'applique qu'à partir de la manche suivante, jamais à une manche en cours. Valeurs par défaut : [`GAME-RULES.md`](GAME-RULES.md).

### 5.7 Secrets

Aucun secret dans le dépôt [SPEC §1]. La graine d'origine vient d'un coffre de secrets, accessible au seul moteur, accès journalisé dans `audit_log` [SPEC §4]. En développement, le moteur génère une chaîne jetable (`SEED_CHAIN_SOURCE=ephemeral`). Les droits sur la configuration et sur la chaîne de graines sont séparés [SPEC §9].

### 5.8 Dépôt et outillage

- Monorepo npm workspaces ; modules ES ; résolution `NodeNext`.
- Chaque espace de travail expose ses sources par la condition d'export `@shivala/source` : la vérification de types et les tests résolvent directement le TypeScript des autres espaces de travail, sans compilation préalable. La compilation (`npm run build`) désactive cette condition et produit `dist/` dans l'ordre des dépendances (ordre du tableau `workspaces` du `package.json` racine).
- Dépendances entre espaces de travail autorisées :

```mermaid
flowchart TD
    protocol[packages/protocol]
    fairness[packages/fairness]
    wallet[services/wallet-connector]
    bets[services/bets]
    engine[services/engine]
    gateway[services/gateway]
    client[apps/game-client]
    db[db]
    sim[tools/simulation]
    tests[tests]

    engine --> protocol
    engine --> fairness
    bets --> protocol
    bets --> wallet
    bets --> db
    gateway --> protocol
    gateway --> wallet
    wallet --> protocol
    client --> protocol
    client --> fairness
    sim --> fairness
    tests --> protocol
    tests --> fairness
    tests --> wallet
```

Un service n'importe jamais le code d'un autre service, à une exception près : le contrat et le client du connecteur portefeuille. `tests/` peut tout importer. Les paquets (`packages/*`) n'importent aucun service.

## 6. Mesures à exposer [SPEC §9]

| Mesure | Source |
| --- | --- |
| Exposition de la manche en cours | Mises |
| RTP glissant | Mises |
| Délai des appels portefeuille | Connecteur |
| Crédits en attente | Mises (file BullMQ) |
| Nombre de connexions | Passerelle |
| Délai de transit et de traitement d'un encaissement | Passerelle, moteur |

## 7. Ce que la spécification ne précise pas

Les lacunes et ambiguïtés relevées à la lecture sont listées dans [`JOURNAL.md`](JOURNAL.md) (entrée du 2026-11-28) et, pour les règles de jeu, dans [`GAME-RULES.md`](GAME-RULES.md) §6. Aucune n'a été tranchée en silence.
