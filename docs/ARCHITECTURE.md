# Architecture

Auteur : Awa. Référence : [`SPEC.md`](SPEC.md) (fait foi). Ce document décrit qui fait quoi, qui appelle qui, et les choix structurants. Les contrats détaillés (champs, exemples) sont dans [`PROTOCOL.md`](PROTOCOL.md) (Yao, messages client ↔ serveur) et [`WALLET-API.md`](WALLET-API.md) (Mariam, contrat proposé au portefeuille Bet360) ; le calcul du tirage est dans [`FAIRNESS.md`](FAIRNESS.md) (Koffi), dont le §6 fait foi (D-040). Les contrats internes entre services sont décrits au §8 et définis dans `packages/protocol/src/internal/`.

État au 2026-11-28 (clôture du jalon 1 en cours) : les contrats et la bibliothèque de tirage existent et sont testés ; **aucun service n'existe encore** (jalon 2). Tout ce que ce document dit du comportement des services est une règle à respecter, pas une description de code.

Légende : **[SPEC]** = imposé par la spécification ; **[ARCHI]** = choix d'architecture d'Awa, consigné dans [`DECISIONS.md`](DECISIONS.md) et confirmé à l'écriture des contrats internes (tâche J1-A1, 2026-11-28).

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
    G -->|HTTP interne : bet.place, bet.cancel, état joueur, historique| B
    G -->|HTTP interne : session/validate| W
    G -->|flux durable : demande d'encaissement| R
    E -->|Pub/Sub : round.*, battement, refus d'encaissement| R
    R -->|diffusion| G
    E -->|flux durable : cycle de manche, prise en compte des mises, décisions d'encaissement| R
    R -->|consommation| B
    B -->|flux durable : mises soumises, annulations, clôture, configuration| R
    R --> E
    B -->|Pub/Sub : bet.cashed, feed.*| R
    B -->|SQL| P
    B -->|HTTP interne : debit, credit, rollback, balance| W
    W -->|HTTP signé| X
```

`packages/protocol` (types et schémas) est importé par tous les services et par le client ; `packages/fairness` par le moteur, la simulation, les tests et la page de vérification.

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
| Passerelle | Mises | HTTP interne (Fastify) | Placer, annuler, lire l'état d'un joueur pour `state.sync`, lire les dernières manches terminées pour `history.rounds` (D-047) | Idempotent par `requestId` ; la réponse HTTP **est** la réponse au joueur (`bet.accepted`, `bet.rejected`, `bet.cancelled`, `bet.cancel_rejected` : D-053) |
| Passerelle | Moteur | Flux durable Redis `engine-commands` (D-036) | Demande d'encaissement (`gateway.cashout_requested`) | Heure prise par le moteur à la lecture ; rejouable (une mise s'encaisse une fois) |
| Mises | Connecteur | HTTP interne | `debit`, `credit`, `rollback`, `balance` | Idempotent par `txId` [SPEC §6] |
| Connecteur | Portefeuille Bet360 | HTTP signé (HMAC ou TLS mutuel) | Idem | Réseau interne uniquement [SPEC §6] |
| Moteur | Passerelles | Redis Pub/Sub | `round.betting`, `round.started`, `round.crashed`, `round.voided`, `sync.heartbeat` (1 s), `bet.cashout_rejected` | Perte tolérée : rattrapée par `state.sync` |
| Moteur | Mises | Flux durable Redis `engine-events` (D-014) | Cycle de manche, prise en compte ou refus de chaque mise, décisions d'encaissement, invalidation | **Aucune perte** : chaque décision vaut de l'argent |
| Mises | Moteur | Flux durable Redis `bets-events` (D-014) | Mises débitées soumises au moteur (montant, encaissement automatique, seuil de gain maximal), demandes d'annulation, clôture de manche, configuration du jeu | Aucune perte |
| Moteur | Redis (clés) | `ioredis` | État public de la manche en cours, avec ses paramètres de tirage (D-039) et sa configuration publique (D-046) ; position dans la chaîne de graines | Jamais le point d'arrêt ni la graine avant `CRASHED` |
| Mises | Redis (clé) | `ioredis` | Instantané de la configuration du jeu, pour le moteur (D-030) | Versionné |
| Mises | Passerelles | Redis Pub/Sub | `bet.cashed`, `feed.bet`, `feed.cashout` (D-053 : pas les réponses à `bet.place` et `bet.cancel`, qui reviennent par HTTP) | Perte tolérée : état relu par `state.sync` |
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

    Note over E: Nouvelle manche : graine suivante, point d'arrêt tiré avec la marge et le plafond de la manche, gardé en mémoire
    E-->>G: round.betting (roundId, seedHash, closesAt, houseEdgeBps, maxMultiplierCents, publicConfig)
    G-->>C: round.betting
    C->>G: bet.place (roundId, slot, amount, autoCashout, requestId)
    G->>B: placer la mise
    B->>W: POST /debit (txId)
    W-->>B: débit accepté
    B-->>E: bets.bet_placed (flux durable)
    Note over E: Lue pendant BETTING : inscrite au registre
    E-->>B: engine.bet_registered (flux durable)
    Note over B: Mise ACTIVE
    B-->>G: réponse HTTP : ACCEPTED (mise, solde)
    G-->>C: bet.accepted
    B-->>G: feed.bet (diffusion)
    Note over E: Fermeture des mises (6 s, horloge du moteur)
    E-->>B: engine.round_started (flux durable)
    E-->>G: round.started (roundId, startedAt)
    G-->>C: round.started
    C->>G: bet.cashout (betId, requestId)
    G-->>E: gateway.cashout_requested (flux durable)
    Note over E: Heure prise à la lecture, multiplicateur calculé, refus si après l'arrêt
    E-->>B: engine.cashout_decided (betId, multiplierCents) — flux durable
    Note over B: Gain calculé, écrit dans wallet_tx, mise CASHED
    B-->>G: bet.cashed + feed.cashout
    G-->>C: bet.cashed
    B->>W: POST /credit (txId), retenté jusqu'au succès
    Note over E: Point d'arrêt atteint
    E-->>G: round.crashed (roundId, crashPoint, seed)
    G-->>C: round.crashed
    E-->>B: engine.round_crashed (flux durable)
    Note over B: Mises encore actives : LOST. Manche archivée.
    B-->>E: bets.round_closed (flux durable)
    Note over E: 3 s écoulées et clôture reçue : SETTLED
    E-->>B: engine.round_settled (flux durable)
    Note over E: Manche suivante
```

## 5. Choix structurants

### 5.1 Le moteur est l'arbitre du temps [ARCHI]

Le point d'arrêt ne quitte pas la mémoire du moteur avant `CRASHED` [SPEC §3]. Or décider si un encaissement arrive « avant l'instant d'arrêt » [SPEC §8] exige de connaître cet instant. Conséquence : **seul le moteur peut accepter ou refuser un encaissement et fixer son multiplicateur.** Le service de mises applique la décision (gain, écritures, crédit) sans jamais voir le point d'arrêt.

Les horloges monotones ne sont pas comparables d'un processus à l'autre. L'horloge de référence de la course est donc celle du moteur : l'heure d'un encaissement est prise **à la réception par le moteur**, avant tout traitement asynchrone. La passerelle horodate aussi à la réception, sur sa propre horloge, pour mesurer le délai de transit passerelle → moteur et l'exposer comme mesure. Ce délai, de l'ordre de la milliseconde sur le réseau interne, joue toujours en défaveur du joueur, jamais en sa faveur.

> Confirmé par le décideur produit le 2026-11-28 (Q-1, D-013) : c'est le moteur qui horodate un encaissement. « Réception » veut dire lecture de la commande par le moteur (D-036).

Pour arbitrer, le moteur tient en mémoire le registre des mises actives de la manche (identifiant, montant, cible d'encaissement automatique, seuil de gain maximal), alimenté par le service de mises. Ce sont des recherches en mémoire : rien de lourd ni de bloquant dans la boucle d'événements.

### 5.2 Rien de ce qui vaut de l'argent ne passe par un canal qui peut perdre [ARCHI]

Redis Pub/Sub ne garantit pas la livraison. Il sert à la diffusion vers les joueurs, où une perte est rattrapée par `state.sync`. Les événements dont dépend de l'argent (décision d'encaissement, mise acceptée, manche arrêtée ou invalidée) passent par un canal durable avec accusé de réception et consommation idempotente. Choix (D-014) : flux Redis (Redis Streams, via `ioredis`), ce qui n'ajoute aucune brique à la pile de la spécification. BullMQ reste réservé à la file des crédits à retenter [SPEC §2].

### 5.3 Idempotence de bout en bout [SPEC §1]

| Niveau | Clé | Effet d'un rejeu |
| --- | --- | --- |
| Client → serveur | `requestId` (généré par le client) | Même réponse, aucun second effet |
| Mise | Unicité (`round_id`, `player_id`, `slot`) et `request_id` | Insertion refusée par la base |
| Portefeuille | `txId` | Le portefeuille renvoie la première réponse |
| Événements internes | Identifiant d'événement | Consommation ignorée si déjà traitée |

Les `txId` sont dérivés de manière déterministe de la mise et du type de mouvement (`<betId>:debit`, `<betId>:credit`, `<betId>:rollback` — D-034, fonction `deriveTxId`), pour qu'une reprise après panne réutilise le même identifiant au lieu d'en créer un nouveau. Les identifiants d'événements internes sont dérivés de la même façon (`deriveEventId`).

### 5.4 Une mise n'existe que si elle est débitée et connue du moteur

Ordre imposé [SPEC §6] : débit réussi, puis acceptation. Une mise n'est `ACTIVE` que si le débit a réussi **et** que le moteur l'a prise en compte avant le début de la montée. Sinon : mise refusée, débit annulé (`rollback`). Le moteur a le dernier mot (D-035) ; le protocole de fermeture est décrit au §8.3.

### 5.5 Moteur actif et secours [SPEC §2, §8, §9]

Un seul moteur actif, désigné par un verrou à durée limitée dans Redis ; le secours le reprend en moins de 10 s. Le secours ne connaît pas le point d'arrêt de la manche interrompue : il l'invalide (mises actives remboursées, encaissements confirmés acquis, graine révélée quand même), puis ouvre une nouvelle manche. L'état public de la manche en cours (identifiant, état, heures) est tenu dans Redis (`PublicRoundSnapshot`) ; le point d'arrêt et la graine n'y figurent qu'à partir de `CRASHED`. Une manche invalidée n'est pas un cinquième état : elle est archivée en `SETTLED` avec un marqueur (D-037).

### 5.6 Configuration du jeu

Les paramètres de jeu (durées, marge, plafonds) vivent dans la table `game_config`, en ajout seul [SPEC §7]. Les variables d'environnement ne portent que l'infrastructure (`.env.example`). Un changement de paramètre ne s'applique qu'à une manche pas encore ouverte, jamais à une manche en cours. Valeurs par défaut : [`GAME-RULES.md`](GAME-RULES.md). Le moteur ne fait pas de SQL : le service de mises lui transmet la configuration (§8.6, D-030).

**Paramètres du tirage publiés [décision produit D-039].** La marge (`houseEdgeBps`, points de base entiers) et le multiplicateur maximal (`maxMultiplierCents`, centièmes entiers) d'une manche sont publiés dans `round.betting` avant l'ouverture des mises. Une seule source pour trois usages : la configuration de la manche, figée par le moteur à sa création (`engine.round_opened.config`). Le moteur **tire** le point d'arrêt avec ces deux valeurs, les **publie** telles quelles (diffusion `round.betting`, puis `PublicRoundSnapshot` pour `state.sync`), et le service de mises les **archive** avec la manche (`rounds`). Aucun composant ne relit `game_config` pour connaître les paramètres d'une manche déjà créée. Le calcul lui-même est fixé par `FAIRNESS.md` §6 (D-040, D-041).

**Configuration publique de la manche [D-046].** Le client a besoin de quatre valeurs configurables : `growthRatePerMs` pour animer la courbe, `minBet`, `maxBet` et `maxPayoutPerBet` pour borner la saisie. Elles suivent le même chemin que les paramètres du tirage : extraites de la configuration de la manche par `toPublicGameConfig`, publiées par le moteur dans `round.betting` et dans `PublicRoundSnapshot.publicConfig`, recopiées par la passerelle dans `state.sync`. Le client ne code en dur aucune de ces valeurs ; le service de mises ne se fie jamais à ce que le client a affiché. Le reste de la configuration (`maxRoundExposure`, délais techniques, limite de demandes) ne sort pas des services.

### 5.7 Secrets

Aucun secret dans le dépôt [SPEC §1]. La graine d'origine vient d'un coffre de secrets, accessible au seul moteur, accès journalisé dans `audit_log` [SPEC §4]. En développement, le moteur génère une chaîne jetable (`SEED_CHAIN_SOURCE=ephemeral`). Les droits sur la configuration et sur la chaîne de graines sont séparés [SPEC §9].

### 5.8 Dépôt et outillage

- Monorepo npm workspaces ; modules ES ; résolution `NodeNext`.
- Schémas de validation : Valibot (D-018), dans `@shivala/protocol`.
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
    sim --> tests
    tests --> protocol
    tests --> fairness
    tests --> wallet
```

Un service n'importe jamais le code d'un autre service, à une exception près : le contrat et le client du connecteur portefeuille. `tests/` peut tout importer, **sauf `tools/simulation`**. Les paquets (`packages/*`) n'importent aucun service.

`tools/simulation` dépend de `tests/` (D-042) : l'oracle indépendant du tirage vit dans `tests/` et le simulateur s'en sert comme source de points d'arrêt, à côté de `@shivala/fairness`. Il n'en importe que ce que `@shivala/tests` exporte. L'interdiction inverse évite tout cycle.

Ordre de compilation (`workspaces` du `package.json` racine, une dépendance toujours avant ce qui l'importe) : `packages/protocol`, `packages/fairness`, `db`, `services/wallet-connector`, `services/bets`, `services/engine`, `services/gateway`, `apps/game-client`, `tests`, `tools/simulation`. Qui ajoute une dépendance entre espaces de travail vérifie cet ordre et met ce graphe à jour dans le même commit.

### 5.9 Frontière avec le portefeuille [D-048 à D-051]

Le contrat de `WALLET-API.md` est une proposition : le portefeuille réel peut différer, et l'écart s'absorbe dans le seul connecteur (D-011). Quatre règles tiennent quelle que soit sa forme finale.

- **Trois issues, jamais deux.** Un appel est `OK`, `REFUSED` (réponse définitive du portefeuille) ou d'issue inconnue. Une issue inconnue n'est ni un succès ni un échec : on rejoue le même `txId`.
- **Tolérant à la lecture, strict à l'écriture (D-049).** Le jeu n'envoie que les champs du contrat ; il ignore un champ inconnu dans une réponse, mais exige tous ceux qu'il lit. Une réponse `200` illisible sur un appel d'argent lève une alerte tout de suite : aucun rejeu ne la guérira.
- **Les codes du portefeuille ne sortent pas (D-050).** Le service de mises et la passerelle les traduisent en `ErrorCode` ; ce qui n'a pas d'équivalent est une anomalie interne (`INTERNAL_ERROR` pour le joueur, alerte pour nous).
- **Un débit annulé ne doit plus pouvoir être appliqué (D-051).** Le portefeuille simulé le garantit par défaut et sait simuler le contraire ; pour le portefeuille réel, c'est une exigence à obtenir (question P-3), faute de quoi seul le rapprochement quotidien révèle un débit tardif.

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

Les lacunes et ambiguïtés relevées à la lecture ont été soumises au décideur produit. Ses réponses du 2026-11-28 sont dans [`DECISIONS.md`](DECISIONS.md) (D-013, D-016, D-019 à D-033, D-038, D-039) ; les précisions techniques prises à la relecture du jalon 1 y sont aussi (D-040 à D-053) et, pour les règles de jeu, dans [`GAME-RULES.md`](GAME-RULES.md) §6.2. Ce qui reste ouvert est listé dans l'index de [`JOURNAL.md`](JOURNAL.md) et dans `GAME-RULES.md` §6.3. Aucune question n'a été tranchée en silence.

## 8. Contrats internes (J1-A1)

Source : `packages/protocol/src/shared/` (types transverses) et `packages/protocol/src/internal/` (échanges entre services). Chaque message a un type, un schéma et un exemple exporté ; le code fait foi pour les champs, ce chapitre explique les règles du jeu entre services.

### 8.1 Canaux

| Nom (`@shivala/protocol`) | Nature | Producteur → consommateur | Contenu |
| --- | --- | --- | --- |
| `REDIS_STREAMS.engineEvents` | Flux durable | Moteur actif → service de mises (groupe `bets`) | `EngineEvent` |
| `REDIS_STREAMS.betsEvents` | Flux durable | Service de mises → moteur actif | `BetsEvent` |
| `REDIS_STREAMS.engineCommands` | Flux durable | Passerelles → moteur actif | `EngineCommand` |
| `REDIS_PUBSUB_CHANNELS.broadcast` | Pub/Sub | Moteur, mises → passerelles | `BroadcastEnvelope` : audience (tous, ou un joueur) et message serveur → client de J1-Y1, que la passerelle transmet tel quel |
| `REDIS_KEYS.roundSnapshot` | Clé | Moteur → passerelles | `PublicRoundSnapshot`, pour `state.sync` ; porte la marge et le multiplicateur maximal de la manche (D-039) et sa configuration publique `publicConfig` (D-046) |
| `REDIS_KEYS.gameConfig` | Clé | Mises → moteur | `GameConfigSnapshot` |
| `REDIS_KEYS.chainCursor` | Clé | Moteur → moteur (reprise, bascule) | `ChainCursor` |
| `BETS_INTERNAL_API` | HTTP interne | Passerelle → mises | Placer, annuler, état d'un joueur, dernières manches terminées |

### 8.2 Messages durables

| Type | Sens | Rôle | Effet chez le destinataire |
| --- | --- | --- | --- |
| `engine.round_opened` | Moteur → mises | Manche créée, mises ouvertes ; porte `seedHash`, l'indice de chaîne et **la configuration de la manche**, dont `houseEdgeBps` et `maxMultiplierCents`, les deux paramètres du tirage publiés aux joueurs (D-039) | Enregistre la manche avec ces deux paramètres ; accepte les demandes de mise |
| `bets.bet_placed` | Mises → moteur | Mise débitée, soumise au moteur (montant, cible automatique, seuil d'encaissement d'office) | Inscrit la mise si la manche est encore en `BETTING` |
| `engine.bet_registered` | Moteur → mises | La mise joue | `PENDING` → `ACTIVE`, puis `bet.accepted` au joueur |
| `engine.bet_refused` | Moteur → mises | Mise lue trop tard, ou pour une autre manche | `PENDING` → `CANCELLED`, annulation du débit |
| `bets.cancel_requested` | Mises → moteur | Le joueur annule | Retire la mise si la manche est encore en `BETTING` |
| `engine.bet_unregistered` | Moteur → mises | Annulation confirmée | `ACTIVE` → `CANCELLED`, annulation du débit |
| `engine.cancel_refused` | Moteur → mises | Annulation refusée (mises fermées, mise inconnue) | La mise reste `ACTIVE` ; refus au joueur |
| `engine.round_started` | Moteur → mises | Mises fermées, course lancée ; porte le nombre de mises inscrites | Refuse toute nouvelle demande ; règle les mises restées `PENDING` ; compare le nombre |
| `gateway.cashout_requested` | Passerelle → moteur | Demande d'encaissement d'un joueur authentifié | Décision du moteur, à l'heure de lecture |
| `engine.cashout_decided` | Moteur → mises | Encaissement décidé : mise, multiplicateur en centièmes, nature (`MANUAL`, `AUTO`, `MAX_PAYOUT`, `MAX_MULTIPLIER`) | `ACTIVE` → `CASHED`, gain calculé et enregistré, crédit |
| `engine.round_crashed` | Moteur → mises | Arrêt ; **révèle le point d'arrêt et la graine** | Mises encore `ACTIVE` → `LOST` ; archive la manche |
| `engine.round_voided` | Moteur → mises | Manche invalidée ; **révèle la graine** | Mises `PENDING` ou `ACTIVE` → `REFUNDED`, annulation des débits ; encaissements décidés conservés |
| `bets.round_closed` | Mises → moteur | Tous les résultats de la manche sont enregistrés (R-7) | Autorise `SETTLED` |
| `engine.round_settled` | Moteur → mises | Manche archivée | Marque la manche `SETTLED` |
| `bets.config_published` | Mises → moteur | Nouvelle configuration, ou redémarrage du service de mises | Appliquée à la prochaine manche créée |

Règles communes :

- **Objets stricts.** Un champ inconnu est refusé ; un champ sans valeur vaut `null`, il n'est jamais omis.
- **Secret du point d'arrêt.** Seuls `engine.round_crashed` et `engine.round_voided` portent le point d'arrêt et la graine. Aucun autre message n'a de champ capable de les porter ; un test parcourt les schémas pour le prouver (`secrecy.test.ts`).
- **Idempotence.** Chaque événement lié à une manche porte un `eventId` dérivé de son type, de la manche et, s'il y a lieu, de la mise (`deriveEventId`). Un événement déjà traité est acquitté et ignoré. `bets.config_published` est idempotent par `configVersion`.
- **Ordre.** L'ordre d'écriture dans un flux est garanti. Le service de mises est répliqué : soit un seul lecteur actif consomme le flux du moteur, soit il tolère le désordre en s'appuyant sur la table des transitions (un événement dont le statut de départ n'est pas encore atteint n'est pas acquitté et sera relu ; un événement visant une mise dans un statut définitif est acquitté et ignoré). Le choix est à faire par Mariam en J2-M4 et à consigner ici.
- **Heures.** Les champs `...AtMs` sont des heures murales, pour l'affichage et l'archive. Aucune décision ne s'appuie sur elles.

### 8.3 Fermeture des mises (D-035)

1. Le service de mises valide la demande, enregistre la mise `PENDING`, débite le portefeuille, puis écrit `bets.bet_placed`.
2. Le moteur répond à chaque `bets.bet_placed` par exactement un événement : `engine.bet_registered` s'il l'a lue alors que la manche était en `BETTING` sur son horloge, `engine.bet_refused` sinon.
3. À l'instant de fermeture, le moteur passe en `RUNNING` sans attendre personne et écrit `engine.round_started`.
4. Le service de mises ne répond `bet.accepted` qu'après `engine.bet_registered`. Toute mise encore `PENDING` quand il lit `engine.round_started` est refusée : il mène son débit à une issue connue (rejeu du même `txId`), puis l'annule si le débit a réussi ou si son issue reste inconnue.
5. Pendant les `betIntakeGuardMs` dernières millisecondes de `BETTING` (heure murale indicative `closesAtMs`), le service de mises n'engage plus de nouveau débit et répond `BETTING_CLOSED`. C'est un confort, pas une garantie : la garantie est le point 2.

L'annulation suit la même logique : `bets.cancel_requested`, puis `engine.bet_unregistered` ou `engine.cancel_refused` ; le débit n'est annulé qu'après confirmation du moteur.

### 8.4 Encaissement (D-013, D-036)

1. La passerelle authentifie le joueur, valide le message et écrit `gateway.cashout_requested` (joueur, mise, `requestId`).
2. Le moteur prend l'heure à la lecture, avant tout traitement asynchrone. Il vérifie que la mise est inscrite, active et appartient au joueur, et que l'heure précède l'instant d'arrêt.
3. Accepté : `engine.cashout_decided` (multiplicateur de l'heure de lecture, arrondi à l'inférieur au centième). Le service de mises calcule le gain — seul endroit du code où ce calcul existe —, l'enregistre, répond `bet.cashed` et crédite.
4. Refusé : le moteur envoie au joueur, par la diffusion, un refus portant un `CashoutRejectionCode`. Un refus `CASHOUT_TOO_LATE` n'est jamais émis avant que le moteur ait lui-même constaté l'arrêt de la manche.
5. Encaissements sans demande : cible automatique atteinte (`AUTO`, au multiplicateur exact demandé), gain maximal atteint (`MAX_PAYOUT`, au seuil `forcedCashoutCents` fourni par le service de mises), multiplicateur maximal atteint (`MAX_MULTIPLIER`). Le moteur ne manipule aucun montant d'argent autre que la mise et ces seuils.

### 8.5 Clôture et invalidation (D-025, D-037)

- **Clôture.** Après `engine.round_crashed`, le service de mises passe les mises restantes à `LOST`, s'assure que chaque gain a sa ligne `wallet_tx`, puis écrit `bets.round_closed`. Le moteur passe à `SETTLED` quand les 3 s de `CRASHED` sont écoulées **et** que cette clôture est reçue ; il écrit `engine.round_settled` et crée la manche suivante. Si le service de mises est indisponible, aucune manche ne s'ouvre : personne ne pourrait y miser.
- **Invalidation.** Depuis `BETTING` ou `RUNNING` seulement. Le moteur (le secours après une bascule, ou l'actif qui renonce) écrit `engine.round_voided` avec la graine. Les encaissements déjà décidés restent acquis ; les mises `PENDING` ou `ACTIVE` sont remboursées. La clôture suit le même chemin (`bets.round_closed`, puis `SETTLED` avec `voided`).
- **Panne après `CRASHED`.** Le résultat est acquis : pas d'invalidation. Le service de mises termine la clôture à partir de `engine.round_crashed`.

### 8.6 Configuration et position dans la chaîne (D-030)

- Le service de mises est le seul à lire `game_config`. Il publie un `GameConfigSnapshot` complet et versionné dans `REDIS_KEYS.gameConfig` et par `bets.config_published`.
- Le moteur lit la clé à son démarrage, suit les publications, et applique la version la plus haute à la prochaine manche qu'il crée. `engine.round_opened` porte la configuration de la manche ; c'est elle que le service de mises applique à cette manche.
- La configuration d'une manche est figée **avant** le tirage de son point d'arrêt : le moteur tire avec `config.houseEdgeBps` et `config.maxMultiplierCents`, puis publie ces deux valeurs dans `round.betting` et dans l'état public de la manche (D-039). Une version de configuration reçue après la création d'une manche ne la concerne pas.
- Le moteur écrit `REDIS_KEYS.chainCursor` avant de publier l'ouverture d'une manche. Au démarrage, il exige que le curseur soit supérieur ou égal à `chainWatermark` (plus haut `rounds.chain_index` connu de la base). En cas d'incohérence, il ne démarre pas. La procédure de reprise manuelle est à écrire dans `RUNBOOK.md` (J5-K1).

### 8.7 API interne passerelle → mises

Quatre routes `POST`, corps JSON, réseau interne : `placeBet`, `cancelBet`, `playerState`, `recentRounds` (`BETS_INTERNAL_API`). Un refus attendu est une réponse `200` avec `outcome: 'REJECTED'` et un code stable ; tout autre statut HTTP ou un délai dépassé signifie « issue inconnue » et se rejoue avec le même `requestId`. La passerelle fixe elle-même `playerId` à partir de la session authentifiée. L'authentification entre services internes (réseau, signature) est à fixer en J3-Y1 avec J3-M1.

`recentRounds` (D-047) rend au plus 50 manches dont l'arrêt ou l'invalidation est enregistré, la plus récente d'abord, chacune avec ses propres paramètres de tirage, sa graine et son point d'arrêt. C'est la seule route qui porte un point d'arrêt : le service de mises n'en connaît aucun avant `engine.round_crashed` ou `engine.round_voided`, donc elle ne peut rien révéler d'une manche en cours.

### 8.8 Des contrats internes aux messages client (D-045, D-053)

Les messages client ↔ serveur (`packages/protocol/src/client/`, `PROTOCOL.md`) portent les mêmes valeurs que les contrats internes, sous les noms de SPEC §5. Aucune conversion numérique n'existe entre les deux : seulement un renommage, fait par le composant qui construit le message.

| Message client | Construit par | À partir de | Chemin |
| --- | --- | --- | --- |
| `round.betting` | Moteur | Configuration de la manche (`houseEdgeBps`, `maxMultiplierCents`, `toPublicGameConfig`), `seedHash`, heure de fermeture | Diffusion, tous |
| `round.started`, `round.crashed`, `round.voided`, `sync.heartbeat` | Moteur | Son état | Diffusion, tous |
| `bet.cashout_rejected` | Moteur | Sa décision de refus | Diffusion, le joueur |
| `bet.accepted`, `bet.rejected` | Passerelle | Réponse HTTP de `placeBet` (`BetView`, solde, code) et `requestId` de la demande | Connexion du demandeur |
| `bet.cancelled`, `bet.cancel_rejected` | Passerelle | Réponse HTTP de `cancelBet` | Connexion du demandeur |
| `bet.cashed`, `feed.cashout` | Service de mises | `engine.cashout_decided` et le gain qu'il a calculé | Diffusion, le joueur ; tous |
| `feed.bet` | Service de mises | Mise devenue `ACTIVE` | Diffusion, tous |
| `state.sync` | Passerelle | `PublicRoundSnapshot` (Redis) et `playerState` | Connexion |
| `history.rounds` | Passerelle | `recentRounds` | Connexion, après `state.sync` |
| `error`, `session.replaced` | Passerelle | Elle-même | Connexion |

Tout message publié par la diffusion est validé contre `serverMessageSchema` par son émetteur ; la passerelle le transmet sans le modifier et n'applique aucune règle de jeu.

Point laissé ouvert, attribué : un joueur resté connecté n'est pas informé d'un changement de solde ou de statut qui survient sans demande de sa part (crédit abouti, remboursement d'une manche invalidée). Proposition attendue de Yao (J2-Y1), sans appel supplémentaire au portefeuille.
