# @shivala/engine — moteur de manches

**Propriétaire : Koffi** · Spécification : `docs/SPEC.md` §2, §3, §4, §8 (encaissement, pannes, multiplicateur maximal), §9.

## Rôle

Horloge du jeu. Fait tourner le cycle `BETTING → RUNNING → CRASHED → SETTLED`, tire le point d'arrêt à la création de la manche (via `@shivala/fairness`) et le garde en mémoire jusqu'à `CRASHED`. Un seul processus actif, un second en secours.

## État (2026-12-02)

| Tâche | Contenu | État |
| --- | --- | --- |
| J2-K1 | Machine à états de la manche | **Faite** (ce document) |
| J2-K2 | Arbitrage des encaissements (manuel, automatique, gain maximal) | **Faite** |
| J2-K3 | Adaptateurs Redis, écriture conditionnelle, battement de synchronisation, assemblage | **Faite** |
| J3-CK1 | Essais qui agissent sur tout le serveur Redis isolés dans une seconde passe (D-088, EC-55) | **Faite** |
| J3-K1 | Reprise de la manche interrompue (EC-52, EC-53) ; moteur actif et secours sous verrou | **Faite**, confirmée par le testeur (J3-S0) |
| J3-K2 | Processus du moteur, chaîne de démonstration, contrôle à blanc avant le verrou, mesures | **Faite** (section « Processus du moteur ») ; restes listés en fin de section |
| J6-K1 | Salle, configuration de salle, pause et reprise de la salle | **Faite** (section « Salle, pause et reprise ») ; contrat de salle activé par `ENGINE_ROOM_ID` |

## Salle, pause et reprise (J6-K1)

Le moteur joue **une salle** (D-102) : une chaîne, une configuration de tirage, une manche à la fois, partagée par tous les opérateurs. Il ignore les limites des opérateurs et les devises : il reçoit la configuration de **sa salle** et, pour chaque mise, un montant opaque et un seuil d'encaissement d'office (D-114 : rien à migrer pour l'argent).

**Deux contrats, un moteur, le temps que les services migrent (D-118)** — `src/room.ts` :

| | Mono-opérateur (**défaut**, inchangé) | Salle (`ENGINE_ROOM_ID=main`) |
| --- | --- | --- |
| Noms Redis | globaux (`REDIS_KEYS`, `REDIS_STREAMS`, `REDIS_PUBSUB_CHANNELS`) | `shivala:room:<salle>:…` (`roomRedisKeys`, `roomRedisStreams`, `roomPubSubChannels`) |
| Contrats | racine de `@shivala/protocol` | `@shivala/protocol/multi-operator` : `roomId` dans chaque événement et l'état public, `operatorId` avec chaque joueur ; une entrée d'une autre salle est refusée |
| Configuration | `bets.config_published` (seize clés) | `bets.room_config_published` (clés de salle seulement) ; `engine.round_opened.config` = configuration de salle |
| `publicConfig` (état public, `round.betting`) | configuration publique entière | `growthRatePerMs` seul (`roomPublicConfigSchema`) |
| Pause et reprise | non (le flux des commandes ne porte que les encaissements) | oui |

Le jour où le service de mises (J6-M3) et la passerelle (J6-Y1) lisent les noms de la salle, on lance le moteur avec `ENGINE_ROOM_ID=main` (données de développement effacées) ; le contrat mono-opérateur disparaît à J6-A2, et la salle devient le défaut. Une mise appartient au couple (opérateur, joueur) : le même `playerId` chez un autre opérateur ne l'annule ni ne l'encaisse.

**Pause et reprise (D-107 ; règle « en fin de manche » = recommandation de Q-27, PROVISOIRE tant que Q-27 n'est pas tranchée).** Commandes durables écrites par l'API du back-office sur le flux des commandes de la salle :

1. `ops.room_pause_requested` : état `PAUSE_REQUESTED` publié aussitôt ; la manche en cours va au bout **exactement comme sans pause** (mises de la fenêtre acceptées, encaissements, crash, clôture) ; à son `engine.round_settled`, état `PAUSED` (même `requestId`, même auteur, instant = fin de la manche). Ensuite **aucune manche, aucune graine tirée, aucune sortie** : une mise reçue est refusée `ROUND_NOT_FOUND`, un encaissement `BET_NOT_FOUND` ; une configuration reçue sert à la manche suivante.
2. `ops.room_resume_requested` : état `OPEN`, puis la manche suivante s'ouvre **aussitôt, à l'indice de chaîne suivant**. Reçue avant la fin de la manche, la reprise annule simplement la pause.
3. Un seul effet par `requestId` (commande rejouée, entrée relue) ; une pause d'une salle en pause, une reprise d'une salle ouverte : sans effet.
4. **État public** (`roomRedisKeys(salle).playState`, `RoomPlayState`) : salle, état, instant, `requestId`, auteur. **Jamais une graine ni un point d'arrêt** ; écrit par le script d'écriture sous condition d'époque, dans le même lot que la clôture de la manche.
   **Annonce aux joueurs (D-121, J6-A3).** Chaque écriture de cette clé est suivie, dans le même lot atomique (`cutOf` ne sépare jamais `PLAY_STATE` de sa diffusion), de `game.state` de portée `ROOM` sur `roomPubSubChannels(salle).broadcast`, audience `ALL` : `{ type: 'game.state', scope: 'ROOM', state, sinceMs }`, même `sinceMs` que la clé, **ni `requestId`, ni auteur, ni motif**. Quatre écritures, quatre annonces : `OPEN` au premier démarrage d'une salle, `PAUSE_REQUESTED`, `PAUSED`, `OPEN` à la reprise. Une commande sans effet ou rejouée n'écrit rien et n'annonce rien ; un successeur qui démarre dans une salle déjà en pause n'écrit rien de neuf. La clé reste la source de vérité (Pub/Sub peut perdre un message). Toute diffusion du moteur d'une salle est vérifiée par le contrat (`roomEngineBroadcastSchema`) avant de sortir ; la vérification locale champ par champ (`validateRoomEngineMessage`) est retirée.
5. **Reprise après panne inchangée** : le moteur qui prend la main relit l'état ; salle en pause → il démarre en pause sans tirer de graine ; pause demandée → il traite la manche laissée (invalidée si `BETTING`/`RUNNING`, comme toujours), puis se met en pause. Un état illisible : refus de démarrer (`PLAY_STATE_INVALID`).
6. Indépendant de `ENGINE_STOP_MODE` (arrêt du processus, Q-27 toujours non tranchée, défaut `immediate` inchangé). Un arrêt demandé pendant la pause arrête aussitôt : il n'y a pas de manche à finir.

**Quand `PAUSE_REQUESTED` devient `PAUSED` (constat d'Inès, J6-I4).** Uniquement au règlement de la manche en cours, donc à la réception de **sa** clôture par le service de mises de la salle : `bets.round_closed` sur `roomRedisStreams(salle).betsEvents` (`shivala:room:main:stream:bets-events`, champ `payload`), conforme à `betsEventSchema` de `@shivala/protocol/multi-operator`, avec `roomId` = la salle, `roundId` = la manche en cours et `voided` égal à son sort (invalidée ou non) ; puis, si la manche a crashé, la fin de l'affichage du crash (`crashedDurationMs`). Sans cette clôture la salle reste `PAUSE_REQUESTED` indéfiniment (la manche attend en `CRASHED`) : c'est voulu, on ne règle jamais une manche à la place du service de mises. Ne la font **pas** avancer : une clôture sur le flux global `shivala:stream:bets-events` (service de mises mono-opérateur), sans `roomId` ou d'une autre salle (refusée, `input_rejected`), d'une autre manche ou au mauvais `voided` (`round_closed_ignored`). Preuve : `redis/engine-room-state.integration.test.ts`.

**Moteur en mode salle sans configuration de salle publiée : il ATTEND (choix J6-K2).** Le candidat ne prend ni verrou ni époque, ne tire aucune graine, n'ouvre aucune manche : il ne joue pas à l'aveugle. Il le dit aussitôt puis toutes les 30 s (`standby_without_game_config`, niveau `warn` : `roomId`, `reason` `MISSING` ou `INVALID` avec `invalidFields`, `configKey` = `shivala:room:<salle>:config:current`, `expectedEvent` = `bets.room_config_published`, `waitedMs`), et dès que la configuration est là : `standby_game_config_found` (`waitedMs`), puis il démarre normalement. Il ne lit jamais la configuration du contrat mono-opérateur (`shivala:config:current`), pas même pour la signaler : le moteur d'une salle ne touche que les noms de sa salle. Pourquoi attendre plutôt que refuser : l'ordre de démarrage (moteur avant le service de mises) n'est pas une panne, et un refus ferait boucler un superviseur (code 65 « ne pas relancer »). Une configuration **posée à la main** dans Redis n'est pas une solution d'exploitation : c'est le service de mises en mode salle qui la publie (J6-M3).

**Droits Redis (D-091 pour une salle, D-125).** Le moteur d'une salle lit et écrit `shivala:room:<salle>:engine:*`, `…:round:current`, `…:play-state`, ses trois flux `…:stream:*` (lecture par groupe et accusés pour `bets-events` et `engine-commands`) ; **lit seulement** `…:config:current` ; publie sur `…:pubsub:broadcast`. Aucun nom global, aucune famille de `PLATFORM_REDIS_RIGHTS` (tickets de lancement, présence des passerelles, back-office), aucune session. Le canal de diffusion passe en argument du script d'écriture, pas en clé : un compte n'a besoin d'aucun droit de clé sur ce nom (corrigé en J6-K2 ; un compte restreint était refusé `NOPERM` à la première écriture). Preuve : le même essai d'intégration fait tourner le moteur sous un compte ACL limité à ces règles (`+@all -@dangerous -@admin +info +client|setname -script|flush`, motifs ci-dessus, `%R~` pour la configuration, `&` pour le canal) : manches, pause, panne, reprise, sans un refus.

Limite connue : les `requestId` déjà appliqués sont gardés en mémoire (10 000) ; après une bascule, seul celui de l'état courant est connu. Une commande ancienne **réécrite** par l'API après une bascule aurait donc un effet : l'API du back-office ne doit pas réémettre une commande qu'elle a vue appliquée.

Preuves : `round-machine.game-state.test.ts` (D-121 : chaque état suivi de son `game.state`, rien de la demande, contrat de diffusion), `round-machine.pause.test.ts` (horloge simulée : pause pendant `BETTING` et `RUNNING`, reprise à l'indice suivant, rejeu, panne en pause, secret, 10 000 manches avec ~100 pauses), `room.test.ts` (noms, contrats, propriétaire d'une mise, entrées d'une autre salle, démarrage), `redis/engine-room.integration.test.ts` (Redis réel : pause, panne, successeur en pause, reprise ; aucun nom global écrit).

## Processus du moteur (J3-K2)

### Lancer le moteur

Depuis la racine du dépôt, **en développement** (`NODE_ENV=development` ou `test`) :

```bash
# 1. Une fois : la chaîne de graines de démonstration (fichier ignoré par git, lisible par son seul propriétaire).
NODE_ENV=development npm run seed-chain:demo -w @shivala/engine
#    -> écrit services/engine/seed-chain.demo.json et affiche chemin, longueur, engagement public.
#    Options : -- --out <fichier seed-chain*.json ou *.seed> --length <nombre de manches, 100 000 par défaut>

# 2. Le moteur (sources TypeScript, sans construction préalable).
NODE_ENV=development REDIS_URL=redis://127.0.0.1:6379 PUBLIC_SALT=dev-public-salt-not-for-production \
  SEED_CHAIN_SOURCE=file SEED_CHAIN_FILE=seed-chain.demo.json \
  npm run start:dev -w @shivala/engine

#    Variante sur les fichiers construits (après `npm run build`) : npm run start -w @shivala/engine
```

- npm lance ces commandes **dans `services/engine/`** : un chemin relatif (`SEED_CHAIN_FILE`, `--out`) part de ce dossier.
- Les deux commandes de lancement lisent aussi le fichier `.env` de la racine s'il existe ; une variable de l'environnement l'emporte sur le fichier.
- Le moteur ne joue que si **le service de mises tourne** : c'est lui qui publie la configuration du jeu dans Redis (sans elle le moteur attend, `standby_without_game_config`, répété toutes les 30 s avec la clé attendue) et qui clôt chaque manche (`bets.round_closed`), sans quoi la suivante ne s'ouvre pas.
- Arrêt : `SIGTERM` ou `SIGINT` (Ctrl-C). Un second signal arrête sans attendre.

### Variables d'environnement

Le processus ne lit rien d'autre (`ENGINE_ENV_VARIABLES`, `src/process/config.ts`). Les paramètres du jeu ne sont pas ici : ils viennent de la configuration publiée dans Redis.

| Variable | Obligatoire | Valeur |
| --- | --- | --- |
| `NODE_ENV` | — | `development` ou `test` : développement. Toute autre valeur, **absente comprise**, est stricte (D-085) |
| `REDIS_URL` | Oui | `redis://…` ou `rediss://…`. Jamais journalisée |
| `PUBLIC_SALT` | Oui | Sel public de la chaîne (D-041) |
| `SEED_CHAIN_SOURCE` | Oui, **sans valeur par défaut** | `file` (développement) : fichier de `seed-chain:demo`, survit à un redémarrage. `ephemeral` (développement) : chaîne jetable, perdue avec le processus — **Redis neuf à chaque lancement**, sinon le moteur refuse de démarrer. `vault` : coffre de secrets, seule source hors développement ; **aucun coffre n'est mis en œuvre** (interface `SeedVault`), le processus refuse donc de démarrer (`SEED_VAULT_NOT_AVAILABLE`) |
| `SEED_CHAIN_FILE` | Avec `file` | Chemin du fichier de chaîne |
| `SEED_CHAIN_LENGTH` | Non | Avec `ephemeral` : nombre de manches (10 000) |
| `LOG_LEVEL` | Non | `debug`, `info` (défaut), `warn`, `error` |
| `ENGINE_ROOM_ID` | Non | Absente : contrat mono-opérateur (défaut actuel). Une salle (`main`) : noms et contrats de la salle, pause et reprise (J6-K1) |
| `ENGINE_STOP_MODE` | Non | `immediate` (défaut, **règle en vigueur**) ou `after-round` — voir « Arrêt » |
| `ENGINE_STOP_TIMEOUT_MS` | Non | Avec `after-round` : attente maximale de la fin de la manche (120 000) |
| `ENGINE_METRICS_INTERVAL_MS` | Non | Cadence de la ligne `engine_metrics` (10 000 ; 0 = aucune ; minimum 100) |
| `ENGINE_LOCK_LIFE_MS`, `ENGINE_LOCK_RENEW_INTERVAL_MS`, `ENGINE_LOCK_ACQUIRE_INTERVAL_MS` | Non | Réglages du verrou (3 000, 1 000, 500 ; D-094 point 9). Les mêmes sur tous les processus |

### Ce que fait le processus

`environnement → configuration → chaîne de graines → Redis → candidat` (`src/process/engine-process.ts`, exécutable `src/process/main.ts`).

- **Un seul chemin vers le rôle actif (D-094 point 4, K-1).** Le processus est toujours un **candidat** (`createEngineCandidate`) : secours, contrôle à blanc, prise du verrou — et de l'époque avec lui —, reprise de la manche laissée, puis des manches en continu. `createEngineRuntime` (époque fournie) est réservé aux essais : il refuse de tourner hors développement (`SUPPLIED_EPOCH_FORBIDDEN_OUTSIDE_DEVELOPMENT`), avant de toucher Redis.
- **Jamais de verrou pour rien (D-094 point 5, K-2).** Avant de demander le verrou, le candidat vérifie **en lecture seule** tout ce que le démarrage vérifiera (`probeStartupPosition`, `checkStartup` : configuration, curseurs, manche laissée, chaîne et sel) — dès son lancement, quel que soit le détenteur du verrou, puis chaque fois qu'il trouve le verrou libre. Un refus : le candidat se termine avec le code, **sans avoir pris ni verrou ni époque** ; le moteur en place n'est pas destitué. La lecture n'est pas un instantané : le curseur des événements est lu avant et après, et s'il a bougé la lecture ne prouve rien (elle est refaite au tour suivant). Le contrôle est refait une fois le verrou pris ; s'il échoue alors (l'état de Redis a changé entre les deux), le verrou est rendu aussitôt et la ligne `engine_startup_refused` porte `lockTaken: true` : un moteur a pu être destitué, il faut regarder.
- **Chaîne qui n'est pas celle en usage : refusée même sans manche en cours** (`SEED_CHAIN_MISMATCH`) : l'empreinte publiée pour la dernière manche ouverte doit être celle que donne la chaîne à cet indice.
- **Il se termine, il ne boucle pas.** Quoi qui arrête le candidat, le processus rend ce qu'il tient, dit pourquoi et sort avec un code. Le relancer est le rôle de ce qui le supervise (`npm run dev`, l'orchestrateur). **Un processus qui n'est pas relancé laisse le jeu sans moteur** : voir « Plus de moteur actif ».

| Code de sortie | Sens | À faire |
| --- | --- | --- |
| 0 | Arrêt demandé (`SIGTERM`, `SIGINT`) | — |
| 64 | Configuration refusée, ou chaîne illisible (`engine_config_refused`, `engine_seed_chain_refused` : code et **nom** de la variable) | Corriger l'environnement |
| 65 | Le moteur ne doit pas démarrer sur ce que contient Redis (`engine_must_not_start` : code du refus, `lockTaken`) | Une personne regarde ; ne pas relancer en boucle |
| 69 | Redis ne répond pas au lancement | Relancer |
| 70 | Le moteur s'est arrêté de lui-même : destitué (`STALE_EPOCH`), verrou perdu (`LOCK_LOST`), écriture refusée, erreur interne (`engine_stopped_by_itself`) | Relancer : le processus redevient candidat |

### Arrêt (Q-27 : **non tranchée**, c'est un réglage)

- `ENGINE_STOP_MODE=immediate` — **défaut, règle en vigueur** (D-056 règle 3, D-094 point 8) : le moteur s'arrête, rend le verrou ; la manche en cours est invalidée par le moteur actif suivant (`ENGINE_FAILOVER`), ses mises remboursées. Sans secours ni relance, elle reste ouverte jusqu'au prochain lancement.
- `ENGINE_STOP_MODE=after-round` — l'autre réponse possible à Q-27 : le moteur mène la manche en cours jusqu'à `SETTLED`, n'en ouvre pas d'autre (`requestStopAfterRound`, arrêt `STOP_REQUESTED`), puis rend le verrou ; rien n'est invalidé. Passé `ENGINE_STOP_TIMEOUT_MS`, ou au second signal, l'arrêt est celui de `immediate`. Il a besoin du service de mises (c'est lui qui clôt la manche).

Changer de règle le jour où Q-27 est tranchée, c'est changer la valeur par défaut de `stopMode` dans `src/process/config.ts` (ou la variable dans le déploiement) : aucun autre code.

### Journal

Une ligne JSON par événement sur la sortie standard : `{"ts","level","service":"engine","event",…}`. Le contexte ne porte que des identifiants, des états, des compteurs et des codes : **ni graine ni point d'arrêt, à aucun moment** — pas même après la fin de la manche. Tout accès à la chaîne est journalisé (`seed_chain_loaded` : source, longueur, engagement public) ; chaque graine tirée l'est par son indice (`round_opened`, `round_taken_over`).

### Mesures (`engine_metrics`, à cadence constante)

| Champ | Sens | Critère |
| --- | --- | --- |
| `roomId`, `playState` | Salle jouée (`null` en mono-opérateur) et son état (`OPEN`, `PAUSE_REQUESTED`, `PAUSED`) | — |
| `role`, `holdsLock`, `engineEpoch` | Qui est ce processus (D-094 point 5) | Un parc où aucun processus ne dit `role: "ACTIVE", holdsLock: true` n'a **pas de moteur actif** |
| `eventLoopDelayP50Ms`, `…P99Ms`, `…MaxMs` | Retard de la boucle d'événements (au-delà des 10 ms d'échantillonnage) | — |
| `tickCount`, `tickP99Ms`, `tickMaxMs` | Durée d'un tour de sondage de la machine | 99e centile ≤ 5 ms (D-086 point 1) |
| `cashoutDecisionCount`, `…P99Ms`, `…MaxMs` | De l'arrivée, dans le processus, de la réponse de Redis qui porte une demande d'encaissement à la fin de son arbitrage | Jamais plus de 50 ms (D-086 point 1) |
| `rejectedBetsEntries`, `rejectedCommandEntries` | Entrées de flux non valides, acquittées et écartées, par flux, depuis le démarrage (D-080) | 0 |
| `clockAheadOfRedisMs` | Horloge murale du moteur moins celle du serveur Redis | Le moteur ne lit aucune base : l'écart avec l'horloge de la **base** (D-071) est celui-ci plus l'écart Redis / base, que le service de mises peut mesurer |

Les centiles portent sur les 4 096 dernières mesures de l'intervalle ; le compte et le maximum sont exacts.

### Plus de moteur actif : ce qui alerte (proposition, D-094 point 5)

Le moteur ne peut pas lever lui-même une alerte quand il n'existe plus. Trois signaux, du plus proche au plus sûr :
1. la dernière ligne d'un processus qui sort autrement que sur demande est `engine_process_exiting` au niveau `error` (avec `exitCode`, `reason`) ; `engine_startup_refused` avec `lockTaken: true` dit qu'un moteur a pu être destitué ;
2. plus aucune ligne `engine_metrics` avec `role: "ACTIVE", holdsLock: true` ;
3. **côté service de mises ou passerelle** : plus de `sync.heartbeat` sur la diffusion pendant plus de la durée de bascule annoncée (`engineFailoverMaxMs`, 10 s). C'est le seul signal qui ne dépend pas d'un moteur vivant : proposé à Mariam et Awa comme code d'alerte au contrat (`ENGINE_HEARTBEAT_MISSING`), **non ajouté** — le contrat n'est pas à moi.

### Mémoire des réponses d'encaissement (D-086 point 2)

Par manche, le moteur garde la réponse de 200 000 demandes d'encaissement (`joueur + mise + requestId`) et de 10 000 refus de mises d'une autre manche. Au-delà, une demande **rejouée** est réarbitrée : si la mise a déjà été encaissée, elle reçoit `BET_NOT_ACTIVE` alors que l'encaissement a réussi. Aucun argent n'en dépend (le gain passe par l'événement durable). Dimension : une entrée pèse de l'ordre de 150 octets, soit environ 30 Mo au plafond ; 200 000 demandes distinctes dans une manche supposent, à 10 demandes par seconde et par joueur, plus de joueurs que le pic attendu n'en donne — **à reprendre avec le pic réel** (J5-S4), qui n'est pas connu.

### Preuves

| Fichier | Ce qu'il prouve |
| --- | --- |
| `process/engine-process.exclusive.integration.test.ts` (seconde passe, **processus réels lancés par les lignes de commande de `package.json`**, Redis réel, signaux réels) | La commande `seed-chain:demo` (fichier en 0600, jamais remplacé, refusée hors développement) ; le moteur joue au moins trois manches, journalise en JSON, s'arrête sur `SIGTERM` avec le code 0 en moins de 5 s, verrou rendu ; **aucune graine de la chaîne dans ses journaux, et rien de la manche en cours ni des suivantes dans Redis** ; relancé sur le même fichier, il invalide la manche laissée ; `after-round` ne laisse rien à invalider ; deux processus, l'actif tué par `SIGKILL`, manche ouverte par le secours en moins de 10 s (mesuré) ; processus à une autre chaîne à côté d'un moteur sain : sortie 65, ni verrou ni époque ; sept refus de configuration ; Redis injoignable |
| `redis/engine-standby.integration.test.ts` | Contrôle à blanc : refus sans verrou ni époque ; à côté d'un moteur sain, qui continue sous la même époque ; état changé entre le contrôle et le verrou (`lockTaken: true`) ; arrêt qui finit la manche, et son délai |
| `engine-startup-check.test.ts` | `checkStartup` refuse ce que le démarrage refuse, dans chaque état laissé ; autre chaîne sans manche en cours ; époque fournie refusée hors développement |
| `round-machine.takeover.test.ts` | Encaissement pendant une reprise : `ROUND_NOT_RUNNING` ou `CASHOUT_TOO_LATE`, jamais `BET_NOT_FOUND` (D-094 point 3) ; arrêt après la manche |
| `process/config.test.ts`, `process/json-logger.test.ts`, `process/seed-chain-store.test.ts`, `metrics.test.ts` | Configuration et ses refus ; format du journal ; fichier de chaîne, coffre, commande ; statistiques |

### Restes de J3-K2

- **EC-51** (`verify-round -h` en position de valeur) : le code est dans `packages/fairness`, hors de ce dossier pour cette passe.
- **`@shivala/engine/testing`** existe (`ManualClock`, `MemoryOutput`, `MemoryLogger`, `RoundCloser`, `driveRounds`) ; l'entrée principale exporte encore ces cinq noms, marqués dépréciés, tant que le service de mises, les essais et la simulation n'ont pas changé leurs imports.
- **Secours figé (`SIGSTOP`) puis relâché sur deux processus de ce point d'entrée** : banc de Seydou (son essai existe sur son propre lanceur ; à rejouer sur `start:dev`).
- **10 000 cibles identiques** (D-086 point 1) : mesuré en J2 (56 à 75 ms), non remesuré ici ; l'étalement n'est pas mis en œuvre (J5-S4).
- **Coffre de secrets réel**, alerte « plus de moteur actif » au contrat, `RUNBOOK.md` (codes de refus, codes de sortie) : J5-K1.

## Machine à états (J2-K1)

`RoundMachine` (`src/round-machine.ts`) est une logique **pure et déterministe** : elle ne lit ni Redis, ni base, ni réseau, ni heure système, et ne déplace aucun argent. Tout ce dont elle dépend est injecté.

| Interface injectée | Fichier | Rôle |
| --- | --- | --- |
| `Clock` | `clock.ts` | `monotonicMs()` mesure la course ; `wallClockMs()` ne sert qu'aux horodatages d'affichage et d'archive. Seul fichier du moteur qui lit l'heure système |
| `SeedSource` | `seed-source.ts` | Donne la graine de la manche suivante (`next()`), une seule fois chacune, et le sel public. `createChainSeedSource` l'adosse à une `SeedChain` et refuse un sel non conforme à `publicSaltSchema` (D-041) |
| `RoundIdSource` | `round-ids.ts` | Identifiants de manche : tirage aléatoire (production) ou compteur (tests). La source ne reçoit rien de la manche : elle ne peut rien en dériver (D-062) |
| `OutputSink` | `output.ts` | Reçoit **toutes** les sorties, dans l'ordre, en une seule suite : curseur de chaîne, événement durable, état public, message de diffusion. Chaque sortie est validée contre son schéma de `@shivala/protocol` avant de partir |
| `EngineLogger` | `logger.ts` | Journal. Ne reçoit que des identifiants, des états et des compteurs |
| Entrées (`EngineInput`) | `output.ts` | Événements du service de mises et commandes des passerelles, remis par `handle()` |

Elle se pilote par trois appels :

- `start()` ouvre la première manche ;
- `tick()` amène la manche à l'instant présent de l'horloge ;
- `handle(entrée)` prend l'heure de réception **en premier** (D-013), amène la manche à cet instant, puis applique l'entrée ;

et un quatrième, réservé au processus du moteur : `abortRound()` (manche invalidée, motif `ENGINE_ABORT`). Aucun message ne peut invalider une manche (D-056).

### Règles tenues

- **Instants exacts.** Chaque transition a lieu à son instant sur l'horloge monotone, même si le `tick` qui la constate est en retard : départ `bettingDurationMs` après l'ouverture, arrêt `elapsedMsToReach(point d'arrêt)` après le départ, `SETTLED` à la fin des `crashedDurationMs` ou à la réception de `bets.round_closed` si elle est plus tardive (D-025). La manche suivante s'ouvre à l'instant de `SETTLED`.
- **Tirage et publication, une seule fonction** (`drawRound`, `round-draw.ts`, EC-34). Elle lit `houseEdgeBps` et `maxMultiplierCents` dans la configuration de la manche, tire avec, et rend ces mêmes valeurs à publier, avec `toPublicGameConfig(config)` (D-039, D-046). Aucun autre fichier du moteur ne lit ces deux clés.
- **Configuration figée par manche** (D-030). Une version reçue pendant une manche s'applique à la suivante.
- **Fermeture des mises** (D-035). Exactement une réponse par `bets.bet_placed` : `engine.bet_registered` si elle est lue pendant `BETTING` sur l'horloge du moteur, `engine.bet_refused` sinon (une lecture à l'instant de fermeture est un refus). Idem pour l'annulation. Le registre est indexé par mise, sans unicité par joueur et emplacement (D-054).
- **Multiplicateur maximal** (D-019). Une manche qui l'atteint encaisse d'office toute mise encore active (`engine.cashout_decided`, `MAX_MULTIPLIER`), **avant** `engine.round_crashed` dans le flux.
- **Invalidation** (D-037). Depuis `BETTING` ou `RUNNING` seulement ; `engine.round_voided` révèle la graine et le point d'arrêt qu'aurait eu la manche ; la manche est `SETTLED` avec `voided` après `bets.round_closed`. Une manche arrêtée ne s'invalide plus.
- **Numérotation** (D-058, D-059). Chaque événement porte l'époque fournie au démarrage et un `seq` continu à partir de `lastEventSeq + 1`.
- **Plutôt s'arrêter que deviner** (D-030). Chaîne épuisée, indice de chaîne déjà utilisé ou non supérieur au repère du service de mises, graine dont l'empreinte ne correspond pas, identifiant invalide : la machine passe à `HALTED` entre deux manches, avec un code, et n'ouvre plus rien.

### Secret du point d'arrêt

La graine, le point d'arrêt et l'instant d'arrêt sont scellés dans `RoundSecret` (champs privés : invisibles pour `JSON.stringify`, `util.inspect`, la copie et l'énumération). Avant l'arrêt, le reste du moteur ne peut lui poser que trois questions, toutes avec le temps réellement écoulé : « la manche est-elle arrêtée à cet instant ? », « quel est le multiplicateur d'un encaissement reçu à cet instant ? » (la courbe, publique tant que la manche court) et « ce seuil, que la courbe a atteint, est-il gagné ? » (répond toujours non avant que la courbe l'atteigne). Aucune ne renseigne sur un instant qui n'est pas encore venu.

- La machine n'expose **aucune échéance de la course** : ni « prochain réveil », ni durée prévue. Qui la pilote appelle `tick()` à une cadence qui ne dépend pas de la manche.
- L'objet manche ne sort pas de la machine : `roundSnapshot` rend des données simples, celles de l'état public. `Round`, `RoundSecret` et `drawRound` ne sont pas exportés par le paquet.
- La manche suivante n'est créée qu'après la révélation de la graine courante (D-062) : l'empreinte de l'une est la graine de l'autre.
- Les erreurs ne citent jamais une valeur : codes, et noms de champs seulement.

Preuves (`npm test -w @shivala/engine`) :

| Fichier | Ce qu'il prouve |
| --- | --- |
| `round-machine.soak.test.ts` | 10 000 manches sur horloge simulée : états dans l'ordre, durées, `seq`, vérification de chaque manche avec son `round.betting` (verdict `VERIFIED`) ; **toutes** les sorties, les journaux et des rendus de la machine balayés : aucune graine avant sa révélation, aucun champ de résultat pendant qu'une manche est scellée, aucune empreinte de la manche N+1 avant la graine de la manche N |
| `round-machine.secrecy.test.ts` | Non-interférence : deux machines identiques en tout sauf la graine produisent des sorties **identiques au caractère près** jusqu'à l'arrêt de la plus courte. Rien de ce qui sort avant l'arrêt ne dépend donc du résultat, pas même un délai ou un arrondi |
| `round.test.ts`, `round-secret.test.ts` | L'objet manche et son secret sous `JSON.stringify` et `util.inspect` |
| `round-machine.test.ts` | Chaque règle ci-dessus, une par une |

## Arbitrage des encaissements (J2-K2)

Le moteur décide seul d'un encaissement (D-013) et ne déplace aucun argent : une décision est un événement `engine.cashout_decided` qui porte un multiplicateur en centièmes. Le gain est calculé par le service de mises.

| Cas | Règle | Nature |
| --- | --- | --- |
| Demande du joueur (`gateway.cashout_requested`) | Heure prise à la réception, en tête de `handle()`. Multiplicateur = courbe à cette heure, **arrondie au centième inférieur** (D-021). Reçue à l'instant d'arrêt ou après : refusée `CASHOUT_TOO_LATE` (SPEC §8), et ce refus ne part qu'après que la machine a elle-même émis l'arrêt | `MANUAL` |
| Cible automatique | Décidée **au multiplicateur exact demandé**, dès qu'un `tick` ou une entrée constate que la courbe l'a atteint, sans connexion du joueur. Cible égale au point d'arrêt : gagnée (D-020) | `AUTO` |
| Gain maximal par mise | Décidée d'office au seuil `forcedCashoutCents` fourni par le service de mises (D-032) ; il l'emporte s'il est atteint avant la cible ; au même multiplicateur, c'est la cible qui s'applique | `MAX_PAYOUT` |
| Multiplicateur maximal | Toute mise encore active est encaissée à ce multiplicateur (D-019) | `MAX_MULTIPLIER` |
| Manche à 1,00x | Rien n'est gagné, aucune décision (D-022) | — |

- **Une décision par mise.** Une demande rejouée avec le même `requestId` reçoit la réponse de la première fois : pas de seconde décision, et le même refus. Les réponses sont gardées pour la manche en cours.
- **Refus typés**, envoyés au seul joueur qui a demandé (`bet.cashout_rejected`) : `BET_NOT_FOUND` (mise inconnue ou d'un autre joueur, sans distinction), `BET_NOT_ACTIVE` (déjà encaissée ou retirée), `ROUND_NOT_RUNNING`, `CASHOUT_TOO_LATE`.
- **Les décisions précèdent l'arrêt de leur manche dans le flux**, y compris celles qui tombent au point d'arrêt exactement ; elles ne partent qu'à l'instant où la courbe atteint leur multiplicateur.
- **Une seule réponse par mise soumise** (D-064, S-5) : un `bets.bet_placed` relu, pendant la manche ou pour une autre manche, n'a pas de seconde réponse.
- **Jamais au-dessus du point d'arrêt.** Tout multiplicateur d'une décision sort de `RoundSecret` (`cashoutCentsAt`, `reachesThreshold`) ou du résultat révélé à l'arrêt ; le scellé ne répond jamais au-dessus du point d'arrêt.

| Fichier | Ce qu'il prouve |
| --- | --- |
| `cashout-arbitration.test.ts` | Chaque règle, une par une : 1 ms avant l'arrêt accepté, 1 ms après refusé ; multiplicateur de l'heure de réception ; cible à 2,00x décidée à 200 centièmes sans connexion ; même `requestId` deux fois, une décision ; gain maximal, une décision d'office ; D-054 ; D-064 |
| `cashout-arbitration.property.test.ts` | **100 000 manches**, instants de réception aléatoires (fractions de milliseconde, serrés autour de l'instant d'arrêt), seuils serrés autour du point d'arrêt : aucune décision au-dessus du point d'arrêt ni du multiplicateur maximal ; chaque décision et chaque refus est celui que donne un modèle des règles écrit à part ; `CASHOUT_TOO_LATE` seulement après l'arrêt |
| `round-secret.test.ts` | Les deux questions de l'arbitrage ne regardent pas en avant ; la borne au point d'arrêt ne joue jamais (200 000 tirages jusqu'au dernier nombre flottant avant l'arrêt) |
| `cashout-arbitration.perf.test.ts` | 10 000 mises actives : durée d'un `tick` |

### Pour J2-S1, J2-S2

- **Tests et simulation** : `ManualClock`, `MemoryOutput`, `MemoryLogger`, `RoundCloser`, `driveRounds` sont exportés pour faire tourner la machine réelle sans attente.

## Adaptateurs Redis et moteur assemblé (J2-K3)

`createEngineRuntime` (`src/engine-runtime.ts`) est le point d'entrée : il prend l'époque, lit la position de départ dans Redis, puis assemble la machine à états et ses adaptateurs. Le moteur ne lit ni base ni portefeuille (D-030) : tout lui vient de Redis.

| Fichier | Rôle |
| --- | --- |
| `redis/scripts.ts` | Les deux scripts Lua. **Toute écriture du moteur passe par `ENGINE_WRITE_SCRIPT`**, et par rien d'autre |
| `redis/engine-writer.ts` | `RedisEngineWriter` : l'`OutputSink` de la machine. Met les sorties en file dans l'ordre, les envoie par lots atomiques |
| `redis/input-reader.ts` | Lit `bets-events` et `engine-commands` (groupe `engine`), valide chaque entrée contre son schéma avant de la remettre à la machine |
| `redis/startup.ts` | Prise de l'époque et position de départ : configuration, curseur des événements, curseur de chaîne, manche laissée en cours |
| `redis/recovery.ts` | Lecture de la fin des événements et règle qui dit dans quel état la dernière manche a été laissée (J3-K1) |
| `redis/active-lock.ts`, `engine-candidate.ts` | Verrou du moteur actif et candidat (secours puis actif) (J3-K1) |
| `redis/connection.ts` | Connexion Redis du moteur (nommée `shivala-engine`, sans renvoi automatique d'une commande dont la réponse est perdue) |
| `engine-runtime.ts` | Assemblage, boucle de sondage, lecture bloquante, battement |

### Ce que le moteur écrit, et où

| Sortie de la machine | Destination Redis | Forme |
| --- | --- | --- |
| Événement durable | Flux `REDIS_STREAMS.engineEvents`, puis `REDIS_KEYS.engineEventCursor` | `XADD … * payload <JSON>` ; curseur `{engineEpoch, lastSeq}` |
| Curseur de chaîne | `REDIS_KEYS.chainCursor` | JSON, avant l'ouverture de la manche (D-030) |
| État public | `REDIS_KEYS.roundSnapshot` | JSON (`PublicRoundSnapshot`) |
| Diffusion (`round.*`, `bet.cashout_rejected` au seul joueur concerné, `sync.heartbeat`) | Canal `REDIS_PUBSUB_CHANNELS.broadcast` | Enveloppe JSON |
| Accusé d'une entrée lue | `XACK` sur le flux d'entrée, groupe `engine` | — |

Le message d'une entrée de flux est le JSON du champ **`payload`** (`STREAM_PAYLOAD_FIELD`), sur les trois flux. Aucune clé n'a de durée de vie ; aucun flux n'est tronqué par le moteur.

### Écriture conditionnelle : deux moteurs n'écrivent jamais ensemble (D-058, D-059, EC-32)

- **Un lot, un script.** Tout ce que la machine laisse sortir pendant un `tick()` ou un `handle()` part dans un seul appel de script, exécuté seul par Redis. Le script vérifie d'abord que `REDIS_KEYS.engineEpoch` vaut l'époque du moteur ; puis que les `seq` du lot continuent le curseur sans trou ; puis que l'indice de chaîne dépasse strictement celui déjà écrit. Une condition fausse : **rien** du lot n'est écrit (`STALE_EPOCH`, `SEQ_MISMATCH`, `CHAIN_INDEX_NOT_INCREASING`).
- **Tout est sous la même condition** : événement, curseur des événements, curseur de chaîne, état public, diffusion, accusé de lecture. Un moteur destitué n'écrit plus rien et n'acquitte plus rien ; les entrées qu'il a lues restent en attente pour son successeur (même nom de consommateur, entrées en attente relues d'abord).
- **Une époque se prend une fois.** Au démarrage, `CLAIM_EPOCH_SCRIPT` n'accepte qu'une époque **strictement supérieure** à celle de Redis, et l'y inscrit : démarrer un moteur destitue les précédents. L'époque est soit fournie (`createEngineRuntime`), soit incrémentée avec la prise du verrou (`createEngineCandidate`, plus bas) ; les écritures sont les mêmes dans les deux cas.
- **Une transition n'est jamais coupée en deux lots.** Une file plus longue que la taille d'un lot est coupée ailleurs qu'au milieu d'un groupe `[curseur de chaîne] événement, état public, [annonce]` (`cutOf`) : les événements et l'état public disent toujours la même chose, ce sur quoi la reprise s'appuie.
- **Premier refus, arrêt définitif.** Au premier lot refusé, ou à la première erreur d'écriture (issue inconnue), l'écrivain vide sa file et n'envoie plus rien ; le moteur s'arrête (`stopReason`). Il ne réessaie pas : la reprise est une bascule (J3-K1).
- **Accusé après la réponse.** L'accusé d'une entrée suit, dans la file, les sorties qui lui répondent : une entrée n'est jamais acquittée avant que sa réponse soit écrite. Relue après un arrêt, elle reçoit la réponse que donnent les règles (D-064, S-5).

### Démarrage : plutôt s'arrêter que deviner (D-030, D-058)

`EngineStartupError` avec un code, et rien n'est écrit, si : la configuration manque ou n'est pas valide ; l'époque fournie n'est pas supérieure à celle de Redis ; le curseur des événements est absent alors que des manches existent (flux non vide, curseur de chaîne présent ou repère du service de mises) ; il vient d'une époque non inférieure ; il ne désigne pas le dernier événement du flux ; le curseur de chaîne est absent alors que des manches existent, ou inférieur au repère. Sinon le moteur continue à `lastSeq + 1` et à l'indice de chaîne suivant.

### Reprise de la manche interrompue (J3-K1 ; SPEC §8 « Pannes », D-037, D-059 E-4, D-086 point 3 ; EC-52, EC-53)

Un moteur qui démarre — époque fournie ou prise avec le verrou, peu importe — traite **d'abord** la manche que son prédécesseur a laissée en cours, puis seulement ouvre la sienne, à l'indice de chaîne **suivant**.

| État laissé (dernière transition **écrite**) | Ce que fait le moteur qui reprend |
| --- | --- |
| Aucune manche, ou dernière manche archivée | Ouvre une manche |
| `BETTING` ou `RUNNING` | **Son premier événement est `engine.round_voided`** (`reason: ENGINE_FAILOVER`, `voidedInState` = l'état laissé, graine et point d'arrêt révélés), avec l'état public et `round.voided` dans le même lot ; puis `engine.round_settled` (`voided: true`) à la réception de `bets.round_closed` ; puis la manche suivante |
| `CRASHED` | Rien n'est écrit au démarrage : le résultat est acquis (D-037). `engine.round_settled` à la réception de `bets.round_closed`, une fois écoulé ce qui reste de `crashedDurationMs` depuis l'arrêt |
| Invalidée, pas encore archivée | Aucune seconde invalidation. `engine.round_settled` (`voided: true`) à la réception de `bets.round_closed` |

- **Le moteur ne déplace aucun argent.** Il écrit les événements ; le service de mises les applique (remboursement des mises encore actives, encaissements confirmés conservés) et réécrit `bets.round_closed` jusqu'à `engine.round_settled`.
- **Ce qui fait foi : ce qui a été écrit.** Une décision d'encaissement écrite avant l'arrêt reste acquise ; une transition ou une décision restée dans la mémoire du moteur arrêté n'a jamais existé.
- **D'où vient l'état laissé.** De la fin du flux des événements (`readLastRoundTail`, lecture seule), recoupée avec l'état public et le curseur de chaîne, écrits dans les mêmes lots. S'ils se contredisent, le moteur ne démarre pas : `ROUND_STATE_MISMATCH`, `ROUND_SNAPSHOT_INVALID`, `EVENT_STREAM_UNREADABLE`, `EVENT_STREAM_NOT_CONTIGUOUS`, `EVENT_STREAM_INCONSISTENT`, `LAST_ROUND_UNREADABLE`. Si la chaîne de graines ou le sel fournis ne sont pas ceux de la manche interrompue : `INTERRUPTED_ROUND_SEED_MISMATCH`, `INTERRUPTED_ROUND_OUTCOME_MISMATCH`. Rien n'est écrit dans ces cas.
- **Les entrées laissées sans réponse** (lues par le moteur arrêté sans accusé, ou jamais lues) sont relues : une mise ou une annulation pour la manche reprise reçoit `BETTING_CLOSED`. **Tant que la manche vivante est une manche reprise, toute demande d'encaissement reçoit le même refus, qui parle de la manche** (D-094 point 3) : `ROUND_NOT_RUNNING` si elle a été laissée en `BETTING`, en `RUNNING` ou déjà invalidée, `CASHOUT_TOO_LATE` si elle a été laissée en `CRASHED` — jamais `BET_NOT_FOUND`. L'état de cette manche est public à cet instant : la réponse ne révèle rien.
- **Idempotente.** L'invalidation est un seul lot atomique, sous condition d'époque et de numéro. Un moteur tué avant ce lot laisse la manche telle qu'il l'a trouvée ; tué après, il la laisse « invalidée, pas archivée », et son successeur ne l'invalide pas une seconde fois.
- **Jamais la manche d'un moteur en fonction.** L'état laissé n'est lu qu'**après** la prise de l'époque : à cet instant plus aucune écriture d'une époque inférieure n'aboutit, la manche trouvée ne peut plus avancer. Un moteur dont l'époque n'est pas la plus récente ne démarre pas, ou n'écrit rien (`STALE_EPOCH`).
- **Secret.** La seule graine révélée par une reprise est celle de la manche interrompue : la seule graine tirée avant `start()`, à l'indice de chaîne de l'événement d'ouverture de cette manche, et dont l'empreinte doit être celle publiée à cette ouverture. Elle sort dans le lot qui invalide la manche, pas avant ; aucune mise ni aucun encaissement de cette manche n'est plus décidé ensuite.

### Moteur actif et secours (J3-K1, D-059)

`createEngineCandidate(options)` (mêmes options que `createEngineRuntime`, sans l'époque) puis `start()` : le processus attend en secours et tente de prendre le verrou `shivala:engine:active-lock` toutes les `lockAcquireIntervalMs` (500 ms). Le verrou vit `lockLifeMs` (3 000 ms) et le moteur actif le renouvelle toutes les `lockRenewIntervalMs` (1 000 ms).

- **Prendre le verrou incrémente l'époque, dans le même script.** Le verrou dit qui peut essayer ; l'époque dit qui peut écrire. Un moteur figé plus longtemps que la vie de son verrou ne nuit pas en se réveillant : sa prochaine écriture est refusée (`STALE_EPOCH`), son prochain renouvellement échoue (`LOCK_LOST`), il s'arrête.
- **Bascule mesurée :** moteur actif tué en `BETTING`, `RUNNING` ou `CRASHED`, le secours ouvre une manche 2,2 à 2,9 s après (réglages par défaut ; la borne est la vie du verrou plus un intervalle d'essai, soit 3,5 s, plus le délai de `bets.round_closed`).
- **Arrêt propre** (`stop()`) : le moteur s'arrête, le verrou est rendu, le secours reprend aussitôt. La manche en cours est invalidée par le suivant, motif `ENGINE_FAILOVER` (D-056, règle 3). `stop({ finishRoundTimeoutMs })` finit d'abord la manche (Q-27, réglage du processus, inactif par défaut).
- **Un candidat n'est actif qu'une fois.** Quand son moteur s'arrête (demande, destitution, erreur d'écriture, verrou perdu), il rend le verrou et se termine (`stopped`) : c'est le processus (J3-K2) qui décide de la suite, pas une boucle.
- **Époque « brûlée » (D-078 point 5), devenue l'exception (J3-K2).** La configuration, puis **tout ce que le démarrage vérifie**, sont contrôlés à blanc **avant** la tentative : un candidat qui refuserait de démarrer ne prend ni verrou ni époque (`STARTUP_REFUSED`, `lockTaken: false`). Une époque n'est prise pour rien que si l'état de Redis change entre ce contrôle et la prise du verrou ; le verrou est alors rendu aussitôt (`lockTaken: true`).
- **Durée de vie.** Le verrou est la **seule** clé du moteur qui expire ; sa durée est une constante du processus, la même pour toutes les manches.
- **Nom de la clé :** `REDIS_KEYS.engineActiveLock` du contrat (D-091) ; `ENGINE_ACTIVE_LOCK_KEY` en est un alias. Qui peut supprimer cette clé ou écrire l'époque peut destituer le moteur actif : droits Redis du seul compte du moteur (D-091, J3-A1).

### Temps et secret

- La machine est sondée toutes les `tickIntervalMs` (10 ms, constante du processus) ; la lecture bloquante attend au plus `readBlockMs` (1 000 ms, constante). **Aucun minuteur n'est armé pour un instant d'une manche**, et aucune clé n'expire.
- Le battement `sync.heartbeat` part toutes les `syncIntervalMs` de l'horloge monotone depuis le démarrage du moteur, avec l'heure serveur et l'état public de la manche.
- L'adaptateur n'ajoute rien à ce que la machine laisse sortir : il ne voit jamais l'objet manche.

### Preuves

`npm test -w @shivala/engine` (sans Redis) : `redis/scripts.test.ts`, `redis/input-reader.test.ts`, `redis/startup.test.ts`.

`npm run test:integration` (Redis réel ; `REDIS_URL`, `CONVENTIONS.md` §8), **deux fichiers, deux passes** (J3-CK1, D-088, EC-55) :

- `redis/engine-redis.integration.test.ts`, **passe parallèle**, à côté des fichiers des autres espaces de travail : la suite `adapters`. La base logique du fichier isole ses clés et ses flux ; ce qu'elle n'isole pas l'est par `createTestEngineIdentity()` (`testing/redis-harness.ts`) : chaque moteur d'essai porte **un nom de connexion propre** et publie sur **un canal de diffusion propre** (le seul argument qui nomme le canal est remplacé en route ; les scripts du moteur restent les vrais).
- `redis/engine-redis.exclusive.integration.test.ts`, **seconde passe, seul sur le serveur** : les suites `monitor`, `secrecy` (`MONITOR`, `PSUBSCRIBE *` : elles voient toutes les bases logiques) et `realtime` (`CLIENT LIST` puis `CLIENT KILL ID` — une connexion n'est coupée que par son identifiant, trouvée sous le nom de l'essai — et durées réelles à ± 50 ms).

| Suite | Ce qu'elle prouve |
| --- | --- |
| `engine-redis.adapters.suite.ts` | `seq` 1, 2, 3… sans trou ni doublon sur une suite de manches ; curseurs et état public ; mises et encaissements par les flux ; refus au seul joueur concerné ; entrée non valide écartée ; consommateur arrêté puis relancé ; **époque changée : aucune écriture de l'ancien moteur n'aboutit, rien n'apparaît nulle part** ; ancien moteur figé pendant une reprise puis relâché ; 2 000 tentatives d'un écrivain destitué pendant que son successeur écrit ; trois écrivains sous la même époque ; refus de démarrer |
| `engine-takeover.integration.test.ts` (passe parallèle, horloge manuelle) | **Reprise** : moteur tué dans chacun des états laissés ; invalidation, état public et annonce dans le même lot ; graine vérifiée par `verifyRound` ; décision écrite avant l'arrêt conservée ; entrées en attente refusées et acquittées ; **idempotence** (moteur tué avant son premier lot, après l'invalidation, après le règlement) ; **jamais la manche d'un moteur en fonction** (époque non supérieure : rien n'est écrit ; deux moteurs lisent la même manche : une seule invalidation) ; aucune graine d'une manche ultérieure nulle part ; autre chaîne de graines : refus |
| `engine-standby.integration.test.ts` (passe parallèle, temps réel) | Verrou : un seul détenteur, époque nouvelle à chaque prise, renouvellement ; deux candidats ; **moteur actif tué en `BETTING`, `RUNNING`, `CRASHED` : manche ouverte par le secours en moins de 10 s (mesuré)** ; verrou perdu par un moteur vivant ; arrêt propre ; pas de configuration ; démarrage refusé |
| `engine-redis.monitor.suite.ts` | Curseur de chaîne écrit avant l'annonce de la manche, dans le même lot atomique (vu par `MONITOR`) |
| `engine-redis.secrecy.suite.ts` | **Balayage** de tout ce que Redis voit et contient pendant 1 000 manches (`MONITOR`, `PSUBSCRIBE *`, vidage de la base après chaque pas) : aucune graine avant l'événement qui la révèle, aucun champ de résultat pendant qu'une manche est scellée, aucune durée de vie, aucune clé ni commande inattendue. **Non-interférence** : deux moteurs qui ne diffèrent que par la graine laissent dans Redis des transcriptions identiques au caractère près, pas à pas, jusqu'à l'arrêt de la plus courte. Le balayage est essayé contre des fuites plantées |
| `engine-redis.realtime.suite.ts` | En temps réel (horloge système, minuteur, lecture bloquante) : battement à 1 000 ms ± 50 ms ; manches enchaînées ; commande d'encaissement lue et décidée ; moteur destitué qui s'arrête seul |

`ENGINE_SECRECY_ROUNDS` change le nombre de manches du balayage (1 000 par défaut).

### Limites connues

- **Mises de la manche reprise.** Le moteur qui reprend ne reconstruit pas le registre des mises de la manche interrompue : il n'en a pas besoin pour l'invalider ou la régler. Une demande d'encaissement lue pendant ce temps reçoit un refus qui parle de la manche (D-094 point 3), le même pour toutes.
- **Flux tronqué.** La reprise a besoin de l'événement d'ouverture de la dernière manche : la troncature de `engine-events` (D-079, J5-K1) ne doit jamais l'atteindre. S'il manque, le moteur ne démarre pas (`LAST_ROUND_UNREADABLE`).
- **Secours, essais.** Prouvé dans un même processus (connexion coupée, verrou laissé à expirer), sur le banc du testeur (processus réels, `SIGKILL` et `SIGSTOP`, J3-S0) et sur le point d'entrée du processus (`SIGKILL`, J3-K2). `SIGSTOP` sur ce point d'entrée : au testeur.
- **Erreur d'écriture** : arrêt, sans nouvelle tentative.

## Interdits

- Aucun mouvement d'argent, aucun appel au portefeuille ni à PostgreSQL (SPEC §2, boucle d'événements).
- Le point d'arrêt ne sort du processus (réseau, Redis, journaux) qu'à `CRASHED`.
- Jamais `Date.now()` pour mesurer la course (règle ESLint active sur ce dossier) ; aucun minuteur réel dans la logique.

Tâches : `docs/PLAN.md` (J2-K*, J3-CK1, J3-K*). Commandes : `npm test -w @shivala/engine` ; `npm run test:integration` (Redis) ; `npm run start:dev -w @shivala/engine` ; `npm run seed-chain:demo -w @shivala/engine`.
