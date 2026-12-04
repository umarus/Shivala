# Architecture

Auteur : Awa. Référence : [`SPEC.md`](SPEC.md) (fait foi). Ce document décrit qui fait quoi, qui appelle qui, et les choix structurants. Les contrats détaillés (champs, exemples) sont dans [`PROTOCOL.md`](PROTOCOL.md) (Yao, messages client ↔ serveur) et [`WALLET-API.md`](WALLET-API.md) (Mariam, contrat proposé au portefeuille Bet360) ; le calcul du tirage est dans [`FAIRNESS.md`](FAIRNESS.md) (Koffi), dont le §6 fait foi (D-040). Les contrats internes entre services sont décrits au §8 et définis dans `packages/protocol/src/internal/`.

État au 2026-12-02 (ouverture du jalon 3 ; décisions D-054 à D-094 intégrées). Depuis la clôture du jalon 2 : la reprise après une panne du moteur, le verrou et le secours sont livrés (§5.5) ; les contrats de la session entre passerelles (§8.10) et de l'authentification interne (§8.11) sont écrits, pas encore mis en œuvre. **Ce qui existe et tourne, piloté par des tests :** le moteur (machine à états, arbitrage des encaissements, adaptateurs Redis), le service de mises (placement, annulation, encaissements, gains, file des crédits, clôture, configuration, préavis), le connecteur et le portefeuille simulé, le schéma de base et ses rôles. Une manche complète se joue entre ces quatre composants sur PostgreSQL et Redis réels (§9). **Ce qui n'existe pas :** la passerelle, le client, les processus des services (points d'entrée, mesures), le processus du moteur autour du secours (§5.5), la mise en œuvre de l'authentification interne, le rapprochement. Là où ce document décrit un composant qui n'existe pas encore, il énonce une règle à respecter, pas du code.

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
| Mise | Unicité (`round_id`, `player_id`, `slot`) parmi les mises non `CANCELLED` (D-054), et `request_id` | Insertion refusée par la base |
| Portefeuille | `txId` | Le portefeuille renvoie la première réponse |
| Événements internes | Identifiant d'événement ; pour ceux du moteur, numéro d'ordre `seq` (D-058) | Consommation ignorée si déjà traitée |

**Ce que « même réponse » veut dire pour une mise (D-084).** La réponse à un rejeu est reconstruite depuis la base, jamais mémorisée à part : elle vaut dès qu'une mise est **enregistrée**. Un refus prononcé avant tout enregistrement (validation, emplacement pris, plafond, manche fermée ou encore inconnue) n'a rien débité et n'est pas mémorisé : le même `requestId` rejoué est réévalué, et peut être accepté. Ce que SPEC §1 protège — jamais un second mouvement d'argent — tient dans les deux cas.

Les `txId` sont dérivés de manière déterministe de la mise et du type de mouvement (`<betId>:debit`, `<betId>:credit`, `<betId>:rollback` — D-034, fonction `deriveTxId`), pour qu'une reprise après panne réutilise le même identifiant au lieu d'en créer un nouveau. Les identifiants d'événements internes sont dérivés de la même façon (`deriveEventId`).

### 5.4 Une mise n'existe que si elle est débitée et connue du moteur

Ordre imposé [SPEC §6] : débit réussi, puis acceptation. Une mise n'est `ACTIVE` que si le débit a réussi **et** que le moteur l'a prise en compte avant le début de la montée. Sinon : mise refusée, débit annulé (`rollback`). Le moteur a le dernier mot (D-035) ; le protocole de fermeture est décrit au §8.3.

### 5.5 Moteur actif et secours [SPEC §2, §8, §9]

**État réel au 2026-12-02 (J3-K1, relue par D-094).** Livrés : la **reprise** (un moteur qui démarre invalide la manche laissée en `BETTING` ou `RUNNING`, mène à `SETTLED` une manche laissée en `CRASHED` ou déjà invalidée, puis ouvre la suivante à l'indice de chaîne suivant), le **verrou** (`REDIS_KEYS.engineActiveLock`, vie de 3 s, renouvelé chaque seconde) et le **secours** (`createEngineCandidate`). Les essais du testeur sur un moteur réellement tué (`SIGKILL`) réussissent : mises remboursées, encaissement confirmé avant la panne conservé, manche archivée (EC-52, EC-53 ; clôture à confirmer par Seydou). Bascule mesurée par Koffi : 2,2 à 2,9 s. **Ne sont pas livrés :** le processus du moteur (J3-K2) ; le secours essayé sur deux processus réels, l'un tué ou figé ; l'alerte quand il n'y a plus de moteur actif. Réserves de la relecture : D-094 points 3 à 5.

**La règle de reprise** (D-086 point 3). Ce qui fait foi est ce qui a été **écrit** : la dernière transition du flux des événements, lue **après** la prise de l'époque, recoupée avec l'état public et le curseur de chaîne ; s'ils se contredisent, le moteur ne démarre pas. Résultat pas encore écrit : la manche est invalidée par le premier événement du nouveau moteur, qui révèle sa graine. Résultat écrit : la manche est seulement menée à son terme. Une décision d'encaissement écrite avant la panne reste acquise ; une décision restée en mémoire n'a jamais existé. La graine révélée ne vaut plus rien pour cette manche (plus aucun gain ne peut y être décidé, D-094 point 2) et ne dit rien de la suivante.

Un seul moteur actif, désigné par un verrou à durée limitée dans Redis ; le secours le reprend en moins de 10 s. Le secours ne connaît pas le point d'arrêt de la manche interrompue : il l'invalide (mises actives remboursées, encaissements confirmés acquis, graine révélée quand même), puis ouvre une nouvelle manche. L'état public de la manche en cours (identifiant, état, heures) est tenu dans Redis (`PublicRoundSnapshot`) ; le point d'arrêt et la graine n'y figurent qu'à partir de `CRASHED`. Une manche invalidée n'est pas un cinquième état : elle est archivée en `SETTLED` avec un marqueur (D-037), et inscrite au journal public des manches invalidées (D-056).

Chaque prise du verrou ouvre une **époque** (compteur Redis, D-059), dans le même geste atomique : le verrou dit qui peut essayer, l'époque dit qui peut écrire. Le verrou et l'époque ne sont écrits que par le compte Redis du moteur (D-091) : qui pourrait les écrire pourrait destituer le moteur et faire invalider la manche en cours. Toute écriture durable du moteur est conditionnée à son époque : un moteur qui a perdu le verrou ne peut plus écrire ni événement, ni curseur, ni état public. Ses événements portent l'époque et un numéro d'ordre continu (§8.9).

### 5.6 Configuration du jeu

Les paramètres de jeu (durées, marge, plafonds) vivent dans la table `game_config`, en ajout seul [SPEC §7]. Les variables d'environnement ne portent que l'infrastructure (`.env.example`). Un changement de paramètre ne s'applique qu'à une manche pas encore ouverte, jamais à une manche en cours. Valeurs par défaut : [`GAME-RULES.md`](GAME-RULES.md). Le moteur ne fait pas de SQL : le service de mises lui transmet la configuration (§8.6, D-030).

**Paramètres du tirage publiés [décision produit D-039].** La marge (`houseEdgeBps`, points de base entiers) et le multiplicateur maximal (`maxMultiplierCents`, centièmes entiers) d'une manche sont publiés dans `round.betting` avant l'ouverture des mises. Une seule source pour trois usages : la configuration de la manche, figée par le moteur à sa création (`engine.round_opened.config`). Le moteur **tire** le point d'arrêt avec ces deux valeurs, les **publie** telles quelles (diffusion `round.betting`, puis `PublicRoundSnapshot` pour `state.sync`), et le service de mises les **archive** avec la manche (`rounds`). Aucun composant ne relit `game_config` pour connaître les paramètres d'une manche déjà créée. Le calcul lui-même est fixé par `FAIRNESS.md` §6 (D-040, D-041).

**Préavis de 24 heures [décisions produit D-055 et D-063].** Un changement de l'une des **cinq clés liées** — `houseEdgeBps`, `maxMultiplierCents` et, depuis D-063, `maxPayoutPerBet`, `maxBet`, `maxRoundExposure` (`NOTICE_BOUND_GAME_CONFIG_KEYS`) — est annoncé publiquement à son insertion dans `game_config` et n'entre en vigueur que 24 heures plus tard au plus tôt, à la hausse comme à la baisse. Trois niveaux l'imposent : un déclencheur de la base (instant d'annonce pris par la base elle-même), le service de mises qui recontrôle chaque ligne avant de l'appliquer, et le contrat (`noticeBoundChangeSchema`). La durée est une constante du code (`DRAW_PARAMETER_NOTICE_MS`), pas une clé de configuration. Les joueurs consultent les valeurs en vigueur et les changements à venir (route `drawParameterSchedule`, §8.7). Conséquence : ces limites ne sont plus des leviers d'urgence ; en moins de 24 heures, l'exploitation ne peut que suspendre le jeu. Toute autre clé garde la règle de D-015 (prochaine manche).

**Préavis vérifiable manche par manche [D-071, D-072].** L'instant d'ouverture d'une manche, `openedAtMs`, est l'heure murale du moteur à l'instant où la manche entre en `BETTING` : un seul nombre, écrit par le moteur dans `engine.round_opened`, dans l'état public et dans `round.betting`, archivé tel quel par le service de mises (`rounds.opened_at`) et rendu par `recentRounds`. La règle publique est `mayRoundUseNoticeBoundChange` : une manche ne porte la valeur d'un changement que si son `openedAtMs` est supérieur ou égal à l'`effectiveAtMs` du changement. Le préavis se comptant à l'horloge de la base et `openedAtMs` à celle du moteur, le service de mises ne remet une nouvelle valeur liée au moteur que 5 secondes après son entrée en vigueur (`NOTICE_PUBLICATION_GUARD_MS`), et recoupe les cinq clés de chaque `engine.round_opened` avec `game_config` (alerte `DRAW_PARAMETER_NOTICE_VIOLATED`). Une clé a au plus quatre changements en attente (`NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY`, imposé par la base) : la route `drawParameterSchedule` les rend donc toujours tous. Une annonce ne compte que si elle a été validée dans les 5 secondes de son insertion, ce que le service lit dans l'horodatage de validation de PostgreSQL (§5.10). `maxRoundExposure` reste hors de `publicConfig` : un joueur ne pourrait pas vérifier qu'il est appliqué ; le contrôle de cette clé est interne (`rounds.config`).

**Configuration publique de la manche [D-046].** Le client a besoin de quatre valeurs configurables : `growthRatePerMs` pour animer la courbe, `minBet`, `maxBet` et `maxPayoutPerBet` pour borner la saisie. Elles suivent le même chemin que les paramètres du tirage : extraites de la configuration de la manche par `toPublicGameConfig`, publiées par le moteur dans `round.betting` et dans `PublicRoundSnapshot.publicConfig`, recopiées par la passerelle dans `state.sync`. Le client ne code en dur aucune de ces valeurs ; le service de mises ne se fie jamais à ce que le client a affiché. Le reste de la configuration (délais techniques, limite de demandes) ne sort pas des services ; `maxRoundExposure` n'est publié que par la route `drawParameterSchedule`, parce qu'il est soumis au préavis (D-063).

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
    sim --> engine
    sim --> protocol
    tests --> protocol
    tests --> fairness
    tests --> wallet
    tests --> bets
    tests --> engine
    bets -. essais seulement .-> engine
    bets -. essais seulement .-> fairness
```

Un service n'importe jamais le code d'un autre service, à une exception près : le contrat et le client du connecteur portefeuille. **Précision (D-088) :** la règle porte sur les fichiers de production. Un fichier `*.integration.test.ts` ou placé sous `testing/` peut importer un autre service pour l'essayer avec lui, en `devDependencies` (flèches en pointillé : `services/bets` lance le vrai moteur dans ses essais d'intégration). Les doublures et simulateurs d'un paquet sortent de son entrée principale (`@shivala/wallet-connector/simulated` existe ; `@shivala/engine/testing` reste à faire, J3-K2). `tests/` peut tout importer, **sauf `tools/simulation`**. Les paquets (`packages/*`) n'importent aucun service.

`tools/simulation` dépend de `tests/` (D-042) : l'oracle indépendant du tirage vit dans `tests/` et le simulateur s'en sert comme source de points d'arrêt, à côté de `@shivala/fairness`. Il n'en importe que ce que `@shivala/tests` exporte. L'interdiction inverse évite tout cycle.

Ordre de compilation (`workspaces` du `package.json` racine, une dépendance toujours avant ce qui l'importe) : `packages/protocol`, `packages/fairness`, `db`, `services/wallet-connector`, `services/bets`, `services/engine`, `services/gateway`, `apps/game-client`, `tests`, `tools/simulation`. Qui ajoute une dépendance entre espaces de travail vérifie cet ordre et met ce graphe à jour dans le même commit.

### 5.9 Frontière avec le portefeuille [D-048 à D-051]

Le contrat de `WALLET-API.md` est une proposition : le portefeuille réel peut différer, et l'écart s'absorbe dans le seul connecteur (D-011). Ces règles tiennent quelle que soit sa forme finale.

- **Trois issues, jamais deux.** Un appel est `OK`, `REFUSED` (réponse définitive du portefeuille) ou d'issue inconnue. Une issue inconnue n'est ni un succès ni un échec : on rejoue le même `txId`.
- **Un débit rejeté n'est pas un débit refusé (D-067).** Une requête de débit rejetée (`ERROR` : `400`, `401`, `409`) ne prouve pas que rien n'a été fait — `REPLAYED_REQUEST` dit même le contraire. Pour l'annulation elle se traite comme une issue inconnue : plus aucun débit pour la mise, annulation envoyée et rejouée (`ROLLBACK_DUTY_BY_DEBIT_OUTCOME`).
- **Un débit refusé est suivi d'une annulation de sûreté (D-076, D-081).** Un refus ne répète pas le `txId` de sa requête : croisé avec la réponse d'un autre débit, il se lit comme le refus d'un débit qui a été appliqué. Aucune annulation n'est **due** après un refus (`ROLLBACK_DUTY_BY_DEBIT_OUTCOME.REFUSED` reste `NEVER`), mais le service de mises en envoie une par précaution (`SAFETY_ROLLBACK_DEBIT_OUTCOMES`), inscrite dans la transaction qui passe la mise à `CANCELLED`. Elle rend sa mise au joueur ; elle ne détecte pas le croisement (rapprochement, J3-M2). Elle reste active jusqu'à la réponse à Q-25.
- **Un crédit refusé est un gain dû (D-062, D-066).** Il n'est plus rejoué ; le service client de Bet360 le verse sous 24 heures. Le service de mises lève aussitôt `CREDIT_REFUSED_PAYOUT_DUE`, tient l'état des gains à verser (`refusedCreditsReportSchema`) et lève `REFUSED_CREDIT_PAYOUT_OVERDUE` à l'échéance. Le jeu n'émet jamais de second crédit.
- **Tolérant à la lecture, strict à l'écriture (D-049).** Le jeu n'envoie que les champs du contrat ; il ignore un champ inconnu dans une réponse, mais exige tous ceux qu'il lit. Une réponse `200` illisible sur un appel d'argent lève une alerte tout de suite : aucun rejeu ne la guérira.
- **Les codes du portefeuille ne sortent pas (D-050).** Le service de mises et la passerelle les traduisent en `ErrorCode` ; ce qui n'a pas d'équivalent est une anomalie interne (`INTERNAL_ERROR` pour le joueur, alerte pour nous).
- **Un débit annulé ne doit plus pouvoir être appliqué (D-051).** Le portefeuille simulé le garantit par défaut et sait simuler le contraire ; pour le portefeuille réel, c'est une exigence à obtenir (question P-3, contrat transmis le 2026-11-28), faute de quoi seul le rapprochement révèle un débit tardif.
- **En attendant la réponse (D-057).** Le service de mises ne lance plus aucun débit après la fermeture (W-1), n'envoie l'annulation qu'une fois toute tentative de débit terminée de son côté (W-2), refuse la mise au joueur sans rien promettre de plus que l'annulation (W-3), rejoue l'annulation jusqu'à une réponse définitive (W-4), trace chaque cas et lève `DEBIT_CANCELLED_UNRESOLVED` dès le premier (W-5), et ne répare jamais seul (W-6). **Dépend de la réponse à P-3 :** le caractère définitif de ce dispositif, ou un changement de contrat (débit à échéance, lecture de l'état d'un `txId`), ou une décision produit avant la mise en ligne.

### 5.10 Base de données : rôles et réglages du serveur [D-072, D-075]

Les garde-fous de la base (immuabilité, transitions, plafond par manche, préavis, ordre des événements) sont des contraintes et des déclencheurs. Ils ne valent que si celui qui écrit ne peut pas les retirer.

| Rôle | Qui s'en sert | Droits (livrés par la migration `0010`, D-085) |
| --- | --- | --- |
| `shivala_owner` | La commande de migration, et elle seule | Propriétaire des objets |
| `shivala_bets` | Le service de mises | Lecture et insertion sur les tables qu'il écrit ; mise à jour **des seules colonnes qui évoluent** (état et issue d'une manche, statut et gain d'une mise, statut et essais d'un mouvement) ; ajout seul sur la mémoire des événements, les conflits et `audit_log` ; verrou de la ligne du curseur ; ni suppression, ni vidage, ni droit sur les déclencheurs, ni création d'objet |
| `shivala_config` | L'insertion contrôlée de la configuration et l'inscription d'un versement (D-033, D-066) | Lecture et insertion sur `game_config`, `audit_log` et la table des versements ; lecture des verdicts du préavis, qu'il ne peut pas écrire |
| `shivala_readonly` | Rapprochement, états | Lecture |

Aucun n'est super-utilisateur. Les fonctions de déclencheur qui écrivent dans une table fermée au service (`round_exposure`, historiques, curseur des événements) s'exécutent avec les droits de leur propriétaire. Les rôles de groupe et leurs droits viennent d'une migration, sans mot de passe ; les comptes de connexion sont créés au déploiement. Hors développement, le service de mises refuse de démarrer s'il est propriétaire des tables ou super-utilisateur, ou si le serveur n'a pas `track_commit_timestamp = on` (nécessaire au recontrôle du préavis, D-072). Les deux infrastructures de développement activent ce réglage. Le moteur et la passerelle n'ont aucun compte en base. « Développement » veut dire `NODE_ENV` valant `development` ou `test` ; tout autre environnement, recette comprise, est strict.

**Prouvé, et par qui.** Par les essais de Mariam, sous un vrai compte membre de `shivala_bets` : toute la suite d'intégration du service passe, et désactiver un déclencheur, supprimer, vider, modifier un montant ou créer un objet sont refusés par les droits. Le banc du testeur se connecte encore en super-utilisateur : sa vérification indépendante est en J3-S1. Les rôles de groupe existent une fois par serveur PostgreSQL : un serveur par environnement.

**Préavis (D-072, D-085).** Le verdict du recontrôle (préavis de 24 heures, validation dans les 5 secondes) est rendu une fois par changement et inscrit dans `game_config_notice_verdicts`, en ajout seul ; il survit à la purge des horodatages de validation par PostgreSQL. Un changement jamais lu par un service avant cette purge est écarté et doit être réannoncé. La base refuse un cinquième changement en attente par clé.

La transaction qui insère une mise prend le verrou du compteur d'exposition de sa manche (D-061, D-070) : elle ne contient jamais d'appel au portefeuille ni d'attente.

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
| `REDIS_KEYS.engineEpoch` | Clé (compteur) | Moteur → moteur | Époque du moteur actif (D-059) |
| `REDIS_KEYS.engineEventCursor` | Clé | Moteur → moteur (reprise, bascule) | `EngineEventCursor` : époque et numéro du dernier événement écrit (D-058) |
| `REDIS_KEYS.engineActiveLock` | Clé à durée de vie limitée | Moteur → moteurs (actif, secours) | Identifiant opaque du processus qui tient le rôle de moteur actif (D-091) |
| `REDIS_PUBSUB_CHANNELS.sessions` | Pub/Sub | Passerelles → passerelles | `GatewaySessionSignal` : « ce joueur s'est connecté ici » (D-092, §8.10) |
| `REDIS_KEYS.sessionGeneration` | Clé (compteur) | Passerelles → passerelles | Numéro d'ordre de la dernière connexion acceptée (D-092) |
| `sessionOwnerKey(playerId)` | Clé par joueur, à durée de vie limitée | Passerelles → passerelles | `SessionHolder` : la connexion qui est la session du joueur (D-092) |
| `BETS_INTERNAL_API` | HTTP interne | Passerelle → mises | Placer, annuler, état d'un joueur, dernières manches terminées, journal des manches invalidées (D-056), valeurs en vigueur et changements annoncés des cinq clés soumises au préavis (D-055, D-063) |

**Forme d'une entrée de flux (D-078).** Une entrée de l'un des trois flux porte **un seul champ, `payload`** (`STREAM_PAYLOAD_FIELD`), dont la valeur est le message en JSON, dans les deux sens. Une entrée sans ce champ, non JSON ou non conforme au schéma de son flux n'est pas un message : elle est journalisée (noms de champs seulement), acquittée, écartée, et signalée (`STREAM_ENTRY_REJECTED`, D-080).

**Groupes de consommateurs (D-078, `STREAM_CONSUMER_GROUPS`).** `engine-events` : groupe `bets`, toutes les répliques du service de mises, chacune sous son nom ; l'accusé de réception ne décide de rien, le curseur en base seul. `bets-events` et `engine-commands` : groupe `engine`, un seul nom de consommateur (`active-engine`) quelle que soit l'époque, pour que le moteur qui reprend relise ce que son prédécesseur n'a pas acquitté. Un groupe se crée à partir de la première entrée, de façon idempotente, par le premier arrivé (le moteur à sa prise d'époque ; le service de mises avant de lire ou de reprendre).

**Troncature (D-079).** Aucun flux n'est tronqué aujourd'hui, et aucune écriture ne porte de limite de longueur. La règle (entrées acquittées, plus vieilles que la durée de garde, et pour `engine-events` déjà appliquées en base ; opération d'exploitation tracée) est à livrer avant la mise en ligne (J5).

**Droits Redis (D-060, D-091).** Un compte par service ; le tableau de D-091 dit qui lit et qui écrit chaque nom. En bref : le moteur seul écrit ses quatre clés, son verrou et `engine-events` ; le service de mises seul écrit `bets-events` et la configuration ; les passerelles seules écrivent `engine-commands` et les noms de session. Le fichier de droits est à livrer en J3-A1 ; aujourd'hui rien n'est cloisonné.

**Ce qui est commun à tout le serveur Redis.** La diffusion Pub/Sub ne connaît pas les bases logiques : deux environnements ne partagent pas un serveur, et deux essais non plus sans précaution (`CONVENTIONS.md` §8).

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
- **Idempotence.** Chaque événement lié à une manche porte un `eventId` dérivé de son type, de la manche et, s'il y a lieu, de la mise (`deriveEventId`). Un événement déjà traité est acquitté et ignoré ; pour un événement du moteur, « déjà traité » se prouve : même `eventId` et même époque que l'enregistrement gardé pour sa position (D-065, §8.9). `bets.config_published` est idempotent par `configVersion`.
- **Ordre et auteur (D-058, D-059).** Chaque événement du moteur porte `engineEpoch` (époque du moteur qui l'a écrit) et `seq` (sa position dans le flux, continue depuis 1). Le service de mises applique les événements **dans l'ordre de `seq` et dans aucun autre**, quel que soit l'ordre dans lequel ils lui parviennent. La règle complète, ses invariants et la table des effets sont au §8.9. L'ancienne règle de « tolérance au désordre » appuyée sur le statut des mises est **supprimée** : elle perdait un gain (EC-22).
- **Flux des mises vers le moteur.** Un seul lecteur, le moteur actif, qui lit dans l'ordre du flux. Pour une même mise, `bets.cancel_requested` n'est écrit qu'après que la mise est devenue `ACTIVE`, donc après `bets.bet_placed`. `bets.bet_placed` peut être écrit plusieurs fois pour une mise (reprise, D-064) : le moteur n'y répond qu'une fois.
- **Heures.** Les champs `...AtMs` sont des heures murales, pour l'affichage et l'archive. Aucune décision ne s'appuie sur elles.

### 8.3 Fermeture des mises (D-035)

1. Le service de mises valide la demande, enregistre la mise `PENDING`, débite le portefeuille, puis **soumet** la mise au moteur en deux écritures, dans cet ordre (D-064) : il la **marque « soumise » en base** (S-1), puis écrit `bets.bet_placed` dans le flux (S-2).
2. Le moteur répond à chaque `bets.bet_placed` par exactement un événement : `engine.bet_registered` s'il l'a lue alors que la manche était en `BETTING` sur son horloge, `engine.bet_refused` sinon.
3. À l'instant de fermeture, le moteur passe en `RUNNING` sans attendre personne et écrit `engine.round_started`.
4. Le service de mises ne répond `bet.accepted` qu'après `engine.bet_registered`. Quand il **applique** `engine.round_started` (à son tour dans l'ordre, §8.9) : une mise encore `PENDING` qu'il n'a **pas soumise** au moteur est refusée — il ne lance plus aucun débit pour elle, attend la fin de la tentative en cours, puis annule si le débit a réussi ou si son issue reste inconnue (D-057, W-1 à W-5) ; une mise `PENDING` **déjà soumise** attend la réponse du moteur, qui est `engine.bet_refused` si elle n'a pas été inscrite avant le départ.
5. Pendant les `betIntakeGuardMs` dernières millisecondes de `BETTING` (heure murale indicative `closesAtMs`), le service de mises n'engage plus de nouveau débit et répond `BETTING_CLOSED`. C'est un confort, pas une garantie : la garantie est le point 2.

L'annulation suit la même logique : `bets.cancel_requested`, puis `engine.bet_unregistered` ou `engine.cancel_refused` ; le débit n'est annulé qu'après confirmation du moteur. Une mise `CANCELLED`, quelle qu'en soit la cause, libère son emplacement : le joueur peut remiser dans la même manche tant que les mises sont ouvertes (D-054). Le moteur n'impose aucune unicité par joueur et emplacement ; c'est la base qui la tient, parmi les mises non `CANCELLED`.

**Les deux écritures d'une soumission (D-064).** Aucune transaction ne réunit la base et Redis ; l'ordre et la reprise sont donc fixés.

| N° | Règle |
| --- | --- |
| S-1 | La marque « soumise » est posée dans une transaction de base, sous le verrou qui sérialise aussi l'application de `engine.round_started` et de `engine.round_voided` ; elle est refusée si l'un des deux est déjà appliqué pour la manche, ou si le débit n'a pas réussi |
| S-2 | `bets.bet_placed` n'est écrit qu'après validation de cette transaction, sans verrou ; son `eventId` dérive de la mise |
| S-3 | Après le départ ou l'invalidation, plus aucune mise n'est **marquée** ; l'événement d'une mise déjà marquée peut encore être écrit, et le moteur la refuse (`engine.bet_refused`) |
| S-4 | Une mise marquée et sans réponse appliquée **doit** son événement (`owesBetPlacedEvent`) : le service le réécrit à son démarrage, puis toutes les `resubmitAfterMs`, une fois appliqués tous les événements du moteur qu'il peut lire |
| S-5 | Le moteur donne une seule réponse par mise ; un `bets.bet_placed` répété est acquitté sans seconde réponse |
| S-6 | `engine.bet_registered` sur une mise non marquée reste une anomalie (O-8) : le service ne la fait pas jouer de lui-même |
| S-7 | Une mise soumise sans réponse au-delà d'un seuil lève `BET_SUBMISSION_UNANSWERED` : sa manche ne peut pas se clore |

Un arrêt du service entre S-1 et S-2 laisse une mise marquée que le moteur n'a jamais vue : au redémarrage l'événement est écrit ; la mise joue si les mises sont encore ouvertes, sinon elle est refusée par le moteur, annulée et remboursée. L'ordre inverse est interdit : il laisserait le moteur faire jouer une mise que le départ rembourse (EC-44).

Le plafond par manche est arbitré par la base seule (D-061) : un compteur d'exposition augmenté par une mise à jour conditionnelle dans la transaction qui enregistre la mise.

### 8.4 Encaissement (D-013, D-036)

1. La passerelle authentifie le joueur, valide le message et écrit `gateway.cashout_requested` (joueur, mise, `requestId`).
2. Le moteur prend l'heure à la lecture, avant tout traitement asynchrone. Il vérifie que la mise est inscrite, active et appartient au joueur, et que l'heure précède l'instant d'arrêt.
3. Accepté : `engine.cashout_decided` (multiplicateur de l'heure de lecture, arrondi à l'inférieur au centième). Le service de mises **recoupe** la décision avec ce qu'il sait (propriétaire de la mise, multiplicateur maximal de la manche, cible d'un `AUTO`, seuil d'un `MAX_PAYOUT` : D-060), puis calcule le gain — seul endroit du code où ce calcul existe —, l'enregistre, répond `bet.cashed` et crédite. Une décision qui échoue au recoupement ne déplace pas d'argent : elle est gardée comme gain en litige et lève `ENGINE_DECISION_REJECTED`.
4. Refusé : le moteur envoie au joueur, par la diffusion, un refus portant un `CashoutRejectionCode`. Un refus `CASHOUT_TOO_LATE` n'est jamais émis avant que le moteur ait lui-même constaté l'arrêt de la manche.
5. Encaissements sans demande : cible automatique atteinte (`AUTO`, au multiplicateur exact demandé), gain maximal atteint (`MAX_PAYOUT`, au seuil `forcedCashoutCents` fourni par le service de mises), multiplicateur maximal atteint (`MAX_MULTIPLIER`). Le moteur ne manipule aucun montant d'argent autre que la mise et ces seuils. Exception consignée à SPEC §3 (D-062) : les décisions `MAX_MULTIPLIER` précèdent `engine.round_crashed` dans le flux ; le service de mises apprend donc que la manche s'arrête au maximum à l'instant où elle s'y arrête, sans avance exploitable.

### 8.5 Clôture et invalidation (D-025, D-037)

- **Clôture.** Après `engine.round_crashed`, le service de mises passe les mises restantes à `LOST`, s'assure que chaque gain a sa ligne `wallet_tx`, puis écrit `bets.round_closed`. Le moteur passe à `SETTLED` quand les 3 s de `CRASHED` sont écoulées **et** que cette clôture est reçue ; il écrit `engine.round_settled` et crée la manche suivante. Si le service de mises est indisponible, aucune manche ne s'ouvre : personne ne pourrait y miser.
- **Invalidation.** Depuis `BETTING` ou `RUNNING` seulement. Le moteur (le secours après une bascule, ou l'actif qui renonce) écrit `engine.round_voided` avec la graine. Les encaissements déjà décidés restent acquis ; les mises `PENDING` ou `ACTIVE` sont remboursées. La clôture suit le même chemin (`bets.round_closed`, puis `SETTLED` avec `voided`). **État public (D-074) :** dès l'invalidation, le moteur écrit la variante `SETTLED` avec `voided: true`, sans attendre `bets.round_closed` ; `settledAtMs` y est l'instant de l'invalidation, puis l'instant réel quand l'état est réécrit à `engine.round_settled`. Cet état dit que la manche est finie pour les joueurs, pas que les remboursements sont enregistrés. Chaque invalidation enregistrée entre au **journal public des manches invalidées** (manche, motif, état, graine révélée : D-056), lève l'alerte `ROUND_VOIDED` et laisse une ligne `audit_log`. Aucune commande ne permet d'invalider une manche : seuls les deux motifs du moteur existent.
- **Panne après `CRASHED`.** Le résultat est acquis : pas d'invalidation. Le service de mises termine la clôture à partir de `engine.round_crashed`.

### 8.6 Configuration et position dans la chaîne (D-030)

- Le service de mises est le seul à lire `game_config`. Il publie un `GameConfigSnapshot` complet et versionné dans `REDIS_KEYS.gameConfig` et par `bets.config_published`.
- Le moteur lit la clé à son démarrage, suit les publications, et applique la version la plus haute à la prochaine manche qu'il crée. `engine.round_opened` porte la configuration de la manche ; c'est elle que le service de mises applique à cette manche.
- La configuration d'une manche est figée **avant** le tirage de son point d'arrêt : le moteur tire avec `config.houseEdgeBps` et `config.maxMultiplierCents`, puis publie ces deux valeurs dans `round.betting` et dans l'état public de la manche (D-039). Une version de configuration reçue après la création d'une manche ne la concerne pas.
- Le moteur écrit `REDIS_KEYS.chainCursor` avant de publier l'ouverture d'une manche. Au démarrage, il exige que le curseur soit supérieur ou égal à `chainWatermark` (plus haut `rounds.chain_index` connu de la base). En cas d'incohérence, il ne démarre pas. La procédure de reprise manuelle est à écrire dans `RUNBOOK.md` (J5-K1).

### 8.7 API interne passerelle → mises

Six routes `POST`, corps JSON, réseau interne : `placeBet`, `cancelBet`, `playerState`, `recentRounds`, `voidedRounds`, `drawParameterSchedule` (`BETS_INTERNAL_API`). Un refus attendu est une réponse `200` avec `outcome: 'REJECTED'` et un code stable ; tout autre statut HTTP ou un délai dépassé signifie « issue inconnue » et se rejoue avec le même `requestId`. La passerelle fixe elle-même `playerId` à partir de la session authentifiée. L'authentification entre services internes est exigée avant la mise en ligne (D-060) : un compte Redis par service avec des droits limités à ses canaux (J3-A1), et chaque appel HTTP interne authentifié (J3-Y1, J3-M1).

`playerState` ne rend que les mises qui occupent un emplacement (jamais une mise `CANCELLED`, D-054), dans **les deux manches les plus récentes que le service de mises a enregistrées**, quel que soit leur état (D-062 précisée par D-068), au plus une par manche et par emplacement. La liste est rendue **manche la plus récente d'abord**, puis par emplacement (D-077) : une mise ne porte pas d'indice de chaîne, c'est cet ordre qui dit laquelle des deux manches est la plus récente. La passerelle les répartit : `bets` pour la manche de l'état public, `previousRoundBets` pour **la première manche de la liste qui n'est pas celle de l'état public** ; le schéma refuse deux manches entrelacées. `cancelBet` n'a pas de `requestId` : la mise est la clé ; une annulation réussie répond `ACCEPTED` à chaque rejeu (D-062). **`playerState` ne lit jamais le portefeuille (D-073)** : son `balance` est le dernier solde qu'une réponse du portefeuille a donné au service pour ce joueur, ou `null` ; la passerelle peut lire le solde elle-même une fois par connexion, jamais pour `state.request`.

`recentRounds` (D-047) rend au plus 50 manches dont l'arrêt ou l'invalidation est enregistré, la plus récente d'abord, chacune avec ses propres paramètres de tirage, sa graine, son point d'arrêt, son rang dans la chaîne (`chainIndex`) et son instant d'ouverture (`openedAtMs`) ; une page ne liste pas deux fois une manche et suit l'ordre strictement décroissant de `chainIndex` (D-071). Avec `voidedRounds`, c'est la seule route qui porte un point d'arrêt : le service de mises n'en connaît aucun avant `engine.round_crashed` ou `engine.round_voided`, donc elles ne peuvent rien révéler d'une manche en cours. L'identifiant de la manche en cours n'y figure jamais (EC-25).

`voidedRounds` (D-056) rend le journal public des manches invalidées, par pages de 50 au plus, de la plus récente à la plus ancienne (`beforeChainIndex`), avec le total des manches enregistrées et des manches invalidées. `drawParameterSchedule` (D-055, D-063) rend les deux paramètres du tirage en vigueur (`current`), les trois limites soumises au préavis en vigueur (`currentLimits` : `maxPayoutPerBet`, `maxBet`, `maxRoundExposure`) et les changements annoncés des cinq clés, chacun avec son instant d'annonce et son instant d'entrée en vigueur. Depuis D-071, la réponse contient **tous** les changements en attente (vingt au plus, la base n'en admet pas davantage), puis le dernier changement en vigueur de chaque clé, puis les autres jusqu'à cinquante ; le schéma refuse une annonce postérieure à `asOfMs`, deux changements d'une clé au même instant, une valeur en vigueur qui contredit le dernier changement listé et, depuis D-077, des limites en vigueur incohérentes (`maxBet` au-dessus de `maxPayoutPerBet`). Pas de curseur, pas de route pour les changements anciens.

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
| `state.sync` en réponse à `state.request` (version 4) | Passerelle | Les mêmes sources, `playerState` lu d'abord ; aucun appel au portefeuille (D-073) | Connexion du demandeur |
| `balance.updated` (version 4) | Service de mises, à la réponse `OK` du portefeuille à un `credit` ou à un `rollback` | Solde de cette réponse ; mise telle qu'enregistrée | Diffusion, le joueur |
| `parameters.announced` (version 4) | Service de mises, après validation de l'insertion dans `game_config` | La ligne insérée | Diffusion, tous |
| `parameters.schedule` (version 4) | Passerelle | `drawParameterSchedule`, réparti en « à venir » et « en vigueur » d'après `asOfMs` | Connexion du demandeur |
| `voided.rounds` (version 4) | Passerelle | `voidedRounds` ; manche en cours lue dans l'état public | Connexion du demandeur |
| `error`, `session.replaced` | Passerelle | Elle-même | Connexion |

Tout message publié par la diffusion est validé contre `serverMessageSchema` par son émetteur ; la passerelle le transmet sans le modifier et n'applique aucune règle de jeu.

Les versions 4 et 5 du protocole sont validées (D-071, D-077 ; la version 5 ajoute `currentLimits` à `parameters.schedule`) : un joueur resté connecté apprend un crédit ou un remboursement abouti par `balance.updated`, et son résultat personnel par `state.request`, sans appel supplémentaire au portefeuille. `round.betting` et `round.voided` portent `openedAtMs` et `reason`. `parameters.announced` n'est émis qu'après la validation de l'insertion (D-072). Reste à venir, version 6 (J2-Y2) : `chainIndex` et `openedAtMs` dans `history.rounds`. La passerelle peut garder quelques secondes les réponses de `drawParameterSchedule` et de `voidedRounds`, qui sont les mêmes pour tous (J3-Y2).

### 8.9 Ordre d'application des événements du moteur (D-058, D-059)

Remplace la règle de tolérance au désordre. Code de référence : `packages/protocol/src/internal/event-order.ts` (`resolveEngineEvent`, qui s'appuie sur `classifyEngineEvent`, et `ENGINE_EVENT_BET_EFFECTS`) ; preuve de la règle : `event-order.test.ts` et `event-resolution.test.ts` du même dossier.

**Ce que le moteur écrit.** Chaque événement de `engine-events` porte `engineEpoch` et `seq`. `seq` vaut 1 pour le premier événement jamais écrit, puis augmente de 1 sans trou, d'une manche à l'autre et d'une époque à l'autre. L'écriture d'un événement est une opération atomique qui vérifie l'époque du moteur (`REDIS_KEYS.engineEpoch`), vérifie que le curseur (`REDIS_KEYS.engineEventCursor`) est à `seq − 1`, ajoute l'événement au flux et avance le curseur. Si la clé du curseur manque alors que des manches sont déjà enregistrées, le moteur ne démarre pas (même règle que le curseur de chaîne, §8.6 ; reprise manuelle : `RUNBOOK.md`).

**Ce que le service de mises garde (D-065).** Un curseur en base : époque et `seq` du dernier événement appliqué ; il n'avance que dans la transaction qui applique l'événement. Et, écrit dans la même transaction, **un enregistrement par position appliquée** : `seq`, époque, `eventId` (`appliedEngineEventSchema`). **Toutes les positions sont gardées ; aucune n'est purgée dans cette version.** L'`eventId` n'y est **pas** unique (D-074) : le moteur peut répondre deux fois par un refus à une entrée qui vise une autre manche que la sienne, avec le même `eventId` à deux positions ; l'ordre est celui de `seq`, et la table des effets classe la seconde réponse sans effet.

**Classement d'un événement reçu** (`resolveEngineEvent(curseur, événement, enregistrement de sa position)`). `classifyEngineEvent(curseur, événement)` n'en est que la première étape, la règle de position : à une position déjà appliquée elle ne sait pas distinguer une relivraison d'un autre événement, et **un service n'acquitte jamais sur sa seule réponse** (EC-43).

| Cas | Condition | Ce que fait le service | Acquitté ? |
| --- | --- | --- | --- |
| `APPLY` | `seq` = curseur + 1 et époque ≥ celle du curseur | Applique l'événement et avance le curseur, dans une seule transaction, sous le verrou du curseur | Oui, après validation de la transaction |
| `DUPLICATE` | `seq` ≤ curseur, **même `eventId` et même époque** que l'enregistrement de cette position | Rien | Oui |
| `EARLY` | `seq` > curseur + 1 | Rien ; l'événement est relu plus tard. Au-delà d'un seuil : alerte `ENGINE_EVENT_GAP`, et le traitement reste arrêté à cet endroit | **Non** |
| `STALE` | `seq` > curseur et époque < celle du curseur | Rien ; alerte `STALE_ENGINE_EPOCH` | Oui |
| `CONFLICT` | `seq` ≤ curseur et l'événement n'est pas celui de l'enregistrement : époque supérieure ou inférieure, autre `eventId`, ou **aucun enregistrement** pour la position | Rien n'est appliqué ; l'événement est conservé en entier ; alerte `ENGINE_SEQUENCE_CONFLICT` (une fois par événement) ; une personne décide. Les positions suivantes continuent d'être appliquées | Non |

**Invariants** (numérotés pour les tests de J2-S1 ; énoncé complet : D-058).

| N° | Invariant |
| --- | --- |
| O-1 | Chaque événement du moteur est appliqué exactement une fois, dans l'ordre croissant de `seq` |
| O-2 | L'effet et l'avancée du curseur sont dans la même transaction, sous un verrou commun aux répliques |
| O-3 | Un événement en avance n'a aucun effet et n'est pas acquitté |
| O-4 | Aucun événement n'est ignoré à cause du statut d'une mise : seuls un doublon et un événement d'époque destituée le sont |
| O-5 | Une mise ne devient ni `LOST` ni `REFUNDED` tant qu'un événement de `seq` inférieur n'est pas appliqué : aucun gain décidé n'est perdu |
| O-6 | `engine.round_started` ne refuse que les mises jamais soumises au moteur : aucune mise que le moteur fait jouer n'est remboursée |
| O-7 | Après application de `engine.round_started` ou `engine.round_voided`, aucune mise de la manche n'est plus **marquée « soumise »** ; marquer une mise et appliquer ces événements se font sous le même verrou. L'événement `bets.bet_placed` d'une mise déjà marquée peut encore être écrit ou réécrit (D-064, §8.3) |
| O-8 | L'effet sur une mise est celui de la table ci-dessous ; une anomalie ne perd rien (événement conservé, alerte, gain gardé en litige) |
| O-9 | Un événement manquant n'est jamais sauté |

**Table des effets** (`ENGINE_EVENT_BET_EFFECTS`). Lignes : événement appliqué à son tour. Colonnes : état de la mise à cet instant ; `PENDING` est scindé selon que la mise porte la marque « soumise » en base ou non (D-064 : la marque précède l'écriture de `bets.bet_placed`). → *statut* : transition de `BET_STATUS_TRANSITIONS`, avec son mouvement de portefeuille. « — » : rien à faire, cas attendu. « ⚠ » : anomalie (O-8).

| Événement | `PENDING` non soumise | `PENDING` soumise | `ACTIVE` | `CASHED` | `LOST` | `CANCELLED` | `REFUNDED` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `engine.bet_registered` (la mise) | ⚠ | → `ACTIVE` | ⚠ | ⚠ | ⚠ | ⚠ | ⚠ |
| `engine.bet_refused` (la mise) | ⚠ | → `CANCELLED`, annulation | ⚠ | ⚠ | ⚠ | ⚠ | — (manche invalidée avant la réponse) |
| `engine.bet_unregistered` (la mise) | ⚠ | ⚠ | → `CANCELLED`, annulation | ⚠ | ⚠ | ⚠ | ⚠ |
| `engine.cancel_refused` (la mise) | ⚠ | ⚠ | — | — | — | — | — |
| `engine.cashout_decided` (la mise) | ⚠ | ⚠ | → `CASHED`, crédit | ⚠ | ⚠ | ⚠ | ⚠ |
| `engine.round_started` (toutes) | → `CANCELLED`, annulation si le débit a réussi ou reste sans issue | — (attend la réponse du moteur) | — | ⚠ | ⚠ | — | ⚠ |
| `engine.round_crashed` (toutes) | ⚠ | — (`engine.bet_refused` suit) | → `LOST` | — | ⚠ | — | ⚠ |
| `engine.round_voided` (toutes) | → `REFUNDED`, annulation | → `REFUNDED`, annulation | → `REFUNDED`, annulation | — (acquis) | ⚠ | — | ⚠ |

`engine.round_opened` et `engine.round_settled` ne changent aucune mise. Le service de mises n'écrit `bets.round_closed` que lorsqu'aucune mise de la manche n'est plus `PENDING`.

**Lecture du flux (choix de J2-M4, accepté par D-078).** Toutes les répliques du service de mises sont consommatrices du même groupe `bets`, chacune sous son nom. L'accusé de réception ne décide de rien : seul le curseur en base dit ce qui est appliqué. Un événement en avance ou en conflit n'est jamais acquitté et est relu à chaque tour ; les entrées d'une réplique muette sont reprises par `XAUTOCLAIM` après `engineEventClaimIdleMs`.

**Seuils (D-082).** Valeurs de départ, **aucune n'est mesurée** sous charge ni contre un portefeuille réel ; J5-S4 les confronte aux délais réels.

| Réglage du service de mises | Valeur | Sert à |
| --- | --- | --- |
| `resubmitAfterMs` | 2 000 ms | Réécrire `bets.bet_placed` d'une mise marquée sans réponse (D-064, S-4) ; compté depuis la marque tant que l'événement n'a jamais été écrit, puis depuis le dernier envoi |
| `submissionUnansweredAlertMs` | 30 000 ms | Alerte `BET_SUBMISSION_UNANSWERED` (S-7) |
| `engineEventGapAlertMs` | 5 000 ms | Alerte `ENGINE_EVENT_GAP` |
| `engineEventClaimIdleMs` | 5 000 ms | Reprise des entrées d'une réplique muette |
| `roundClosedResendAfterMs` | 1 000 ms | Réécrire `bets.round_closed` jusqu'à `engine.round_settled` |
| `creditRetryInitialMs` à `creditRetryMaxMs` | 200 ms à 30 s | Rejeu d'un crédit ou d'une annulation, même `txId` |
| `creditAlertAfterMs` | Valeur de `game_config` de la manche | Alerte `CREDIT_PENDING_TOO_LONG` : une seule source |
| `unknownRoundWaitMs` | 400 ms | Attente d'une mise visant une manche encore inconnue (EC-54, D-083) |

**Ouverture d'une manche (EC-54, D-083).** Le moteur annonce une manche aux joueurs dans la même écriture que `engine.round_opened` ; le service de mises ne la connaît qu'après avoir lu l'événement. Une mise arrivée entre les deux applique d'abord les événements lisibles, puis attend au plus `unknownRoundWaitMs` ; rien n'est enregistré ni débité pendant l'attente. C'est le seul mécanisme : la passerelle ne rejoue pas.

**Alertes sans code au contrat (D-080).** `WALLET_DEBIT_ANOMALY` et `GAME_CONFIG_NOT_PUBLISHED` sont levées par le service de mises sous ces noms (`BETS_LOCAL_ALERTS`) ; avec `STREAM_ENTRY_REJECTED` et `ROUND_LEFT_OPEN`, elles entrent dans `OPERATIONAL_ALERTS` à l'ouverture du jalon 3 (J3-A0).

### 8.10 Une session par compte entre plusieurs passerelles (D-024, D-092, D-095, D-096)

Contrat : `packages/protocol/src/internal/gateway-sessions.ts`. Écrit à l'ouverture du jalon 3 ; mis en œuvre par J3-Y1.

Chaque connexion acceptée prend un numéro d'ordre, sa **génération**, dans un compteur commun (`REDIS_KEYS.sessionGeneration`). Pour un compte, la connexion de génération la plus élevée est la session.

| Étape | Qui | Quoi |
| --- | --- | --- |
| Connexion acceptée (après vérification du jeton et `POST /session/validate`) | La passerelle qui l'accepte | Un seul geste atomique : lit le titulaire en place ; refuse si le jeton est plus ancien que cette session (`sessionMayReplaceHolder`, D-096) ; incrémente le compteur et le porte au-dessus du titulaire s'il n'y est pas (`nextSessionGeneration`, D-095) ; écrit le titulaire (`sessionOwnerKey(playerId)`) ; publie `gateway.session_opened` |
| Signal reçu | Toutes les passerelles | Évincent leurs connexions du même joueur de génération inférieure : `session.replaced`, fermeture 4001 |
| Toutes les 5 s (valeur de départ) | Chaque passerelle, pour chacune de ses connexions | Relit le titulaire (`judgeHolderReread`, D-095) : le sien → renouvelé ; absent → réécrit avec la même génération ; **tout autre titulaire du compte → éviction, quelle que soit sa génération** (inférieure ou égale : le compteur est revenu en arrière, à journaliser) |
| Connexion fermée | Sa passerelle | Supprime le titulaire s'il la désigne encore |

Le signal peut se perdre : c'est la relecture qui garantit la règle, avec une fenêtre de 5 s au plus pendant laquelle deux sessions coexistent. **Aucun argent n'en dépend** (les demandes des deux connexions passent par les mêmes arbitrages : `requestId`, emplacements, limites). Rien de dérivé du jeton n'est écrit dans Redis. Un client évincé qui se reconnecte avec le même jeton est refusé : son jeton est plus ancien que la session en cours (D-096). Si Redis perd le compteur, deux sessions coexistent 5 s au plus, plus jamais sans fin (D-095).

**Le jeton de session et l'intégration Bet360 simulée (D-096 à D-098).** La passerelle a un seul module qui transforme un jeton en « session vérifiée » (`verifiedSessionSchema`, `session-admission.ts`) ; tout le reste lit la session vérifiée. Tant que Bet360 n'a pas décrit son jeton, ce module vérifie le jeton de la plateforme simulée (`@shivala/protocol/simulated`), **en développement seulement** : forme, garde-fous, compte « Jon Do » et ce qu'il faudra obtenir de Bet360 sont dans [`INTEGRATION-SIMULEE.md`](INTEGRATION-SIMULEE.md).

### 8.11 Authentification des appels entre nos services (D-060, D-093)

Contrat : `packages/protocol/src/internal/internal-auth.ts`. Mis en œuvre par J3-Y1 (signature) et J3-M1 (vérification).

Chaque appel HTTP de la passerelle à l'API interne des mises porte quatre en-têtes (`x-shivala-key-id`, `x-shivala-timestamp`, `x-shivala-nonce`, `x-shivala-signature`). La signature est un HMAC-SHA256, sous un secret propre au service appelant, d'un texte de sept lignes : `shivala-internal-v1`, la clé, l'horodatage, la valeur à usage unique, la méthode, la cible, l'empreinte du corps. Le service appelé vérifie tout **avant de lire le corps** et répond 401 sans détail en cas d'échec. Même construction que la signature des appels au portefeuille (§5.9), sous d'autres noms et un autre secret : une signature faite pour l'un ne vaut pas pour l'autre. Les réponses ne sont pas signées ; le chiffrement (TLS) est une question de déploiement.

## 9. État réel à la clôture du jalon 2 (2026-12-01)

Ce chapitre dit ce que le code fait aujourd'hui. Le reste du document reste la référence de ce qu'il doit faire.

### 9.1 Une manche, de bout en bout, sans passerelle

```mermaid
sequenceDiagram
    participant T as Test (tient lieu de passerelle)
    participant B as Service de mises
    participant W as Portefeuille simulé
    participant P as PostgreSQL
    participant R as Redis
    participant E as Moteur

    B->>R: configuration (clé, puis bets.config_published)
    E->>R: prise de l'époque, lecture de la position
    E->>R: engine.round_opened + état public + round.betting (un lot)
    R->>B: engine.round_opened
    B->>P: manche enregistrée avec sa configuration
    T->>B: POST placer une mise (requestId)
    B->>P: mise PENDING + débit PENDING (plafond par manche arbitré par la base)
    B->>W: débit (txId dérivé de la mise)
    B->>P: débit SUCCEEDED, marque « soumise »
    B->>R: bets.bet_placed
    R->>E: bets.bet_placed
    E->>R: engine.bet_registered
    R->>B: engine.bet_registered
    B->>P: mise ACTIVE
    B-->>T: mise acceptée
    E->>R: engine.round_started
    T->>R: gateway.cashout_requested
    R->>E: demande, horodatée à sa lecture
    E->>R: engine.cashout_decided
    R->>B: engine.cashout_decided
    B->>P: recoupement, mise CASHED + crédit PENDING (une transaction)
    B->>W: crédit, rejoué jusqu'à réponse définitive
    E->>R: engine.round_crashed (point d'arrêt et graine révélés)
    R->>B: engine.round_crashed
    B->>P: mises encore ACTIVE → LOST, manche archivée
    B->>R: bets.round_closed
    E->>R: engine.round_settled, puis la manche suivante
```

### 9.2 Où est chaque règle d'argent

| Règle | Où elle est tenue | Dernier rempart |
| --- | --- | --- |
| Un seul calcul du gain, en entiers | `services/bets/src/payout.ts` (`cashoutPayout`) | Contrainte « gain ≤ exposition » (migration `0009`) |
| Une décision d'encaissement n'est jamais au-dessus du point d'arrêt | Moteur : toute décision sort de l'objet scellé `RoundSecret` | Recoupement de D-060 par le service de mises ; signalement à l'arrêt demandé (D-084 point 7, J3-M1) |
| Une demande rejouée ne produit pas un second mouvement | `requestId` unique en base ; `txId` dérivé de la mise ; une ligne par position d'événement appliquée | Unicités de la base |
| Plafond d'exposition par manche | Compteur tenu par déclencheur dans la transaction de la mise | Contrainte `round_exposure_within_cap` |
| Aucun débit après la fermeture | Tentative comptée sous le verrou partagé de la manche (W-1) | Entre répliques : une marge de temps (D-084 point 8), pas une preuve |
| Mise `CASHED` et ligne de crédit ensemble | Une transaction, celle qui avance le curseur | Aucun en base : règle du service (D-070) |
| Un moteur destitué n'écrit plus | Script Redis unique, condition d'époque | — |
| Préavis de 24 heures sur cinq clés | Déclencheur à l'insertion ; verdict du service rendu une fois | Recoupement à l'ouverture de chaque manche (D-071) |

### 9.3 Ce qui n'est pas tenu aujourd'hui

- **Panne réelle du moteur en cours de manche** : *corrigé le 2026-12-01 par J3-K1* (manche invalidée et remboursée par le moteur qui reprend ; clôture de EC-52 à confirmer par Seydou). Restent : le secours sur deux processus réels, l'alerte « plus de moteur actif », et les réserves de D-094 (J3-K2).
- **Débit appliqué par le portefeuille après son annulation** : le joueur est débité d'une mise qui n'existe pas (EC-21). Dépend de la réponse de l'équipe du portefeuille à P-3 ; le rapprochement (J3-M2) le détectera, il ne l'empêchera pas.
- **Flux et API interne sans authentification** (D-060) : quiconque atteint Redis peut écrire une décision plausible. J3-A1, J3-S2.
- **Délai d'un encaissement manuel quand des milliers de mises ont la même cible** : jusqu'à 75 ms mesurés (D-086 point 1). J3-K2, J5-S4.
- **Aucun flux n'est tronqué** (D-079). J5.
- **Rien n'a tourné** sous Docker, sur PostgreSQL 17, en HTTPS, contre un portefeuille réel ni en charge.

## 10. Multi-opérateurs et back-office — validé, en construction (2026-12-04)

**Seuls les contrats sont écrits (J6-A1) ; rien d'autre n'est construit.** Décision du propriétaire du produit du 2026-12-04 (D-099, lève D-033) : un back-office, et une plateforme qui sert Bet360 **et des opérateurs tiers**, chacun avec son portefeuille, sa devise, ses limites, ses joueurs, ses rapports et son personnel, cloisonnés. Dossier : [`BACKOFFICE.md`](BACKOFFICE.md), **validé le même jour** (D-113) ; plan : `PLAN.md` §8 bis (jalon 6) ; choix : D-100 à D-118.

Ce qui change dans ce document à mesure que le jalon 6 est construit, en résumé :

- **Un joueur est le couple (opérateur, identifiant)** dans toute l'API interne, la base et Redis (D-101). Le moteur n'est pas concerné : il ne connaît que des mises.
- **La salle** (un moteur, une chaîne, une marge) devient l'unité du moteur ; une seule salle, `main`, partagée par tous les opérateurs, en V1 (D-102, actée). Les seize clés de configuration se répartissent entre la salle et l'opérateur (D-106, `GAME_CONFIG_KEY_SCOPES`). Les noms Redis du moteur prennent la salle (`shivala:room:<roomId>:…`).
- **Devises (D-114, D-115).** XOF, EUR et USD ; un opérateur a une seule devise, jamais convertie. **Un montant est un entier d'unités mineures** de cette devise (le franc pour XOF, le centime pour EUR et USD) et voyage avec sa `currency` ; le gain est arrondi à l'unité mineure inférieure. Les rapports sont par devise ; un consolidé n'est qu'indicatif, au taux saisi et daté.
- **Le connecteur portefeuille route chaque appel vers le portefeuille de l'opérateur du joueur** (une URL, une clé par opérateur), avec la devise dans chaque mouvement (contrat `1.1.0`).
- **Deux composants nouveaux** : `services/backoffice-api` (API du personnel, séparée de la passerelle des joueurs, Yao) et `apps/backoffice` (Inès) (D-110, D-112) ; un lanceur `POST /operator/v1/launch` sur la passerelle (D-111).
- **Base** : `operator_id` sur toute ligne d'argent ou de joueur, exposition par (manche, opérateur), rôle `shivala_backoffice` soumis à la sécurité au niveau des lignes (D-105), journal d'audit chaîné (D-108), clôtures journalières en ajout seul (D-109), relevés mensuels (D-117).
- **Aucune fonctionnalité réglementaire** dans cette version (D-116).

### 10.1 Où sont les contrats (D-118)

| Où | Contenu | Utilisé par |
| --- | --- | --- |
| Racine de `@shivala/protocol` (`src/shared/`) | Ajouts : `operatorIdSchema`, `roomIdSchema`, `playerRefSchema` ; `CURRENCIES`, `CURRENCY_EXPONENTS`, montants en unités mineures, `parseDecimalAmount` ; portées des clés, configurations de salle et d'opérateur, plages autorisées ; codes et alertes réservés | Tous |
| `@shivala/protocol/multi-operator` (`src/internal/multi-operator/`) | Contrats internes multi-opérateurs, sous les mêmes noms que les contrats mono-opérateurs de la racine : API interne des mises `/internal/v2`, événements et commandes avec `roomId`, pause et reprise de la salle, diffusion, session, crédits refusés, noms Redis par salle, lanceur, routes d'exploitation appelées par le back-office | Moteur, service de mises, connecteur, passerelle, API du back-office |
| `@shivala/protocol/backoffice` (`src/backoffice/`) | Rôles et portées, actions et droits (`BACKOFFICE_ACTIONS`, `mayPerform`), routes `/bo/v1` et leurs schémas, codes d'erreur, relevé mensuel, taux et consolidé indicatif, exemples | API et application du back-office, testeur |

Les contrats mono-opérateurs de la racine restent valables jusqu'à la clôture du jalon (J6-A2) : chaque service migre dans sa tâche, sans casser les autres.
